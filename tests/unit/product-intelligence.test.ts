// SHOWCASE SUBSTITUTION (see SNAPSHOT.md): cases that need the withheld catalogue packages are
// declared with itWithPackages and reported as skipped; their assertions are unchanged.
import { describe, expect, it } from "vitest";

import { fold } from "@/domain/intent/lexicon";
import { tokens } from "@/domain/intent/text";
import { productTitle } from "@/domain/product-title";
import { retrieve } from "@/services/adapters/retrieval";
import { services } from "@/services";
import type { AssistantReply } from "@/services/contracts/assistant";
import { itWithPackages, splitByPackages } from "./helpers/catalog-packages";

const { catalog, assistant } = services;

/** Every product id a reply proposes (offers, review candidates). */
function ids(reply: AssistantReply): string[] {
  if (reply.kind === "search") return reply.offers.map((o) => o.productId);
  if (reply.kind === "fuzzy") return reply.candidates.map((c) => c.productId);
  if (reply.kind === "multi-item") return reply.items.flatMap((i) => i.candidates);
  return [];
}
const familyOf = (reply: AssistantReply) =>
  new Set(ids(reply).map((id) => catalog.getProduct(id).familyId));

describe("understanding requests (catalogue-grounded)", () => {
  itWithPackages.each(["chappathi", "chapati", "chapathi", "chapatti", "roti"])(
    "%s → the chapati recipe, stated as not ready-made",
    (q) => {
      const reply = assistant.interpret(q);
      expect(reply.kind).toBe("recipe");
      if (reply.kind !== "recipe") return;
      expect(reply.recipeId).toBe("recipe-chapati");
      expect(reply.message.map((m) => m.text).join("")).toMatch(/don't stock ready-made chapati/);
    },
  );

  itWithPackages.each(["atta", "aata", "wheat flour", "godhumai maavu", "chapathi flour"])(
    "%s → whole wheat atta products, never other flours",
    (q) => {
      const reply = assistant.interpret(q);
      expect(reply.kind).toBe("search");
      expect([...familyOf(reply)]).toEqual(["fam-whole-wheat-atta"]);
    },
  );

  const [LOCAL_WORDS, LOCAL_WORDS_WITH_PACKAGES] = splitByPackages(
    [
      ["paal", "milk"],
      ["thayir", "curd"],
      ["dosa maavu", "fam-idli-dosa-batter"],
      ["dosa batter", "fam-idli-dosa-batter"],
      ["idly batter", "fam-idli-dosa-batter"],
      ["ragi maavu", "fam-ragi-flour"],
      ["kozhi", "chicken"],
      ["vengayam", "onion"],
    ] as const,
    ["dosa maavu", "dosa batter", "idly batter", "ragi maavu"],
  );
  const resolvesToFamily = (q: string, family: string) => {
    expect([...familyOf(assistant.interpret(q))]).toEqual([family]);
  };
  it.each(LOCAL_WORDS)("%s → %s", resolvesToFamily);
  itWithPackages.each(LOCAL_WORDS_WITH_PACKAGES)("%s → %s", resolvesToFamily);

  itWithPackages("several products in one sentence each resolve", () => {
    const reply = assistant.interpret("paneer, eggs and protein powder");
    expect(reply.kind).toBe("multi-item");
    if (reply.kind !== "multi-item") return;
    expect(reply.items.map((i) => i.label)).toEqual(["Paneer", "Eggs", "Protein powder"]);
  });

  itWithPackages("brand, quantity and size are read", () => {
    const reply = assistant.interpret("2 kg atta");
    expect(reply.kind).toBe("search");
    if (reply.kind !== "search") return;
    const offer = reply.offers[0]!;
    const variant = catalog.findVariant(catalog.getProduct(offer.productId), offer.variantId)!;
    expect(variant.measure.value * offer.quantity).toBe(2);
  });

  it("recipe requests with servings", () => {
    const reply = assistant.interpret("chicken biryani for four people");
    expect(reply).toMatchObject({ kind: "recipe", recipeId: "chicken-biryani", servings: 4 });
  });

  it("'fruits' means fruit, not fruit-flavoured drinks", () => {
    const reply = assistant.interpret("fruits");
    for (const id of ids(reply)) expect(catalog.getProduct(id).categoryId).not.toBe("beverages");
  });

  it("unknown products stay unknown (no invented match)", () => {
    expect(assistant.interpret("parotta").kind).toBe("no-match");
    expect(assistant.interpret("what is the weather").kind).toBe("message");
  });
});

describe("catalogue-wide properties", () => {
  const products = catalog.listProducts();

  it("every proposed id is a real catalogue product", () => {
    const qs = ["atta", "dosa maavu", "fruits", "wheat", "flour", "rice", "oil", "masala", "juice"];
    for (const q of qs)
      for (const id of ids(assistant.interpret(q))) expect(catalog.findProduct(id)).toBeDefined();
  });

  it("every product is found by its own name, and by a transliteration of it", () => {
    for (const p of products) {
      const words = tokens(p.name);
      expect(
        retrieve(words, { limit: 50 }).map((r) => r.product.id),
        p.name,
      ).toContain(p.id);
      // Doubled letters / aspirates are how spoken names get romanised differently.
      const respelt = words.map((w) =>
        /^[a-z]+$/.test(w) ? w.replace(/([aeiou])/, "$1$1").replace(/t(?!h)/, "th") : w,
      );
      expect(fold(respelt.join(" ").split(" ")[0]!)).toBe(fold(words[0]!));
      expect(
        retrieve(respelt, { limit: 50 }).map((r) => r.product.id),
        respelt.join(" "),
      ).toContain(p.id);
    }
  });
});

describe("product titles", () => {
  it("never repeat the brand (case- and punctuation-insensitive)", () => {
    for (const p of catalog.listProducts()) {
      const title = productTitle(p);
      if (p.brand) {
        const brand = p.brand.replace(/\W+$/, "").toLowerCase();
        expect(title.toLowerCase().split(brand).length - 1, title).toBeLessThanOrEqual(
          p.name.toLowerCase().split(brand).length - 1 || 1,
        );
      }
    }
    expect(productTitle({ brand: "Hatsun", name: "Hatsun Soft and Fresh Paneer" })).toBe(
      "Hatsun Soft and Fresh Paneer",
    );
    expect(productTitle({ brand: "AMUL.", name: "Amul Fresh Malai Paneer" })).toBe(
      "Amul Fresh Malai Paneer",
    );
    expect(productTitle({ brand: "India Gate", name: "Basmati rice" })).toBe(
      "India Gate Basmati rice",
    );
    expect(
      productTitle({ brand: "India Gate", name: "Basmati rice" }, { brandPosition: "after" }),
    ).toBe("Basmati rice · India Gate");
  });

  itWithPackages("cart lines use the same rule", () => {
    const line = catalog.toCartLine(
      "prd-hatsun-soft-and-fresh-paneer",
      catalog.getProduct("prd-hatsun-soft-and-fresh-paneer").variants[0]!.id,
    );
    expect(line?.name).toBe("Hatsun Soft and Fresh Paneer");
  });
});
