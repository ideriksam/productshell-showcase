import "server-only";

import { OBJECTIVE_IDS, PREFERENCE_IDS } from "@/domain/shopping/objectives";
import {
  llmIntentJsonSchema,
  llmIntentSchema,
  toCanonicalUtterance,
  type IntentRequest,
  type IntentMeta,
  type IntentResponse,
} from "@/services/contracts/intent";

/**
 * Server only (imported by src/app/api/intent/route.ts; `server-only` fails a client build that
 * imports it). Reads GROQ_API_KEY. Calls Groq's OpenAI-compatible chat completions endpoint with strict JSON-schema
 * output, one attempt, bounded by a timeout. Every failure resolves to `{ ok: false, reason }` so
 * the client falls back to the deterministic engine; nothing here throws.
 */

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const DEFAULT_MODEL = "openai/gpt-oss-20b";
export const INTENT_TIMEOUT_MS = 4000;
export const MAX_COMPLETION_TOKENS = 600;
/**
 * Upper bound for the fixed part of the prompt (system prompt, JSON schema, chat framing) in
 * tokens. Measured at about 1.3K; settled from Groq's reported usage afterwards, so a low
 * estimate only delays the correction, it never goes uncounted.
 */
const FIXED_PROMPT_TOKENS = 1_600;

export type GroqEnv = {
  LLM_INTENT_ENABLED?: string | undefined;
  GROQ_API_KEY?: string | undefined;
  GROQ_MODEL?: string | undefined;
};

const SYSTEM_PROMPT = `You convert a shopper's grocery request into JSON for an Indian online grocery store.
The shopper may write or speak English, Tamil, Tanglish (Tamil in Latin letters), Malayalam, Malayalam-English, Hindi or other languages, with typos and speech-recognition errors. Shoppers are often in Chennai, Kanyakumari / Nagercoil or Kerala.

Rules:
- Only understand the request. Never invent products, brands, prices, stock or SKU ids.
- items[].name: a short generic English grocery name, spelling corrected, singular or as commonly sold (e.g. "toor dal", "curd", "coriander leaves", "basmati rice", "eggs"). Keep a brand only if the shopper said one.
- Translate regional words to the common English grocery name (thayir → curd, vengayam → onion, kothamalli → coriander leaves, atta → wheat flour, brinjal stays brinjal).
- Meat and fish: keep the species the shopper named, in English when you are sure (aatukari / aadu → goat mutton, vanjaram / neymeen → seer fish, mathi / chaala → sardine, nethili / kozhuva → anchovy, ayala / ayila → mackerel, karimeen → pearl spot, eral / chemmeen / konju → prawns, nandu / njandu → crab, kanava / koonthal → squid, karuvadu / unakka meen → dried fish); otherwise copy the regional word unchanged. Never choose a species the shopper did not say: "mutton", "beef", "meat", "irachi", "kothu kari" / "keema" stay as said.
- Keep preparation words, in English: boneless (elumbu illama, ellu illathe), bone-in (elumboda), cleaned (clean panni, sutham panni, vrithiyakki), skinless (thol illama), skin-on, peeled deveined, curry cut, fry cut, biryani cut, minced, whole, steaks, fillet, small, medium, large. Put them in name ("boneless goat mutton", "cleaned seer fish").
- count: number of packs or pieces. amount + unit: weight/volume (kg, g, l, ml). Use null when not said. Never guess quantities. Fractions of a kilo: arai / ara / half = 500 g, kaal / quarter = 250 g, mukka / mukkal / mukkaal / three quarter = 750 g. Keep the exact amount; never round 750 g to 1 kg.
- action:
  add — buy one or more items.
  recipe — wants to cook a dish or wants a dish's ingredients; put the English dish name in dish and the number of people in servings.
  remove — remove something from the cart; put it in target.
  set_quantity — change how many of the last item ("make it 3"); put the number in quantity.
  change_size — change the pack size of the last item; put amount and unit in items[0] (name "same").
  other_one — wants the other option. reject — says the suggestion is wrong.
  affirm — yes / already have it. deny — no / don't have it.
  A "no" followed by what to get instead ("illai, mathi kudu", "venda, ayala mathi") is add for the new item; an item declined in the same sentence ("vanjaram vendaam") is left out.
  clear_cart — empty the whole cart.
  browse — wants to see a category; put it in target.
  discover — a shopping goal rather than named products: a meal (breakfast, tiffin, school lunch box, dinner, evening or weekend snacks), an occasion (guests coming, a party, non-veg for Sunday), household restocking (vegetables for the week, monthly groceries, cleaning essentials), something quick to cook, fish for frying, or only a budget ("I only have 300 rupees"). Put the goal in objective (one of: ${OBJECTIVE_IDS.join(", ")}), or null when only a budget was given. Never turn a goal into an item name.
- preferences (any action): ${PREFERENCE_IDS.join(", ")} — only when the shopper said so ("protein", "healthy", "pure veg", "Kerala style"). Otherwise [].
- budget_rupees: a spending limit the shopper gave ("under 500 rupees", "300 rs ku", "only have 300"), else null. budget_includes_fees: true only if they said the limit must include delivery or fees.
- Named products with a goal ("eggs for breakfast") are add, not discover.
- Tamil and Malayalam words for goals: kaalai unavu / காலை உணவு / tiffin / പ്രാതൽ = breakfast; madhiya unavu / மதிய உணவு / ഉച്ചഭക്ഷണം = lunch; iravu unavu / இரவு உணவு / അത്താഴം = dinner; virunthu / விருந்து / വിരുന്ന് = guests; asaivam / அசைவம் = non-veg; naalaiku / നാളെ = tomorrow (not an item); enna venum / என்ன வேண்டும் = "what do I need" (not an item).
  not_grocery — not about groceries. unclear — cannot tell.
- Use the cart and previous reply only to resolve follow-ups like "remove that" or "make it two".
- Unused fields are null, items is [] when there are none.`;

