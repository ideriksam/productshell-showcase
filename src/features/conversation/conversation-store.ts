"use client";

import { create } from "zustand";

import type { AssistantReply } from "@/services/contracts/assistant";

/** View state of one assistant reply. Kept in the store so every state is reproducible. */
export type ExchangeUi = {
  /** search / type-required / fuzzy: size and type chosen per product */
  variantByProduct?: Record<string, string>;
  typeByProduct?: Record<string, string>;
  /** fuzzy: the confirmed candidate */
  fuzzyChoice?: string;
  /** Product whose packaging-type popover is open. */
  typePopoverFor?: string | undefined;
  /** Feedback after an action that could not complete (e.g. stock ran out). */
  notice?: string | undefined;
  /** out-of-stock */
  declined?: boolean;
  substituted?: boolean;
  /** multi-item review carousel */
  reviewOpen?: boolean;
  reviewIndex?: number;
  reviewSelection?: Record<string, { productId: string | null; variantId: string | null }>;
  reviewQuantity?: Record<string, number>;
  confirmed?: string[];
  /** recipe kit */
  servings?: number;
  /** Ingredient ids ticked in the kit (a selection, not the cart). */
  recipeSelected?: string[];
  recipeBrand?: Record<string, string>;
  recipeVariant?: Record<string, string>;
  recipeAdded?: boolean;
  /**
   * Exactly what this kit last put in the cart (line ref + packs), so the kit stays editable after
   * adding: "Update cart" removes these and adds the current selection.
   */
  recipeInCart?: {
    productId: string;
    variantId: string;
    preparation?: string | undefined;
    packs: number;
  }[];
  pantryAnswered?: boolean;
  activeIngredient?: string | undefined;
  detailIngredient?: string | null;
  preparation?: Record<string, string>;
  recipeClosed?: boolean;
};

export type Exchange = {
  id: string;
  userText: string;
  reply: AssistantReply;
  ui: ExchangeUi;
};

type ConversationState = {
  exchanges: Exchange[];
  append: (userText: string, reply: AssistantReply, ui?: ExchangeUi) => string;
  updateUi: (id: string, patch: Partial<ExchangeUi>) => void;
  reset: (exchanges?: Exchange[]) => void;
};

let counter = 0;

export const useConversationStore = create<ConversationState>()((set) => ({
  exchanges: [],
  append: (userText, reply, ui = {}) => {
    counter += 1;
    const id = `x${counter}`;
    set((s) => ({ exchanges: [...s.exchanges, { id, userText, reply, ui }] }));
    return id;
  },
  updateUi: (id, patch) =>
    set((s) => ({
      exchanges: s.exchanges.map((x) => (x.id === id ? { ...x, ui: { ...x.ui, ...patch } } : x)),
    })),
  reset: (exchanges = []) => set({ exchanges }),
}));
