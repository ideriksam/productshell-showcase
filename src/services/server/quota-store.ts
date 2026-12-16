import "server-only";

/**
 * Fixed-window counters behind the API quotas.
 *
 *   Upstash Redis (REST)  when UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set: shared
 *                         by every serverless instance, so limits hold across the deployment.
 *   In-memory             in development and tests, or a local (non-Vercel) production build that
 *                         opts in with AI_LOCAL_QUOTA=true. Per process only.
 *   none                  any other production deployment: the AI routes stay off.
 *
 * Both operations are atomic and take one round trip: `reserve` checks every window and only then
 * commits all of them (a Lua script on Redis), so concurrent requests cannot oversubscribe a
 * budget; `adjust` reconciles a reservation afterwards. No client library: Upstash's REST API,
 * bounded by a timeout.
 */

export type Charge = {
  key: string;
  /** Units to add (0 = check only). */
  amount: number;
  /** The total may not exceed this after adding `amount`. */
  limit: number;
  windowSeconds: number;
};

export type Adjustment = { key: string; amount: number; windowSeconds: number };

export type Reservation =
  | { ok: true }
  /** `index` of the first charge that did not fit; `retryAfter` seconds until its window resets. */
  | { ok: false; index: number; retryAfter: number };

export type QuotaStore = {
  readonly kind: "upstash" | "memory";
  /** All or nothing: adds every charge only if each one stays within its limit. */
  reserve(charges: readonly Charge[]): Promise<Reservation>;
  /**
   * Positive amounts are added (creating the window if needed); negative amounts are returned to
   * a window that still exists, never below zero. A window that has already rolled over is left
   * alone.
   */
  adjust(changes: readonly Adjustment[]): Promise<void>;
};

export type QuotaStoreEnv = {
  NODE_ENV?: string | undefined;
  VERCEL?: string | undefined;
  UPSTASH_REDIS_REST_URL?: string | undefined;
  UPSTASH_REDIS_REST_TOKEN?: string | undefined;
  AI_LOCAL_QUOTA?: string | undefined;
};

// Long enough for a request on a fresh connection (DNS + TLS to another region measured at
// 300-800 ms, so 800 ms failed closed on ordinary first requests), short enough that an
// unreachable store still fails closed well before the provider call would have finished.
const STORE_TIMEOUT_MS = 2_500;
const MAX_KEYS = 16;

const RESERVE_LUA = `
for i = 1, #KEYS do
  local amount = tonumber(ARGV[i * 3 - 2])
  local limit = tonumber(ARGV[i * 3 - 1])
  local current = tonumber(redis.call('GET', KEYS[i]) or '0')
  if current + amount > limit then
    return {i, redis.call('TTL', KEYS[i])}
  end
end
for i = 1, #KEYS do
  local amount = tonumber(ARGV[i * 3 - 2])
  if amount > 0 then
    redis.call('INCRBY', KEYS[i], amount)
    if redis.call('TTL', KEYS[i]) < 0 then
      redis.call('EXPIRE', KEYS[i], tonumber(ARGV[i * 3]))
    end
  end
end
return {0, 0}`;

const ADJUST_LUA = `
for i = 1, #KEYS do
  local amount = tonumber(ARGV[i * 2 - 1])
  if amount > 0 then
    redis.call('INCRBY', KEYS[i], amount)
    if redis.call('TTL', KEYS[i]) < 0 then
      redis.call('EXPIRE', KEYS[i], tonumber(ARGV[i * 2]))
    end
  elseif amount < 0 and redis.call('EXISTS', KEYS[i]) == 1 then
    if redis.call('INCRBY', KEYS[i], amount) < 0 then
      redis.call('SET', KEYS[i], 0, 'KEEPTTL')
    end
  end
end
return 1`;

function assertShape(items: readonly { key: string; amount: number }[]) {
  if (items.length === 0 || items.length > MAX_KEYS) throw new Error("quota: bad key count");
  for (const { key, amount } of items) {
    if (!/^[\w:.-]{1,160}$/.test(key) || !Number.isSafeInteger(amount)) {
      throw new Error("quota: bad charge");
    }
  }
}

export function memoryStore(now: () => number = Date.now): QuotaStore {
  const windows = new Map<string, { total: number; resetAt: number }>();
  const live = (key: string) => {
    const w = windows.get(key);
    if (w && w.resetAt <= now()) windows.delete(key);
    return windows.get(key);
  };
  const add = (key: string, amount: number, windowSeconds: number) => {
    const w = live(key) ?? { total: 0, resetAt: now() + windowSeconds * 1000 };
    w.total += amount;
    windows.set(key, w);
  };
  return {
    kind: "memory",
    async reserve(charges) {
      assertShape(charges);
      if (windows.size > 10_000) for (const k of [...windows.keys()]) live(k);
      for (const [index, c] of charges.entries()) {
        const w = live(c.key);
        if ((w?.total ?? 0) + c.amount > c.limit) {
          const retryAfter = w ? Math.max(1, Math.ceil((w.resetAt - now()) / 1000)) : 1;
          return { ok: false, index, retryAfter };
        }
      }
      for (const c of charges) if (c.amount > 0) add(c.key, c.amount, c.windowSeconds);
      return { ok: true };
    },
    async adjust(changes) {
      assertShape(changes);
      for (const c of changes) {
        if (c.amount > 0) add(c.key, c.amount, c.windowSeconds);
        else if (c.amount < 0) {
          const w = live(c.key);
          if (w) w.total = Math.max(0, w.total + c.amount);
        }
      }
    },
  };
}

export function upstashStore(
  url: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): QuotaStore {
  const endpoint = url.replace(/\/+$/, "");
  const evaluate = async (script: string, keys: string[], args: number[]) => {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["EVAL", script, String(keys.length), ...keys, ...args.map(String)]),
      signal: AbortSignal.timeout(STORE_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`quota store HTTP ${response.status}`);
    const body = (await response.json()) as { result?: unknown; error?: string };
    if (body.error !== undefined) throw new Error("quota store error");
    return body.result;
  };
  return {
    kind: "upstash",
    async reserve(charges) {
      assertShape(charges);
      const result = await evaluate(
        RESERVE_LUA,
        charges.map((c) => c.key),
        charges.flatMap((c) => [c.amount, c.limit, c.windowSeconds]),
      );
      if (!Array.isArray(result) || typeof result[0] !== "number") {
        throw new Error("quota store returned no decision");
      }
      if (result[0] === 0) return { ok: true };
      const ttl = typeof result[1] === "number" && result[1] > 0 ? result[1] : 1;
      return { ok: false, index: result[0] - 1, retryAfter: ttl };
    },
    async adjust(changes) {
      assertShape(changes);
      await evaluate(
        ADJUST_LUA,
        changes.map((c) => c.key),
        changes.flatMap((c) => [c.amount, c.windowSeconds]),
      );
    },
  };
}

let local: QuotaStore | null = null;

/** The store for this deployment, or null when quotas cannot be enforced (then AI stays off). */
export function resolveQuotaStore(env: QuotaStoreEnv): QuotaStore | null {
  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (url && token && /^https:\/\/[\w.-]+$/.test(url)) return upstashStore(url, token);
  // Never per-instance counters on Vercel: each serverless instance would count separately.
  const localAllowed =
    env.NODE_ENV !== "production" || (env.AI_LOCAL_QUOTA === "true" && env.VERCEL !== "1");
  if (localAllowed) {
    local ??= memoryStore();
    return local;
  }
  return null;
}

/** Tests only: forget the in-memory counters. */
export function resetLocalQuotaStore(): void {
  local = null;
}
