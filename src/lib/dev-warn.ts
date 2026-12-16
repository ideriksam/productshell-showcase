/**
 * Development-only diagnostics for async state (never shown in production UI, stripped from
 * production logs). Use for: loading longer than expected, hydration never completing, missing
 * route state, swallowed errors.
 */
export function devWarn(area: string, message: string, detail?: unknown) {
  if (process.env.NODE_ENV === "production") return;
  console.warn(`[productshell:${area}] ${message}`, ...(detail === undefined ? [] : [detail]));
}
