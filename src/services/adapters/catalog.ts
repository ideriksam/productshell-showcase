import type { CartLine } from "@/domain/cart";
import { joinTamilSandhi, phraseKey, tokens } from "@/domain/intent/text";
import type {
  CatalogDataset,
  Category,
  Family,
  Product,
  ProductImage,
  Qualifier,
  Recipe,
  Variant,
} from "@/services/contracts/catalog";

import { loadCatalogDataset } from "./catalog-source";
import { productTitle } from "@/domain/product-title";
import { fold, foldPhrase } from "@/domain/intent/lexicon";

/**
 * SIMULATED catalog + inventory adapter. Deterministic, in-memory, no network.
 * The dataset is validated once and indexed once (Maps keyed by id and by normalised alias), so
 * lookups are O(1) / O(phrase length) and nothing re-scans the full catalog during rendering.
 * Swap for a FastAPI client implementing the same functions (see src/services/index.ts).
 */
export type AliasTarget =
  | { kind: "product"; productIds: string[] }
  | { kind: "family"; familyId: string }
  | { kind: "category"; categoryId: string }
  | { kind: "recipe"; recipeId: string };

export type CatalogIndex = {
  /** Normalised phrase → what it names. A phrase may name several things (brand + family). */
  phrases: Map<string, AliasTarget[]>;
  /** Longest alias length in tokens, so matching stays bounded. */
  maxPhraseTokens: number;
  /** The same phrases under their transliteration fold ("chappathi" → the "chapathi" entry). */
  folded: Map<string, AliasTarget[]>;
  /** Single tokens that appear in any alias (for fuzzy matching unknown words). */
  vocabulary: Map<string, AliasTarget[]>;
  /** Names containing "and" as patterns over normalised text, so requests don't split them. */
  joined: RegExp[];
  /** Folded preparation phrase ("elumbu illama") → the attribute values it selects. */
  qualifiers: Map<string, Qualifier[]>;
  maxQualifierTokens: number;
  /** Tamil-script words of indexed phrases (request words are sandhi-joined only into these). */
  tamilWords: Set<string>;
};

let dataset: CatalogDataset = loadCatalogDataset();
const stockOverrides = new Map<string, boolean>();

