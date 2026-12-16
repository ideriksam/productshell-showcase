import type { CatalogDatasetInput, MeasureUnit, Qualifier } from "@/services/contracts/catalog";
import { CONCEPTS, foldPhrase } from "@/domain/intent/lexicon";
import { phraseKey } from "@/domain/intent/text";

import { CATEGORY_MAP, type ExpansionFile, type ExpansionMerge } from "./catalog-expansion";

/**
 * Merges the regional fresh-food package (design-reference/supplied-assets/
 * regional-fresh-food-expansion, imported by scripts/import-regional-catalog.mjs) into the
 * catalogue that seed + expansion already form. Additive: no existing id, variant or price changes.
 *
 * How the package meets the app's model:
 * - Shopper families. The package declares one family per product ("Goat mutton — boneless
 *   curry"). The app groups products into the family a shopper names ("Goat mutton") and offers
 *   the rest as a choice, so a meat or fish family is the display-name head before " — " and the
 *   cut is a product attribute. A family therefore never mixes species: goat and sheep, cattle
 *   and buffalo, and each fish stay apart, which keeps same-family substitutes same-species.
 * - Product details (species, cut, bone, skin, cleaning, storage) become product attributes, so
 *   spoken preparation words narrow the choice ("elumbu illama" → bone: boneless).
 * - Regional aliases are the grounded vocabulary. A phrase naming exactly one shopper family's
 *   products becomes a family alias ("vanjaram" → seer fish); a phrase naming products across
 *   families becomes a multi-product alias, so the assistant asks which one ("mutton" → goat or
 *   sheep; "irachi" → any meat). Phrases for existing families ("vazhakkai") join those families.
 * - Legacy overlaps the package reviewed (generic "Mutton curry cut", "Sardines", …) are unlisted:
 *   they still resolve by id for existing carts and orders, but are no longer offered, so a
 *   generic search does not show the same item twice.
 */

type RegionalVariant = {
  id: string;
  label: string;
  measure: { value: number; unit: string };
  pricePaise: number;
  stock: number;
  maxPerOrder?: number;
};

type RegionalProduct = {
  id: string;
  name: string;
  packageFamilyId: string;
  categoryId: string;
  subcategory: string;
  diet: string;
  details: {
    species: string | null;
    cut: string | null;
    bone: string | null;
    skin: string | null;
    cleaning: string | null;
    storage: string | null;
    weightBasis: string | null;
    allergens: string[];
    /** Package recipes that use this product: grounded cooking uses ("Vanjaram fry"). */
    recipeIds: string[];
  };
  searchTags: string[];
  image: { src: string; width: number; height: number } | null;
  variants: RegionalVariant[];
};

type RegionalAlias = {
  phrase: string;
  language: string;
  type: string;
  target: string;
  targetId: string | null;
  candidates: string[];
  meaning: unknown;
};

type RegionalRecipe = {
  id: string;
  title: string;
  aliases: string[];
  diet: string;
  servings: number;
  primaryFamilyId: string | null;
  ingredients: {
    id: string;
    label: string;
    quantity: { value: number; unit: string };
    optional: boolean;
    packageFamilyId: string | null;
    kind: string;
    preferredProductIds: string[];
  }[];
};

export type RegionalFile =
  | { status: "rejected"; problems: string[] }
  | {
      status: "ready";
      version: string;
      source: { images: number };
      categories: { id: string; name: string }[];
      products: RegionalProduct[];
      aliases: RegionalAlias[];
      recipes: RegionalRecipe[];
      kitLinks: { productId: string; recipeId: string; coverage: string }[];
      substitutions: {
        from_type: string;
        from_id: string;
        to_type: string;
        to_ids: string[];
      }[];
      deduplication: {
        action: string;
        existing_family_id: string;
        existing_product_id?: string;
        new_family_id?: string;
      }[];
    };

type Ready = Extract<RegionalFile, { status: "ready" }>;

/** Package product (or family) names are "<shopper family> — <cut>". */
const HEAD_SEPARATOR = " — ";

const UNITS: Record<string, MeasureUnit> = { g: "g", kg: "kg", ml: "ml", l: "l", pc: "pc" };

