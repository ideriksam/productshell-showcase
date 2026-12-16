import { gunzipSync } from "node:zlib";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * Cookieless mode with the real posthog-js and a stubbed transport (nothing reaches the network).
 * One test, in its own file: posthog-js keeps one instance per window.
 */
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
const sent: Sent[] = [];

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_ENABLED", "true");
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test_project_token");
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://ph.example");
  vi.stubEnv("NEXT_PUBLIC_ANALYTICS_MODE", "cookieless");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), body: await decode(init?.body) });
      return Response.json({ status: 1 });
    }),
  );
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/?q=two+packets+of+aavin+milk&phone=9876543210");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// Past posthog-js's batch flush (3 s); short polling timers in jsdom hold that flush back.
const flush = () => new Promise((r) => setTimeout(r, 6_000));
const count = (event: string) =>
  sent.reduce((n, r) => n + r.body.split(`"event":"${event}"`).length - 1, 0);
const storedOnDevice = () =>
  [
    ...Object.keys(window.localStorage),
    ...Object.keys(window.sessionStorage),
    ...document.cookie.split(";").filter(Boolean),
  ].filter((k) => k !== "productshell.analytics-consent.v1");

it("first visit: one pageview, nothing stored; switching off stops every later request", async () => {
  const { analytics } = await import("@/services/analytics");
  expect(analytics.getConsent()).toBe("unset"); // no choice yet is not a refusal
  analytics.init();
  analytics.init(); // React may run the effect twice: still one SDK and one pageview
  analytics.capture("checkout_started", { item_count: 2, subtotal_paise: 12_000 });
  await flush();
  expect(count("$pageview")).toBe(1);
  expect(count("checkout_started")).toBe(1);
  const payload = sent.map((r) => r.body).join("\n");
  expect(payload).toContain('"$process_person_profile":false');
  expect(payload).toContain('"distinct_id":"$posthog_cookieless"');
  expect(payload).toContain('"analytics_env"');
  for (const value of ["?q=", "aavin", "9876543210"]) expect(payload).not.toContain(value);
  // Only the configured host, and no feature-flag request (it would carry the landing URL).
  expect(sent.every((r) => r.url.startsWith("https://ph.example/"))).toBe(true);
  expect(sent.some((r) => r.url.includes("/flags"))).toBe(false);
  expect(storedOnDevice()).toEqual([]);

  // Switching off: our events and PostHog's own ($pageview on navigation) stop.
  analytics.setConsent("denied");
  expect(window.localStorage.getItem("productshell.analytics-consent.v1")).toBe("denied");
  const before = sent.length;
  analytics.capture("app_error", { surface: "composer", error_code: "type-error" });
  window.history.pushState(null, "", "/about");
  (await import("posthog-js")).default.capture("$pageview");
  await flush();
  expect(sent.length).toBe(before);

  // A later visit with that choice never loads the SDK.
  vi.resetModules();
  const later = await import("@/services/analytics");
  expect(later.analytics.allowed()).toBe(false);
  later.analytics.init();
  await new Promise((r) => setTimeout(r, 300));
  expect(sent.length).toBe(before);
}, 30_000);
