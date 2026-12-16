"use client";

import { analytics } from "@/services/analytics";
import { useMemo, useSyncExternalStore } from "react";
import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import {
  addToCart,
  cartTotals,
  removeProduct,
  replaceLine,
  sameLine,
  setLineQuantity,
  type CartLine,
  type LineRef,
} from "@/domain/cart";
import { services } from "@/services";
import type { CartOp } from "@/services/contracts/assistant";

type AddResult = "added" | "out-of-stock" | "invalid";

type CartState = {
  lines: CartLine[];
  sheetOpen: boolean;
  /** Most recently added or changed line: the target of "make it three" / "one litre instead". */
  focus: LineRef | null;
  /** Adds packs of a catalog variant. The only way a line enters the cart. */
  add: (ref: LineRef, quantity?: number) => AddResult;
  setQuantity: (ref: LineRef, quantity: number) => void;
  removeProduct: (productId: string) => void;
  /** Swaps a line to another variant / product of the catalog, keeping its quantity. */
  replace: (from: LineRef, to: LineRef) => AddResult;
  applyOps: (ops: readonly CartOp[]) => void;
  clear: () => void;
  setSheetOpen: (open: boolean) => void;
  /** Re-validates every line against the catalog (prices, stock, discontinued items). */
  revalidate: () => void;
};

function buildLine(ref: LineRef) {
  try {
    return services.catalog.toCartLine(ref.productId, ref.variantId, ref.typeId, ref.preparation);
  } catch {
    return undefined;
  }
}

/**
 * What survives a reload: stable catalog ids and quantities only. Names, prices, images and
 * labels are rebuilt from the catalog on restore, so stale or tampered values are never trusted.
 */
const storedCartSchema = z.object({
  lines: z
    .array(
      z.object({
        productId: z.string().min(1),
        variantId: z.string().min(1),
        typeId: z.string().nullish(),
        preparation: z.string().nullish(),
        quantity: z.number().int().positive(),
      }),
    )
    .max(200),
});
type StoredCart = z.infer<typeof storedCartSchema>;

/** Rebuilds validated cart lines from stored refs; unknown or unavailable items are dropped. */
export function restoreCart(stored: unknown): CartLine[] {
  const parsed = storedCartSchema.safeParse(stored);
  if (!parsed.success) return [];
  let lines: CartLine[] = [];
  for (const ref of parsed.data.lines) {
    const line = buildLine({
      productId: ref.productId,
      variantId: ref.variantId,
      typeId: ref.typeId ?? undefined,
      preparation: ref.preparation ?? undefined,
    });
    if (line) lines = addToCart(lines, line, ref.quantity);
  }
  return lines;
}

/** Cart persisted to localStorage (demo only, no account sync). Hydrated after mount. */
export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      lines: [],
      sheetOpen: false,
      focus: null,
      add: (ref, quantity = 1) => {
        const line = buildLine(ref);
        if (line === undefined) return "invalid";
        if (line === null) return "out-of-stock";
        set((s) => ({ lines: addToCart(s.lines, line, quantity), focus: ref }));
        analytics.capture("product_added_to_cart", {
          product_id: line.productId,
          category_id: services.catalog.findProduct(line.productId)?.categoryId ?? "unknown",
          variant_id: line.variantId,
          quantity,
          price_paise: line.unitPrice,
          surface: "assistant",
        });
        return "added";
      },
      setQuantity: (ref, quantity) =>
        set((s) => ({
          lines: setLineQuantity(s.lines, ref, quantity),
          focus: quantity > 0 ? ref : s.focus && sameLine(s.focus, ref) ? null : s.focus,
        })),
      removeProduct: (productId) =>
        set((s) => ({
          lines: removeProduct(s.lines, productId),
          focus: s.focus?.productId === productId ? null : s.focus,
        })),
      replace: (from, to) => {
        const line = buildLine(to);
        if (line === undefined) return "invalid";
        if (line === null) return "out-of-stock";
        set((s) => ({ lines: replaceLine(s.lines, from, line), focus: to }));
        return "added";
      },
      applyOps: (ops) => {
        for (const op of ops) {
          const state = get();
          if (op.op === "remove-product") state.removeProduct(op.productId);
          else if (op.op === "set-quantity")
            state.setQuantity(
              { productId: op.productId, variantId: op.variantId, typeId: op.typeId },
              op.quantity,
            );
          else
            state.replace(
              { productId: op.productId, variantId: op.fromVariantId, typeId: op.typeId },
              { productId: op.productId, variantId: op.toVariantId, typeId: op.typeId },
            );
        }
      },
      clear: () => set({ lines: [], focus: null }),
      setSheetOpen: (sheetOpen) => set({ sheetOpen }),
      revalidate: () =>
        set((s) => {
          const lines: CartLine[] = [];
          for (const line of s.lines) {
            const fresh = buildLine(line);
            if (!fresh) continue;
            const next = addToCart(lines, fresh, line.quantity);
            lines.splice(0, lines.length, ...next);
          }
          return { lines };
        }),
    }),
    {
      name: "productshell.cart.v2",
      storage: createJSONStorage(() => localStorage),
      version: 3,
      partialize: (s): StoredCart => ({
        lines: s.lines.map(({ productId, variantId, typeId, preparation, quantity }) => ({
          productId,
          variantId,
          typeId: typeId ?? null,
          preparation: preparation ?? null,
          quantity,
        })),
      }),
      // v2 stored whole lines; their ids and quantities are read the same way.
      migrate: (persisted) => persisted as StoredCart,
      merge: (persisted, current) => ({ ...current, lines: restoreCart(persisted) }),
      skipHydration: true,
    },
  ),
);

