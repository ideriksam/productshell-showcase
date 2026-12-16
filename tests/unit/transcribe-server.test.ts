// @vitest-environment node
import { GET, POST } from "@/app/api/transcribe/route";
import {
  assessQuality,
  availability,
  GROQ_TRANSCRIBE_URL,
  transcribe,
  validateAudio,
  type TranscribeUsage,
} from "@/services/adapters/groq-transcribe";

import { fixture, webmOpus } from "./helpers/audio";

const ENV = { GROQ_API_KEY: "test-key-not-real" };

/** 2.4 s of MediaRecorder-shaped WebM; or, with `magic`, a blob that only starts like a container. */
const audio = (size?: number, type = "audio/webm;codecs=opus", magic?: number[]) => {
  if (size === undefined && !magic) return new Blob([webmOpus(2.4)], { type });
  const bytes = new Uint8Array(size ?? 4096);
  bytes.set((magic ?? [0x1a, 0x45, 0xdf, 0xa3]).slice(0, bytes.length));
  return new Blob([bytes], { type });
};

const groq = (body: unknown, status = 200) =>
  vi.fn(async () => Response.json(body, { status })) as unknown as typeof fetch;

const hanging = vi.fn(
  (_url: unknown, init?: RequestInit) =>
    new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener("abort", () =>
        reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
      ),
    ),
) as unknown as typeof fetch;

