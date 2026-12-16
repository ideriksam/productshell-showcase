import { describe, expect, it } from "vitest";

import {
  addToCart,
  cartTotals,
  clampQuantity,
  lineKey,
  MAX_LINE_QUANTITY,
  removeProduct,
  replaceLine,
  setLineQuantity,
  type CartLine,
} from "@/domain/cart";
import { formatMeasure, packsFor, scaleMeasure } from "@/domain/measure";
import { formatMoney, isPaise, rupees } from "@/domain/money";
import { priceOrder } from "@/domain/pricing";

const img = { src: "/x.webp", width: 1, height: 1 };
const line = (productId: string, variantId: string, unitPrice: number, maxQuantity = 50) => ({
  productId,
  variantId,
  name: productId,
  variantLabel: variantId,
  unitPrice,
  maxQuantity,
  image: img,
});
const aavin = line("aavin-milk", "500ml", rupees(30));
const boost = line("boost", "17g", rupees(5));

describe("money (integer paise)", () => {
  it("converts and formats", () => {
    expect(rupees(332)).toBe(33200);
    expect(formatMoney(33200)).toBe("₹332");
    expect(formatMoney(123450)).toBe("₹1,234.50");
    expect(isPaise(100)).toBe(true);
    expect(isPaise(1.5)).toBe(false);
  });
});

describe("cart", () => {
  it("counts items as the sum of quantities (Figma: 2 × Aavin + 1 × Boost = 3 Items, ₹65)", () => {
    const lines = addToCart(addToCart([], aavin, 2), boost, 1);
    expect(cartTotals(lines)).toEqual({ itemCount: 3, subtotal: 6500 });
  });
  it("merges repeated adds and clamps to the per-line limit and stock", () => {
    let lines: CartLine[] = addToCart([], aavin, 2);
    lines = addToCart(lines, aavin, 3);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.quantity).toBe(5);
    expect(clampQuantity(999)).toBe(MAX_LINE_QUANTITY);
    expect(clampQuantity(-3)).toBe(0);
    expect(clampQuantity(2.7)).toBe(2);
    expect(addToCart([], line("x", "1", 100, 3), 10)[0]?.quantity).toBe(3);
  });
  it("keeps packaging types and preparations as separate lines", () => {
    const blue = { ...aavin, typeId: "blue" };
    const green = { ...aavin, typeId: "green" };
    expect(addToCart(addToCart([], blue, 1), green, 1)).toHaveLength(2);
    expect(lineKey({ productId: "c", variantId: "1kg", preparation: "Curry Cut" })).not.toBe(
      lineKey({ productId: "c", variantId: "1kg", preparation: "Boneless" }),
    );
  });
  it("removes a line at quantity 0 and removes every line of a product", () => {
    expect(setLineQuantity(addToCart([], aavin, 1), aavin, 0)).toEqual([]);
    const two = addToCart(addToCart([], aavin, 1), line("aavin-milk", "1 litre", 6000), 1);
    expect(removeProduct(two, "aavin-milk")).toEqual([]);
  });
  it("replaces a variant keeping quantity, merging with an existing line", () => {
    const litre = line("aavin-milk", "1 litre", rupees(60));
    const lines = replaceLine(addToCart([], aavin, 2), aavin, litre);
    expect(lines).toEqual([expect.objectContaining({ variantId: "1 litre", quantity: 2 })]);
    const merged = replaceLine(addToCart(addToCart([], aavin, 2), litre, 1), aavin, litre);
    expect(merged).toEqual([expect.objectContaining({ variantId: "1 litre", quantity: 3 })]);
  });
});

describe("measures and packs", () => {
  const v = (amount: number, unit: "g" | "kg" | "ml" | "l") => ({
    measure: { value: amount, unit },
  });
  it("chooses the smallest pack that covers the requirement", () => {
    expect(packsFor({ value: 400, unit: "g" }, [v(1, "kg"), v(500, "g"), v(200, "g")])).toEqual({
      variant: v(500, "g"),
      packs: 1,
    });
  });
  it("uses several of the largest pack when none covers it", () => {
    expect(packsFor({ value: 2.5, unit: "kg" }, [v(500, "g"), v(1, "kg")])).toEqual({
      variant: v(1, "kg"),
      packs: 3,
    });
  });
  it("refuses to mix weight and volume", () => {
    expect(packsFor({ value: 1, unit: "l" }, [v(1, "kg")])).toBeNull();
  });
  it("scales and formats requirements for servings", () => {
    expect(formatMeasure(scaleMeasure({ value: 1, unit: "kg" }, 6 / 4))).toBe("1.5 kg");
    expect(formatMeasure({ value: 500, unit: "ml" })).toBe("500 ml");
  });
});

describe("pricing (Figma demo rules, paise)", () => {
  it("reproduces the Figma order summary for ₹332 (₹387 → ₹374, saving ₹13)", () => {
    expect(priceOrder(33200)).toMatchObject({
      deliveryFee: 2000,
      serviceFee: 2000,
      tax: 1500,
      grossTotal: 38700,
      discount: 1300,
      total: 37400,
      discountCode: "VOICE10",
    });
  });
  it("is zero for an empty cart", () => {
    expect(priceOrder(0).total).toBe(0);
  });
  it("always produces whole paise", () => {
    for (const subtotal of [1, 999, 12345, 33200, 1_000_001]) {
      const p = priceOrder(subtotal);
      for (const value of [p.tax, p.discount, p.total]) expect(Number.isInteger(value)).toBe(true);
    }
  });
});
