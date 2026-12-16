import "server-only";

import { SITE } from "@/config/site";

import { resolveQuotaStore, type Adjustment, type Charge, type QuotaStore } from "./quota-store";

/**
 * Shared protection for the Groq-backed routes (/api/intent, /api/transcribe):
 *
 * - browser requests from this site's own origin only (a cross-site page cannot spend the quota
 *   through a visitor's browser; not authentication: scripts can send any Origin)
 * - request bodies read with a hard byte cap, whatever Content-Length claims
 * - one atomic reservation before the provider is called: the client's and the app's request
 *   windows, the usage budget (tokens or audio seconds, sized from the actual input and the
 *   provider's maximum output) and the circuit breaker, all checked and committed together, so
 *   concurrent requests on any instance cannot oversubscribe a budget
 * - one reconciliation afterwards: unused reservation returned, extra usage added, failures
 *   recorded; when the outcome is unknown the reservation stands
 * - a per-instance concurrency cap, and a small per-instance cache of refusals so a client that is
 *   already over its limit costs no quota-store call until its window resets
 * - AI_KILL_SWITCH=true turns every provider call off at once
 *
 * Every refusal maps to a reason the client already handles by falling back to the deterministic
 * engine or the browser's own speech recognition. Clients are counted by a salted hash of their
 * address; the address itself is never stored or logged.
 */

export type GuardEnv = {
  NODE_ENV?: string | undefined;
  VERCEL?: string | undefined;
  VERCEL_ENV?: string | undefined;
  VERCEL_URL?: string | undefined;
  VERCEL_BRANCH_URL?: string | undefined;
  VERCEL_PROJECT_PRODUCTION_URL?: string | undefined;
  PRODUCTSHELL_ALLOWED_ORIGINS?: string | undefined;
  AI_KILL_SWITCH?: string | undefined;
  AI_PREVIEW_ENABLED?: string | undefined;
  AI_FIREWALL_CONFIGURED?: string | undefined;
  AI_LOCAL_QUOTA?: string | undefined;
  UPSTASH_REDIS_REST_URL?: string | undefined;
  UPSTASH_REDIS_REST_TOKEN?: string | undefined;
  QUOTA_SALT?: string | undefined;
};

export const guardEnv = (): GuardEnv => ({
  NODE_ENV: process.env.NODE_ENV,
  VERCEL: process.env.VERCEL,
  VERCEL_ENV: process.env.VERCEL_ENV,
  VERCEL_URL: process.env.VERCEL_URL,
  VERCEL_BRANCH_URL: process.env.VERCEL_BRANCH_URL,
  VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  PRODUCTSHELL_ALLOWED_ORIGINS: process.env.PRODUCTSHELL_ALLOWED_ORIGINS,
  AI_KILL_SWITCH: process.env.AI_KILL_SWITCH,
  AI_PREVIEW_ENABLED: process.env.AI_PREVIEW_ENABLED,
  AI_FIREWALL_CONFIGURED: process.env.AI_FIREWALL_CONFIGURED,
  AI_LOCAL_QUOTA: process.env.AI_LOCAL_QUOTA,
  UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
  UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
  QUOTA_SALT: process.env.QUOTA_SALT,
});

type Window = { seconds: number; limit: number };

/**
 * Groq free-plan limits per model (console.groq.com/docs/rate-limits, Dec 2026):
 *   openai/gpt-oss-20b   30 RPM, 1K RPD, 8K TPM, 200K TPD
 *   whisper-large-v3     20 RPM, 2K RPD, 7.2K audio s/hour, 28.8K audio s/day (min 10 s billed)
 * `client` counts requests to this route; `app` counts provider requests (a Tamil re-decode is a
 * second one), both kept under Groq's request limits.
 *
 * SHOWCASE SUBSTITUTION (see SNAPSHOT.md): the limits below are illustrative round numbers with the
 * same structure and the same relationship to Groq's limits. The production values are not
 * published.
 */
export const QUOTAS = {
  intent: {
    client: [
      { seconds: 60, limit: 5 },
      { seconds: 86_400, limit: 50 },
    ],
    app: [
      { seconds: 60, limit: 15 },
      { seconds: 86_400, limit: 500 },
    ],
    /** Tokens (prompt + completion): reserved from the input's bound, settled from Groq's usage. */
    usage: [
      { seconds: 60, limit: 7_500 },
      { seconds: 86_400, limit: 150_000 },
    ],
    concurrency: 4,
  },
  transcribe: {
    client: [
      { seconds: 60, limit: 4 },
      { seconds: 86_400, limit: 40 },
    ],
    app: [
      { seconds: 60, limit: 10 },
      { seconds: 86_400, limit: 1_000 },
    ],
    /** Billed audio seconds: max(10, duration) per provider request. */
    usage: [
      { seconds: 3_600, limit: 3_600 },
      { seconds: 86_400, limit: 18_000 },
    ],
    concurrency: 2,
  },
} as const;

