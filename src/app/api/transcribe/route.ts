import {
  availability,
  billedSeconds,
  inspectAudio,
  maxAttempts,
  transcribe,
  type SttEnv,
  type TranscribeUsage,
} from "@/services/adapters/groq-transcribe";
import {
  MAX_AUDIO_BYTES,
  STT_MODELS,
  type SttModel,
  TRANSCRIBE_LANGUAGES,
  type TranscribeLanguage,
  type TranscribeResponse,
} from "@/services/contracts/transcription";
import {
  clientKey,
  guardEnv,
  providerStore,
  readLimited,
  reserve,
  retryAfterHeader,
  sameOrigin,
  settle,
  withSlot,
  type Admission,
} from "@/services/server/api-guard";

/**
 * Speech-to-text through Groq (Whisper). The API key stays on the server.
 *
 *   GET  → { available, model }: whether transcription is configured (never the key).
 *   POST → multipart form { audio: Blob, language: "en" | "ta" | "ml" | "auto", model?: dev only }
 *        → { ok: true, text, quality, meta } | { ok: false, reason }.
 *
 * `model` (development only, from STT_MODELS) lets scripts/compare-stt.mjs run the same recording
 * through both Whisper models; production always uses GROQ_STT_MODEL.
 *
 * Audio is processed in memory for this request only: not stored, not logged. Same-origin only,
 * body capped while it is read, container and duration read from the audio itself (never the
 * client's claims), then one atomic reservation of requests and billed audio seconds sized for
 * every provider request this recording can cause, settled afterwards from the requests actually
 * sent (see api-guard). Without enforceable quotas in production, transcription reports itself
 * unavailable and the browser's own speech recognition is used.
 */

const env = (): SttEnv => ({
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  GROQ_STT_MODEL: process.env.GROQ_STT_MODEL,
  GROQ_STT_ENABLED: process.env.GROQ_STT_ENABLED,
});

const reply = (body: TranscribeResponse, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

const PROVIDER_FAILURES = new Set(["timeout", "upstream-error", "network-error", "rate-limited"]);

export async function GET(): Promise<Response> {
  const configured = availability(env());
  const usable = configured.available && providerStore(guardEnv()) !== null;
  return Response.json(usable ? configured : { available: false, model: null }, {
    headers: { "Cache-Control": "no-store" },
  });
}

/** Multipart overhead allowed on top of the audio itself. */
const FORM_OVERHEAD_BYTES = 64 * 1024;

export async function POST(request: Request): Promise<Response> {
  const guard = guardEnv();
  if (!sameOrigin(request, guard)) return reply({ ok: false, reason: "bad-request" }, 403);
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.startsWith("multipart/form-data")) {
    return reply({ ok: false, reason: "bad-request" }, 400);
  }
  const raw = await readLimited(request, MAX_AUDIO_BYTES + FORM_OVERHEAD_BYTES);
  if (!raw) return reply({ ok: false, reason: "too-large" }, 413);
  let form: FormData;
  try {
    form = await new Response(raw, { headers: { "content-type": contentType } }).formData();
  } catch {
    return reply({ ok: false, reason: "bad-request" }, 400);
  }
  const audio = form.get("audio");
  const lang = String(form.get("language") ?? "auto");
  if (!(audio instanceof Blob) || !TRANSCRIBE_LANGUAGES.includes(lang as TranscribeLanguage)) {
    return reply({ ok: false, reason: "bad-request" }, 400);
  }
  const stt = env();
  if (stt.GROQ_STT_ENABLED === "false") return reply({ ok: false, reason: "disabled" });
  if (!stt.GROQ_API_KEY?.trim()) return reply({ ok: false, reason: "missing-key" });
  // Duration from the container itself: over the limit, or undeterminable, is refused here.
  const checked = await inspectAudio(audio);
  if (!checked.ok) return reply(checked, statusFor(checked.reason));
  const language = lang as TranscribeLanguage;

  const store = providerStore(guard);
  if (!store) return reply({ ok: false, reason: "disabled" });

  const requested = String(form.get("model") ?? "");
  const override =
    process.env.NODE_ENV !== "production" && (STT_MODELS as readonly string[]).includes(requested)
      ? (requested as SttModel)
      : undefined;

  const outcome = await withSlot("transcribe", async () => {
    // Every provider request this recording can cause (a Tamil re-decode is a second one), each
    // billed for at least 10 s.
    const attempts = maxAttempts(language);
    const perAttempt = billedSeconds(checked.seconds);
    let admission: Admission;
    try {
      const client = await clientKey(request, guard);
      admission = await reserve(
        store,
        guard,
        "transcribe",
        client,
        attempts,
        attempts * perAttempt,
      );
    } catch {
      return reply({ ok: false, reason: "disabled" }, 503); // quota store unreachable: fail closed
    }
    if (!admission.ok) {
      return admission.reason === "circuit-open"
        ? reply(
            { ok: false, reason: "upstream-error" },
            503,
            retryAfterHeader(admission.retryAfter),
          )
        : reply({ ok: false, reason: "rate-limited" }, 429, retryAfterHeader(admission.retryAfter));
    }
    const usage: TranscribeUsage = { dispatched: 0, reportedSeconds: [] };
    let result: TranscribeResponse;
    try {
      result = await transcribe(
        audio,
        language,
        stt,
        undefined,
        undefined,
        override,
        usage,
        request.signal,
      );
    } catch {
      result = { ok: false, reason: "upstream-error" };
    }
    // Each request sent is billed, used or not and whatever became of it, from its own reported
    // duration: never less than our reading of the audio (a container reading is not a decoder's
    // guarantee). With no report for an attempt (timeout, error, unreadable answer), its full
    // reserved share stands.
    const used = usage.reportedSeconds.reduce<number>(
      (sum, reported) => sum + billedSeconds(Math.max(checked.seconds, reported ?? 0)),
      0,
    );
    await settle(admission.ticket, {
      dispatched: usage.dispatched,
      used,
      providerFailed: !result.ok && PROVIDER_FAILURES.has(result.reason),
    });
    return result;
  });
  if (!outcome) return reply({ ok: false, reason: "rate-limited" }, 429, retryAfterHeader(1));
  if (outcome instanceof Response) return outcome;
  const result = outcome;

  if (process.env.NODE_ENV !== "production") {
    // Development diagnostics: request facts and quality signals only. Never the transcript,
    // the audio or the key.
    console.info(
      "[productshell:transcribe]",
      JSON.stringify(result.ok ? { meta: result.meta, quality: result.quality } : result),
    );
  }
  return reply(result, result.ok ? 200 : statusFor(result.reason));
}

function statusFor(reason: string): number {
  return reason === "unsupported-format"
    ? 415
    : reason === "too-large"
      ? 413
      : reason === "empty-audio"
        ? 422
        : 200;
}
