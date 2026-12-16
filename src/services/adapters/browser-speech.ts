/**
 * Browser speech recognition adapter (Web Speech API: SpeechRecognition / webkitSpeechRecognition).
 *
 * - Starts only from an explicit user gesture (the caller's click handler).
 * - Emits interim and final transcripts; exactly one final per session (duplicates are dropped).
 * - Maps browser errors to product states (denied, no-speech, no-microphone, network, unsupported).
 * - Times out if nothing is heard, and always releases the recogniser and its listeners.
 * - Nothing is stored. In Chrome and Edge, recognition runs on the browser vendor's servers, so the
 *   audio is processed by that provider; the UI discloses this before the first use.
 *
 * Tamil-English code-mixed speech: `en-IN` handles Indian English and many Tamil brand words, and
 * `ta-IN` handles Tamil; neither is verified on real devices for mixed sentences (see
 * docs/voice.md). Users can always correct the transcript in the text field before sending.
 */

import { devWarn } from "@/lib/dev-warn";
import type { TranscriptionQuality } from "@/services/contracts/transcription";

/** "auto": the server transcriber detects the language; browser speech then uses en-IN. */
export type SpeechLanguage = "auto" | "en-IN" | "ta-IN" | "ml-IN";

/** What the engine knows about a final transcript's reliability (null: no signal available). */
export type TranscriptInfo = { quality: TranscriptionQuality | null };

export type SpeechErrorCode =
  | "denied"
  | "no-speech"
  | "no-microphone"
  | "network"
  | "language"
  | "aborted"
  | "unknown"
  // Server transcription (groq-speech.ts):
  | "format"
  | "too-large"
  | "timeout"
  | "rate-limited"
  | "unavailable"
  | "transcription"
  // Page served over plain HTTP from a non-localhost address: browsers withhold the microphone.
  | "insecure";

export type SpeechEvents = {
  onStart?: () => void;
  /** Sound or speech detected (used to clear the low-volume hint). */
  onSpeech?: () => void;
  onInterim?: (text: string) => void;
  /** Recording finished and is being transcribed (server transcription only). */
  onProcessing?: () => void;
  onFinal?: (text: string, info?: TranscriptInfo) => void;
  onError?: (code: SpeechErrorCode) => void;
  /** Always called exactly once when the session is over (after final or error). */
  onEnd?: () => void;
};

export type SpeechSession = {
  /** Stop listening and deliver what was heard so far as the final transcript. */
  stop: () => void;
  /** Stop listening and discard everything. */
  cancel: () => void;
};

type RecognitionAlternative = { transcript: string };
type RecognitionResult = {
  isFinal: boolean;
  length: number;
  [index: number]: RecognitionAlternative;
};
type RecognitionEvent = {
  resultIndex: number;
  results: { length: number; [index: number]: RecognitionResult };
};
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onsoundstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export function isSupported(): boolean {
  return recognitionConstructor() !== undefined;
}

export function mapError(error: string): SpeechErrorCode {
  switch (error) {
    case "not-allowed":
    case "service-not-allowed":
      return "denied";
    case "no-speech":
      return "no-speech";
    case "audio-capture":
      return "no-microphone";
    case "network":
      return "network";
    case "language-not-supported":
      return "language";
    case "aborted":
      return "aborted";
    default:
      return "unknown";
  }
}

/** Collapses whitespace so "milk  " and "milk" count as the same final transcript. */
const clean = (text: string) => text.replace(/\s+/g, " ").trim();

export const SILENCE_TIMEOUT_MS = 8000;
export const MAX_SESSION_MS = 30000;

export function listen(language: SpeechLanguage, events: SpeechEvents): SpeechSession | null {
  const Ctor = recognitionConstructor();
  if (!Ctor) return null;
  const recognition = new Ctor();
  // The Web Speech API needs a concrete language; "auto" falls back to Indian English.
  recognition.lang = language === "auto" ? "en-IN" : language;
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let finalText = "";
  let interimText = "";
  let delivered = false;
  let ended = false;
  let discarded = false;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  const maxTimer = setTimeout(() => recognition.stop(), MAX_SESSION_MS);

  const armSilence = () => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => recognition.stop(), SILENCE_TIMEOUT_MS);
  };

  const deliver = () => {
    if (delivered || discarded) return;
    const text = clean(finalText || interimText);
    if (!text) return;
    delivered = true;
    events.onFinal?.(text);
  };

  const finish = () => {
    if (ended) return;
    ended = true;
    clearTimeout(maxTimer);
    if (silenceTimer) clearTimeout(silenceTimer);
    recognition.onstart = null;
    recognition.onaudiostart = null;
    recognition.onsoundstart = null;
    recognition.onspeechstart = null;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    events.onEnd?.();
  };

  recognition.onstart = () => {
    armSilence();
    events.onStart?.();
  };
  recognition.onsoundstart = () => events.onSpeech?.();
  recognition.onspeechstart = () => events.onSpeech?.();
  recognition.onresult = (event) => {
    if (discarded) return;
    armSilence();
    let interim = "";
    let final = "";
    for (let i = 0; i < event.results.length; i++) {
      const result = event.results[i]!;
      const text = result[0]?.transcript ?? "";
      if (result.isFinal) final += text;
      else interim += text;
    }
    finalText = clean(final);
    interimText = clean(`${final} ${interim}`);
    events.onSpeech?.();
    if (interimText) events.onInterim?.(interimText);
  };
  recognition.onerror = (event) => {
    const code = mapError(event.error);
    // The raw Web Speech error ("network" = the browser vendor's speech service is unreachable).
    devWarn("speech", `SpeechRecognition error event: ${event.error}`);
    // "no-speech" and "aborted" end the session quietly unless something was heard.
    if (code !== "aborted" && !(code === "no-speech" && (finalText || interimText))) {
      // A failed session never submits a partial transcript.
      discarded = true;
      events.onError?.(code);
    }
  };
  recognition.onend = () => {
    deliver();
    finish();
  };

  try {
    recognition.start();
  } catch {
    // start() throws if a session is already running in this tab.
    events.onError?.("unknown");
    finish();
    return null;
  }

  return {
    stop: () => {
      if (ended) return;
      recognition.stop();
    },
    cancel: () => {
      if (ended) return;
      discarded = true;
      recognition.abort();
      finish();
    },
  };
}
