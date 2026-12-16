import "server-only";

import { audioDurationSeconds } from "@/services/server/audio-duration";
import {
  AUDIO_TYPES,
  baseType,
  CONTAINER_FOR_TYPE,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_SECONDS,
  MIN_AUDIO_BYTES,
  sniffContainer,
  STT_MODELS,
  type SttModel,
  type TranscribeAvailability,
  type TranscribeLanguage,
  type TranscribeResponse,
  type TranscriptionQuality,
} from "@/services/contracts/transcription";

/**
 * Server only (imported by src/app/api/transcribe/route.ts). Sends one recording to Groq's
 * OpenAI-compatible transcription endpoint (Whisper) with the server-side GROQ_API_KEY.
 *
 * - The audio is held in memory for this one request and never written, logged or kept.
 * - One attempt, bounded by a timeout, no retries. Every failure resolves to `{ ok: false, reason }`.
 * - Nothing here logs the key, the audio or the transcript.
 * - Model: GROQ_STT_MODEL (one of STT_MODELS), default whisper-large-v3 (accuracy over speed).
 */

export const GROQ_TRANSCRIBE_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
export const DEFAULT_STT_MODEL: SttModel = "whisper-large-v3";
export const TRANSCRIBE_TIMEOUT_MS = 12_000;

/** Segments Whisper itself rates as probably not speech are dropped from the text. */
const DROP_NO_SPEECH = 0.6;
/** Review thresholds (heuristics from Whisper's own decode fallbacks; not calibrated). */
const REVIEW_LOGPROB = -0.8;
const REVIEW_COMPRESSION = 2.4;
const REVIEW_NO_SPEECH = 0.5;
/** Auto-detect results outside these suggest a misheard clip for this store. */
const EXPECTED_LANGUAGES = new Set(["english", "tamil", "malayalam", "en", "ta", "ml"]);
/**
 * Short Tamil clips are often auto-detected as a neighbouring Indic language and written in that
 * script (measured: Tamil speech → "Malayalam" in Telugu script, "Hindi" in Devanagari). When
 * auto-detect lands on one of these, the clip is decoded once more as Tamil and the better result
 * by Whisper's own signals is kept.
 */
const TAMIL_CONFUSABLE = new Set([
  "malayalam",
  "telugu",
  "kannada",
  "hindi",
  "marathi",
  "bengali",
  "gujarati",
  "punjabi",
  "sinhala",
  "urdu",
  "nepali",
]);

/**
 * Optional style prompts. Whisper continues the prompt's style and script, so each prompt is in
 * the language it is used with, and lists only units and pack words: no product or brand names,
 * so it cannot pull a product into a transcript. Auto-detect gets no prompt at all, because any
 * prompt biases language detection.
 */
const PROMPTS: Record<TranscribeLanguage, string | null> = {
  auto: null,
  en: "Grocery order with quantities: 2 packets, 1 kg, 500 g, 1 litre.",
  ta: "மளிகை பொருட்கள்: 2 பாக்கெட், 1 கிலோ, 500 கிராம், 1 லிட்டர்.",
  ml: "പലചരക്ക് സാധനങ്ങൾ: 2 പാക്കറ്റ്, 1 കിലോ, 500 ഗ്രാം, 1 ലിറ്റർ.",
};

/** Share of letters in Malayalam script (U+0D00–U+0D7F). */
export function malayalamShare(text: string): number {
  const letters = [...text].filter((c) => /\p{L}|\p{M}/u.test(c));
  if (letters.length === 0) return 0;
  return letters.filter((c) => /[\u0D00-\u0D7F]/.test(c)).length / letters.length;
}

/**
 * Auto-detect said Malayalam and wrote Malayalam script with confident segments: genuine
 * Malayalam speech, so it is not re-decoded as Tamil. (Tamil misdetected as Malayalam was
 * measured coming back in another script, e.g. Telugu.)
 */
export function genuineMalayalam(
  detected: string,
  text: string,
  quality: TranscriptionQuality,
): boolean {
  return detected === "malayalam" && malayalamShare(text) >= 0.6 && quality.reliable;
}

export type SttEnv = {
  GROQ_API_KEY?: string | undefined;
  GROQ_STT_MODEL?: string | undefined;
  /** Set to "false" to switch transcription off; on by default when a key exists. */
  GROQ_STT_ENABLED?: string | undefined;
};

export function resolveModel(requested: string | undefined | null): SttModel {
  const m = requested?.trim();
  return (STT_MODELS as readonly string[]).includes(m ?? "") ? (m as SttModel) : DEFAULT_STT_MODEL;
}

export function availability(env: SttEnv): TranscribeAvailability {
  const available = env.GROQ_STT_ENABLED !== "false" && Boolean(env.GROQ_API_KEY?.trim());
  return { available, model: available ? resolveModel(env.GROQ_STT_MODEL) : null };
}