/** Package attribute keys (alias meanings, product details) → app attribute keys. */
const QUALIFIER_KEYS: Record<string, string> = {
  bone: "bone",
  skin: "skin",
  cleaning: "cleaning",
  cut: "cut",
  size_grade: "size",
};

/**
 * English preparation words shoppers use for the same attributes. The package lists the regional
 * forms; these are the plain-English counterparts so "boneless" and "elumbu illama" behave alike.
 */
const ENGLISH_QUALIFIERS: readonly Qualifier[] = [
  { phrase: "boneless", key: "bone", value: "boneless" },
  { phrase: "without bone", key: "bone", value: "boneless" },
  { phrase: "bone in", key: "bone", value: "bone in" },
  { phrase: "skinless", key: "skin", value: "skinless" },
  { phrase: "without skin", key: "skin", value: "skinless" },
  { phrase: "no skin", key: "skin", value: "skinless" },
  { phrase: "skin on", key: "skin", value: "skin on" },
  { phrase: "clean", key: "cleaning", value: "cleaned" },
  { phrase: "cleaned", key: "cleaning", value: "cleaned" },
  { phrase: "peeled", key: "cleaning", value: "peeled" },
  { phrase: "deveined", key: "cleaning", value: "deveined" },
  { phrase: "minced", key: "cut", value: "minced" },
  { phrase: "mince", key: "cut", value: "minced" },
  { phrase: "large", key: "size", value: "large" },
  { phrase: "medium", key: "size", value: "medium" },
  { phrase: "small", key: "size", value: "small" },
  // Tamil-script forms of package entries that are listed only in Latin script ("elumboda",
  // "tholoda"); pending native review like the package's own aliases.
  { phrase: "எலும்போட", key: "bone", value: "bone in" },
  { phrase: "எலும்போடு", key: "bone", value: "bone in" },
  { phrase: "தோலோட", key: "skin", value: "skin on" },
];

/**
 * Shopper-lexicon synonyms of a package phrase ("fish" → "meen", "machli"), so the package's
 * market-group aliases also answer to the lexicon's words for them. Terms the lexicon gives two
 * concepts ("maavu") are skipped.
 */
const LEXICON = (() => {
  const byTerm = new Map<string, readonly string[] | null>();
  for (const c of CONCEPTS)
    for (const term of c.terms) {
      const key = foldPhrase(term);
      byTerm.set(key, byTerm.has(key) ? null : c.terms);
    }
  return byTerm;
})();
function synonymsOf(phrase: string, packagePhrases: ReadonlySet<string>) {
  // The package's own entries decide what its words mean ("goat meat" is goat; "mutton" is goat
  // or sheep), so a lexicon synonym is added only where the package says nothing about it.
  return (LEXICON.get(foldPhrase(phrase)) ?? []).filter(
    (t) => LEXICON.get(foldPhrase(t)) && !packagePhrases.has(foldPhrase(t)),
  );
}

const DIET: Record<string, "vegetarian" | "non-vegetarian" | "vegan" | "eggetarian"> = {
  vegetarian: "vegetarian",
  non_vegetarian: "non-vegetarian",
  vegan: "vegan",
  eggetarian: "eggetarian",
};

const words = (value: string) => value.replace(/[_-]+/g, " ").trim();
const sentence = (value: string) => {
  const text = words(value);
  return text.charAt(0).toUpperCase() + text.slice(1);
};

function unit(u: string): MeasureUnit {
  const mapped = UNITS[u];
  if (!mapped) throw new Error(`Regional catalogue: unsupported unit ${u}`);
  return mapped;
}

function head(name: string) {
  const at = name.indexOf(HEAD_SEPARATOR);
  return at < 0 ? null : { family: name.slice(0, at), cut: name.slice(at + HEAD_SEPARATOR.length) };
}

