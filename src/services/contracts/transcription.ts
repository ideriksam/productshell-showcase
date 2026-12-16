/**
 * Speech-to-text contract shared by POST /api/transcribe and the browser recorder adapter.
 * No secrets here: safe to import on both sides.
 */

/** Recording bounds, enforced in the browser (auto-stop) and again on the server. */
export const MAX_RECORDING_MS = 30_000;
/**
 * The longest recording the server accepts, read from the audio itself: the recorder's limit
 * plus 2 s for the encoder's final flush and timer jitter.
 */
export const MAX_AUDIO_SECONDS = MAX_RECORDING_MS / 1000 + 2;
/** Generous for 30 s of Opus/AAC (typically 100–500 KB), small enough to reject abuse. */
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
/** Below this a recording holds no usable speech (a container header and a few frames). */
export const MIN_AUDIO_BYTES = 1024;

/** Base MIME types accepted (codec parameters are ignored), with the extension Groq expects. */
export const AUDIO_TYPES: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "mp4",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
};

/** "en" / "ta" / "ml" force the language; "auto" lets Whisper detect it. */
export const TRANSCRIBE_LANGUAGES = ["en", "ta", "ml", "auto"] as const;
export type TranscribeLanguage = (typeof TRANSCRIBE_LANGUAGES)[number];

export const TRANSCRIBE_FAILURES = [
  "disabled",
  "missing-key",
  "bad-request",
  "unsupported-format",
  "empty-audio",
  "too-large",
  "no-speech",
  "timeout",
  "rate-limited",
  "upstream-error",
  "network-error",
] as const;
export type TranscribeFailure = (typeof TRANSCRIBE_FAILURES)[number];

/** Groq Whisper models this app may use (GROQ_STT_MODEL, or a dev-only comparison override). */
export const STT_MODELS = ["whisper-large-v3-turbo", "whisper-large-v3"] as const;
export type SttModel = (typeof STT_MODELS)[number];

/**
 * Whisper's own segment statistics, summarised. Quality SIGNALS, not calibrated confidence:
 *   avg_logprob     mean token log-probability; Whisper itself treats < -1.0 as a failed decode
 *   no_speech_prob  probability a segment is not speech (silence, noise)
 *   compression_ratio  text gzip ratio; > 2.4 means repetitive, often hallucinated output
 */
export type TranscriptionQuality = {
  /** False when the transcript should be shown for review instead of acted on. */
  reliable: boolean;
  reasons: string[];
  minAvgLogprob: number | null;
  maxNoSpeechProb: number | null;
  maxCompressionRatio: number | null;
  segments: number;
  /** Audio duration Whisper decoded, seconds. */
  duration: number | null;
};

/** Non-sensitive request facts for development diagnostics (no audio, no key, no transcript). */
export type TranscriptionMeta = {
  model: string;
  /** The `language` parameter sent to Groq, or "auto" when it was omitted. */
  languageSent: TranscribeLanguage;
  detectedLanguage: string | null;
  latencyMs: number;
  bytes: number;
  mimeType: string;
  /** Auto-detect chose a neighbouring Indic language; the clip was decoded again as Tamil. */
  redecodedAsTamil: boolean;
};

export type TranscribeResponse =
  | { ok: true; text: string; quality: TranscriptionQuality; meta: TranscriptionMeta }
  | { ok: false; reason: TranscribeFailure };

export type TranscribeAvailability = { available: boolean; model: string | null };

export function baseType(mime: string): string {
  return mime.split(";")[0]!.trim().toLowerCase();
}

/**
 * Container check on the first bytes, so a renamed or mislabelled upload is refused before it is
 * sent anywhere. Returns the detected container or null.
 */
export function sniffContainer(bytes: Uint8Array): "webm" | "ogg" | "mp4" | "wav" | "mp3" | null {
  const at = (i: number) => bytes[i] ?? -1;
  const ascii = (from: number, text: string) =>
    [...text].every((c, i) => at(from + i) === c.charCodeAt(0));
  if (at(0) === 0x1a && at(1) === 0x45 && at(2) === 0xdf && at(3) === 0xa3) return "webm";
  if (ascii(0, "OggS")) return "ogg";
  if (ascii(4, "ftyp")) return "mp4";
  if (ascii(0, "RIFF") && ascii(8, "WAVE")) return "wav";
  if (ascii(0, "ID3") || (at(0) === 0xff && (at(1) & 0xe0) === 0xe0)) return "mp3";
  return null;
}

/** Which containers each declared type may hold. */
export const CONTAINER_FOR_TYPE: Record<string, readonly string[]> = {
  webm: ["webm"],
  ogg: ["ogg"],
  mp4: ["mp4"],
  m4a: ["mp4"],
  wav: ["wav"],
};