export type GuardedRoute = keyof typeof QUOTAS;

/** Circuit breaker: after 5 provider failures within a minute, skip the provider for that minute. */
const BREAKER: Window = { seconds: 60, limit: 5 };

export function killed(env: GuardEnv): boolean {
  return env.AI_KILL_SWITCH === "true";
}

const onVercel = (env: GuardEnv) => env.VERCEL === "1";

/** In production the per-client hash needs a real secret; without one the AI routes stay off. */
export function saltValid(env: GuardEnv): boolean {
  if (env.NODE_ENV !== "production") return true;
  const salt = env.QUOTA_SALT?.trim() ?? "";
  return salt.length >= 16 && salt !== "productshell" && !/^(change|replace|example)/i.test(salt);
}

/**
 * Deployment gates on Vercel, both off by default:
 *   production  AI_FIREWALL_CONFIGURED=true, set by the owner once the Vercel Firewall rate-limit
 *               rule for /api/ is in place (see README); the app cannot detect the rule itself.
 *   preview and development deployments  AI_PREVIEW_ENABLED=true, only when separately
 *               authorized and on an isolated quota store.
 */
export function deploymentAllowsAi(env: GuardEnv): boolean {
  if (!onVercel(env)) return true;
  return env.VERCEL_ENV === "production"
    ? env.AI_FIREWALL_CONFIGURED === "true"
    : env.AI_PREVIEW_ENABLED === "true";
}

/**
 * The quota store, or null when provider calls must stay off (killed, deployment not cleared,
 * or no enforceable quota).
 */
export function providerStore(env: GuardEnv): QuotaStore | null {
  if (killed(env) || !saltValid(env) || !deploymentAllowsAi(env)) return null;
  return resolveQuotaStore(env);
}

/**
 * The deployment's counters, apart from every other deployment's on the same database: Vercel
 * sets VERCEL_ENV itself (production, preview, development); anything off Vercel is "local".
 */
export function quotaNamespace(env: GuardEnv): string {
  if (onVercel(env)) {
    const target = env.VERCEL_ENV;
    return target === "production" || target === "preview" ? target : "development";
  }
  return env.NODE_ENV === "production" ? "local-prod" : "local-dev";
}

const httpsOrigin = (host: string | undefined) => {
  const h = host?.trim();
  return h && /^[a-z0-9.-]+(:\d+)?$/i.test(h) ? `https://${h.toLowerCase()}` : null;
};

const LOCAL_HOSTNAME = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/;

function localOrigins(request: Request): Set<string> {
  const own = new URL(request.url);
  const origins = new Set([own.origin]);
  const host = request.headers.get("host")?.trim().toLowerCase();
  if (!host) return origins;
  try {
    const url = new URL(`${own.protocol}//${host}`);
    if (url.host === host && LOCAL_HOSTNAME.test(url.hostname)) origins.add(url.origin);
  } catch {
    // ignored: not a host
  }
  return origins;
}

/**
 * Exact origins (scheme + host + port) allowed to call the AI routes.
 *   Vercel production: the canonical site, the project's production domain, and any listed in
 *                      PRODUCTSHELL_ALLOWED_ORIGINS. Vercel preview: that deployment's own URLs.
 *   Off Vercel (dev, `next start`, LAN testing): the origin the request itself was sent to.
 *                      Next builds request.url from the address the server is bound to, not
 *                      the one the browser used (bound to 0.0.0.0 it is http://0.0.0.0:port),
 *                      so the browser's own Host also counts, but only when it names this
 *                      machine as localhost or by IP address: a DNS name could be rebound here.
 * Proxy headers (x-forwarded-host) are not consulted: Vercel documents overwriting only
 * x-forwarded-for, so a host claim from the request is not trusted.
 */
