import { extractIntent, intentTokenBound } from "@/services/adapters/groq-intent";
import {
  intentRequestSchema,
  MAX_INTENT_BODY_BYTES,
  type IntentResponse,
} from "@/services/contracts/intent";
import {
  clientKey,
  guardEnv,
  providerStore,
  readLimited,
  reserve,
  retryAfterHeader,
  sameOrigin,
  settle,
  withSlot,
  type Admission,
} from "@/services/server/api-guard";

/**
 * POST /api/intent — server-side LLM intent extraction (Groq). The API key stays on the server.
 * Answers `{ ok: true, intent, canonical }` or `{ ok: false, reason }`; on any refusal the client
 * falls back to the deterministic engine. Same-origin only, bounded body, strict schema, quotas
 * (see api-guard), and the model's output is schema-checked and only ever resolved against the
 * catalogue: it cannot add products, prices or cart lines by itself.
 */
const reply = (body: IntentResponse, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

const PROVIDER_FAILURES = new Set(["timeout", "upstream-error", "network-error", "rate-limited"]);

export async function POST(request: Request): Promise<Response> {
  const env = guardEnv();
  if (!sameOrigin(request, env)) return reply({ ok: false, reason: "bad-request" }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return reply({ ok: false, reason: "bad-request" }, 415);
  }
  const body = await readLimited(request, MAX_INTENT_BODY_BYTES);
  if (!body) return reply({ ok: false, reason: "bad-request" }, 413);
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return reply({ ok: false, reason: "bad-request" }, 400);
  }
  const parsed = intentRequestSchema.safeParse(json);
  if (!parsed.success) return reply({ ok: false, reason: "bad-request" }, 400);

  const groq = {
    LLM_INTENT_ENABLED: process.env.LLM_INTENT_ENABLED,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GROQ_MODEL: process.env.GROQ_MODEL,
  };
  if (groq.LLM_INTENT_ENABLED !== "true") return reply({ ok: false, reason: "disabled" });
  if (!groq.GROQ_API_KEY?.trim()) return reply({ ok: false, reason: "missing-key" });

  const store = providerStore(env);
  if (!store) return reply({ ok: false, reason: "disabled" });

  const outcome = await withSlot("intent", async () => {
    let admission: Admission;
    try {
      // The most this call can use: its own prompt plus the completion cap.
      const client = await clientKey(request, env);
      admission = await reserve(store, env, "intent", client, 1, intentTokenBound(parsed.data));
    } catch {
      // Quota store unreachable: fail closed, never call the provider unmetered.
      return reply({ ok: false, reason: "disabled" }, 503);
    }
    if (!admission.ok) {
      return admission.reason === "circuit-open"
        ? reply(
            { ok: false, reason: "upstream-error" },
            503,
            retryAfterHeader(admission.retryAfter),
          )
        : reply({ ok: false, reason: "rate-limited" }, 429, retryAfterHeader(admission.retryAfter));
    }
    const result = await extractIntent(parsed.data, groq, fetch, undefined, request.signal);
    // Settled only from usage Groq itself reports. Without it (any error status, timeout,
    // cancellation, network failure, an answer without usage) consumption is unknown, so the
    // whole reservation stands. Only a call that never left this server is refunded.
    const input = result.meta?.inputTokens;
    const output = result.meta?.outputTokens;
    await settle(admission.ticket, {
      dispatched: result.meta ? 1 : 0,
      used: input != null && output != null ? input + output : null,
      providerFailed: !result.ok && PROVIDER_FAILURES.has(result.reason),
    });
    return result;
  });
  if (!outcome) return reply({ ok: false, reason: "rate-limited" }, 429, retryAfterHeader(1));
  if (outcome instanceof Response) return outcome;
  const result = outcome;
  // Production failures say only why; provider status and timings stay server-side.
  if (!result.ok && process.env.NODE_ENV === "production") {
    return reply({ ok: false, reason: result.reason });
  }
  return reply(result);
}
