import { beforeEach, describe, expect, it } from "vitest";

import { useCartStore } from "@/features/cart/cart-store";
import { services } from "@/services";

const store = () => useCartStore.getState();

beforeEach(() => {
  services.catalog.setStockOverride("aavin-milk", undefined);
  useCartStore.setState({ lines: [], focus: null, sheetOpen: false });
});

describe("cart store", () => {
  it("adds only catalog-validated lines with catalog prices", () => {
    expect(store().add({ productId: "boost", variantId: "17g" }, 2)).toBe("added");
    expect(store().lines[0]).toMatchObject({ unitPrice: 500, quantity: 2 });
    expect(store().add({ productId: "boost", variantId: "9kg" }, 1)).toBe("invalid");
    expect(store().add({ productId: "aavin-milk", variantId: "500ml" }, 1)).toBe("invalid");
    expect(store().lines).toHaveLength(1);
  });

  it("refuses out-of-stock items", () => {
    services.catalog.setStockOverride("aavin-milk", false);
    expect(store().add({ productId: "aavin-milk", variantId: "500ml", typeId: "blue" }, 1)).toBe(
      "out-of-stock",
    );
    expect(store().lines).toEqual([]);
  });

  it("applies follow-up cart ops and ignores ops for lines that are not in the cart", () => {
    store().add({ productId: "amul-milk", variantId: "1 litre" }, 1);
    store().applyOps([
      { op: "set-quantity", productId: "amul-milk", variantId: "1 litre", quantity: 3 },
      { op: "set-quantity", productId: "boost", variantId: "17g", quantity: 5 },
    ]);
    expect(store().lines.map((l) => [l.productId, l.quantity])).toEqual([["amul-milk", 3]]);
    store().applyOps([
      {
        op: "change-variant",
        productId: "amul-milk",
        fromVariantId: "1 litre",
        toVariantId: "500ml",
      },
    ]);
    expect(store().lines[0]).toMatchObject({ variantId: "500ml", quantity: 3, unitPrice: 3200 });
    store().applyOps([{ op: "remove-product", productId: "amul-milk" }]);
    expect(store().lines).toEqual([]);
  });

  it("revalidation drops items that went out of stock", () => {
    store().add({ productId: "aavin-milk", variantId: "500ml", typeId: "blue" }, 2);
    services.catalog.setStockOverride("aavin-milk", false);
    store().revalidate();
    expect(store().lines).toEqual([]);
  });
});
