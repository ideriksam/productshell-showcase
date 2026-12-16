"use client";

import { AnalyticsConsent } from "@/features/feedback/components/analytics-consent";
import { FeedbackButton } from "@/features/feedback/components/feedback-button";
import { feedbackEnabled } from "@/features/feedback/feedback-config";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { BrandAnimation } from "@/components/ui/brand-animation";
import { Icon } from "@/components/ui/icon";
import { InfoTip } from "@/components/ui/info-tip";

import { LanguageMenu } from "./language-menu";
import { BRAND_ANIMATIONS, ICONS } from "@/config/figma-assets";
import { cn } from "@/lib/cn";
import type { SpeechErrorCode } from "@/services/adapters/browser-speech";

import {
  isListening,
  isVoiceActive,
  useVoiceStore,
  type VoiceEngine,
  type VoiceStatus,
} from "../voice-store";

const ERRORS: Record<SpeechErrorCode, string> = {
  denied:
    "Microphone access is blocked. Type your list instead, or allow the microphone in your browser's site settings.",
  "no-speech": "I didn't hear anything. Tap the voice button to try again, or type your list.",
  "no-microphone": "No microphone was found. Check it is connected, or type your list.",
  network: "Speech recognition needs a connection. Type your list instead.",
  language: "This browser can't recognise that language. Switch to English or type.",
  aborted: "Listening was interrupted. Tap the voice button to try again.",
  unknown: "The microphone couldn't start. Tap the voice button to retry, or type your list.",
  format: "This browser can't record in a format we can transcribe. Type your list instead.",
  "too-large": "That recording was too long. Keep it under 30 seconds, or type your list.",
  timeout: "Transcription took too long. Tap the voice button to retry, or type your list.",
  "rate-limited":
    "Voice transcription is busy right now. Try again in a minute, or type your list.",
  unavailable: "Voice transcription isn't available right now. Type your list instead.",
  transcription: "I couldn't transcribe that. Tap the voice button to retry, or type your list.",
  insecure:
    "Voice input needs a secure (HTTPS) connection, which this address doesn't have. Type your list instead.",
};

/** Shown once before the first recording is sent to Groq; the next microphone tap agrees. */
export const CONSENT_TEXT =
  "Voice input sends your recording to Groq to turn it into text. It isn't stored here. Tap the microphone again to agree and start, or type your list.";

/** Voice transcript held back because it may be misheard (see voiceNeedsReview). */
export const REVIEW_TEXT =
  "I may have misheard that. Check or edit the text, then send it, or tap the microphone to record again.";

/** The one status line shown inside the composer card (null when idle or typing). */
export function statusFor(
  status: VoiceStatus,
  code: SpeechErrorCode | null,
  engine: VoiceEngine = "browser",
) {
  switch (status) {
    case "consent":
      return { text: CONSENT_TEXT, tone: "neutral" as const };
    case "requesting":
      return {
        text:
          engine === "groq"
            ? "Allow microphone access to speak your list. Your recording is sent to Groq to transcribe it."
            : "Allow microphone access to speak your list. Your browser's speech service may process the audio.",
        tone: "neutral" as const,
      };
    case "listening":
      return { text: "Listening… Tap stop when you're done.", tone: "live" as const };
    case "low-volume":
      // Figma 1:488 copy, verbatim.
      return { text: "I can't hear you. Try speaking a bit louder.", tone: "live" as const };
    case "low-volume-alt":
      return {
        text: "Still can't hear you. Move closer to the microphone.",
        tone: "live" as const,
      };
    case "processing":
      return { text: "Understanding what you said…", tone: "neutral" as const };
    case "review":
      return { text: REVIEW_TEXT, tone: "neutral" as const };
    case "denied":
      return { text: ERRORS.denied, tone: "alert" as const };
    case "unsupported":
      return {
        text: "Voice input isn't available in this browser. Type your list instead.",
        tone: "alert" as const,
      };
    case "error":
      return { text: ERRORS[code ?? "unknown"], tone: "alert" as const };
    default:
      return null;
  }
}

type VoiceControls = {
  start: () => void;
  stop: () => void;
  cancel: () => void;
  toggle: () => void;
};

