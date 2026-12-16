// SHOWCASE SUBSTITUTION (see SNAPSHOT.md): cases that need the withheld catalogue packages are
// declared with itWithPackages and reported as skipped; their assertions are unchanged.
import { beforeEach, describe, expect, it } from "vitest";

import type { CartLine } from "@/domain/cart";
import { parseIntent } from "@/domain/intent/parse";
import { initialUi } from "@/features/conversation/use-submit-utterance";
import { kitRows, kitTotal } from "@/features/recipe-basket/kit";
import { services } from "@/services";
import type { AssistantContext, AssistantReply } from "@/services/contracts/assistant";
import { CheckoutError, deliveryDetailsSchema, phoneSchema } from "@/services/contracts/checkout";
import { itWithPackages, splitByPackages } from "./helpers/catalog-packages";

const { assistant, catalog, checkout } = services;

const cartLine = (
  productId: string,
  variantId: string,
  quantity: number,
  typeId?: string,
): CartLine => ({
  ...catalog.toCartLine(productId, variantId, typeId)!,
  quantity,
});
const ask = (text: string, context: Partial<AssistantContext> = {}) =>
  assistant.interpret(text, { cart: [], ...context } as AssistantContext);
const offers = (reply: AssistantReply) =>
  reply.kind === "search"
    ? reply.offers.map((o) => [o.productId, o.variantId, o.quantity])
    : reply.kind;

beforeEach(() => {
  catalog.setStockOverride("aavin-milk", undefined);
  checkout.resetMockOrders();
});

describe("assistant routing (deterministic, catalog-driven)", () => {
  const [ROUTES, ROUTES_WITH_PACKAGES] = splitByPackages(
    [
      ["Rendu packet Aavin milk and one small Boost add pannu.", "search"],
      ["Add Avon milk", "fuzzy"],
      ["Add Aavin milk", "type-required"],
      ["I need my monthly groceries: 5kg rice, 2kg dal, 1L oil, and some milk,", "multi-item"],
      ["4 people ku chicken biryani panom", "recipe"],
      ["Add kiwi juice", "no-match"],
      ["Add dragon fruit juice", "search"],
      ["Sambar vegetables for 4 people", "recipe"],
    ] as const,
    ["Add dragon fruit juice"],
  );
  const routesTo = (text: string, kind: string) => {
    expect(ask(text).kind).toBe(kind);
  };
  it.each(ROUTES)("%s → %s", routesTo);
  itWithPackages.each(ROUTES_WITH_PACKAGES)("%s → %s", routesTo);

  it("“Rendu packet Aavin milk and one small Boost” → 2 × Aavin 500ml + 1 × Boost 17g, sizes from catalog aliases", () => {
    expect(offers(ask("Rendu packet Aavin milk and one small Boost"))).toEqual([
      ["aavin-milk", "500ml", 2],
      ["boost", "17g", 1],
    ]);
  });

  it("does not assume a brand for generic requests: every family option is offered without a size", () => {
    for (const [text, family] of [
      ["rice", "rice"],
      ["oil", "cooking-oil"],
      ["milk", "milk"],
    ] as const) {
      const reply = ask(text);
      expect(reply.kind).toBe("search");
      if (reply.kind !== "search") continue;
      expect(reply.offers.length).toBe(Math.min(12, catalog.productsInFamily(family).length));
      for (const o of reply.offers) {
        const product = catalog.getProduct(o.productId);
        if (product.variants.length > 1) expect(o.variantId).toBeNull();
      }
    }
  });

  it("resolves an exact brand + size and prefers the brand over a shared variety word", () => {
    expect(offers(ask("india gate basmati 1kg"))).toEqual([["india-gate-basmati", "1kg", 1]]);
    expect(offers(ask("add one litre amul milk"))).toEqual([["amul-milk", "1 litre", 1]]);
  });

  it("never invents a size the catalog doesn't sell", () => {
    const reply = ask("Add 2 kg Sona Masoori rice");
    expect(reply.kind === "search" && reply.offers[0]?.variantId).toBeNull();
  });

  it("covers a measured quantity with whole packs and says so", () => {
    const reply = ask("2 kg onions");
    expect(reply.kind === "search" && reply.offers[0]).toMatchObject({
      variantId: "1kg",
      quantity: 2,
    });
  });

  it("splits a monthly list into four items, none silently resolved", () => {
    const reply = ask("I need my monthly groceries: 5kg rice, 2kg dal, 1L oil, and some milk,");
    expect(reply.kind).toBe("multi-item");
    if (reply.kind !== "multi-item") return;
    expect(reply.items.map((i) => [i.label, i.status])).toEqual([
      ["Rice", "choose"],
      ["Dal", "choose"],
      ["Cooking oil", "choose"],
      ["Milk", "choose"],
    ]);
    expect(reply.items.every((i) => i.productId === null)).toBe(true);
    expect(reply.items[1]?.suggestions["toor-dal"]).toEqual({ variantId: "1kg", quantity: 2 });
  });

  itWithPackages("dragon fruit juice: catalog first, then category, then clarification", () => {
    const found = ask("Add dragon fruit juice");
    expect(found.kind === "search" && catalog.getProduct(found.offers[0]!.productId).name).toMatch(
      /Dragon Fruit Juice Drink/,
    );
    const juice = ask("Add kiwi juice");
    expect(juice.kind === "no-match" && juice.suggestion?.categoryId).toBe("beverages");
    // Nonsense with no catalogue word nearby ("plork" became one letter from "pork").
    const unknown = ask("Add xyzzy qwfjv");
    expect(unknown.kind === "no-match" && unknown.suggestion).toBeNull();
  });

  it("offers an in-stock substitute from catalog data when Aavin is out of stock", () => {
    catalog.setStockOverride("aavin-milk", false);
    const reply = ask("Add Aavin milk");
    expect(reply.kind).toBe("out-of-stock");
    if (reply.kind !== "out-of-stock") return;
    const sub = catalog.getProduct(reply.substitute!.productId);
    expect(sub.familyId).toBe("milk");
    expect(catalog.isProductAvailable(sub)).toBe(true);
  });

  it("reads recipe servings and asks about pantry items from recipe data", () => {
    const reply = ask("4 people ku chicken biryani panom");
    expect(reply.kind === "recipe" && reply.servings).toBe(4);
    expect(reply.message.map((m) => m.text).join("")).toMatch(/rice and oil/);
  });
});

