/**
 * SHOWCASE ADDITION (see SNAPSHOT.md).
 *
 * The production catalogue merges two supplied packages (expansion and regional fresh food) on top
 * of the seed. Those packages are not distributed with this snapshot, so the importer outputs in
 * src/config are in their production "rejected" state and the app falls back to the seed.
 *
 * This file exercises the same production merge code against a minimal, independently authored
 * synthetic package. The products, prices and aliases below are invented test data; they do not
 * describe real listings.
 */
import { describe, expect, it } from "vitest";

import { mergeExpansion, type ExpansionFile } from "@/services/adapters/catalog-expansion";
import { CATALOG_SOURCE, loadCatalogDataset } from "@/services/adapters/catalog-source";
import { SEED_CATALOG } from "@/services/adapters/seed-catalog";
import { catalogDatasetSchema } from "@/services/contracts/catalog";

import { CATALOG_PACKAGES_LOADED } from "./helpers/catalog-packages";

type ReadyExpansion = Extract<ExpansionFile, { status: "ready" }>;

const SYNTHETIC: ReadyExpansion = {
  status: "ready",
  version: "synthetic-1",
  source: { note: "independently authored showcase fixture" },
  categories: [
    { id: "cat-flour-and-millets", name: "Flour and millets", aliases: ["flours"] },
    { id: "cat-showcase-pantry", name: "Showcase pantry", aliases: ["pantry extras"] },
  ],
  families: [
    {
      id: "fam-showcase-millet-flour",
      name: "Foxtail millet flour",
      categoryId: "cat-flour-and-millets",
      aliases: ["thinai flour"],
    },
    {
      id: "fam-showcase-pickle",
      name: "Lime pickle",
      categoryId: "cat-showcase-pantry",
      aliases: ["lemon pickle"],
    },
  ],
  products: [
    {
      id: "prd-showcase-millet-flour",
      name: "Foxtail millet flour",
      familyId: "fam-showcase-millet-flour",
      categoryId: "cat-flour-and-millets",
      attributes: {},
      image: null,
      aliases: ["millet flour"],
      variants: [
        {
          id: "var-showcase-millet-flour-500g",
          sku: "SYN-MF-500",
          label: "500 g",
          measure: { value: 500, unit: "g" },
          pricePaise: 6500,
          stock: 12,
        },
        {
          id: "var-showcase-millet-flour-1kg",
          sku: "SYN-MF-1000",
          label: "1 kg",
          measure: { value: 1, unit: "kg" },
          pricePaise: 12000,
          stock: 0,
        },
      ],
    },
    {
      id: "prd-showcase-lime-pickle",
      name: "Lime pickle",
      familyId: "fam-showcase-pickle",
      categoryId: "cat-showcase-pantry",
      attributes: {},
      image: null,
      aliases: [],
      variants: [
        {
          id: "var-showcase-lime-pickle-200g",
          sku: "SYN-LP-200",
          label: "200 g",
          measure: { value: 200, unit: "g" },
          pricePaise: 4000,
          stock: 5,
          maxPerOrder: 3,
        },
      ],
    },
    {
      // Listed in DUPLICATES: resolves to the seed product instead of being added twice.
      id: "prd-sona-masoori-rice",
      name: "Sona masoori rice",
      familyId: "fam-sona-masoori-rice",
      categoryId: "cat-rice-and-grains",
      attributes: {},
      image: null,
      aliases: ["synthetic sona alias"],
      variants: [],
    },
  ],
  brandAliases: {},
  recipes: [],
  substitutions: [],
};

describe("catalogue packages in this snapshot", () => {
  it.skipIf(CATALOG_PACKAGES_LOADED)(
    "are absent, so the production loader falls back to the validated seed",
    () => {
      expect(CATALOG_SOURCE.expansion).toBe("rejected");
      expect(CATALOG_SOURCE.regional).toBe("rejected");
      const dataset = loadCatalogDataset();
      expect(dataset.products.map((p) => p.id)).toEqual(SEED_CATALOG.products.map((p) => p.id));
    },
  );
});

describe("expansion merge (synthetic package)", () => {
  const merge = mergeExpansion(SEED_CATALOG, SYNTHETIC);
  const parsed = catalogDatasetSchema.parse(merge.dataset);
  const product = (id: string) => parsed.products.find((p) => p.id === id);

  it("produces a dataset that passes the production schema", () => {
    expect(parsed.products.length).toBe(SEED_CATALOG.products.length + 2);
  });

  it("maps package categories onto app categories and adds unknown ones", () => {
    expect(merge.categoryMap["cat-flour-and-millets"]).toBe("staples");
    expect(merge.categoryMap["cat-showcase-pantry"]).toBe("cat-showcase-pantry");
    expect(parsed.categories.some((c) => c.id === "cat-showcase-pantry")).toBe(true);
    expect(product("prd-showcase-millet-flour")?.categoryId).toBe("staples");
  });

  it("keeps variant prices, stock and limits exactly as packaged", () => {
    const flour = product("prd-showcase-millet-flour");
    expect(flour?.variants.map((v) => [v.id, v.pricePaise, v.stock])).toEqual([
      ["var-showcase-millet-flour-500g", 6500, 12],
      ["var-showcase-millet-flour-1kg", 12000, 0],
    ]);
    expect(product("prd-showcase-lime-pickle")?.variants[0]?.maxPerOrder).toBe(3);
  });

  it("resolves a known duplicate to the seed product and carries its aliases over", () => {
    expect(merge.idMap["prd-sona-masoori-rice"]).toBe("sona-masoori-rice");
    expect(product("prd-sona-masoori-rice")).toBeUndefined();
    expect(product("sona-masoori-rice")?.aliases).toContain("synthetic sona alias");
  });
});
