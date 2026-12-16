"use client";

import { parseDevFlags } from "@/config/dev-flags";
import { devWarn } from "@/lib/dev-warn";
import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";

import { useCartStore } from "@/features/cart/cart-store";
import { useVoiceStore } from "@/features/voice/voice-store";
import { services } from "@/services";
import { rank, type PipelineResult } from "@/services/adapters/intelligence";
import { analytics, type InputMethod } from "@/services/analytics";
import { trackResolution } from "@/services/analytics/shopping";
import type { AssistantContext, AssistantReply } from "@/services/contracts/assistant";
import type { TranscriptionQuality } from "@/services/contracts/transcription";

import { useConversationStore, type ExchangeUi } from "./conversation-store";

/** Initial view state for a reply (e.g. which recipe rows start ticked). */
export function initialUi(reply: AssistantReply): ExchangeUi {
  if (reply.kind === "recipe") {
    const recipe = services.catalog.getRecipe(reply.recipeId);
    const selected = recipe.ingredients
      // Pantry staples and optional extras start unticked unless the user asked for them.
      .filter((i) => (!i.pantry && !i.optional) || reply.include.includes(i.id))
      .map((i) => i.id);
    return {
      servings: reply.servings,
      recipeSelected: selected,
      activeIngredient: recipe.ingredients[0]?.id,
      detailIngredient: null,
    };
  }
  return {};
}

/** Context the engine needs for follow-ups, read from the stores at submit time. */
export function buildContext(): AssistantContext {
  const exchanges = useConversationStore.getState().exchanges;
  const last = exchanges.at(-1);
  const cart = useCartStore.getState();
  const recipeExchange = exchanges.findLast((x) => x.reply.kind === "recipe");
  let openRecipe: AssistantContext["openRecipe"];
  if (recipeExchange?.reply.kind === "recipe" && !recipeExchange.ui.pantryAnswered) {
    const recipe = services.catalog.getRecipe(recipeExchange.reply.recipeId);
    openRecipe = {
      recipeId: recipe.id,
      pantryAsked: recipe.ingredients.filter((i) => i.pantry).map((i) => i.id),
    };
  }
  return {
    lastReply: last?.reply,
    lastChoice:
      last?.ui.fuzzyChoice ??
      (last?.reply.kind === "out-of-stock" && last.ui.substituted
        ? last.reply.substitute?.productId
        : undefined),
    focus: cart.focus ?? undefined,
    cart: cart.lines.map((l) => ({
      productId: l.productId,
      variantId: l.variantId,
      typeId: l.typeId,
      quantity: l.quantity,
      name: l.name,
    })),
    openRecipe,
  };
}

/**
 * Applies a reply's side effects. Only follow-up commands change the cart directly, and only for
 * lines that already exist (the cart store re-validates every op against the catalog). New items
 * are never added here: they are offered as cards the user confirms.
 */
export function applyReplyEffects(reply: AssistantReply) {
  if ((reply.kind === "message" || reply.kind === "search") && reply.cartOps.length > 0) {
    useCartStore.getState().applyOps(reply.cartOps);
  }
  if (reply.kind === "message" && reply.recipeUpdate) {
    const { exchanges, updateUi } = useConversationStore.getState();
    const recipe = exchanges.findLast((x) => x.reply.kind === "recipe");
    if (recipe) {
      const { select, clear } = reply.recipeUpdate;
      const current = new Set(recipe.ui.recipeSelected ?? []);
      select.forEach((id) => current.add(id));
      clear.forEach((id) => current.delete(id));
      updateUi(recipe.id, { recipeSelected: [...current], pantryAnswered: true });
    }
  }
}

/** Longest a reply may take before the results skeleton gives way to a retryable message. */
export const REPLY_TIMEOUT_MS = 15_000;

/** Repeated identical submissions inside this window are ignored (double tap, voice + Enter). */
const DUPLICATE_WINDOW_MS = 1500;

/** A voice transcript and what the speech engine knows about its reliability. */
export type VoiceInput = { quality: TranscriptionQuality | null };
export type SubmitOptions = {
  voice?: VoiceInput | undefined;
  /** A suggestion, chip or discovery choice was pressed (for analytics; behaves like text). */
  suggestion?: boolean | undefined;
  /**
   * The text is already a catalogue phrase the engine wrote ("make Idli", "show Snacks"), so it
   * goes straight to the deterministic engine: an LLM rewrite could only lose precision.
   */
  direct?: boolean | undefined;
};

type Input = {
  text: string;
  voice?: VoiceInput | undefined;
  method: InputMethod;
  direct?: boolean | undefined;
};
type Outcome =
  | { kind: "reply"; reply: AssistantReply; result?: PipelineResult }
  /** Voice only: show the transcript for the shopper to check instead of acting on it. */
  | { kind: "review"; reason: "low-quality" | "not-grocery" | "unmatched"; result?: PipelineResult }
  | { kind: "cancelled" };

/**
 * Voice recognition uncertainty, as distinct from a genuine catalogue no-match: the LLM found no
 * grocery request in the words ("Can you see the baby?"). Without an LLM reading, an unmatched or
 * generic reply to a voice transcript is treated the same way. A clear grocery request that the
 * catalogue lacks still gets the normal no-match reply.
 */
export function voiceNeedsReview(result: PipelineResult): boolean {
  if (result.intentAction) {
    return result.intentAction === "not_grocery" || result.intentAction === "unclear";
  }
  return rank(result.reply) <= 1;
}