const slug = (text: string) =>
  phraseKey(text)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function attributesOf(
  p: RegionalProduct,
  recipeTitles: Map<string, string>,
): Record<string, string> {
  const named = head(p.name);
  const d = p.details;
  const attributes: Record<string, string> = {};
  if (named) attributes.cut = named.cut;
  if (d.species) attributes.species = d.species;
  if (d.bone && d.bone !== "not_applicable") attributes.bone = sentence(d.bone);
  if (d.skin && d.skin !== "not_applicable") attributes.skin = sentence(d.skin);
  if (d.cleaning) attributes.cleaning = sentence(d.cleaning);
  if (d.storage === "dried_ambient") attributes.storage = "Dried";
  const size = /\b(small|medium|large)\b/i.exec(named?.cut ?? "");
  if (size) attributes.size = sentence(size[1]!);
  // What the package's recipes use it for, so "fish for fry" narrows to fish a fry recipe uses.
  const uses = d.recipeIds.map((id) => recipeTitles.get(id)).filter(Boolean);
  if (uses.length > 0) attributes.uses = uses.join(", ");
  return attributes;
}

export type RegionalMerge = {
  dataset: CatalogDatasetInput;
  /** Package product id → app product id. */
  idMap: Record<string, string>;
  /** Package family id → app family id (regional and reused families). */
  familyMap: Record<string, string>;
  /** Alias phrases placed, by how they were placed (for the import report). */
  aliasCoverage: { family: number; product: number; recipe: number; qualifier: number };
};

