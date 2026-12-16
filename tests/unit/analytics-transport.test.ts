import { gunzipSync } from "node:zlib";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What actually leaves the browser: the real posthog-js, consent granted, every request captured
 * by a stubbed transport (nothing reaches the network). Synthetic sensitive values are fed in;
 * none may appear in any outgoing payload.
 */
const SENSITIVE = [
  "9876543210",
  "asha@example.com",
  "12 Gandhi Street",
  "two packets of aavin milk",
  "gsk_live_not_a_real_key",
  "Bearer ",
];

type Sent = { url: string; body: string };

async function decode(body: unknown): Promise<string> {
  if (body === undefined || body === null) return "";
  if (typeof body === "string") return body;
  const bytes =
    body instanceof Blob
      ? new Uint8Array(await body.arrayBuffer())
      : body instanceof Uint8Array
        ? body
        : new Uint8Array(body as ArrayBuffer);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return gunzipSync(bytes).toString("utf8");
  return new TextDecoder().decode(bytes);
}

describe("analytics transport (mocked)", () => {
  const sent: Sent[] = [];
  beforeEach(() => {
    sent.length = 0;
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test_project_token");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://ph.example");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        sent.push({ url: String(url), body: await decode(init?.body) });
        return Response.json({ status: 1 });
      }),
    );
    window.localStorage.clear();
    window.history.replaceState(null, "", "/?q=two+packets+of+aavin+milk#asha@example.com");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends only allowlisted events and properties, never messages, stacks or user text", async () => {
    const { analytics } = await import("@/services/analytics");
    analytics.setConsent("granted");
    await vi.waitFor(() => expect(analytics.available()).toBe(true));
    const posthog = (await import("posthog-js")).default;
    await vi.waitFor(() => expect(posthog.__loaded).toBe(true));

    analytics.capture("transcription_failed", {
      provider: "groq",
      failure_reason: "call 9876543210 or asha@example.com",
      rate_limited: false,
      transcription_latency_ms: 120,
    });
    analytics.captureError(
      Object.assign(new TypeError("two packets of aavin milk to 12 Gandhi Street, 9876543210"), {
        stack: "TypeError: gsk_live_not_a_real_key\n    at https://x/?q=asha@example.com",
      }),
      { surface: "composer" },
    );
    // An uncaught error: automatic exception capture is off. (Handled here so the test runner
    // does not report the synthetic error as its own.)
    window.addEventListener("error", (e) => e.preventDefault(), { once: true });
    window.dispatchEvent(
      new ErrorEvent("error", {
        error: new Error("asha@example.com"),
        message: "asha@example.com",
      }),
    );
    // posthog-js's own exception API, as a direct call, is dropped by before_send too.
    posthog.captureException(new Error("Bearer gsk_live_not_a_real_key"));
    posthog.capture("$autocapture", { $el_text: "12 Gandhi Street" });

    await vi.waitFor(() => expect(sent.some((r) => r.body.includes("app_error"))).toBe(true), {
      timeout: 8_000,
      interval: 100,
    });
    const payload = sent.map((r) => r.body).join("\n");
    for (const value of SENSITIVE) expect(payload).not.toContain(value);
    expect(payload).not.toContain("$exception");
    expect(payload).not.toContain("$autocapture");
    expect(payload).toContain('"error_code":"type-error"');
    expect(payload).toContain('"surface":"composer"');
    // The URL leaves without its query or fragment.
    expect(payload).not.toContain("?q=");
    // Only the configured ingestion host is ever contacted.
    expect(sent.every((r) => r.url.startsWith("https://ph.example/"))).toBe(true);
    // Session replay stays off.
    expect(posthog.sessionRecordingStarted()).toBe(false);
  }, 15_000);

  it("only a recorded choice is a refusal; anything but 'cookieless' needs prior consent", async () => {
    const { analyticsAllowed, analyticsMode } = await import("@/services/analytics");
    expect(analyticsMode()).toBe("opt-in");
    expect(analyticsAllowed("unset")).toBe(false);
    expect(analyticsAllowed("granted")).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_ANALYTICS_MODE", "Cookieless ");
    expect(analyticsMode()).toBe("opt-in"); // fail closed on anything unexpected
    vi.stubEnv("NEXT_PUBLIC_ANALYTICS_MODE", "cookieless");
    expect(analyticsAllowed("unset")).toBe(true);
    expect(analyticsAllowed("denied")).toBe(false);
  });

  it("sends nothing without consent", async () => {
    const { analytics } = await import("@/services/analytics");
    analytics.init();
    analytics.captureError(new Error("asha@example.com"), { surface: "composer" });
    analytics.capture("checkout_failed", { failure_reason: "x" });
    await new Promise((r) => setTimeout(r, 200));
    expect(sent).toEqual([]);
  });
});