type ComposerState = "idle" | "listening" | "processing" | "error";

function composerState(status: VoiceStatus, busy: boolean): ComposerState {
  if (busy || status === "processing") return "processing";
  if (isVoiceActive(status)) return "listening";
  if (status === "error" || status === "denied" || status === "unsupported") return "error";
  return "idle";
}

type VoiceComposerProps = {
  /** Rendered between the composer and the language / privacy line (home suggestions). */
  below?: React.ReactNode;
  onSubmit: (text: string) => void;
  voice: VoiceControls;
  /**
   * home     from `sm` the input gets its own line with the two actions under it (Figma
   *          ContainerVoiceComposer 1:1198, without its + and basket buttons).
   * results  always one compact row, so product results keep the screen.
   * Phones always get the one-row layout.
   */
  mode: "home" | "results";
  busy?: boolean;
  className?: string | undefined;
};

/**
 * The composer: one card, three controls.
 *
 *   [ Speak or type your grocery list…   (Clear)   Voice   Send ]
 *
 *   input  typing; while listening it shows the live transcript (read-only)
 *   Clear  only when the field has text that can be cleared
 *   Voice  the single voice entry point: microphone (start) → stop icon while recording (stop and
 *          send) → spinner while understanding. A tap during a session can only stop it.
 *   Send   sends the text field; disabled when empty
 *
 * The card itself carries the state (`data-state`): idle, listening (blue outline + live line),
 * processing (spinner on send, no layout jump), error (inline recoverable message). There is no
 * floating voice UI anywhere else. Text and voice share one submission pipeline.
 *
 * Removed (no product function): the Figma "+" (it only focused this field) and the basket
 * button (it duplicated the header cart and read as a trash can).
 */
/** The original waveform glyph (Lottie placeholder / reduced motion). */
function StaticWaveform() {
  return (
    <span className="flex size-full items-center justify-center">
      <Icon asset={ICONS.waveform} size={14} />
    </span>
  );
}