type Segment = {
  text?: string;
  avg_logprob?: number;
  no_speech_prob?: number;
  compression_ratio?: number;
};
type Verbose = { text?: string; language?: string; duration?: number; segments?: Segment[] };

/** Summarises Whisper's segment statistics and decides whether to ask the user to review. */
export function assessQuality(
  body: Verbose,
  spoken: Segment[],
  language: TranscribeLanguage,
): TranscriptionQuality {
  const nums = (key: keyof Segment) =>
    (body.segments ?? []).map((s) => s[key]).filter((v): v is number => typeof v === "number");
  const logprobs = spoken.map((s) => s.avg_logprob).filter((v): v is number => v !== undefined);
  const minAvgLogprob = logprobs.length ? Math.min(...logprobs) : null;
  const noSpeech = nums("no_speech_prob");
  const maxNoSpeechProb = noSpeech.length ? Math.max(...noSpeech) : null;
  const ratios = nums("compression_ratio");
  const maxCompressionRatio = ratios.length ? Math.max(...ratios) : null;

  const reasons: string[] = [];
  if (minAvgLogprob !== null && minAvgLogprob < REVIEW_LOGPROB) reasons.push("low-logprob");
  if (maxCompressionRatio !== null && maxCompressionRatio > REVIEW_COMPRESSION) {
    reasons.push("repetitive");
  }
  if (maxNoSpeechProb !== null && maxNoSpeechProb > REVIEW_NO_SPEECH) reasons.push("mostly-noise");
  const detected = body.language?.toLowerCase() ?? null;
  if (language === "auto" && detected && !EXPECTED_LANGUAGES.has(detected)) {
    reasons.push("unexpected-language");
  }
  return {
    reliable: reasons.length === 0,
    reasons,
    minAvgLogprob,
    maxNoSpeechProb,
    maxCompressionRatio,
    segments: body.segments?.length ?? 0,
    duration: typeof body.duration === "number" ? body.duration : null,
  };
}

type AudioRefusal = { ok: false; reason: "unsupported-format" | "empty-audio" | "too-large" };

/**
 * Checks the upload itself, never the client's claims: declared type, the real container, size,
 * and the duration read from the container. A duration that cannot be determined is refused
 * (unsupported-format), as is one over MAX_AUDIO_SECONDS (too-large).
 */
export async function inspectAudio(
  audio: Blob,
): Promise<{ ok: true; seconds: number } | AudioRefusal> {
  if (audio.size < MIN_AUDIO_BYTES) return { ok: false, reason: "empty-audio" };
  if (audio.size > MAX_AUDIO_BYTES) return { ok: false, reason: "too-large" };
  const ext = AUDIO_TYPES[baseType(audio.type)];
  if (!ext) return { ok: false, reason: "unsupported-format" };
  const bytes = new Uint8Array(await audio.arrayBuffer());
  const container = sniffContainer(bytes.subarray(0, 16));
  if (!container || !CONTAINER_FOR_TYPE[ext]!.includes(container)) {
    return { ok: false, reason: "unsupported-format" };
  }
  const seconds = audioDurationSeconds(bytes, container);
  if (seconds === null) return { ok: false, reason: "unsupported-format" };
  if (seconds > MAX_AUDIO_SECONDS) return { ok: false, reason: "too-large" };
  return { ok: true, seconds };
}

/** inspectAudio, as null when acceptable. */
export async function validateAudio(audio: Blob): Promise<AudioRefusal | null> {
  const checked = await inspectAudio(audio);
  return checked.ok ? null : checked;
}

/**
 * What one transcription sent to the provider, for quota accounting: every request that left this
 * server counts, whether or not its answer was used, and whatever became of it.
 */
export type TranscribeUsage = {
  dispatched: number;
  /**
   * One entry per request sent, in order: the audio duration Groq reported for it, or null when
   * no usable answer came back (timeout, cancellation, error status, unreadable body). Kept for
   * every attempt, including a discarded Tamil re-decode and no-speech answers.
   */
  reportedSeconds: (number | null)[];
};

/** Groq bills each transcription request for at least 10 s of audio. */
export const MIN_BILLED_SECONDS = 10;
export const billedSeconds = (seconds: number) => Math.max(MIN_BILLED_SECONDS, Math.ceil(seconds));

/** At most two provider requests: the first decode and, for "auto", one Tamil re-decode. */
export const maxAttempts = (language: TranscribeLanguage) => (language === "auto" ? 2 : 1);

type Decoded =
  | { ok: true; text: string; body: Verbose; spoken: Segment[] }
  | {
      ok: false;
      reason:
        "timeout" | "network-error" | "rate-limited" | "too-large" | "upstream-error" | "no-speech";
    };