export function allowedOrigins(request: Request, env: GuardEnv): Set<string> {
  if (!onVercel(env)) return localOrigins(request);
  const list =
    env.VERCEL_ENV === "production"
      ? [
          new URL(SITE.url).origin,
          httpsOrigin(env.VERCEL_PROJECT_PRODUCTION_URL),
          ...(env.PRODUCTSHELL_ALLOWED_ORIGINS ?? "").split(","),
        ]
      : [httpsOrigin(env.VERCEL_URL), httpsOrigin(env.VERCEL_BRANCH_URL)];
  const origins = new Set<string>();
  for (const entry of list) {
    if (!entry?.trim()) continue;
    try {
      const url = new URL(entry.trim());
      if (url.protocol === "https:" && url.origin === entry.trim().replace(/\/$/, "")) {
        origins.add(url.origin);
      }
    } catch {
      // ignored: not an origin
    }
  }
  return origins;
}

/**
 * Browsers send Origin (and Sec-Fetch-Site) on every POST fetch. Only the exact allowed origins;
 * a request with neither header (curl, server-to-server) is refused too. This keeps other sites'
 * pages from using visitors' browsers; it is not authentication, and the quotas still apply.
 */
export function sameOrigin(request: Request, env: GuardEnv = guardEnv()): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;
  return allowedOrigins(request, env).has(origin.toLowerCase());
}

