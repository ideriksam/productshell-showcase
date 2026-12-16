import { describe, expect, it } from "vitest";

import { phraseKey } from "@/domain/intent/text";
import { mergeDatasets } from "@/services/adapters/catalog-source";
import { SEED_CATALOG } from "@/services/adapters/seed-catalog";
import { catalogDatasetSchema } from "@/services/contracts/catalog";

const clone = () => structuredClone(SEED_CATALOG);

describe("catalog dataset validation", () => {
  it("accepts the seed catalog", () => {
    expect(catalogDatasetSchema.safeParse(SEED_CATALOG).success).toBe(true);
  });

  it("rejects broken references, duplicates and non-integer money", () => {
    const badFamily = clone();
    badFamily.products[0]!.familyId = "no-such-family";
    const dup = clone();
    dup.products.push(structuredClone(dup.products[0]!));
    const money = clone();
    money.products[0]!.variants[0]!.pricePaise = 12.5;
    const recipe = clone();
    recipe.recipes![0]!.ingredients[0]!.productIds = ["ghost"];
    for (const data of [badFamily, dup, money, recipe]) {
      expect(catalogDatasetSchema.safeParse(data).success).toBe(false);
    }
  });

  it("merges an expansion package without letting it override seed (Figma) products", () => {
    const extra = {
      version: "x1",
      categories: [],
      families: [],
      products: [
        { ...structuredClone(SEED_CATALOG.products[0]!), name: "Overridden" },
        { ...structuredClone(SEED_CATALOG.products[0]!), id: "new-product", aliases: [] },
      ],
    };
    const merged = catalogDatasetSchema.parse(mergeDatasets(SEED_CATALOG, extra));
    expect(merged.version).toBe(`${SEED_CATALOG.version}+x1`);
    expect(merged.products.find((p) => p.id === SEED_CATALOG.products[0]!.id)?.name).not.toBe(
      "Overridden",
    );
    expect(merged.products.some((p) => p.id === "new-product")).toBe(true);
  });

  it("indexes hundreds of products without slowing lookups", async () => {
    const catalog = await import("@/services/adapters/catalog");
    const base = SEED_CATALOG.products.find((p) => p.familyId === "rice")!;
    const many = Array.from({ length: 600 }, (_, i) => ({
      ...structuredClone(base),
      id: `bulk-rice-${i}`,
      brand: `Brand${i}`,
      aliases: [`brand${i}`],
    }));
    const data = catalogDatasetSchema.parse(
      mergeDatasets(SEED_CATALOG, {
        version: "bulk",
        categories: [],
        families: [],
        products: many,
      }),
    );
    const started = performance.now();
    catalog.replaceDataset(data);
    const built = performance.now() - started;
    try {
      expect(catalog.listProducts().length).toBeGreaterThan(600);
      expect(catalog.productsInFamily("rice").length).toBeGreaterThan(600);
      expect(catalog.getIndex().phrases.get(phraseKey("brand599"))?.length).toBeGreaterThan(0);
      expect(built).toBeLessThan(1000);
    } finally {
      catalog.replaceDataset(catalogDatasetSchema.parse(SEED_CATALOG));
    }
  });
});