/** One Whisper request, bounded by `deadline` (ms epoch). */
async function decode(
  audio: Blob,
  language: TranscribeLanguage,
  model: SttModel,
  key: string,
  fetchImpl: typeof fetch,
  deadline: number,
  usage: TranscribeUsage,
  cancel?: AbortSignal,
): Promise<Decoded> {
  if (cancel?.aborted) return { ok: false, reason: "timeout" };
  const mimeType = baseType(audio.type);
  const form = new FormData();
  form.append("file", new File([audio], `recording.${AUDIO_TYPES[mimeType]!}`, { type: mimeType }));
  form.append("model", model);
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");
  const prompt = PROMPTS[language];
  if (prompt) form.append("prompt", prompt);
  // Auto-detect: the language parameter is omitted entirely.
  if (language !== "auto") form.append("language", language);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(0, deadline - Date.now()));
  const onCancel = () => controller.abort();
  cancel?.addEventListener("abort", onCancel, { once: true });
  let response: Response;
  // Counted before the request goes out: from here it may be billed, whatever happens next.
  usage.dispatched += 1;
  const attempt = usage.reportedSeconds.push(null) - 1;
  try {
    // No Content-Type header: fetch sets the multipart boundary itself.
    response = await fetchImpl(GROQ_TRANSCRIBE_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    });
  } catch {
    clearTimeout(timer);
    cancel?.removeEventListener("abort", onCancel);
    return { ok: false, reason: controller.signal.aborted ? "timeout" : "network-error" };
  }
  try {
    if (response.status === 429) return { ok: false, reason: "rate-limited" };
    if (response.status === 413) return { ok: false, reason: "too-large" };
    if (!response.ok) return { ok: false, reason: "upstream-error" };
    const body = (await response.json()) as Verbose;
    if (typeof body.duration === "number" && Number.isFinite(body.duration) && body.duration >= 0) {
      usage.reportedSeconds[attempt] = body.duration;
    }
    const all = body.segments ?? [];
    const spoken = all.filter((s) => (s.no_speech_prob ?? 0) < DROP_NO_SPEECH);
    const raw = all.length ? spoken.map((s) => s.text ?? "").join(" ") : (body.text ?? "");
    const text = raw.replace(/\s+/g, " ").trim().slice(0, 500);
    if (!text) return { ok: false, reason: "no-speech" };
    return { ok: true, text, body, spoken };
  } catch {
    return { ok: false, reason: controller.signal.aborted ? "timeout" : "upstream-error" };
  } finally {
    clearTimeout(timer);
    cancel?.removeEventListener("abort", onCancel);
  }
}

export async function transcribe(
  audio: Blob,
  language: TranscribeLanguage,
  env: SttEnv,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = TRANSCRIBE_TIMEOUT_MS,
  modelOverride?: SttModel,
  /** Filled in as requests are sent; read it whatever the result. */
  usage: TranscribeUsage = { dispatched: 0, reportedSeconds: [] },
  /** The incoming request's signal: a client that disconnects cancels the provider call. */
  cancel?: AbortSignal,
): Promise<TranscribeResponse> {
  if (env.GROQ_STT_ENABLED === "false") return { ok: false, reason: "disabled" };
  const key = env.GROQ_API_KEY?.trim();
  if (!key) return { ok: false, reason: "missing-key" };
  const invalid = await validateAudio(audio);
  if (invalid) return invalid;

  const model = modelOverride ?? resolveModel(env.GROQ_STT_MODEL);
  const started = Date.now();
  // One budget for the whole request, including a Tamil re-decode.
  const deadline = started + timeoutMs;
  let languageSent: TranscribeLanguage = language;
  let result = await decode(audio, language, model, key, fetchImpl, deadline, usage, cancel);
  if (!result.ok) return { ok: false, reason: result.reason };
  let quality = assessQuality(result.body, result.spoken, language);
  let redecoded = false;

  const detected = result.body.language?.toLowerCase() ?? "";
  if (
    language === "auto" &&
    TAMIL_CONFUSABLE.has(detected) &&
    !genuineMalayalam(detected, result.text, quality) &&
    deadline - Date.now() > 1500
  ) {
    const tamil = await decode(audio, "ta", model, key, fetchImpl, deadline, usage, cancel);
    if (tamil.ok) {
      const tamilQuality = assessQuality(tamil.body, tamil.spoken, "ta");
      const score = (q: TranscriptionQuality) =>
        (q.reliable ? 1 : 0) + (q.minAvgLogprob ?? -5) / 10;
      if (score(tamilQuality) >= score(quality)) {
        result = tamil;
        quality = tamilQuality;
        languageSent = "ta";
        redecoded = true;
      }
    }
  }

  return {
    ok: true,
    text: result.text,
    quality,
    meta: {
      model,
      languageSent,
      detectedLanguage: result.body.language ?? null,
      latencyMs: Date.now() - started,
      bytes: audio.size,
      mimeType: baseType(audio.type),
      redecodedAsTamil: redecoded,
    },
  };
}