type ChatResponse = {
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

function userMessage(request: IntentRequest): string {
  const context = [
    request.context.cart.length > 0 ? `Cart: ${request.context.cart.join("; ")}` : "Cart: empty",
    `Previous reply: ${request.context.lastReplyKind ?? "none"}`,
  ].join("\n");
  return `${context}\n\nShopper said: ${request.text}`;
}

/**
 * The most tokens one call for this request can use: the fixed prompt, the user message (a token
 * is at least one UTF-8 byte, so its byte length bounds it) and the completion cap, which
 * includes reasoning tokens.
 */
export function intentTokenBound(request: IntentRequest): number {
  return (
    FIXED_PROMPT_TOKENS +
    new TextEncoder().encode(userMessage(request)).length +
    MAX_COMPLETION_TOKENS
  );
}

export async function extractIntent(
  request: IntentRequest,
  env: GroqEnv,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = INTENT_TIMEOUT_MS,
  /** The incoming request's signal: a client that disconnects cancels the provider call. */
  cancel?: AbortSignal,
): Promise<IntentResponse> {
  if (env.LLM_INTENT_ENABLED !== "true") return { ok: false, reason: "disabled" };
  const key = env.GROQ_API_KEY?.trim();
  if (!key) return { ok: false, reason: "missing-key" };
  const model = env.GROQ_MODEL?.trim() || DEFAULT_MODEL;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onCancel = () => controller.abort();
  cancel?.addEventListener("abort", onCancel, { once: true });
  const started = Date.now();
  const meta = (httpStatus: number | null, body?: ChatResponse): IntentMeta => ({
    model,
    latencyMs: Date.now() - started,
    httpStatus,
    inputTokens: numberOrNull(body?.usage?.prompt_tokens),
    outputTokens: numberOrNull(body?.usage?.completion_tokens),
  });
  let response: Response;
  try {
    response = await fetchImpl(GROQ_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_completion_tokens: MAX_COMPLETION_TOKENS,
        reasoning_effort: "low",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userMessage(request) },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: "grocery_intent", strict: true, schema: llmIntentJsonSchema },
        },
      }),
    });
  } catch (error) {
    clearTimeout(timer);
    cancel?.removeEventListener("abort", onCancel);
    const aborted = controller.signal.aborted || (error as Error)?.name === "AbortError";
    return { ok: false, reason: aborted ? "timeout" : "network-error", meta: meta(null) };
  }

  let body: ChatResponse | undefined;
  try {
    if (response.status === 429)
      return { ok: false, reason: "rate-limited", meta: meta(response.status) };
    if (!response.ok) return { ok: false, reason: "upstream-error", meta: meta(response.status) };
    body = (await response.json()) as ChatResponse;
    const content = body.choices?.[0]?.message?.content;
    if (!content) return { ok: false, reason: "invalid-output", meta: meta(response.status, body) };
    const parsed = llmIntentSchema.safeParse(JSON.parse(content));
    if (!parsed.success)
      return { ok: false, reason: "invalid-output", meta: meta(response.status, body) };
    return {
      ok: true,
      intent: parsed.data,
      canonical: toCanonicalUtterance(parsed.data),
      model,
      meta: meta(response.status, body),
    };
  } catch (error) {
    if (controller.signal.aborted)
      return { ok: false, reason: "timeout", meta: meta(response.status, body) };
    return {
      ok: false,
      reason: error instanceof SyntaxError ? "invalid-output" : "network-error",
      meta: meta(response.status, body),
    };
  } finally {
    clearTimeout(timer);
    cancel?.removeEventListener("abort", onCancel);
  }
}

const numberOrNull = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
