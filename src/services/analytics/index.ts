import {
  errorCode,
  sanitize,
  STRIPPED_SYSTEM_PROPERTIES,
  SYSTEM_EVENTS,
  stripUrl,
  type AiGeneration,
  type AiSpan,
  type AnalyticsEventName,
  type AnalyticsEvents,
} from "./events";

export type * from "./events";

/**
 * ProductShell analytics: one typed entry point over PostHog (free plan, posthog-js).
 *
 * Sends NOTHING unless all of these hold:
 *   1. NEXT_PUBLIC_POSTHOG_ENABLED is "true" and a project token and ingestion host are set;
 *   2. the browser is not automated (navigator.webdriver) and this is not a unit test;
 *   3. the visitor's analytics choice allows it, per NEXT_PUBLIC_ANALYTICS_MODE:
 *        "opt-in" (the default, for places that need prior consent): only after the visitor
 *                 switches analytics on;
 *        "cookieless": on from the first visit unless the visitor switched it off.
 * Until then posthog-js is not even downloaded. It always runs in PostHog's cookieless mode: no
 * cookies, no local or session storage, no identifier kept on the device, no person profiles.
 * The choice itself is the only thing stored (a preference, not an identifier). Session replay,
 * surveys, autocapture, automatic exception capture and heatmaps are off. Every event passes the
 * allowlist in events.ts, and before_send, as a second guard, drops everything once the visitor
 * has switched analytics off (cookieless mode ignores PostHog's own opt-out), drops any PostHog
 * system event not in SYSTEM_EVENTS and removes URL queries, referrers and element text.
 */

const CONSENT_KEY = "productshell.analytics-consent.v1";
export type Consent = "granted" | "denied" | "unset";
export type AnalyticsMode = "cookieless" | "opt-in";

/** Anything but an explicit "cookieless" fails closed to prior consent. */
export function analyticsMode(): AnalyticsMode {
  return process.env.NEXT_PUBLIC_ANALYTICS_MODE?.trim() === "cookieless" ? "cookieless" : "opt-in";
}

/**
 * Whether this visitor's choice lets events be sent. Only a recorded "denied" (switching analytics
 * off) counts as a refusal: no choice yet is not one.
 */
export function analyticsAllowed(consent: Consent = getConsent()): boolean {
  return analyticsMode() === "cookieless" ? consent !== "denied" : consent === "granted";
}

type Config = { token: string; host: string; env: string; version: string };

function config(): Config | null {
  if (process.env.NEXT_PUBLIC_POSTHOG_ENABLED !== "true") return null;
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();
  if (!token || !host || !/^https:\/\/[\w.-]+$/.test(host)) return null;
  return {
    token,
    host,
    env: process.env.NEXT_PUBLIC_ANALYTICS_ENV?.trim() || "development",
    version: process.env.NEXT_PUBLIC_APP_VERSION?.trim() || "dev",
  };
}

const automated = () =>
  typeof window === "undefined" ||
  process.env.NODE_ENV === "test" ||
  (typeof navigator !== "undefined" && navigator.webdriver === true);

/** Whether analytics can run at all here (configured, real browser); consent is separate. */
export function analyticsAvailable(): boolean {
  return config() !== null && !automated();
}

export function getConsent(): Consent {
  if (typeof window === "undefined") return "unset";
  try {
    const v = window.localStorage.getItem(CONSENT_KEY);
    return v === "granted" || v === "denied" ? v : "unset";
  } catch {
    return "unset";
  }
}

type PostHog = typeof import("posthog-js").default;
let client: PostHog | null = null;
let loading: Promise<PostHog | null> | null = null;
const listeners = new Set<(c: Consent) => void>();

function deviceCategory(): "mobile" | "tablet" | "desktop" {
  const w = window.innerWidth;
  return w < 640 ? "mobile" : w < 1024 ? "tablet" : "desktop";
}