describe("follow-ups mutate the cart only through validated cart ops", () => {
  const amul = cartLine("amul-milk", "1 litre", 1);
  const onions = cartLine("onions", "1kg", 2);
  const context = (lastText: string, extra: Partial<AssistantContext> = {}) => ({
    lastReply: ask(lastText),
    cart: [amul, onions],
    focus: { productId: amul.productId, variantId: amul.variantId },
    ...extra,
  });

  it("“Make it three”", () => {
    const reply = ask("Make it three", context("add one litre amul milk"));
    expect(reply.kind === "message" && reply.cartOps).toEqual([
      { op: "set-quantity", productId: "amul-milk", variantId: "1 litre", quantity: 3 },
    ]);
  });
  it("“Remove onions”", () => {
    const reply = ask("Remove onions", context("add one litre amul milk"));
    expect(reply.kind === "message" && reply.cartOps).toEqual([
      { op: "remove-product", productId: "onions" },
    ]);
  });
  it("“One litre instead” / “half litre instead”", () => {
    expect(ask("One litre instead", context("add one litre amul milk")).message[0]?.text).toMatch(
      /already 1 litre/,
    );
    const reply = ask("half litre instead", context("add one litre amul milk"));
    expect(reply.kind === "message" && reply.cartOps).toEqual([
      {
        op: "change-variant",
        productId: "amul-milk",
        fromVariantId: "1 litre",
        toVariantId: "500ml",
      },
    ]);
  });
  it("“The other one” and “No, not that product” after a fuzzy choice switch to the other candidate", () => {
    for (const text of ["The other one", "No, not that product"]) {
      const reply = ask(
        text,
        context("Add Avon milk", { lastChoice: "aavin-milk", focus: undefined }),
      );
      expect(offers(reply)).toEqual([["amul-milk", null, 1]]);
    }
  });
  it("asks instead of guessing when the target is unclear", () => {
    const reply = ask("Make it three", { cart: [amul, onions] });
    expect(reply.kind === "message" && reply.cartOps).toEqual([]);
  });
  it("clamps to stock", () => {
    const reply = ask("Make it 99", context("add one litre amul milk"));
    expect(reply.kind === "message" && reply.cartOps[0]).toMatchObject({ op: "set-quantity" });
    if (reply.kind === "message" && reply.cartOps[0]?.op === "set-quantity") {
      expect(reply.cartOps[0].quantity).toBeLessThanOrEqual(20);
    }
  });
  it("parses Tamil-English number words and removals", () => {
    expect(parseIntent("moonu podu")).toMatchObject({ kind: "set-quantity", count: 3 });
    // "venam" is also Malayalam "want": still a removal, flagged so an empty cart reads it as a request.
    expect(parseIntent("onion venam")).toMatchObject({ kind: "remove", phrase: "onion" });
  });
});

