import { z } from "zod";

import { imageSchema } from "./catalog";
import { INTENT_CATEGORIES, OBJECTIVE_IDS } from "@/domain/shopping/objectives";

/**
 * Assistant contracts. A reply describes WHAT was understood and what to show; the UI decides HOW.
 * Implemented today by the deterministic engine (services/adapters/assistant-engine.ts).
 *
 * Rules the contract encodes:
 * - `variantId: null` means the size was NOT resolved; the UI must ask, never guess.
 * - Product additions are proposals (offers). The cart changes only when the user confirms, or
 *   through `cartOps`, which reference lines that already exist in the cart and are re-validated
 *   against the catalog before they are applied.
 */
export const richTextSchema = z.array(z.object({ text: z.string(), bold: z.boolean().optional() }));

export const offerSchema = z.object({
  productId: z.string(),
  variantId: z.string().nullable(),
  typeId: z.string().nullable().default(null),
  quantity: z.number().int().positive(),
  /** Why the size is what it is ("2 × 1kg for 2kg"), or why it could not be resolved. */
  note: z.string().optional(),
});

export const reviewItemSchema = z.object({
  id: z.string(),
  /** What the user asked for, as a title ("Rice", "Dal", "Dragon Fruit Juice"). */
  label: z.string(),
  status: z.enum(["ready", "choose", "out-of-stock", "not-found"]),
  /** Products the user can choose between (empty when not found). */
  candidates: z.array(z.string()),
  /** Pre-selected product and size, when the request resolved them. */
  productId: z.string().nullable(),
  variantId: z.string().nullable(),
  quantity: z.number().int().positive(),
  /** Per candidate: the size and pack count implied by the request (null = user chooses). */
  suggestions: z
    .record(
      z.string(),
      z.object({ variantId: z.string().nullable(), quantity: z.number().int().positive() }),
    )
    .default({}),
  note: z.string().optional(),
});

export const cartOpSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("set-quantity"),
    productId: z.string(),
    variantId: z.string(),
    typeId: z.string().optional(),
    quantity: z.number().int().nonnegative(),
  }),
  z.object({ op: z.literal("remove-product"), productId: z.string() }),
  z.object({
    op: z.literal("change-variant"),
    productId: z.string(),
    fromVariantId: z.string(),
    toVariantId: z.string(),
    typeId: z.string().optional(),
  }),
]);

export const suggestionSchema = z.object({
  label: z.string(),
  categoryId: z.string(),
  /** Utterance sent when the suggestion is pressed. */
  query: z.string(),
});

/** A choice offered for a shopping objective ("breakfast"): pressing it sends `query`. */
export const discoveryChoiceSchema = z.object({
  kind: z.enum(["recipe", "products", "category", "objective"]),
  /** Recipe, family, category or objective id (for analytics and tests; never shown). */
  id: z.string(),
  label: z.string(),
  query: z.string(),
  image: imageSchema.nullable(),
  note: z.string().optional(),
});

export const intentCategorySchema = z.enum(INTENT_CATEGORIES);

export const assistantReplySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("search"),
    message: richTextSchema,
    offers: z.array(offerSchema).min(1),
    /** Follow-up side effect on existing lines ("the other one" removes the first choice). */
    cartOps: z.array(cartOpSchema).default([]),
  }),
  z.object({
    kind: z.literal("fuzzy"),
    message: richTextSchema,
    heard: z.string(),
    candidates: z.array(offerSchema).min(1),
  }),
  z.object({ kind: z.literal("type-required"), message: richTextSchema, offer: offerSchema }),
  z.object({
    kind: z.literal("out-of-stock"),
    message: richTextSchema,
    unavailable: offerSchema,
    substitute: offerSchema.nullable(),
  }),
  z.object({
    kind: z.literal("multi-item"),
    message: richTextSchema,
    items: z.array(reviewItemSchema).min(1),
    /** Set when the list was built for a shopping objective or budget, not named items. */
    objective: z.enum(OBJECTIVE_IDS).nullable().optional(),
    category: intentCategorySchema.optional(),
  }),
  z.object({
    kind: z.literal("discover"),
    message: richTextSchema,
    objective: z.enum(OBJECTIVE_IDS).nullable(),
    category: intentCategorySchema,
    /** Empty when nothing fits: the message then asks a question instead. */
    choices: z.array(discoveryChoiceSchema).max(8),
  }),
  z.object({
    kind: z.literal("recipe"),
    message: richTextSchema,
    recipeId: z.string(),
    servings: z.number().int().positive(),
    /** Ingredient ids the user has said they already have (excluded) or need (included). */
    include: z.array(z.string()).default([]),
  }),
  z.object({
    kind: z.literal("no-match"),
    message: richTextSchema,
    query: z.string(),
    suggestion: suggestionSchema.nullable(),
  }),
  z.object({
    kind: z.literal("message"),
    message: richTextSchema,
    cartOps: z.array(cartOpSchema).default([]),
    /** Answer to a recipe kit's pantry question: ingredient ids to select or clear. */
    recipeUpdate: z.object({ select: z.array(z.string()), clear: z.array(z.string()) }).optional(),
  }),
]);

export type RichText = z.infer<typeof richTextSchema>;
export type Offer = z.infer<typeof offerSchema>;
export type OfferInput = z.input<typeof offerSchema>;
export type ReviewItem = z.infer<typeof reviewItemSchema>;
export type DiscoveryChoice = z.infer<typeof discoveryChoiceSchema>;
export type ReviewItemInput = z.input<typeof reviewItemSchema>;
export type CartOp = z.infer<typeof cartOpSchema>;
export type AssistantReply = z.infer<typeof assistantReplySchema>;
export type AssistantReplyInput = z.input<typeof assistantReplySchema>;
export type AssistantReplyKind = AssistantReply["kind"];

/**
 * Conversation context for follow-ups ("make it three", "the other one", "remove onions").
 * Built by the UI from the conversation and cart stores; the engine never reads stores itself.
 */
export type AssistantContext = {
  lastReply?: AssistantReply | undefined;
  /** UI state of the last reply (e.g. which fuzzy candidate was chosen). */
  lastChoice?: string | undefined;
  /** Most recently added or changed cart line. */
  focus?: { productId: string; variantId: string; typeId?: string | undefined } | undefined;
  cart?: readonly {
    productId: string;
    variantId: string;
    typeId?: string | undefined;
    quantity: number;
    name: string;
  }[];
  /** The most recent recipe reply still open in the conversation. */
  openRecipe?: { recipeId: string; pantryAsked: string[] } | undefined;
};
