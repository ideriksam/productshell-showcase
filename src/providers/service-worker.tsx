"use client";

import { useEffect } from "react";

/**
 * Registers public/sw.js in production builds only. The inspector/e2e build skips it so tests
 * never run against cached responses.
 */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (process.env.NEXT_PUBLIC_PRODUCTSHELL_INSPECTOR === "1") return;
    if (!("serviceWorker" in navigator)) return;
    const build = encodeURIComponent(process.env.NEXT_PUBLIC_BUILD_ID ?? "dev");
    navigator.serviceWorker.register(`/sw.js?v=${build}`, { scope: "/" }).catch(() => {
      // Offline support is an enhancement; the app works without it.
    });
  }, []);
  return null;
}
