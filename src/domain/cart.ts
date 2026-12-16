import type { Paise } from "./money";

/**
 * Pure cart model. A line is one product variant (and packaging type, when the product has types);
 * quantity is the number of packs. "Items" in the UI is the total pack count
 * (Figma 1:973: 2 × Aavin + 1 × Boost = "3 Items").
 *
 * Lines are only created from catalog data (see features/cart/cart-store.ts), so name, label and
 * price always come from the catalog, never from user input.
 */
export type CartLine = {
  productId: string;
  variantId: string;
  /** Packaging type (Aavin Blue / Green / Purple pack), when the product has types. */
  typeId?: string | undefined;
  /** Preparation option (chicken cut), when the product offers one. */
  preparation?: string | undefined;
  name: string;
  variantLabel: string;
  unitPrice: Paise;
  quantity: number;
  /** Units available when the line was last validated against the catalog. */
  maxQuantity: number;
  image: { src: string; width: number; height: number } | null;
};

export type LineRef = {
  productId: string;
  variantId: string;
  typeId?: string | undefined;
  preparation?: string | undefined;
};

/** Per-line limit for a household order (demo rule). Stock may lower it further. */
export const MAX_LINE_QUANTITY = 20;

export const lineKey = (ref: LineRef) =>
  [ref.productId, ref.variantId, ref.typeId ?? "", ref.preparation ?? ""].join(":");

export const sameLine = (a: LineRef, b: LineRef) => lineKey(a) === lineKey(b);

export function lineTotal(line: Pick<CartLine, "unitPrice" | "quantity">): Paise {
  return line.unitPrice * line.quantity;
}

export function cartTotals(lines: readonly CartLine[]) {
  let itemCount = 0;
  let subtotal = 0;
  for (const line of lines) {
    itemCount += line.quantity;
    subtotal += lineTotal(line);
  }
  return { itemCount, subtotal };
}

export function clampQuantity(quantity: number, max = MAX_LINE_QUANTITY): number {
  if (!Number.isFinite(quantity)) return 0;
  return Math.max(0, Math.min(max, MAX_LINE_QUANTITY, Math.trunc(quantity)));
}

/** Adds `quantity` to an existing line or appends a new one. Returns a new array. */
export function addToCart(
  lines: readonly CartLine[],
  line: Omit<CartLine, "quantity">,
  quantity = 1,
): CartLine[] {
  const existing = lines.find((l) => sameLine(l, line));
  if (existing) {
    return setLineQuantity(lines, line, existing.quantity + quantity);
  }
  const q = clampQuantity(quantity, line.maxQuantity);
  return q > 0 ? [...lines, { ...line, quantity: q }] : [...lines];
}

/** Sets a line's quantity (clamped to stock); zero removes it. */
export function setLineQuantity(
  lines: readonly CartLine[],
  ref: LineRef,
  quantity: number,
): CartLine[] {
  const existing = lines.find((l) => sameLine(l, ref));
  if (!existing) return [...lines];
  const q = clampQuantity(quantity, existing.maxQuantity);
  if (q === 0) return lines.filter((l) => !sameLine(l, ref));
  return lines.map((l) => (sameLine(l, ref) ? { ...l, quantity: q } : l));
}

/** Removes every line of a product (any variant). */
export function removeProduct(lines: readonly CartLine[], productId: string): CartLine[] {
  return lines.filter((l) => l.productId !== productId);
}

/**
 * Replaces the line `from` with `next`, keeping its quantity (clamped to the new stock). If the
 * cart already holds `next`, the quantities merge.
 */
export function replaceLine(
  lines: readonly CartLine[],
  from: LineRef,
  next: Omit<CartLine, "quantity">,
): CartLine[] {
  const current = lines.find((l) => sameLine(l, from));
  if (!current) return [...lines];
  return addToCart(
    lines.filter((l) => !sameLine(l, from)),
    next,
    current.quantity,
  );
}