/** Reads the body up to `maxBytes`; null when it is larger (the stream is cancelled there). */
export async function readLimited(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return null;
  if (!request.body) return new Uint8Array(new ArrayBuffer(0));
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/**
 * Salted SHA-256 of the client address. On Vercel the platform sets these headers and overwrites
 * X-Forwarded-For, so a client cannot choose its own address; off Vercel they are whatever the
 * local server received (development only).
 */
export async function clientKey(request: Request, env: GuardEnv): Promise<string> {
  const address =
    request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const salt = env.QUOTA_SALT?.trim() || "productshell-dev";
  const data = new TextEncoder().encode(`${salt}:${address}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(digest.subarray(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

const bucket = (w: Window, at: number) => Math.floor(at / 1000 / w.seconds);
const windowKey = (ns: string, route: string, scope: string, w: Window, at: number) =>
  `ps:${ns}:${route}:${scope}:${w.seconds}:${bucket(w, at)}`;

/* ------------------------------------------------------------------ refusal cache */

/**
 * Refusals this instance has already seen, so an over-limit client is answered without another
 * quota-store call. Bounded (oldest entries go first) and short-lived: a client entry lasts until
 * its window resets (at most 5 minutes), an app-wide one at most 10 s, since returned
 * reservations can free room sooner. Enforcement itself stays in the shared store.
 */
const REFUSALS_MAX = 2_000;
const refusals = new Map<string, number>();

function cachedRefusal(key: string, now: number): number | null {
  const until = refusals.get(key);
  if (until === undefined) return null;
  if (until <= now) {
    refusals.delete(key);
    return null;
  }
  return Math.ceil((until - now) / 1000);
}

function rememberRefusal(key: string, seconds: number, now: number) {
  refusals.delete(key);
  if (refusals.size >= REFUSALS_MAX) refusals.delete(refusals.keys().next().value!);
  refusals.set(key, now + seconds * 1000);
}

/** Tests only. */
export function resetGuardState(): void {
  refusals.clear();
  inFlight.intent = 0;
  inFlight.transcribe = 0;
}

/* ------------------------------------------------------------------ reservations */

export type Ticket = {
  readonly route: GuardedRoute;
  readonly store: QuotaStore;
  readonly ns: string;
  readonly at: number;
  readonly attempts: number;
  readonly usage: number;
};

export type Admission =
  | { ok: true; ticket: Ticket }
  | { ok: false; reason: "rate-limited"; retryAfter: number }
  | { ok: false; reason: "circuit-open"; retryAfter: number };

/**
 * Reserves, in one atomic step: one request in the client's windows, `attempts` provider requests
 * in the app's windows, `usage` units (tokens or billed audio seconds, the most this request can
 * consume) in the usage windows, and checks the circuit breaker. Nothing is counted unless all of
 * it fits. Throws when the store cannot be reached: the caller fails closed.
 */
export async function reserve(
  store: QuotaStore,
  env: GuardEnv,
  route: GuardedRoute,
  client: string,
  attempts: number,
  usage: number,
  now = Date.now(),
): Promise<Admission> {
  const ns = quotaNamespace(env);
  const clientCache = `${ns}:${route}:c:${client}`;
  const appCache = `${ns}:${route}:app`;
  for (const [key, reason] of [
    [clientCache, "rate-limited"],
    [appCache, "rate-limited"],
    [`${ns}:${route}:fail`, "circuit-open"],
  ] as const) {
    const retryAfter = cachedRefusal(key, now);
    if (retryAfter !== null) return { ok: false, reason, retryAfter };
  }

  const q = QUOTAS[route];
  const charges: Charge[] = [];
  const scopes: ("client" | "app" | "fail")[] = [];
  const add = (scope: (typeof scopes)[number], name: string, w: Window, amount: number) => {
    charges.push({
      key: windowKey(ns, route, name, w, now),
      amount,
      limit: w.limit,
      windowSeconds: w.seconds,
    });
    scopes.push(scope);
  };
  for (const w of q.client) add("client", `c:${client}`, w, 1);
  for (const w of q.app) add("app", "app", w, attempts);
  for (const w of q.usage) add("app", "usage", w, Math.ceil(usage));
  add("fail", "fail", { seconds: BREAKER.seconds, limit: BREAKER.limit - 1 }, 0);

  const result = await store.reserve(charges);
  if (result.ok) {
    return { ok: true, ticket: { route, store, ns, at: now, attempts, usage: Math.ceil(usage) } };
  }
  const scope = scopes[result.index] ?? "app";
  if (scope === "client") {
    rememberRefusal(clientCache, Math.min(result.retryAfter, 300), now);
    return { ok: false, reason: "rate-limited", retryAfter: result.retryAfter };
  }
  if (scope === "fail") {
    rememberRefusal(`${ns}:${route}:fail`, Math.min(result.retryAfter, 10), now);
    return { ok: false, reason: "circuit-open", retryAfter: result.retryAfter };
  }
  // An app-wide window: only remember it when the request alone could ever have fitted.
  rememberRefusal(appCache, Math.min(result.retryAfter, 10), now);
  return { ok: false, reason: "rate-limited", retryAfter: result.retryAfter };
}

export type Outcome = {
  /** Provider requests actually sent (0 when the call never left this server). */
  dispatched: number;
  /**
   * Usage the provider consumed, if known: tokens reported, or billed audio seconds. null leaves
   * the whole reservation standing (a timeout or cancellation after dispatch may still be billed).
   */
  used: number | null;
  /** The provider failed (timeout, 5xx, network, 429): counts toward the circuit breaker. */
  providerFailed: boolean;
};

/**
 * Settles a reservation in one store call. Unused provider requests and usage are returned,
 * usage above the reservation is added, and a provider failure is recorded. If the store cannot
 * be reached the reservation simply stands: the error is swallowed, never over-admitting.
 */
export async function settle(ticket: Ticket, outcome: Outcome): Promise<void> {
  const q = QUOTAS[ticket.route];
  const changes: Adjustment[] = [];
  const dispatched = Math.min(Math.max(0, outcome.dispatched), ticket.attempts);
  const usageDelta =
    dispatched === 0
      ? -ticket.usage
      : outcome.used === null
        ? 0
        : Math.ceil(outcome.used) - ticket.usage;
  const attemptDelta = dispatched - ticket.attempts;
  const at = ticket.at;
  if (attemptDelta !== 0) {
    for (const w of q.app) {
      changes.push({
        key: windowKey(ticket.ns, ticket.route, "app", w, at),
        amount: attemptDelta,
        windowSeconds: w.seconds,
      });
    }
  }
  if (usageDelta !== 0) {
    for (const w of q.usage) {
      changes.push({
        key: windowKey(ticket.ns, ticket.route, "usage", w, at),
        amount: usageDelta,
        windowSeconds: w.seconds,
      });
    }
  }
  if (outcome.providerFailed && dispatched > 0) {
    changes.push({
      key: windowKey(ticket.ns, ticket.route, "fail", BREAKER, Date.now()),
      amount: 1,
      windowSeconds: BREAKER.seconds,
    });
  }
  if (changes.length === 0) return;
  try {
    await ticket.store.adjust(changes);
  } catch {
    // The reservation stands: conservative, never more than was reserved is admitted.
  }
}

/** Seconds from a refusal, for the Retry-After header. */
export const retryAfterHeader = (seconds: number) => ({
  "Retry-After": String(Math.max(1, Math.min(86_400, Math.ceil(seconds)))),
});

/* ------------------------------------------------------------------ concurrency */

const inFlight: Record<GuardedRoute, number> = { intent: 0, transcribe: 0 };

/** Runs `task` if this instance has a free slot for the route; null when it is saturated. */
export async function withSlot<T>(route: GuardedRoute, task: () => Promise<T>): Promise<T | null> {
  if (inFlight[route] >= QUOTAS[route].concurrency) return null;
  inFlight[route] += 1;
  try {
    return await task();
  } finally {
    inFlight[route] -= 1;
  }
}