describe("Groq transcription (server adapter)", () => {
  it("transcribes valid audio with whisper-large-v3 (default) via multipart, once", async () => {
    const fetchImpl = groq({
      text: " rendu packet thayir ",
      language: "english",
      duration: 2.4,
      segments: [
        {
          text: " rendu packet thayir ",
          avg_logprob: -0.21,
          no_speech_prob: 0.01,
          compression_ratio: 0.9,
        },
      ],
    });
    const result = await transcribe(audio(), "en", ENV, fetchImpl);
    expect(result).toMatchObject({
      ok: true,
      text: "rendu packet thayir",
      quality: { reliable: true, reasons: [], minAvgLogprob: -0.21, duration: 2.4 },
      meta: { model: "whisper-large-v3", languageSent: "en", detectedLanguage: "english" },
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0]!;
    expect(url).toBe(GROQ_TRANSCRIBE_URL);
    expect((init!.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-key-not-real",
    );
    const form = init!.body as FormData;
    expect(form.get("model")).toBe("whisper-large-v3");
    expect(form.get("language")).toBe("en");
    expect(form.get("response_format")).toBe("verbose_json");
    expect((form.get("file") as File).name).toBe("recording.webm");
    // The English prompt carries units only: no product or brand names.
    expect(String(form.get("prompt"))).not.toMatch(/aavin|milk|dal|rice/i);
  });

  it("model is configurable (GROQ_STT_MODEL) and limited to known Whisper models", async () => {
    expect(availability({ ...ENV, GROQ_STT_MODEL: "whisper-large-v3-turbo" }).model).toBe(
      "whisper-large-v3-turbo",
    );
    expect(availability({ ...ENV, GROQ_STT_MODEL: "some-paid-model" }).model).toBe(
      "whisper-large-v3",
    );
    const ok = groq({ text: "x", segments: [{ text: "milk", no_speech_prob: 0.1 }] });
    await transcribe(audio(), "en", { ...ENV, GROQ_STT_MODEL: "whisper-large-v3-turbo" }, ok);
    expect((vi.mocked(ok).mock.calls[0]![1]!.body as FormData).get("model")).toBe(
      "whisper-large-v3-turbo",
    );
  });

  it("auto-detect omits both the language and the prompt; Tamil forces ta", async () => {
    const ok = { text: "x", segments: [{ text: "இரண்டு பால்", no_speech_prob: 0.1 }] };
    const auto = groq(ok);
    await transcribe(audio(), "auto", ENV, auto);
    const autoForm = vi.mocked(auto).mock.calls[0]![1]!.body as FormData;
    expect(autoForm.has("language")).toBe(false);
    expect(autoForm.has("prompt")).toBe(false);
    const ta = groq(ok);
    expect(await transcribe(audio(), "ta", ENV, ta)).toMatchObject({ text: "இரண்டு பால்" });
    expect((vi.mocked(ta).mock.calls[0]![1]!.body as FormData).get("language")).toBe("ta");
  });

  it("auto-detect landing on a neighbouring Indic language is decoded once more as Tamil", async () => {
    const calls: FormData[] = [];
    const fetchImpl = vi.fn(async (_u: unknown, init?: RequestInit) => {
      const form = init!.body as FormData;
      calls.push(form);
      return form.get("language") === "ta"
        ? Response.json({
            language: "tamil",
            segments: [{ text: "2 பாக்கெட் பால்", avg_logprob: -0.3, no_speech_prob: 0.01 }],
          })
        : Response.json({
            language: "malayalam",
            segments: [{ text: "ఇరండు పోకెట్", avg_logprob: -0.35, no_speech_prob: 0.01 }],
          });
    }) as unknown as typeof fetch;
    const usage: TranscribeUsage = { dispatched: 0, reportedSeconds: [] };
    const result = await transcribe(audio(), "auto", ENV, fetchImpl, undefined, undefined, usage);
    expect(calls.map((f) => f.get("language"))).toEqual([null, "ta"]);
    expect(usage.dispatched).toBe(2);
    expect(result).toMatchObject({
      ok: true,
      text: "2 பாக்கெட் பால்",
      quality: { reliable: true },
      meta: { languageSent: "ta", redecodedAsTamil: true },
    });
  });

  it("auto-detect of English or Tamil is used as is (one request)", async () => {
    const fetchImpl = groq({
      language: "english",
      segments: [{ text: "two packets of milk", avg_logprob: -0.2, no_speech_prob: 0.01 }],
    });
    expect(await transcribe(audio(), "auto", ENV, fetchImpl)).toMatchObject({
      meta: { languageSent: "auto", redecodedAsTamil: false },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("quality signals flag likely misrecognition for review", () => {
    const seg = (s: object) => ({ text: "x", no_speech_prob: 0.05, ...s });
    const low = [seg({ avg_logprob: -1.2 })];
    expect(assessQuality({ segments: low }, low, "en")).toMatchObject({
      reliable: false,
      reasons: ["low-logprob"],
    });
    const rep = [seg({ avg_logprob: -0.2, compression_ratio: 3.1 })];
    expect(assessQuality({ segments: rep }, rep, "en").reasons).toEqual(["repetitive"]);
    const fine = [seg({ avg_logprob: -0.3, compression_ratio: 1.1 })];
    expect(assessQuality({ segments: fine, language: "welsh" }, fine, "auto")).toMatchObject({
      reliable: false,
      reasons: ["unexpected-language"],
    });
    expect(assessQuality({ segments: fine, language: "tamil" }, fine, "auto").reliable).toBe(true);
  });

  it("does not call Groq without credentials or when switched off", async () => {
    const fetchImpl = groq({});
    expect(await transcribe(audio(), "en", {}, fetchImpl)).toEqual({
      ok: false,
      reason: "missing-key",
    });
    expect(await transcribe(audio(), "en", { GROQ_API_KEY: "  " }, fetchImpl)).toEqual({
      ok: false,
      reason: "missing-key",
    });
    expect(
      await transcribe(audio(), "en", { ...ENV, GROQ_STT_ENABLED: "false" }, fetchImpl),
    ).toEqual({ ok: false, reason: "disabled" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses unsupported, mislabelled, empty and oversized audio before any upload", async () => {
    expect(await validateAudio(audio(4096, "text/plain"))).toEqual({
      ok: false,
      reason: "unsupported-format",
    });
    // Says WebM, is actually a WAV header.
    expect(await validateAudio(audio(4096, "audio/webm", [0x52, 0x49, 0x46, 0x46]))).toEqual({
      ok: false,
      reason: "unsupported-format",
    });
    expect(await validateAudio(audio(0))).toEqual({ ok: false, reason: "empty-audio" });
    expect(await validateAudio(audio(5 * 1024 * 1024))).toEqual({
      ok: false,
      reason: "too-large",
    });
    const ogg = new Blob([fixture("tone-7s.ogg")], { type: "audio/ogg;codecs=opus" });
    expect(await validateAudio(ogg)).toBeNull();
    // Only a container signature, nothing playable: the duration cannot be read.
    expect(await validateAudio(audio(4096, "audio/ogg", [0x4f, 0x67, 0x67, 0x53]))).toEqual({
      ok: false,
      reason: "unsupported-format",
    });
  });

  it("times out once without retrying, and still counts the request it sent", async () => {
    vi.mocked(hanging).mockClear();
    const usage: TranscribeUsage = { dispatched: 0, reportedSeconds: [] };
    expect(await transcribe(audio(), "en", ENV, hanging, 30, undefined, usage)).toEqual({
      ok: false,
      reason: "timeout",
    });
    expect(hanging).toHaveBeenCalledTimes(1);
    expect(usage.dispatched).toBe(1);
  });

  it("a discarded Tamil re-decode is still counted as a provider request", async () => {
    const fetchImpl = vi.fn(async (_u: unknown, init?: RequestInit) =>
      (init!.body as FormData).get("language") === "ta"
        ? Response.json({
            language: "tamil",
            segments: [{ text: "x", avg_logprob: -2, no_speech_prob: 0.01 }],
          })
        : Response.json({
            language: "telugu",
            segments: [{ text: "ఇరండు", avg_logprob: -0.3, no_speech_prob: 0.01 }],
          }),
    ) as unknown as typeof fetch;
    const usage: TranscribeUsage = { dispatched: 0, reportedSeconds: [] };
    const result = await transcribe(audio(), "auto", ENV, fetchImpl, undefined, undefined, usage);
    expect(result).toMatchObject({ ok: true, meta: { redecodedAsTamil: false } });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(usage.dispatched).toBe(2);
  });

  it("a cancelled client request aborts the provider call", async () => {
    vi.mocked(hanging).mockClear();
    const cancel = new AbortController();
    const usage: TranscribeUsage = { dispatched: 0, reportedSeconds: [] };
    const pending = transcribe(audio(), "en", ENV, hanging, 5_000, undefined, usage, cancel.signal);
    await new Promise((r) => setTimeout(r, 10));
    cancel.abort();
    expect(await pending).toEqual({ ok: false, reason: "timeout" });
    expect(usage.dispatched).toBe(1);
  });

  it("maps rate limiting, provider errors and network failure", async () => {
    expect(await transcribe(audio(), "en", ENV, groq({}, 429))).toEqual({
      ok: false,
      reason: "rate-limited",
    });
    expect(await transcribe(audio(), "en", ENV, groq({}, 503))).toEqual({
      ok: false,
      reason: "upstream-error",
    });
    const offline = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(await transcribe(audio(), "en", ENV, offline)).toEqual({
      ok: false,
      reason: "network-error",
    });
  });

  it("drops segments Whisper marks as non-speech (silence hallucinations)", async () => {
    const fetchImpl = groq({
      text: "Thank you.",
      segments: [{ text: "Thank you.", no_speech_prob: 0.92 }],
    });
    expect(await transcribe(audio(), "en", ENV, fetchImpl)).toEqual({
      ok: false,
      reason: "no-speech",
    });
  });
});

describe("/api/transcribe route", () => {
  // Groq transcription is on for these route tests, whatever the runner's environment says.
  beforeEach(() => vi.stubEnv("GROQ_STT_ENABLED", "true"));
  afterEach(() => vi.unstubAllEnvs());

  it("GET reports availability without exposing the key", async () => {
    vi.stubEnv("GROQ_API_KEY", "secret-value-123");
    const body = await (await GET()).json();
    expect(body).toEqual({ available: true, model: "whisper-large-v3" });
    expect(JSON.stringify(body)).not.toContain("secret-value-123");
    vi.stubEnv("GROQ_API_KEY", "");
    expect(await (await GET()).json()).toEqual({ available: false, model: null });
  });

  it("POST validates the request and format, and reports missing credentials", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    const json = await POST(
      new Request("http://x/api/transcribe", {
        method: "POST",
        headers: { origin: "http://x" },
        body: "{}",
      }),
    );
    expect(json.status).toBe(400);

    const form = (blob: Blob, language = "en") => {
      const f = new FormData();
      f.append("audio", blob, "recording.webm");
      f.append("language", language);
      return new Request("http://x/api/transcribe", {
        method: "POST",
        headers: { origin: "http://x" },
        body: f,
      });
    };
    expect((await POST(form(audio(), "fr"))).status).toBe(400);
    const missing = await POST(form(audio()));
    expect(await missing.json()).toEqual({ ok: false, reason: "missing-key" });

    vi.stubEnv("GROQ_API_KEY", "test-key-not-real");
    const bad = await POST(form(audio(4096, "video/x-msvideo")));
    expect(bad.status).toBe(415);
    expect(await bad.json()).toEqual({ ok: false, reason: "unsupported-format" });
    const empty = await POST(form(audio(10)));
    expect(await empty.json()).toEqual({ ok: false, reason: "empty-audio" });
  });
});
