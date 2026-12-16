import { z } from "zod";

import {
  OBJECTIVE_IDS,
  OBJECTIVE_TERMS,
  PREFERENCE_IDS,
  type ObjectiveId,
  type PreferenceId,
} from "@/domain/shopping/objectives";

/**
 * LLM intent contract. The language model only UNDERSTANDS the request (spelling, regional words,
 * other languages, recipes, follow-ups) and returns this structure. It never chooses products:
 * `toCanonicalUtterance` turns the validated structure into a plain English request, and the
 * deterministic engine (assistant-engine.ts) resolves that against the catalogue as before. So
 * product ids, prices, stock, brands and sizes always come from the catalogue, never the model.
 *
 * Actions mirror the deterministic parser's `Intent` kinds (domain/intent/parse.ts).
 */
export const LLM_ACTIONS = [
  "add",
  "recipe",
  "remove",
  "set_quantity",
  "change_size",
  "other_one",
  "reject",
  "affirm",
  "deny",
  "clear_cart",
  "browse",
  "discover",
  "not_grocery",
  "unclear",
] as const;

export const LLM_UNITS = ["kg", "g", "l", "ml"] as const;

const name = z.string().trim().min(1).max(60);

export const llmItemSchema = z.object({
  /** Generic English grocery name, spelling corrected ("toor dal", "curd"). Not a brand or SKU. */
  name,
  /** Pack / piece count ("2 packets" → 2). */
  count: z.number().int().positive().max(99).nullable(),
  /** Weight or volume ("500 g" → 500, "g"). */
  amount: z.number().positive().max(100_000).nullable(),
  unit: z.enum(LLM_UNITS).nullable(),
});

export const llmIntentSchema = z.object({
  action: z.enum(LLM_ACTIONS),
  items: z.array(llmItemSchema).max(12),
  /** Dish name in English, for "recipe". */
  dish: z.string().trim().max(60).nullable(),
  servings: z.number().int().positive().max(50).nullable(),
  /** New count, for "set_quantity". */
  quantity: z.number().int().positive().max(99).nullable(),
  /** Cart item or category the follow-up refers to, for "remove" / "browse". */
  target: z.string().trim().max(60).nullable(),
  /** For "discover": the shopping goal ("breakfast", "guests"), from a fixed list. */
  objective: z.enum(OBJECTIVE_IDS).nullable().default(null),
  /** For "discover" (or "add"/"recipe"): stated preferences, from a fixed list. */
  preferences: z.array(z.enum(PREFERENCE_IDS)).max(6).default([]),
  /** A spending limit in rupees ("under 500", "only have 300"). Never a price of a product. */
  budget_rupees: z.number().int().positive().max(100_000).nullable().default(null),
  /** The shopper said the budget must also cover delivery / fees. */
  budget_includes_fees: z.boolean().default(false),
});

export type LlmIntent = z.infer<typeof llmIntentSchema>;
export type LlmItem = z.infer<typeof llmItemSchema>;

const nullable = (type: string) => ({ type: [type, "null"] });

/** The same shape as JSON Schema, for Groq strict structured output (all keys required). */
export const llmIntentJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "action",
    "items",
    "dish",
    "servings",
    "quantity",
    "target",
    "objective",
    "preferences",
    "budget_rupees",
    "budget_includes_fees",
  ],
  properties: {
    action: { type: "string", enum: [...LLM_ACTIONS] },
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "count", "amount", "unit"],
        properties: {
          name: { type: "string" },
          count: nullable("integer"),
          amount: nullable("number"),
          unit: { type: ["string", "null"], enum: [...LLM_UNITS, null] },
        },
      },
    },
    dish: nullable("string"),
    servings: nullable("integer"),
    quantity: nullable("integer"),
    target: nullable("string"),
    objective: { type: ["string", "null"], enum: [...OBJECTIVE_IDS, null] },
    preferences: { type: "array", items: { type: "string", enum: [...PREFERENCE_IDS] } },
    budget_rupees: nullable("integer"),
    budget_includes_fees: { type: "boolean" },
  },
} as const;

/** English words the deterministic objective reader understands, per objective / preference. */
const OBJECTIVE_PHRASE: Record<ObjectiveId, string> = Object.fromEntries(
  OBJECTIVE_IDS.map((id) => [id, OBJECTIVE_TERMS[id].terms[0]!]),
) as Record<ObjectiveId, string>;
const PREFERENCE_PHRASE: Record<PreferenceId, string> = {
  "high-protein": "high protein",
  healthy: "healthy",
  vegetarian: "vegetarian",
  "non-vegetarian": "non veg",
  kerala: "kerala style",
  tamil: "tamil style",
};