/**
 * The single input pipeline for voice and text: utterance → assistant service (async by contract,
 * so the deterministic engine can become a network AI service without UI changes) → effects →
 * conversation. Voice transcripts that look misheard go back to the composer for review; typed
 * text always takes the normal path.
 */
export function useSubmitUtterance() {
  const lastSubmit = useRef<{ text: string; at: number } | null>(null);
  /** The transcript held for review, to tell an edited resubmission from an unchanged one. */
  const reviewed = useRef<string | null>(null);
  /** Resolves the in-flight request as cancelled (its late result is then ignored). */
  const cancelInFlight = useRef<(() => void) | null>(null);
  const mutation = useMutation({
    mutationKey: ["assistant", "interpret"],
    mutationFn: async ({ text, voice, direct }: Input): Promise<Outcome> => {
      const { latency } = parseDevFlags(window.location.search);
      // Loading always ends: success, error, cancel, or this timeout (then a retryable message).
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("assistant timed out")), REPLY_TIMEOUT_MS);
      });
      const cancelled = new Promise<Outcome>((resolve) => {
        cancelInFlight.current = () => resolve({ kind: "cancelled" });
      });
      try {
        return await Promise.race([
          (async (): Promise<Outcome> => {
            if (latency) await new Promise((r) => setTimeout(r, latency));
            if (voice?.quality && !voice.quality.reliable) {
              devWarn("voice", `transcript held for review (${voice.quality.reasons.join(", ")})`);
              return { kind: "review", reason: "low-quality" };
            }
            // Voice and text both arrive here: LLM understanding (when configured) → deterministic
            // catalogue resolution. Falls back to the deterministic engine on any LLM failure.
            const result = await services.intelligence.interpretUtterance(
              text,
              buildContext(),
              (t, c) => services.assistant.interpret(t, c),
              direct ? { enabled: false } : {},
            );
            if (
              result.source === "deterministic" &&
              result.reason &&
              result.reason !== "disabled"
            ) {
              devWarn("assistant", `LLM intent not used (${result.reason}); deterministic reply`);
            }
            if (voice && voiceNeedsReview(result)) {
              devWarn(
                "voice",
                `transcript held for review (intent: ${result.intentAction ?? "n/a"})`,
              );
              return {
                kind: "review",
                reason: result.intentAction ? "not-grocery" : "unmatched",
                result,
              };
            }
            return { kind: "reply", reply: result.reply, result };
          })(),
          cancelled,
          timeout,
        ]);
      } finally {
        clearTimeout(timer);
        cancelInFlight.current = null;
      }
    },
    onError: (error, { text }) => {
      devWarn("assistant", "reply failed", error);
      // Keep what the user said so one tap retries it.
      const voice = useVoiceStore.getState();
      voice.setDraft(text);
      if (voice.status === "processing") voice.setStatus("idle");
    },
    onSuccess: (outcome, { text, method }) => {
      const voice = useVoiceStore.getState();
      if (outcome.kind === "cancelled") return;
      const info = { inputMethod: method, uiLanguage: voice.language };
      if (outcome.result)
        trackResolution(outcome.result, { ...info, reviewRequired: outcome.kind === "review" });
      if (outcome.kind === "review") {
        analytics.capture("transcript_review_requested", { review_reason: outcome.reason });
        reviewed.current = text;
        // The transcript, unchanged and editable; nothing is sent until the shopper confirms.
        voice.setDraft(text, false);
        voice.setStatus("review");
        return;
      }
      applyReplyEffects(outcome.reply);
      useConversationStore.getState().append(text, outcome.reply, initialUi(outcome.reply));
      voice.setDraft("");
      if (voice.status === "processing") voice.setStatus("idle");
    },
  });
  /** Returns false when the submission was ignored (empty, busy or a duplicate). */
  const submit = (raw: string, options: SubmitOptions = {}): boolean => {
    const text = raw.trim().slice(0, 500);
    if (!text || mutation.isPending) return false;
    const now = Date.now();
    const prev = lastSubmit.current;
    if (prev && prev.text === text && now - prev.at < DUPLICATE_WINDOW_MS) return false;
    lastSubmit.current = { text, at: now };
    const method: InputMethod = options.voice
      ? "voice"
      : options.suggestion
        ? "suggestion"
        : "text";
    if (!options.voice && useVoiceStore.getState().status === "review") {
      useVoiceStore.getState().setStatus("idle");
      // The shopper edited the held transcript before sending it (only the fact is recorded).
      if (reviewed.current !== null && reviewed.current !== text)
        analytics.capture("transcript_corrected", { input_method: "voice" });
    }
    reviewed.current = null;
    analytics.captureOnce("page", "shopping_interaction_started", {
      input_method: method,
      ui_language: useVoiceStore.getState().language,
    });
    mutation.mutate({ text, voice: options.voice, method, direct: options.direct });
    return true;
  };
  /** Abandons the request in flight (voice Cancel while processing). */
  const cancel = () => {
    cancelInFlight.current?.();
    lastSubmit.current = null;
  };
  const pending = mutation.isPending ? mutation.variables : undefined;
  return {
    submit,
    cancel,
    isPending: mutation.isPending,
    /**
     * The typed utterance being interpreted (shown at once, above the results skeleton). Voice
     * transcripts are not shown until they are accepted, so a misheard one never flashes by.
     */
    pendingText: pending && !pending.voice ? pending.text : null,
    isError: mutation.isError,
    error: mutation.error,
  };
}
