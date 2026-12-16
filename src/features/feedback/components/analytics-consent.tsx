"use client";

import { useSyncExternalStore } from "react";

import { analytics, type Consent } from "@/services/analytics";

/**
 * The usage-analytics switch, inside "Voice & privacy". Shown only when analytics is configured
 * for this build. In "opt-in" mode it starts off and nothing is sent until it is switched on; in
 * "cookieless" mode it starts on and switching it off stops every analytics request from then on.
 * Either choice is remembered on this device.
 */
export function AnalyticsConsent() {
  const available = useSyncExternalStore(noop, analytics.available, () => false);
  const consent = useSyncExternalStore<Consent>(
    analytics.onConsentChange,
    analytics.getConsent,
    () => "unset",
  );
  if (!available) return null;
  return (
    <label
      className="mt-3 flex items-start gap-2.5 text-sm text-text"
      data-testid="analytics-consent"
    >
      <input
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 accent-[rgb(255,85,67)]"
        checked={analytics.allowed(consent)}
        onChange={(e) => analytics.setConsent(e.target.checked ? "granted" : "denied")}
      />
      <span>
        Usage analytics without cookies: pages visited, which features work, timings and errors.
        Nothing that identifies you is stored on your device; PostHog counts visits with a hash it
        computes on its servers and changes daily. Never your voice, words, address or phone. You
        can turn this off any time.
      </span>
    </label>
  );
}

const noop = () => () => {};