/** Elapsed recording time, m:ss. Hidden from screen readers (it would announce every second). */
function ElapsedTime() {
  const since = useVoiceStore((s) => s.listeningSince);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);
  const seconds = since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
  return (
    <span
      aria-hidden
      data-testid="voice-elapsed"
      className="shrink-0 text-sm text-text-muted tabular-nums"
    >
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

export function VoiceComposer({
  onSubmit,
  voice,
  mode,
  busy = false,
  className,
  below,
}: VoiceComposerProps) {
  const status = useVoiceStore((s) => s.status);
  const errorCode = useVoiceStore((s) => s.errorCode);
  const engine = useVoiceStore((s) => s.engine);
  const draft = useVoiceStore((s) => s.draft);
  const fromVoice = useVoiceStore((s) => s.draftFromVoice);
  const setDraft = useVoiceStore((s) => s.setDraft);
  const setStatus = useVoiceStore((s) => s.setStatus);
  const input = useRef<HTMLTextAreaElement>(null);
  const listening = isListening(status);
  const active = isVoiceActive(status);
  const state = composerState(status, busy);
  const line = statusFor(status, errorCode, engine);
  const home = mode === "home";
  const hasText = draft.trim().length > 0;

  // Grow with the text (home: up to 6 lines, results: up to 3), then scroll inside the field.
  // Empty, it stays one row: the placeholder never sets the height (it is cut with an ellipsis).
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    if (draft === "") return;
    el.style.height = `${Math.min(el.scrollHeight, (home ? 6 : 3) * 24 + 20)}px`;
  }, [draft, home]);

  const send = () => {
    if (busy) return;
    if (active) {
      voice.stop();
      return;
    }
    if (hasText) onSubmit(draft.trim());
  };

  const voiceLabel =
    status === "requesting"
      ? "Waiting for microphone permission"
      : listening
        ? "Stop listening and send"
        : state === "processing"
          ? "Understanding what you said"
          : "Start voice input: tap the microphone to speak";
  // Idle: microphone. Recording (any listening state): stop. Waiting: spinner.
  const voiceIcon = listening
    ? { asset: ICONS.stop, size: 16, spin: false }
    : status === "requesting" || state === "processing"
      ? { asset: ICONS.loading, size: 18, spin: true }
      : { asset: ICONS.microphone, size: 22, spin: false };
  /** Cancel is offered while recording and while a recording is being understood. */
  const cancellable = active || status === "processing";

  return (
    <div className={cn("flex w-full max-w-composer flex-col items-center gap-1", className)}>
      <form
        data-testid="composer"
        data-state={state}
        className={cn(
          "flex w-full flex-col rounded-3xl border bg-composer p-1.5 shadow-xs transition-[border-color,box-shadow]",
          home && "sm:p-3",
          state === "listening" && "border-voice ring-4 ring-voice/15",
          state === "error" && "border-danger/60",
          (state === "idle" || state === "processing") && "border-composer-border",
          // Text-field focus, like the checkout fields, but in the AA coral with a 1px ring (no
          // layout shift): the textarea draws no outline of its own. Listening keeps its own ring.
          state !== "listening" &&
            "has-[#composer-input:focus]:border-brand-text has-[#composer-input:focus]:ring-1 has-[#composer-input:focus]:ring-brand-text",
        )}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && cancellable) {
            event.preventDefault();
            voice.cancel();
          }
        }}
      >
        {/* Always mounted, so screen readers announce each new status (a live region created
            together with its text is often missed). The visible line below repeats it. */}
        <p role={line?.tone === "alert" ? "alert" : "status"} className="sr-only">
          {line?.text}
        </p>
        {line && (
          <div
            data-testid="composer-status"
            data-tone={line.tone}
            className="flex flex-wrap items-center gap-x-2 px-2.5 pt-1"
          >
            <p
              aria-hidden
              className={cn(
                "flex min-w-0 flex-1 basis-44 items-center gap-2 py-1 text-sm leading-snug",
                line.tone === "alert" ? "text-danger" : "text-text-muted",
              )}
            >
              {line.tone === "live" && (
                // LT-02, the listening animation: white waveform on a voice-blue disc. Mounted
                // only while recording. Reduced motion / before the first frame: the glyph.
                <span
                  aria-hidden
                  data-testid="voice-listening-animation"
                  className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-voice"
                >
                  <BrandAnimation
                    asset={BRAND_ANIMATIONS.voiceListening}
                    loop
                    lazy={false}
                    className="size-6"
                    placeholder={<StaticWaveform />}
                    still={<StaticWaveform />}
                  />
                </span>
              )}
              {line.text}
            </p>
            {listening && <ElapsedTime />}
            {cancellable && (
              <button
                type="button"
                onClick={voice.cancel}
                className="min-h-(--control) px-2 text-sm font-semibold text-text underline-offset-2 hover:underline"
              >
                Cancel
              </button>
            )}
            {state === "error" && (
              <button
                type="button"
                onClick={() => {
                  setStatus("idle");
                  input.current?.focus();
                }}
                className="min-h-(--control) px-2 text-sm font-semibold text-text underline-offset-2 hover:underline"
              >
                Type instead
              </button>
            )}
          </div>
        )}
        {/* One row that wraps: from `sm` on home the input takes its own line. */}
        <div className="flex w-full flex-wrap items-end gap-1.5">
          <label htmlFor="composer-input" className="sr-only">
            Your grocery list
          </label>
          <textarea
            id="composer-input"
            ref={input}
            data-testid="composer-input"
            value={draft}
            rows={1}
            enterKeyHint="send"
            maxLength={500}
            readOnly={listening}
            aria-describedby="composer-help"
            placeholder={listening ? "Listening…" : "Speak or type your grocery list"}
            onChange={(event) => {
              // Typing instead of agreeing dismisses the transcription disclosure.
              if (status === "consent") setStatus("idle");
              setDraft(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
            className={cn(
              "min-h-(--control) min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2.5 text-base leading-6 outline-none placeholder:text-text-placeholder",
              // One row at every width: below 390px the placeholder drops to 14px so it fits whole
              // from 360px; on 320px phones it ends in an ellipsis rather than adding a row.
              "placeholder-shown:truncate max-[389px]:placeholder:text-sm",
              home && "sm:text-xl",
              fromVoice && listening ? "text-text-muted italic" : "text-text",
            )}
          />
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {hasText && !active && (
              <button
                type="button"
                data-testid="composer-clear"
                onClick={() => {
                  setDraft("");
                  input.current?.focus();
                }}
                className="min-h-(--control) rounded-full px-2.5 text-sm font-medium text-text-muted hover:text-text"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={voice.toggle}
              aria-label={voiceLabel}
              aria-pressed={listening}
              data-testid="voice-pill"
              data-status={status}
              disabled={status === "requesting" || state === "processing"}
              className={cn(
                "flex size-(--control) shrink-0 items-center justify-center rounded-full shadow-control transition-colors disabled:opacity-80",
                active ? "bg-voice" : "bg-voice/90 hover:bg-voice",
              )}
            >
              <Icon
                asset={voiceIcon.asset}
                size={voiceIcon.size}
                className={cn(voiceIcon.spin && "motion-safe:animate-spin")}
              />
            </button>
            <button
              type="submit"
              aria-label={active ? "Stop listening and send" : "Send to assistant"}
              disabled={busy || !(active || hasText)}
              aria-busy={state === "processing" || undefined}
              data-testid="composer-submit"
              className="flex size-(--control) shrink-0 items-center justify-center rounded-full bg-brand shadow-control transition-opacity hover:brightness-95 disabled:opacity-45"
            >
              <Icon
                asset={ICONS.sparkle}
                size={22}
                className={cn(state === "processing" && "motion-safe:animate-spin")}
              />
            </button>
          </div>
        </div>
      </form>
      {below}
      <ComposerSettings compact={!home} />
    </div>
  );
}

const PRIVACY =
  "When voice transcription is set up, your recording is sent to Groq to turn it into text, only after you agree. Otherwise voice uses your browser's speech service, which may process audio on its servers. What you say or type, with the names of items in your cart, may also be sent to Groq to understand your request. ProductShell doesn't store recordings, transcripts or requests; Groq handles them under its own terms. You confirm every item before it is added.";

/**
 * Secondary line under the composer, on home and in results: speech language and a "Voice &
 * privacy" info tip (popover from `sm`, bottom sheet on phones; it never pushes the layout). The
 * description is also always present for screen readers via aria-describedby.
 */
function ComposerSettings({ compact }: { compact: boolean }) {
  const language = useVoiceStore((s) => s.language);
  const setLanguage = useVoiceStore((s) => s.setLanguage);
  const status = useVoiceStore((s) => s.status);

  return (
    <div
      data-testid="composer-settings"
      className={cn(
        "flex w-full items-center justify-center gap-x-3 text-xs text-text-disclaimer sm:text-sm",
        // Results: one compact line from `sm`; hidden on phones to keep the bottom stack short
        // (language and privacy stay on the home screen, and the choice persists).
        compact && "-my-1.5 max-sm:hidden",
      )}
    >
      <p id="composer-help" className="sr-only">
        {PRIVACY}
      </p>
      <LanguageMenu value={language} disabled={isVoiceActive(status)} onChange={setLanguage} />
      <span aria-hidden className="size-1 rounded-full bg-current opacity-50" />
      <InfoTip
        label="Voice & privacy"
        title="Voice & privacy"
        historyKey="voice-privacy"
        align="end"
        testId="voice-privacy"
        trigger={
          <>
            <Icon asset={ICONS.info} size={16} />
            Voice &amp; privacy
          </>
        }
      >
        {PRIVACY}
        <AnalyticsConsent />
      </InfoTip>
      <FeedbackDivider />
      <FeedbackButton entry="header" disabled={isVoiceActive(status)} />
    </div>
  );
}

/** The dot before "Give feedback", only when feedback is configured. */
function FeedbackDivider() {
  const on = useSyncExternalStore(noopSubscribe, feedbackEnabled, () => false);
  return on ? <span aria-hidden className="size-1 rounded-full bg-current opacity-50" /> : null;
}

const noopSubscribe = () => () => {};
