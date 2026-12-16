import { formatMeasure, packsFor, scaleMeasure, toBase } from "@/domain/measure";
import type { Paise } from "@/domain/money";
import { services } from "@/services";
import type {
  Measure,
  Product,
  Recipe,
  RecipeIngredient,
  Variant,
} from "@/services/contracts/catalog";

import type { ExchangeUi } from "../conversation/conversation-store";

/**
 * Recipe kit rows, derived from recipe data + catalog. Pure apart from catalog lookups.
 *   requirement  what the recipe needs for the chosen servings ("Needs 500 g")
 *   variant      the pack bought (smallest pack that covers it, or the user's choice)
 *   packs        how many of that pack cover the requirement
 */
export type KitRow = {
  ingredient: RecipeIngredient;
  requirement: Measure;
  product: Product;
  brands: Product[];
  variant: Variant;
  packs: number;
  /** Price of the packs in paise. */
  price: Paise;
  available: boolean;
  selected: boolean;
  preparation: string | undefined;
};

export function brandsFor(ingredient: RecipeIngredient): Product[] {
  const { catalog } = services;
  const preferred = ingredient.productIds.map(catalog.getProduct);
  return preferred.length > 0 ? preferred : [...catalog.productsInFamily(ingredient.familyId)];
}

export function kitRow(recipe: Recipe, ingredient: RecipeIngredient, ui: ExchangeUi): KitRow {
  const { catalog } = services;
  const servings = ui.servings ?? recipe.baseServings;
  const requirement = scaleMeasure(ingredient.requirement, servings / recipe.baseServings);
  const brands = brandsFor(ingredient);
  const product =
    brands.find((b) => b.id === ui.recipeBrand?.[ingredient.id]) ??
    brands.find(catalog.isProductAvailable) ??
    brands[0]!; // non-empty: the catalog schema rejects recipe families without products
  const usable = product.variants.filter((v) => catalog.isVariantAvailable(product, v));
  const chosen = catalog.findVariant(product, ui.recipeVariant?.[ingredient.id]);
  let variant: Variant;
  let packs: number;
  if (chosen) {
    variant = chosen;
    const need = toBase(requirement);
    const each = toBase(chosen.measure);
    packs = need.base === each.base ? Math.max(1, Math.ceil(need.amount / each.amount - 1e-9)) : 1;
  } else {
    const pick = packsFor(requirement, usable.length > 0 ? usable : product.variants);
    variant = pick?.variant ?? product.variants[0]!;
    packs = pick?.packs ?? 1;
  }
  const preparation = product.preparation
    ? (ui.preparation?.[ingredient.id] ?? ingredient.preparation ?? product.preparation.options[0])
    : undefined;
  return {
    ingredient,
    requirement,
    product,
    brands,
    variant,
    packs,
    price: variant.pricePaise * packs,
    available: catalog.isVariantAvailable(product, variant),
    selected: (ui.recipeSelected ?? []).includes(ingredient.id),
    preparation,
  };
}

export function kitRows(recipe: Recipe, ui: ExchangeUi): KitRow[] {
  return recipe.ingredients.map((i) => kitRow(recipe, i, ui));
}

/** The cart lines (ref + packs) the current kit selection stands for. */
export type KitLine = {
  productId: string;
  variantId: string;
  preparation?: string | undefined;
  packs: number;
};

export function kitLines(rows: KitRow[]): KitLine[] {
  return rows
    .filter((r) => r.selected && r.available)
    .map((r) => ({
      productId: r.product.id,
      variantId: r.variant.id,
      preparation: r.preparation,
      packs: r.packs,
    }));
}

/** Stable comparison key for a set of kit lines. */
export const kitLinesKey = (lines: readonly KitLine[]) =>
  lines
    .map((l) => `${l.productId}:${l.variantId}:${l.preparation ?? ""}×${l.packs}`)
    .sort()
    .join("|");

export function kitTotal(rows: readonly KitRow[]) {
  const chosen = rows.filter((r) => r.selected && r.available);
  return {
    count: chosen.reduce((n, r) => n + r.packs, 0),
    total: chosen.reduce((sum, r) => sum + r.price, 0),
  };
}

/** Row title in the Figma style: "Chicken (1kg):", "Basmati rice(1kg):", "Biryani Masala:". */
export function rowTitle(row: KitRow): string {
  const size = row.variant.short ?? row.variant.label;
  const { label, display } = row.ingredient;
  if (display.sizeInTitle === "none") return `${label}:`;
  return display.sizeInTitle === "tight" ? `${label}(${size}):` : `${label} (${size}):`;
}

export const needsText = (row: KitRow) =>
  `Needs ${formatMeasure(row.requirement)}${row.packs > 1 ? ` · ${row.packs} × ${row.variant.label}` : ""}`;
