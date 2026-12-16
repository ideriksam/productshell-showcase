import { devWarn } from "@/lib/dev-warn";
import { analytics } from "@/services/analytics";
import type {
  SpeechErrorCode,
  SpeechEvents,
  SpeechLanguage,
  SpeechSession,
} from "@/services/adapters/browser-speech";
import {
  MAX_AUDIO_BYTES,
  MAX_RECORDING_MS,
  MIN_AUDIO_BYTES,
  type TranscribeAvailability,
  type TranscribeFailure,
  type TranscribeLanguage,
  type TranscribeResponse,
} from "@/services/contracts/transcription";

/**
 * Server speech-to-text: MediaRecorder in the browser → POST /api/transcribe → Groq Whisper.
 * Same `listen()` contract as the Web Speech adapter (browser-speech.ts), so the voice session
 * and UI states are shared.
 *
 *   mic permission → record → the shopper taps Stop (primary), or the 30 s limit → release the
 *   microphone → upload once → transcript + Whisper quality signals
 *
 * - Manual stop is the primary interaction. Ending on silence is OFF by default (`autoStop`): it
 *   cut real requests at the first pause between items. Natural pauses never end a recording.
 * - No-speech protection: if the level meter never detects sound, the session ends as "no
 *   speech" and nothing is uploaded.
 * - Audio lives in memory for one upload only; nothing is stored. Development diagnostics log
 *   request facts and levels, never audio or transcripts.
 * - Cancel aborts recording or an upload in flight; a cancelled result is never delivered.
 */

/** Signal level (RMS, 0–1) counted as sound. Quiet rooms measure ~0.001–0.006 with AGC. */
export const SPEECH_LEVEL = 0.012;
/** Only when `autoStop` is on: this much quiet after speech ends the recording. */
export const SILENCE_AFTER_SPEECH_MS = 2500;
/** No sound at all for this long ends the session as "no speech" (nothing uploaded). */
export const NO_SPEECH_TIMEOUT_MS = 10_000;
/** Browser-side bound on the upload + transcription round trip. */
export const UPLOAD_TIMEOUT_MS = 20_000;
const METER_INTERVAL_MS = 100;

/** Preferred recording formats, all accepted by Whisper. */
const MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

type RecorderCtor = {
  new (stream: MediaStream, options?: MediaRecorderOptions): MediaRecorder;
  isTypeSupported(type: string): boolean;
};

export type RecorderDeps = {
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  MediaRecorder: RecorderCtor;
  AudioContext?: (new () => AudioContext) | undefined;
  fetch: typeof fetch;
  now: () => number;
};

export type ListenOptions = {
  /** End the recording after quiet following speech. Off by default (see above). */
  autoStop?: boolean;
};

function defaultDeps(): RecorderDeps | null {
  if (typeof window === "undefined") return null;
  const media = navigator.mediaDevices;
  const Recorder = (window as unknown as { MediaRecorder?: RecorderCtor }).MediaRecorder;
  if (!media?.getUserMedia || !Recorder) return null;
  const w = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return {
    getUserMedia: (c) => media.getUserMedia(c),
    MediaRecorder: Recorder,
    AudioContext: w.AudioContext ?? w.webkitAudioContext,
    fetch: (...args) => fetch(...args),
    now: () => Date.now(),
  };
}

export function isSupported(): boolean {
  return defaultDeps() !== null;
}

export function pickMimeType(Recorder: RecorderCtor): string | null {
  return MIME_TYPES.find((t) => Recorder.isTypeSupported(t)) ?? null;
}

/** Auto-detect omits the language; English (India) → en; Tamil → ta; Malayalam → ml. */
export function transcribeLanguage(language: SpeechLanguage): TranscribeLanguage {
  if (language === "ta-IN") return "ta";
  if (language === "ml-IN") return "ml";
  if (language === "en-IN") return "en";
  return "auto";
}

let availabilityCheck: Promise<boolean> | null = null;

/** Whether the server has transcription configured. Cached; a failed check is retried next time. */
export function checkAvailability(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  availabilityCheck ??= fetchImpl("/api/transcribe", { method: "GET" })
    .then(async (r) => (r.ok ? ((await r.json()) as TranscribeAvailability).available : false))
    .catch(() => false)
    .then((available) => {
      if (!available) availabilityCheck = null;
      return available;
    });
  return availabilityCheck;
}

/** For tests. */
export function resetAvailability() {
  availabilityCheck = null;
}

export function mapFailure(reason: TranscribeFailure): SpeechErrorCode {
  switch (reason) {
    case "no-speech":
    case "empty-audio":
      return "no-speech";
    case "unsupported-format":
      return "format";
    case "too-large":
      return "too-large";
    case "timeout":
      return "timeout";
    case "rate-limited":
      return "rate-limited";
    case "disabled":
    case "missing-key":
      return "unavailable";
    case "network-error":
      return "network";
    default:
      return "transcription";
  }
}