/** "high protein breakfast under 500 rupees including fees for 4" */
function objectivePhrase(intent: LlmIntent): string | null {
  const parts = [
    ...intent.preferences.map((p) => PREFERENCE_PHRASE[p]),
    intent.objective ? OBJECTIVE_PHRASE[intent.objective] : "",
    intent.budget_rupees ? `under ${intent.budget_rupees} rupees` : "",
    intent.budget_rupees && intent.budget_includes_fees ? "including fees" : "",
    intent.servings ? `for ${intent.servings}` : "",
  ].filter(Boolean);
  if (!intent.objective && !intent.budget_rupees) return null;
  return parts.join(" ");
}

/** Keeps letters (any script), digits, spaces, hyphens and apostrophes. */
function clean(text: string | null | undefined): string {
  return (text ?? "")
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

function itemPhrase(item: LlmItem): string {
  const n = clean(item.name);
  if (!n) return "";
  const measure = item.amount !== null && item.unit !== null ? `${item.amount}${item.unit}` : "";
  if (item.count !== null && measure) return `${item.count} packets ${measure} ${n}`;
  if (measure) return `${measure} ${n}`;
  if (item.count !== null) return `${item.count} ${n}`;
  return n;
}

/**
 * Validated intent → English utterance the deterministic parser understands. Returns null when the
 * model found nothing to act on; the caller then interprets the original words unchanged.
 */
export function toCanonicalUtterance(intent: LlmIntent): string | null {
  const items = intent.items.map(itemPhrase).filter(Boolean);
  const target = clean(intent.target);
  switch (intent.action) {
    case "add":
      return items.length > 0 ? items.join(", ") : null;
    case "recipe": {
      const dish = clean(intent.dish);
      if (!dish) return items.length > 0 ? items.join(", ") : null;
      return intent.servings ? `make ${dish} for ${intent.servings} people` : `make ${dish}`;
    }
    case "remove":
      return target || items[0] ? `remove ${target || clean(intent.items[0]!.name)}` : null;
    case "set_quantity":
      return intent.quantity ? `make it ${intent.quantity}` : null;
    case "change_size": {
      const item = intent.items[0];
      return item?.amount != null && item.unit ? `make it ${item.amount}${item.unit}` : null;
    }
    case "other_one":
      return "the other one";
    case "reject":
      return "not that one";
    case "affirm":
      return "yes";
    case "deny":
      return "no";
    case "clear_cart":
      return "clear cart";
    case "browse":
      return target ? `show ${target}` : null;
    case "discover":
      return objectivePhrase(intent);
    case "not_grocery":
    case "unclear":
      return null;
  }
}

/** Request body of POST /api/intent. */
/** Reply kinds the client may report as context (the assistant reply union's discriminants). */
export const REPLY_KINDS = [
  "search",
  "fuzzy",
  "type-required",
  "out-of-stock",
  "multi-item",
  "discover",
  "recipe",
  "no-match",
  "message",
] as const;

/** Strict: unknown keys are rejected, every string is bounded, nothing free-form beyond `text`. */
export const intentRequestSchema = z
  .object({
    text: z.string().trim().min(1).max(500),
    /** Compact conversation context for follow-ups: names already in the cart, last reply kind. */
    context: z
      .object({
        cart: z.array(z.string().trim().max(120)).max(50).default([]),
        lastReplyKind: z.enum(REPLY_KINDS).nullable().default(null),
      })
      .strict()
      .default({ cart: [], lastReplyKind: null }),
  })
  .strict();

/** Largest JSON body /api/intent reads (500 chars of text + 50 × 120 chars of cart, UTF-8). */
export const MAX_INTENT_BODY_BYTES = 32 * 1024;

export type IntentRequest = z.infer<typeof intentRequestSchema>;

export const FALLBACK_REASONS = [
  "disabled",
  "missing-key",
  "bad-request",
  "timeout",
  "rate-limited",
  "upstream-error",
  "network-error",
  "invalid-output",
] as const;
export type FallbackReason = (typeof FALLBACK_REASONS)[number];

/**
 * Request facts for observability: no prompt, completion or text. Token counts are present only
 * when Groq reported them.
 */
export type IntentMeta = {
  model: string;
  latencyMs: number;
  httpStatus: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
};

export type IntentResponse =
  | { ok: true; intent: LlmIntent; canonical: string | null; model: string; meta?: IntentMeta }
  | { ok: false; reason: FallbackReason; meta?: IntentMeta };