describe("recipe kit", () => {
  it("reproduces the Figma kit total (₹332) from catalog prices and recipe requirements", () => {
    const reply = ask("4 people ku chicken biryani panom");
    if (reply.kind !== "recipe") throw new Error("expected recipe");
    const recipe = catalog.getRecipe(reply.recipeId);
    const rows = kitRows(recipe, initialUi(reply));
    expect(kitTotal(rows).total).toBe(33200);
    expect(rows.filter((r) => r.selected).map((r) => r.ingredient.id)).not.toContain("rice");
  });
  it("scales requirements and packs with servings", () => {
    const reply = ask("4 people ku chicken biryani panom");
    if (reply.kind !== "recipe") throw new Error("expected recipe");
    const recipe = catalog.getRecipe(reply.recipeId);
    const chicken = (servings: number) =>
      kitRows(recipe, { ...initialUi(reply), servings }).find(
        (r) => r.ingredient.id === "chicken",
      )!;
    expect(chicken(4).requirement).toEqual({ value: 1, unit: "kg" });
    expect(chicken(8).requirement).toEqual({ value: 2, unit: "kg" });
    expect(chicken(8).price).toBeGreaterThan(chicken(4).price);
  });
});

describe("checkout", () => {
  const delivery = { address: "12, Kodambakkam, Chennai", phone: "9876543210" };
  const lines = [{ productId: "aavin-milk", variantId: "500ml", typeId: "blue", quantity: 2 }];

  it("validates Indian mobile numbers and addresses", () => {
    expect(phoneSchema.parse("98765 43210")).toBe("9876543210");
    expect(phoneSchema.parse("+91 98765 43210")).toBe("9876543210");
    expect(phoneSchema.safeParse("12345").success).toBe(false);
    expect(phoneSchema.safeParse("5876543210").success).toBe(false);
    expect(
      deliveryDetailsSchema.safeParse({ address: "  12  ", phone: "9876543210" }).success,
    ).toBe(false);
  });
  it("re-prices from the catalog and places one order per request id", async () => {
    const expectedTotal = checkout.quote(lines).total;
    const request = {
      requestId: "req-00000001",
      lines,
      delivery,
      expectedTotal,
      eta: { min: 15, max: 25 },
    };
    const first = await checkout.placeOrder(request);
    const again = await checkout.placeOrder(request);
    expect(first).toEqual({
      orderId: "DEMO-9042",
      eta: { min: 15, max: 25 },
      total: expectedTotal,
      simulated: true,
    });
    expect(again).toEqual(first);
  });
  it("rejects a total the client computed differently", async () => {
    await expect(
      checkout.placeOrder({
        requestId: "req-00000002",
        lines,
        delivery,
        expectedTotal: 100,
        eta: { min: 15, max: 25 },
      }),
    ).rejects.toMatchObject({ code: "price-changed" });
  });
  it("rejects empty orders, unknown items, missing types and short stock", async () => {
    const place = (l: typeof lines) =>
      checkout.placeOrder({
        requestId: `req-${Math.random()}`,
        lines: l,
        delivery,
        expectedTotal: 0,
        eta: { min: 15, max: 25 },
      });
    await expect(place([])).rejects.toThrow();
    await expect(
      place([{ productId: "nope", variantId: "1", typeId: "", quantity: 1 }]),
    ).rejects.toBeInstanceOf(CheckoutError);
    await expect(
      place([{ productId: "aavin-milk", variantId: "500ml", typeId: "", quantity: 1 }]),
    ).rejects.toMatchObject({ code: "invalid" });
    catalog.setStockOverride("aavin-milk", false);
    await expect(place(lines)).rejects.toMatchObject({ code: "out-of-stock" });
  });
});

describe("catalog", () => {
  it("every product and variant image is a local asset", () => {
    for (const product of catalog.listProducts()) {
      if (product.image) expect(product.image.src).toMatch(/^\/(catalog|figma)\//);
      for (const v of product.variants)
        if (v.image) expect(v.image.src).toMatch(/^\/(catalog|figma)\//);
    }
  });
  it("all prices are integer paise and stock is a non-negative integer", () => {
    for (const product of catalog.listProducts()) {
      for (const v of product.variants) {
        expect(Number.isInteger(v.pricePaise) && v.pricePaise > 0).toBe(true);
        expect(Number.isInteger(v.stock) && v.stock >= 0).toBe(true);
      }
    }
  });
  it("refuses to build a cart line from unknown or incomplete input", () => {
    expect(() => catalog.toCartLine("aavin-milk", "9 litres")).toThrow();
    expect(() => catalog.toCartLine("aavin-milk", "500ml")).toThrow(/type/);
    expect(() =>
      catalog.toCartLine(
        "chicken",
        catalog.getProduct("chicken").variants[0]!.id,
        undefined,
        "Raw",
      ),
    ).toThrow();
  });
});