let products = new Map<string, Product>();
let families = new Map<string, Family>();
let categories = new Map<string, Category>();
let recipes = new Map<string, Recipe>();
let byFamily = new Map<string, Product[]>();
let byCategory = new Map<string, Product[]>();
let substitutions = new Map<string, string[]>();
let index: CatalogIndex = {
  tamilWords: new Set(),
  phrases: new Map(),
  folded: new Map(),
  maxPhraseTokens: 1,
  vocabulary: new Map(),
  joined: [],
  qualifiers: new Map(),
  maxQualifierTokens: 1,
};

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function buildIndex() {
  products = new Map(dataset.products.map((p) => [p.id, p]));
  families = new Map(dataset.families.map((f) => [f.id, f]));
  categories = new Map(dataset.categories.map((c) => [c.id, c]));
  recipes = new Map(dataset.recipes.map((r) => [r.id, r]));
  substitutions = new Map(dataset.substitutions.map((s) => [s.productId, s.substituteIds]));
  byFamily = new Map();
  byCategory = new Map();
  // Unlisted products resolve by id (cart lines, orders) but are never searched or offered.
  const listed = dataset.products.filter((p) => p.listed);
  for (const p of listed) {
    push(byFamily, p.familyId, p);
    push(byCategory, p.categoryId, p);
  }

  const phrases = new Map<string, AliasTarget[]>();
  const add = (phrase: string, target: AliasTarget) => {
    const key = phraseKey(phrase);
    if (!key) return;
    // Tamil phrases are indexed in their joined (sandhi) form too: "ஆட்டு இறைச்சி" / "ஆட்டிறைச்சி".
    const joinedForm = joinTamilSandhi(key);
    if (joinedForm !== key) addKey(joinedForm, target);
    addKey(key, target);
  };
  const addKey = (key: string, target: AliasTarget) => {
    const list = phrases.get(key) ?? [];
    const same = list.find((t) => t.kind === target.kind);
    if (same && same.kind === "product" && target.kind === "product") {
      for (const id of target.productIds)
        if (!same.productIds.includes(id)) same.productIds.push(id);
    } else if (!same || JSON.stringify(same) !== JSON.stringify(target)) {
      list.push(target);
    }
    phrases.set(key, list);
  };
  for (const p of listed) {
    for (const alias of [...p.aliases, p.name, ...(p.brand ? [p.brand] : [])]) {
      // Product names like "Curd" or "Basmati rice" are generic; let the family own them.
      const family = families.get(p.familyId);
      if (family?.aliases.some((a) => phraseKey(a) === phraseKey(alias))) continue;
      add(alias, { kind: "product", productIds: [p.id] });
    }
  }
  for (const f of dataset.families) {
    if (!byFamily.has(f.id)) continue; // every product replaced: the family is no longer offered
    for (const alias of [...f.aliases, f.name]) add(alias, { kind: "family", familyId: f.id });
  }
  for (const c of dataset.categories) {
    for (const alias of [...c.aliases, c.label]) add(alias, { kind: "category", categoryId: c.id });
  }
  for (const r of dataset.recipes) {
    for (const alias of [...r.aliases, r.title]) add(alias, { kind: "recipe", recipeId: r.id });
  }

  const vocabulary = new Map<string, AliasTarget[]>();
  let maxPhraseTokens = 1;
  for (const [key, targets] of phrases) {
    const words = key.split(" ");
    maxPhraseTokens = Math.max(maxPhraseTokens, words.length);
    for (const word of words) {
      if (word.length < 3) continue;
      for (const t of targets) {
        const list = vocabulary.get(word) ?? [];
        if (!list.some((x) => JSON.stringify(x) === JSON.stringify(t))) list.push(t);
        vocabulary.set(word, list);
      }
    }
  }
  const joined = [...phrases.keys()]
    .filter((key) => / and /.test(key))
    .map(
      (key) =>
        new RegExp(
          `\\b${key
            .split(" ")
            .map((w) => `${w}(?:e?s)?`)
            .join(" ")}\\b`,
          "g",
        ),
    );
  const folded = new Map<string, AliasTarget[]>();
  for (const [key, targets] of phrases) {
    const f = key.split(" ").map(fold).join(" ");
    const list = folded.get(f) ?? [];
    for (const t of targets)
      if (!list.some((x) => JSON.stringify(x) === JSON.stringify(t))) list.push(t);
    folded.set(f, list);
  }
  const qualifiers = new Map<string, Qualifier[]>();
  let maxQualifierTokens = 1;
  for (const q of dataset.qualifiers) {
    const key = foldPhrase(q.phrase);
    if (!key) continue;
    for (const form of new Set([key, joinTamilSandhi(key)])) {
      push(qualifiers, form, q);
      maxQualifierTokens = Math.max(maxQualifierTokens, form.split(" ").length);
    }
  }
  /** Tamil-script words of the index's phrases: a request's words are joined only into these. */
  const tamilWords = new Set(
    [...phrases.keys(), ...qualifiers.keys()]
      .flatMap((k) => k.split(" "))
      .filter((w) => /[\u0B80-\u0BFF]/.test(w)),
  );
  index = {
    phrases,
    folded,
    maxPhraseTokens,
    vocabulary,
    joined,
    qualifiers,
    maxQualifierTokens,
    tamilWords,
  };
}
buildIndex();

/** Test hook: replace the dataset (already validated) and rebuild the index. */
export function replaceDataset(next: CatalogDataset) {
  dataset = next;
  stockOverrides.clear();
  buildIndex();
}

export function getIndex(): CatalogIndex {
  return index;
}

export function datasetVersion(): string {
  return dataset.version;
}

// ── Stock ────────────────────────────────────────────────────────────────────────────

/** Dev/test hook: force a whole product in or out of stock. */
export function setStockOverride(productId: string, inStock: boolean | undefined) {
  if (inStock === undefined) stockOverrides.delete(productId);
  else stockOverrides.set(productId, inStock);
}

export function variantStock(product: Product, variant: Variant): number {
  const override = stockOverrides.get(product.id);
  if (override === false) return 0;
  if (override === true) return Math.max(variant.stock, 1);
  return variant.stock;
}

/** Most units of a variant one order may hold: stock, capped by the store's per-order limit. */
export function orderLimit(product: Product, variant: Variant): number {
  return Math.min(variantStock(product, variant), variant.maxPerOrder ?? Number.POSITIVE_INFINITY);
}

export function isVariantAvailable(product: Product, variant: Variant): boolean {
  return variantStock(product, variant) > 0;
}

export function isProductAvailable(product: Product): boolean {
  return product.variants.some((v) => isVariantAvailable(product, v));
}

// ── Lookups ──────────────────────────────────────────────────────────────────────────

/** Products offered to shoppers (unlisted legacy records excluded). */
export function listProducts(): Product[] {
  return [...products.values()].filter((p) => p.listed);
}

/** Whether a product has the attribute value a qualifier asks for ("bone: boneless"). */
export function hasQualifier(product: Product, q: Qualifier): boolean {
  const want = phraseKey(q.value);
  const have = product.attributes[q.key];
  // Whole words only: "cleaned" must not match "uncleaned".
  return have !== undefined && ` ${phraseKey(have)} `.includes(` ${want} `);
}