async function load(): Promise<PostHog | null> {
  const cfg = config();
  if (!cfg || automated() || !analyticsAllowed()) return null;
  if (client) return client;
  loading ??= import("posthog-js").then(({ default: posthog }) => {
    posthog.init(cfg.token, {
      api_host: cfg.host,
      defaults: "2026-08-30",
      autocapture: false,
      capture_pageview: "history_change",
      capture_pageleave: false,
      disable_session_recording: true, // until masking and payload privacy are verified
      disable_surveys: true,
      // Bundled SDK only: no remote scripts (toolbar, recorder, site apps) are ever injected.
      disable_external_dependency_loading: true,
      // No cookies or storage: PostHog counts visitors with a hash it computes on its servers
      // (the project must have cookieless mode enabled in its settings).
      cookieless_mode: "always",
      // No feature flags are used. The flags request would carry the landing URL with its query
      // ($initial_current_url), which before_send never sees.
      advanced_disable_flags: true,
      persistence: "memory",
      person_profiles: "never",
      // Exception messages and stacks can hold what the visitor typed or said: never sent.
      // Our own errors go out as `app_error` with a stable code (captureError).
      capture_exceptions: false,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      mask_all_text: true,
      mask_all_element_attributes: true,
      // Cookieless mode ignores opt_out_capturing, so the visitor's choice is enforced here too,
      // for PostHog's own events ($pageview) as well as ours.
      before_send: (event) => (analyticsAllowed() ? beforeSend(event) : null),
    });
    posthog.register({
      analytics_env: cfg.env,
      app_version: cfg.version,
      device_category: deviceCategory(),
    });
    client = posthog;
    return posthog;
  });
  return loading;
}

/**
 * The last guard before anything leaves the browser: PostHog's own events are dropped unless
 * allowlisted, and URL and page-text properties are trimmed or removed. Exported for tests.
 */
export function beforeSend<E extends { event: string; properties?: Record<string, unknown> }>(
  event: E | null,
): E | null {
  if (!event) return null;
  if (event.event.startsWith("$") && !SYSTEM_EVENTS.has(event.event)) return null;
  const p = event.properties ?? {};
  for (const key of STRIPPED_SYSTEM_PROPERTIES) delete p[key];
  for (const [key, value] of Object.entries(p)) {
    if (key.startsWith("$exception") || /referr/i.test(key)) delete p[key];
    // Any URL PostHog adds ($current_url, $session_entry_url, …) leaves without query or fragment.
    else if (typeof value === "string" && /^https?:\/\//i.test(value)) p[key] = stripUrl(value);
  }
  if (typeof p.$pathname !== "string") delete p.$pathname;
  event.properties = p;
  return event;
}

export function setConsent(consent: "granted" | "denied") {
  try {
    window.localStorage.setItem(CONSENT_KEY, consent);
  } catch {
    // Storage unavailable: the choice lasts for this page only.
  }
  // Switching off needs nothing from the SDK: send() and before_send stop everything from here.
  if (consent === "granted") {
    void load().then(() => capture("analytics_consent_changed", { consent }));
  }
  for (const l of listeners) l(consent);
}

export function onConsentChange(listener: (c: Consent) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Starts analytics on load when this visitor's choice allows it (no-op otherwise). */
export function initAnalytics() {
  void load();
}

function send(name: string, properties: Record<string, unknown>) {
  if (!analyticsAvailable() || !analyticsAllowed()) return;
  void load().then((ph) => ph?.capture(name, sanitize(properties)));
}

export function capture<E extends AnalyticsEventName>(name: E, properties: AnalyticsEvents[E]) {
  send(name, properties);
}

const sent = new Set<string>();
/**
 * Captures an event once per `key` for this page (order completed, checkout started for one cart):
 * re-renders, retries and back navigation never count a transition twice. The key stays local.
 */
export function captureOnce<E extends AnalyticsEventName>(
  key: string,
  name: E,
  properties: AnalyticsEvents[E],
) {
  const k = `${name}:${key}`;
  if (sent.has(k)) return;
  sent.add(k);
  capture(name, properties);
}

export function captureAiGeneration(properties: AiGeneration) {
  send("$ai_generation", properties);
}

export function captureAiSpan(properties: AiSpan) {
  send("$ai_span", properties);
}

/**
 * Reports an error in our own code by category only (see errorCode): its message, stack and any
 * attached data stay in the browser, since they can carry what the visitor typed or said.
 */
export function captureError(error: unknown, context: { surface: string }) {
  capture("app_error", { surface: context.surface, error_code: errorCode(error) });
}

/** A feature flag with a safe default when analytics is off, loading or the flag is unknown. */
export function featureFlag(name: string, fallback: boolean): boolean {
  const value = client?.isFeatureEnabled(name);
  return typeof value === "boolean" ? value : fallback;
}

/** A trace id in PostHog's allowed alphabet; random, not derived from anything the user said. */
export function traceId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  // Insecure contexts (LAN HTTP) have no randomUUID.
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const analytics = {
  available: analyticsAvailable,
  mode: analyticsMode,
  allowed: analyticsAllowed,
  getConsent,
  setConsent,
  onConsentChange,
  init: initAnalytics,
  capture,
  captureOnce,
  captureAiGeneration,
  captureAiSpan,
  captureError,
  featureFlag,
  traceId,
};
