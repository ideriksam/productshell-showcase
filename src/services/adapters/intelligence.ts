import type { AssistantContext, AssistantReply } from "@/services/contracts/assistant";
import type {
  FallbackReason,
  IntentMeta,
  IntentResponse,
  LlmIntent,
} from "@/services/contracts/intent";

/**
 * The intelligence pipeline shared by voice and text:
 *
 *   utterance → POST /api/intent (LLM understands it, server side) → canonical English request →
 *   deterministic engine (catalogue retrieval, product validation, sizes, stock) → reply
 *
 * The LLM never picks products: its output only rewrites WHAT was asked. If the route is disabled,
 * unconfigured, slow, rate-limited or returns nothing usable, the original words go straight to the
 * deterministic engine, exactly as before. The LLM reading is also dropped when it resolves worse
 * against the catalogue than the original words.
 */

/** Client-side bound; the route itself aborts Groq after ~4 s. */
export const CLIENT_TIMEOUT_MS = 5000;

/** Set at build time from LLM_INTENT_ENABLED (next.config.ts); a boolean, never the key. */
export const llmEnabled = () => process.env.NEXT_PUBLIC_LLM_INTENT === "1";

export type Interpret = (
  text: string,
  context: AssistantContext,
) => AssistantReply | Promise<AssistantReply>;

export type PipelineResult = {
  reply: AssistantReply;
  source: "llm" | "deterministic";
  /** Why the LLM reading was not used. */
  reason?: FallbackReason | "no-canonical" | "weaker-match" | undefined;
  canonical?: string | undefined;
  /** What the LLM understood the request to be, when it answered (any source). */
  intentAction?: LlmIntent["action"] | undefined;
  /** Stage timings (ms) for observability: LLM round trip, catalogue retrieval, whole request. */
  timings?: { intentMs: number | null; retrievalMs: number; totalMs: number } | undefined;
  /** Groq request facts when the LLM was called (no prompt or completion). */
  llm?: IntentMeta | undefined;
};

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** How useful a reply is: unmatched < generic message < anything grounded in the catalogue. */
export function rank(reply: AssistantReply): number {
  if (reply.kind === "no-match") return 0;
  if (reply.kind === "message" && reply.cartOps.length === 0 && !reply.recipeUpdate) return 1;
  return 2;
}

/** Products a reply resolved to, or null for replies that are not a product lookup. */
function shownProducts(reply: AssistantReply): Set<string> | null {
  switch (reply.kind) {
    case "search":
      return new Set(reply.offers.map((o) => o.productId));
    case "fuzzy":
      return new Set(reply.candidates.map((o) => o.productId));
    case "type-required":
      return new Set([reply.offer.productId]);
    case "out-of-stock":
      return new Set([reply.unavailable.productId]);
    default:
      return null;
  }
}

/**
 * Tie-break for two product lookups of equal rank. The deterministic reply comes from the
 * shopper's own words matched against catalogue names and verified aliases; the LLM reply from
 * its rewrite. When the deterministic lookup is confident (not a fuzzy guess) and the rewrite
 * either only widens it (the deterministic products are a strict subset: a brand or detail was
 * dropped) or contradicts it (no product in common), the shopper's own words win. Decided on
 * catalogue ids only, never on phrases.
 */
export function rewriteLosesGrounding(raw: AssistantReply, llm: AssistantReply): boolean {
  if (raw.kind === "fuzzy") return false;
  const own = shownProducts(raw);
  const rewritten = shownProducts(llm);
  if (!own || !rewritten || own.size === 0) return false;
  const shared = [...own].filter((id) => rewritten.has(id)).length;
  if (shared === 0) return true;
  return shared === own.size && rewritten.size > own.size;
}

async function requestIntent(
  text: string,
  context: AssistantContext,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<IntentResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl("/api/intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        text,
        context: {
          cart: (context.cart ?? []).map((l) => l.name).slice(0, 50),
          lastReplyKind: context.lastReply?.kind ?? null,
        },
      }),
    });
    if (!response.ok) return { ok: false, reason: "upstream-error" };
    return (await response.json()) as IntentResponse;
  } catch {
    return { ok: false, reason: controller.signal.aborted ? "timeout" : "network-error" };
  } finally {
    clearTimeout(timer);
  }
}

export async function interpretUtterance(
  text: string,
  context: AssistantContext,
  interpret: Interpret,
  options: { enabled?: boolean; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<PipelineResult> {
  const start = now();
  let retrievalMs = 0;
  const timed = async (t: string) => {
    const s0 = now();
    const reply = await interpret(t, context);
    retrievalMs += now() - s0;
    return reply;
  };
  const done = (r: Omit<PipelineResult, "timings">, intentMs: number | null): PipelineResult => ({
    ...r,
    timings: {
      intentMs: intentMs === null ? null : Math.round(intentMs),
      retrievalMs: Math.round(retrievalMs),
      totalMs: Math.round(now() - start),
    },
  });

  const enabled = options.enabled ?? llmEnabled();
  if (!enabled) {
    return done({ reply: await timed(text), source: "deterministic", reason: "disabled" }, null);
  }
  const askedAt = now();
  const result = await requestIntent(
    text,
    context,
    options.fetchImpl ?? fetch,
    options.timeoutMs ?? CLIENT_TIMEOUT_MS,
  );
  const intentMs = now() - askedAt;
  const llm = result.meta;
  const intentAction = result.ok ? result.intent?.action : undefined;
  if (!result.ok || typeof result.canonical !== "string" || !result.canonical.trim()) {
    const reason = result.ok ? "no-canonical" : result.reason;
    return done(
      { reply: await timed(text), source: "deterministic", reason, intentAction, llm },
      intentMs,
    );
  }
  const canonical = result.canonical.trim().slice(0, 500);
  const llmReply = await timed(canonical);
  if (canonical.toLowerCase() === text.toLowerCase()) {
    return done({ reply: llmReply, source: "llm", canonical, intentAction, llm }, intentMs);
  }
  const rawReply = await timed(text);
  if (
    rank(llmReply) < rank(rawReply) ||
    (rank(llmReply) === rank(rawReply) && rewriteLosesGrounding(rawReply, llmReply))
  ) {
    return done(
      {
        reply: rawReply,
        source: "deterministic",
        reason: "weaker-match",
        canonical,
        intentAction,
        llm,
      },
      intentMs,
    );
  }
  return done({ reply: llmReply, source: "llm", canonical, intentAction, llm }, intentMs);
}