function micError(error: unknown): SpeechErrorCode {
  const name = (error as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "no-microphone";
  if (name === "NotReadableError") return "no-microphone";
  return "unknown";
}

type StopReason = "manual" | "max-duration" | "silence" | "no-speech";

export function listen(
  language: SpeechLanguage,
  events: SpeechEvents,
  deps: RecorderDeps | null = defaultDeps(),
  options: ListenOptions = {},
): SpeechSession | null {
  if (!deps) return null;
  const mimeType = pickMimeType(deps.MediaRecorder);
  if (!mimeType) {
    queueMicrotask(() => {
      events.onError?.("format");
      events.onEnd?.();
    });
    return { stop: () => {}, cancel: () => {} };
  }

  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let audioContext: AudioContext | null = null;
  let meter: ReturnType<typeof setInterval> | undefined;
  let maxTimer: ReturnType<typeof setTimeout> | undefined;
  let upload: AbortController | null = null;
  let uploadTimer: ReturnType<typeof setTimeout> | undefined;
  const chunks: Blob[] = [];
  let heard = false;
  let metered = false;
  let discarded = false;
  let stopRequested = false;
  let ended = false;
  let stopReason: StopReason = "manual";
  // Diagnostics (development only; numbers, no content).
  let recordStart = 0;
  let recordEnd = 0;
  let firstSoundMs: number | null = null;
  let peakRms = 0;
  let rmsSum = 0;
  let rmsCount = 0;
  let device: { label: string; sampleRate?: number; channelCount?: number } | null = null;

  const diagnostics = (extra: Record<string, unknown>) =>
    devWarn(
      "voice",
      "recording diagnostics",
      JSON.stringify({
        engine: "groq",
        language,
        languageSent: transcribeLanguage(language),
        mimeType: recorder?.mimeType || mimeType,
        durationMs: recordEnd && recordStart ? recordEnd - recordStart : null,
        firstSoundMs,
        peakRms: Number(peakRms.toFixed(4)),
        meanRms: rmsCount ? Number((rmsSum / rmsCount).toFixed(4)) : null,
        metered,
        stopReason,
        device,
        ...extra,
      }),
    );

  /** Stops the microphone, meter and timers. Safe to call repeatedly. */
  const release = () => {
    if (meter) clearInterval(meter);
    if (maxTimer) clearTimeout(maxTimer);
    meter = undefined;
    maxTimer = undefined;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    void audioContext?.close().catch(() => {});
    audioContext = null;
  };

  const finish = () => {
    if (ended) return;
    ended = true;
    release();
    if (uploadTimer) clearTimeout(uploadTimer);
    chunks.length = 0;
    events.onEnd?.();
  };

  const fail = (code: SpeechErrorCode) => {
    if (ended || discarded) return;
    discarded = true;
    events.onError?.(code);
    finish();
  };

  const stopRecording = (reason: StopReason) => {
    if (stopRequested) return;
    stopRequested = true;
    stopReason = reason;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  const send = async (audio: Blob) => {
    events.onProcessing?.();
    upload = new AbortController();
    uploadTimer = setTimeout(() => upload?.abort(), UPLOAD_TIMEOUT_MS);
    const form = new FormData();
    form.append("audio", audio, `recording.${audio.type.includes("mp4") ? "mp4" : "webm"}`);
    form.append("language", transcribeLanguage(language));
    const sentAt = deps.now();
    let result: TranscribeResponse;
    try {
      const response = await deps.fetch("/api/transcribe", {
        method: "POST",
        body: form,
        signal: upload.signal,
      });
      result = (await response.json()) as TranscribeResponse;
    } catch {
      if (discarded) return finish();
      diagnostics({ bytes: audio.size, roundTripMs: deps.now() - sentAt, failure: "fetch" });
      analytics.capture("transcription_failed", {
        provider: "groq",
        failure_reason: upload.signal.aborted ? "timeout" : "network-error",
        rate_limited: false,
        transcription_latency_ms: Math.round(deps.now() - sentAt),
      });
      return fail(upload.signal.aborted ? "timeout" : "network");
    }
    // A cancelled session never delivers a late result.
    if (discarded) return finish();
    diagnostics({
      bytes: audio.size,
      roundTripMs: deps.now() - sentAt,
      ...(result.ok ? { meta: result.meta, quality: result.quality } : { failure: result.reason }),
    });
    const recordingMs = recordEnd && recordStart ? Math.round(recordEnd - recordStart) : null;
    const roundTrip = Math.round(deps.now() - sentAt);
    if (!result.ok) {
      analytics.capture("transcription_failed", {
        provider: "groq",
        failure_reason: result.reason,
        rate_limited: result.reason === "rate-limited",
        transcription_latency_ms: roundTrip,
      });
      return fail(mapFailure(result.reason));
    }
    analytics.capture("transcription_succeeded", {
      provider: "groq",
      model: result.meta.model,
      selected_language: transcribeLanguage(language),
      detected_language: result.meta.detectedLanguage,
      recording_duration_ms: recordingMs,
      transcription_latency_ms: roundTrip,
      review_required: !result.quality.reliable,
    });
    analytics.captureAiGeneration({
      $ai_trace_id: analytics.traceId(),
      $ai_span_name: "transcription",
      $ai_provider: "groq",
      $ai_model: result.meta.model,
      $ai_latency: result.meta.latencyMs / 1000,
      $ai_http_status: 200,
      $ai_is_error: false,
      input_method: "voice",
      selected_language: transcribeLanguage(language),
      detected_language: result.meta.detectedLanguage,
    });
    const text = result.text.replace(/\s+/g, " ").trim();
    if (!text) return fail("no-speech");
    events.onFinal?.(text, { quality: result.quality });
    finish();
  };

  const onRecorderStop = () => {
    recordEnd = deps.now();
    if (!discarded && recordStart)
      analytics.capture("voice_recording_completed", {
        recording_duration_ms: Math.round(recordEnd - recordStart),
        stop_reason: String(stopReason ?? "unknown"),
      });
    // The microphone is released as soon as recording ends, before any upload.
    release();
    if (discarded) return finish();
    const audio = new Blob(chunks, { type: recorder?.mimeType || mimeType });
    chunks.length = 0;
    if (!heard || audio.size < MIN_AUDIO_BYTES) {
      diagnostics({ bytes: audio.size, failure: "no-speech" });
      return fail("no-speech");
    }
    if (audio.size > MAX_AUDIO_BYTES) return fail("too-large");
    void send(audio);
  };

  const startMeter = async (source: MediaStream) => {
    if (!deps.AudioContext) {
      // No level meter: no-speech protection is unavailable, so rely on Stop and the time limit.
      heard = true;
      return;
    }
    try {
      audioContext = new deps.AudioContext();
      // Created after an await (permission prompt): resume so the meter does not read silence.
      if (audioContext.state === "suspended") await audioContext.resume?.();
      if (audioContext.state === "suspended") {
        heard = true;
        return;
      }
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      audioContext.createMediaStreamSource(source).connect(analyser);
      metered = true;
      const samples = new Float32Array(analyser.fftSize);
      const startedAt = deps.now();
      let lastLoud = startedAt;
      meter = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const s of samples) sum += s * s;
        const rms = Math.sqrt(sum / samples.length);
        const now = deps.now();
        peakRms = Math.max(peakRms, rms);
        rmsSum += rms;
        rmsCount += 1;
        if (rms >= SPEECH_LEVEL) {
          if (!heard) {
            firstSoundMs = now - startedAt;
            events.onSpeech?.();
          }
          heard = true;
          lastLoud = now;
        } else if (options.autoStop && heard && now - lastLoud >= SILENCE_AFTER_SPEECH_MS) {
          stopRecording("silence");
        } else if (!heard && now - startedAt >= NO_SPEECH_TIMEOUT_MS) {
          stopRecording("no-speech");
        }
      }, METER_INTERVAL_MS);
    } catch {
      heard = true;
    }
  };

  void (async () => {
    try {
      stream = await deps.getUserMedia({
        // Raw-ish audio suits Whisper better than call-style processing: noise suppression can
        // clip word onsets. Auto gain keeps quiet speakers audible.
        audio: {
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: true,
        },
      });
    } catch (error) {
      return fail(micError(error));
    }
    if (discarded || stopRequested) {
      release();
      return finish();
    }
    const track = stream.getAudioTracks?.()[0];
    const settings = track?.getSettings?.();
    device = track
      ? {
          label: track.label,
          ...(settings?.sampleRate ? { sampleRate: settings.sampleRate } : {}),
          ...(settings?.channelCount ? { channelCount: settings.channelCount } : {}),
        }
      : null;
    try {
      recorder = new deps.MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
    } catch {
      return fail("format");
    }
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0 && !discarded) chunks.push(event.data);
    };
    recorder.onstop = onRecorderStop;
    recorder.onerror = () => fail("unknown");
    // One continuous recording; chunks are only assembled at stop. 1 s slices bound memory.
    recorder.start(1000);
    recordStart = deps.now();
    maxTimer = setTimeout(() => stopRecording("max-duration"), MAX_RECORDING_MS);
    await startMeter(stream);
    events.onStart?.();
  })();

  return {
    stop: () => {
      if (ended) return;
      stopRecording("manual");
    },
    cancel: () => {
      if (ended) return;
      discarded = true;
      upload?.abort();
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }
      finish();
    },
  };
}