export function mergeRegional(
  base: CatalogDatasetInput,
  file: Ready,
  legacy: { merge: ExpansionMerge; file: Extract<ExpansionFile, { status: "ready" }> } | null,
): RegionalMerge {
  const baseFamilies = new Map(base.families.map((f) => [f.id, f]));
  const baseCategories = new Set(base.categories.map((c) => c.id));
  const legacyFamily = (id: string) => legacy?.merge.familyMap[id] ?? id;

  // Categories: reuse the app's categories (directly or through the expansion's mapping).
  const categoryMap: Record<string, string> = {};
  const newCategories: CatalogDatasetInput["categories"] = [];
  for (const c of file.categories) {
    const target =
      [legacy?.merge.categoryMap[c.id], CATEGORY_MAP[c.id], c.id].find(
        (id): id is string => id !== undefined && baseCategories.has(id),
      ) ?? null;
    if (target) categoryMap[c.id] = target;
    else {
      categoryMap[c.id] = c.id;
      newCategories.push({ id: c.id, label: c.name, aliases: [c.name] });
    }
  }

  const recipeTitles = new Map(file.recipes.map((r) => [r.id, r.title]));

  // Shopper families and products.
  const idMap: Record<string, string> = {};
  const familyMap: Record<string, string> = {};
  const familyOfProduct = new Map<string, string>();
  const newFamilies = new Map<string, CatalogDatasetInput["families"][number]>();
  const products: CatalogDatasetInput["products"] = [];
  for (const p of file.products) {
    const named = head(p.name);
    const categoryId = categoryMap[p.categoryId] ?? p.categoryId;
    const familyId = named ? `fam-rff-${slug(named.family)}` : p.packageFamilyId;
    if (!newFamilies.has(familyId)) {
      newFamilies.set(familyId, {
        id: familyId,
        name: named ? named.family : p.name,
        categoryId,
        aliases: [named ? named.family : p.name],
        options: named ? [{ key: "cut", label: "Cut:" }] : [],
      });
    }
    idMap[p.id] = p.id;
    familyMap[p.packageFamilyId] = familyId;
    familyOfProduct.set(p.id, familyId);
    products.push({
      id: p.id,
      name: p.name,
      familyId,
      categoryId,
      subcategoryId: slug(p.subcategory),
      attributes: attributesOf(p, recipeTitles),
      image: p.image,
      aliases: [...new Set(p.searchTags)],
      variants: p.variants.map((v) => ({
        id: v.id,
        sku: v.id,
        label: v.label,
        measure: { value: v.measure.value, unit: unit(v.measure.unit) },
        pricePaise: v.pricePaise,
        stock: v.stock,
        ...(v.maxPerOrder ? { maxPerOrder: v.maxPerOrder } : {}),
      })),
    });
  }
  const productsOfFamily = new Map<string, string[]>();
  for (const [productId, familyId] of familyOfProduct)
    productsOfFamily.set(familyId, [...(productsOfFamily.get(familyId) ?? []), productId]);
  const packageToProduct = new Map(file.products.map((p) => [p.packageFamilyId, p.id]));

  // Legacy overlaps reviewed by the package: unlisted, and recipes move to the replacement.
  const retiredFamilies = new Map<string, string>(); // legacy family → regional family
  const retiredProducts = new Map<string, string>(); // legacy product → regional product
  for (const d of file.deduplication) {
    if (d.action !== "legacy_overlap_requires_integration_resolution" || !d.new_family_id) continue;
    const replacement = packageToProduct.get(d.new_family_id);
    if (!replacement || !baseFamilies.has(d.existing_family_id)) continue;
    retiredFamilies.set(d.existing_family_id, familyOfProduct.get(replacement)!);
    for (const p of base.products)
      if (p.familyId === d.existing_family_id) retiredProducts.set(p.id, replacement);
  }
  for (const d of file.deduplication)
    if (d.action === "reuse_existing")
      familyMap[d.existing_family_id] ??= legacyFamily(d.existing_family_id);

  // Aliases.
  const familyAliases = new Map<string, string[]>();
  const productAliases = new Map<string, string[]>();
  const recipeAliases = new Map<string, string[]>();
  const qualifiers: Qualifier[] = [...ENGLISH_QUALIFIERS];
  const coverage = { family: 0, product: 0, recipe: 0, qualifier: 0 };
  const packagePhrases = new Set(file.aliases.map((a) => foldPhrase(a.phrase)));
  const addTo = (map: Map<string, string[]>, id: string, phrase: string) =>
    map.set(id, [...(map.get(id) ?? []), phrase, ...synonymsOf(phrase, packagePhrases)]);
  const allFamilies = new Set([...baseFamilies.keys(), ...newFamilies.keys()]);
  for (const a of file.aliases) {
    if (a.target === "measurement" || a.target === "intent") continue; // parser vocabulary
    if (a.target === "attribute") {
      for (const [key, value] of Object.entries((a.meaning ?? {}) as Record<string, string>)) {
        const appKey = QUALIFIER_KEYS[key];
        if (appKey) qualifiers.push({ phrase: a.phrase, key: appKey, value: words(value) });
      }
      coverage.qualifier += 1;
      continue;
    }
    if (a.target === "recipe_group") {
      for (const id of (a.meaning ?? []) as string[]) addTo(recipeAliases, id, a.phrase);
      coverage.recipe += 1;
      continue;
    }
    // Package families → app products / families.
    const regional = a.candidates.map((id) => packageToProduct.get(id)).filter(Boolean) as string[];
    const existing = a.candidates
      .filter((id) => !packageToProduct.has(id))
      .map(legacyFamily)
      .filter((id) => allFamilies.has(id));
    if (existing.length > 0 && regional.length === 0) {
      for (const id of new Set(existing)) addTo(familyAliases, id, a.phrase);
      coverage.family += 1;
      continue;
    }
    if (regional.length === 0) continue;
    const families = new Set(regional.map((id) => familyOfProduct.get(id)!));
    const only = families.size === 1 ? [...families][0]! : null;
    if (only && productsOfFamily.get(only)!.every((id) => regional.includes(id))) {
      addTo(familyAliases, only, a.phrase);
      coverage.family += 1;
    } else {
      for (const id of regional) addTo(productAliases, id, a.phrase);
      coverage.product += 1;
    }
  }

  // Recipes. Names already used by an app recipe keep the app recipe.
  const takenRecipeNames = new Set(
    (base.recipes ?? []).flatMap((r) => [r.title, ...r.aliases].map(phraseKey)),
  );
  const legacyProductsOf = (packageFamilyId: string) =>
    legacy
      ? [
          ...new Set(
            legacy.file.products
              .filter((p) => p.familyId === packageFamilyId)
              .map((p) => legacy.merge.idMap[p.id]!),
          ),
        ].filter((id) => id && !retiredProducts.has(id))
      : [];
  const appProductIds = new Set([...base.products.map((p) => p.id), ...products.map((p) => p.id)]);
  const kitsByRecipe = new Map<string, { productId: string; complete: boolean }[]>();
  for (const k of file.kitLinks) {
    if (!appProductIds.has(k.productId)) continue;
    const list = kitsByRecipe.get(k.recipeId) ?? [];
    list.push({
      productId: k.productId,
      complete: k.coverage === "complete_purchasable_ingredients",
    });
    kitsByRecipe.set(k.recipeId, list);
  }
  const recipes: NonNullable<CatalogDatasetInput["recipes"]> = [];
  for (const r of file.recipes) {
    if (takenRecipeNames.has(phraseKey(r.title))) continue;
    // A dish name several recipes share ("aviyal": the app's avial, Tamil and Kerala styles) names
    // all of them; the assistant keeps the app recipe first and offers the other styles.
    const aliases = [...new Set([r.title, ...r.aliases, ...(recipeAliases.get(r.id) ?? [])])];
    const ingredients = r.ingredients.flatMap((i) => {
      if (!i.packageFamilyId) return []; // water
      const regionalProduct = packageToProduct.get(i.packageFamilyId);
      const familyId = regionalProduct
        ? familyOfProduct.get(regionalProduct)!
        : (retiredFamilies.get(legacyFamily(i.packageFamilyId)) ?? legacyFamily(i.packageFamilyId));
      if (!allFamilies.has(familyId)) return [];
      const productIds = regionalProduct
        ? [regionalProduct]
        : [
            ...new Set([
              ...i.preferredProductIds.filter((id) => appProductIds.has(id)),
              ...legacyProductsOf(i.packageFamilyId),
            ]),
          ];
      return [
        {
          id: i.id,
          label: i.label,
          familyId,
          requirement: { value: i.quantity.value, unit: unit(i.quantity.unit) },
          productIds,
          pantry: i.kind === "pantry_or_packaged",
          optional: i.optional,
          display: { sizeInTitle: "spaced" as const, monoQuantity: false },
        },
      ];
    });
    recipes.push({
      id: r.id,
      title: r.title,
      diet: DIET[r.diet] ?? "non-vegetarian",
      aliases,
      baseServings: r.servings,
      badge: `${r.title} ingredients`,
      breadcrumb: `${r.title} ingredients`,
      ingredients,
      kits: kitsByRecipe.get(r.id) ?? [],
    });
  }

  // Existing recipes: kits that cover them, and retired legacy ingredients moved to replacements.
  const baseRecipes = (base.recipes ?? []).map((r) => ({
    ...r,
    kits: [...(r.kits ?? []), ...(kitsByRecipe.get(r.id) ?? [])],
    ingredients: r.ingredients.map((i) => {
      const moved = retiredFamilies.get(i.familyId);
      if (!moved) return i;
      return {
        ...i,
        familyId: moved,
        productIds: (i.productIds ?? []).map((id) => retiredProducts.get(id) ?? id),
      };
    }),
  }));

  const substitutions = file.substitutions
    .filter((s) => s.from_type === "family")
    .map((s) => ({
      productId: packageToProduct.get(s.from_id)!,
      substituteIds: s.to_ids.map((id) => packageToProduct.get(id)).filter(Boolean) as string[],
    }))
    .filter((s) => s.productId && s.substituteIds.length > 0);

  const dataset: CatalogDatasetInput = {
    version: `${base.version}+${file.version}`,
    categories: [...base.categories, ...newCategories],
    families: [
      ...base.families.map((f) => {
        const extra = familyAliases.get(f.id);
        return extra ? { ...f, aliases: [...new Set([...f.aliases, ...extra])] } : f;
      }),
      ...[...newFamilies.values()].map((f) => ({
        ...f,
        aliases: [...new Set([...f.aliases, ...(familyAliases.get(f.id) ?? [])])],
      })),
    ],
    products: [
      ...base.products.map((p) => (retiredProducts.has(p.id) ? { ...p, listed: false } : p)),
      ...products.map((p) => ({
        ...p,
        aliases: [...new Set([...(p.aliases ?? []), ...(productAliases.get(p.id) ?? [])])],
      })),
    ],
    recipes: [...baseRecipes, ...recipes],
    substitutions: [...(base.substitutions ?? []), ...substitutions],
    qualifiers: [...(base.qualifiers ?? []), ...qualifiers],
  };
  return { dataset, idMap, familyMap, aliasCoverage: coverage };
}