export function useCartTotals() {
  const lines = useCartStore((s) => s.lines);
  return useMemo(() => cartTotals(lines), [lines]);
}

/** Quantity of one exact line (product + variant + type) in the cart. */
export function useLineQuantity(ref: Partial<LineRef> | null) {
  return useCartStore((s) =>
    ref?.productId && ref.variantId
      ? (s.lines.find((l) => sameLine(l, ref as LineRef))?.quantity ?? 0)
      : 0,
  );
}

/**
 * True once the saved cart is known: restored, or restoring failed and the cart started empty
 * (see cart-restore.ts). Never stays false after a storage error. False during SSR.
 */
export function useCartHydrated() {
  return useSyncExternalStore(
    (onChange) => {
      const off = useCartStore.persist.onFinishHydration(onChange);
      const offStatus = subscribeRestore(onChange);
      return () => {
        off();
        offStatus();
      };
    },
    () => useCartStore.persist.hasHydrated() || restoreSettledFailed(),
    () => false,
  );
}

let restoreHooks: { subscribe: (cb: () => void) => () => void; failed: () => boolean } | null =
  null;
/** Wired by cart-restore.ts (avoids an import cycle). */
export function registerRestoreHooks(hooks: NonNullable<typeof restoreHooks>) {
  restoreHooks = hooks;
}
const subscribeRestore = (cb: () => void) => restoreHooks?.subscribe(cb) ?? (() => undefined);
const restoreSettledFailed = () => restoreHooks?.failed() ?? false;

/**
 * Successful cart quantity increases (an add or a + that the store accepted), counted only
 * after the saved cart is restored, so restoring on page load never counts. Drives the LT-03
 * add-to-cart glyph; the cart state itself never waits for it.
 */
let increases = 0;
let increasedAt = -Infinity;
const increaseListeners = new Set<() => void>();
const totalQuantity = (lines: readonly { quantity: number }[]) =>
  lines.reduce((n, l) => n + l.quantity, 0);
useCartStore.subscribe((state, prev) => {
  if (state.lines === prev.lines || !useCartStore.persist.hasHydrated()) return;
  if (totalQuantity(state.lines) <= totalQuantity(prev.lines)) return;
  increases += 1;
  increasedAt = typeof performance !== "undefined" ? performance.now() : 0;
  increaseListeners.forEach((listener) => listener());
});

export function useCartIncreases(): number {
  return useSyncExternalStore(
    (onChange) => {
      increaseListeners.add(onChange);
      return () => increaseListeners.delete(onChange);
    },
    () => increases,
    () => 0,
  );
}

/** ms since the last increase (Infinity if none): lets a pill mounted *by* an add still play. */
export function msSinceCartIncrease(): number {
  return typeof performance !== "undefined" ? performance.now() - increasedAt : Infinity;
}
