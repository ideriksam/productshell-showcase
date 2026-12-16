import { z } from "zod";

/**
 * Inspection flags, read from the URL query string. Active under `next dev` and in the
 * inspector-enabled Playwright build (PRODUCTSHELL_INSPECTOR=1); ignored by `pnpm build`.
 *
 *   ?splash=hold   — keep the splash screen on screen after initialisation finishes.
 *   ?latency=<ms>  — delay each assistant reply (0–5000 ms) and the saved-cart restore (capped
 *                    below its timeout) to inspect the skeletons → loaded transitions.
 */
const devFlagsSchema = z.object({
  splash: z.enum(["hold"]).optional().catch(undefined),
  latency: z.coerce.number().int().min(0).max(5000).optional().catch(undefined),
});

export type DevFlags = z.infer<typeof devFlagsSchema>;

export const isDevelopment = process.env.NODE_ENV !== "production";
export const inspectorEnabled =
  isDevelopment || process.env.NEXT_PUBLIC_PRODUCTSHELL_INSPECTOR === "1";

export function parseDevFlags(search: string): DevFlags {
  if (!inspectorEnabled) return {};
  const params = Object.fromEntries(new URLSearchParams(search));
  return devFlagsSchema.parse(params);
}