export function getProduct(id: string): Product {
  const product = products.get(id);
  if (!product) throw new Error(`Unknown product: ${id}`);
  return product;
}

export function findProduct(id: string): Product | undefined {
  return products.get(id);
}

/** The variant with this id, or undefined. Never falls back to another size. */
export function findVariant(product: Product, variantId: string | null | undefined) {
  return variantId ? product.variants.find((v) => v.id === variantId) : undefined;
}

export function findFamily(id: string): Family | undefined {
  return families.get(id);
}

export function findCategory(id: string): Category | undefined {
  return categories.get(id);
}

export function findRecipe(id: string): Recipe | undefined {
  return recipes.get(id);
}

export function getFamily(id: string): Family {
  const family = families.get(id);
  if (!family) throw new Error(`Unknown family: ${id}`);
  return family;
}

export function getCategory(id: string): Category {
  const category = categories.get(id);
  if (!category) throw new Error(`Unknown category: ${id}`);
  return category;
}

export function productsInFamily(familyId: string): readonly Product[] {
  return byFamily.get(familyId) ?? [];
}

export function productsInCategory(categoryId: string): readonly Product[] {
  return byCategory.get(categoryId) ?? [];
}

export function getRecipe(id: string): Recipe {
  const recipe = recipes.get(id);
  if (!recipe) throw new Error(`Unknown recipe: ${id}`);
  return recipe;
}

export function listRecipes(): readonly Recipe[] {
  return dataset.recipes;
}

/** Explicit substitutes first, then in-stock products of the same family by rating. */
export function substitutesFor(product: Product): Product[] {
  const explicit = (substitutions.get(product.id) ?? []).map(getProduct);
  const family = productsInFamily(product.familyId).filter(
    (p) => p.id !== product.id && !explicit.includes(p),
  );
  return [...explicit, ...family.toSorted((a, b) => (b.rating ?? 0) - (a.rating ?? 0))].filter(
    isProductAvailable,
  );
}

/** Image for a product in a given size/type: type image, then size packshot, then product. */
export function imageFor(
  product: Product,
  variantId?: string | null,
  typeId?: string | null,
): ProductImage | null {
  const type = typeId ? product.types?.find((t) => t.id === typeId) : undefined;
  if (type) return type.image;
  return findVariant(product, variantId)?.image ?? product.image;
}

/** Attribute value used for option chips; "brand" falls back to the product brand. */
export function attributeOf(product: Product, key: string): string | undefined {
  return product.attributes[key] ?? (key === "brand" ? product.brand : undefined);
}

// ── Cart lines (the only way lines are created) ──────────────────────────────────────

/**
 * Builds a validated cart line from catalog data. Throws for an unknown product/variant/type
 * and returns null when the variant is out of stock, so nothing unvalidated reaches the cart.
 */
export function toCartLine(
  productId: string,
  variantId: string,
  typeId?: string,
  preparation?: string,
): Omit<CartLine, "quantity"> | null {
  const product = getProduct(productId);
  const variant = findVariant(product, variantId);
  if (!variant) throw new Error(`Unknown variant ${variantId} of ${productId}`);
  const type = typeId ? product.types?.find((t) => t.id === typeId) : undefined;
  if (typeId && !type) throw new Error(`Unknown type ${typeId} of ${productId}`);
  if (product.types?.length && !type) throw new Error(`${productId} needs a type`);
  if (preparation && !product.preparation?.options.includes(preparation))
    throw new Error(`Unknown preparation ${preparation} of ${productId}`);
  const stock = variantStock(product, variant);
  if (stock <= 0) return null;
  return {
    productId: product.id,
    variantId: variant.id,
    typeId: type?.id,
    preparation,
    name: productTitle(product, { brandPosition: "after" }),
    variantLabel: [variant.label, type?.label, preparation].filter(Boolean).join(", "),
    unitPrice: variant.pricePaise,
    maxQuantity: orderLimit(product, variant),
    image: imageFor(product, variant.id, type?.id),
  };
}

/** Text search used by browse lists and tests: every query token must hit the product. */
export function searchProducts(query: string, limit = 12): Product[] {
  const words = tokens(query);
  if (words.length === 0) return [];
  const results: Product[] = [];
  for (const product of products.values()) {
    const family = families.get(product.familyId);
    const haystack = phraseKey(
      [product.name, product.brand ?? "", ...product.aliases, ...(family?.aliases ?? [])].join(" "),
    );
    if (words.every((w) => ` ${haystack} `.includes(` ${phraseKey(w)} `))) results.push(product);
    if (results.length >= limit) break;
  }
  return results;
}
