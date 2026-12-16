import { phraseKey } from "@/domain/intent/text";
import type { CatalogDatasetInput, MeasureUnit, ProductImage } from "@/services/contracts/catalog";

/**
 * Maps the imported expansion package (see scripts/import-catalog-expansion.mjs) onto the seed
 * catalog. Only the reviewed tables below decide how the two meet:
 *
 * - CATEGORY_MAP / FAMILY_MAP: package categories and families that are the same shopper concept as
 *   a seed one. The package is finer-grained ("Ponni boiled rice" is a family there); here those
 *   become products of the seed family "Rice" with a `variety` attribute, so "rice" still offers a
 *   choice and "ponni" still narrows it.
 * - DUPLICATES: package products that are the same item as a Figma/seed product. The seed version
 *   wins (it carries the Figma packshots, ratings and prices); the package id maps to the seed id.
 *
 * Everything else is added as-is. Prices, stock, purchase limits and recipe quantities come from the
 * package unchanged (integer paise; synthetic demo values, see docs/catalog-expansion.md).
 */

export type ExpansionFile =
  | { status: "absent" | "rejected"; problems?: string[]; note?: string }
  | {
      status: "ready";
      version: string;
      source: Record<string, unknown>;
      categories: { id: string; name: string; aliases: string[] }[];
      families: { id: string; name: string; categoryId: string; aliases: string[] }[];
      products: ExpansionProduct[];
      brandAliases: Record<string, string[]>;
      recipes: ExpansionRecipe[];
      substitutions: { productId: string; substituteIds: string[] }[];
    };

type ExpansionProduct = {
  id: string;
  name: string;
  brand?: string;
  brandId?: string;
  familyId: string;
  categoryId: string;
  attributes: Record<string, string>;
  image: ProductImage | null;
  aliases: string[];
  variants: {
    id: string;
    sku: string;
    label: string;
    measure: { value: number; unit: string };
    pricePaise: number;
    stock: number;
    maxPerOrder?: number;
    image?: ProductImage;
  }[];
};

type ExpansionRecipe = {
  id: string;
  title: string;
  diet: string;
  aliases: string[];
  baseServings: number;
  ingredients: {
    id: string;
    label: string;
    familyId: string;
    requirement: { value: number; unit: string };
    kind: string;
    optional: boolean;
  }[];
};

export const CATEGORY_MAP: Record<string, string> = {
  "cat-rice-and-grains": "staples",
  "cat-cooking-oils": "staples",
  "cat-pulses-and-lentils": "staples",
  "cat-flour-and-millets": "staples",
  "cat-dairy-and-eggs": "dairy",
  "cat-fresh-vegetables": "vegetables",
  "cat-meat-and-seafood": "meat",
  "cat-spices-and-masala": "spices",
  "cat-beverages": "beverages",
  "cat-tea-and-coffee": "beverages",
  "cat-snacks-and-namkeen": "snacks",
  "cat-household-essentials": "household",
};

export const FAMILY_MAP: Record<string, string> = {
  "fam-sona-masoori-rice": "rice",
  "fam-ponni-boiled-rice": "rice",
  "fam-ponni-raw-rice": "rice",
  "fam-seeraga-samba-rice": "rice",
  "fam-basmati-rice": "rice",
  "fam-brown-rice": "rice",
  "fam-matta-rice": "rice",
  "fam-idli-rice": "rice",
  "fam-raw-rice": "rice",
  "fam-parboiled-rice": "rice",
  "fam-sunflower-oil": "cooking-oil",
  "fam-groundnut-oil": "cooking-oil",
  "fam-sesame-oil": "cooking-oil",
  "fam-coconut-oil-edible": "cooking-oil",
  "fam-mustard-oil": "cooking-oil",
  "fam-rice-bran-oil": "cooking-oil",
  "fam-blended-cooking-oil": "cooking-oil",
  "fam-toor-dal": "dal",
  "fam-urad-dal-whole-white": "dal",
  "fam-urad-dal-split": "dal",
  "fam-moong-dal": "dal",
  "fam-chana-dal": "dal",
  "fam-masoor-dal": "dal",
  "fam-milk": "milk",
  "fam-curd": "curd",
  "fam-eggs": "eggs",
  "fam-paneer": "paneer",
  "fam-white-bread": "bread",
  "fam-whole-wheat-bread": "bread",
  "fam-onion": "onion",
  "fam-shallots": "shallot",
  "fam-tomato": "tomato",
  "fam-brinjal": "brinjal",
  "fam-drumstick": "drumstick",
  "fam-coriander-leaves": "coriander",
  "fam-tamarind": "tamarind",
  "fam-sambar-powder": "sambar-powder",
  "fam-biryani-masala": "biryani-masala",
  "fam-chicken-curry-cut": "chicken",
  "fam-chicken-boneless": "chicken",
  "fam-chicken-biryani-cut": "chicken",
  "fam-leaf-tea": "tea",
  "fam-flavoured-tea": "tea",
  "fam-instant-coffee": "coffee",
  "fam-coffee-chicory-mix": "coffee",
  "fam-filter-coffee-powder": "coffee",
  "fam-potato-chips": "snacks",
  "fam-malt-drink-mix": "health-drink",
  "fam-chocolate-malt-drink-mix": "health-drink",
  "fam-dishwash-liquid": "dishwash",
  "fam-scrub-pad": "scrub",
};

/** Package product → seed product describing the same item. */
export const DUPLICATES: Record<string, string> = {
  "prd-aavin-toned-milk": "aavin-milk",
  "prd-nandini-pasteurised-toned-milk": "nandini-milk",
  "prd-hatsun-curd": "hatsun-curd",
  "prd-sona-masoori-rice": "sona-masoori-rice",
  "prd-ponni-boiled-rice": "ponni-rice",
  "prd-idli-rice": "idli-rice",
  "prd-india-gate-classic-basmati-rice": "india-gate-basmati",
  "prd-toor-dal": "toor-dal",
  "prd-moong-dal": "moong-dal",
  "prd-chana-dal": "chana-dal",
  "prd-urad-dal-split": "urad-dal",
  "prd-gold-winner-refined-sunflower-oil": "gold-winner-sunflower-oil",
  "prd-eggs": "white-eggs",
  "prd-paneer": "paneer",
  "prd-white-bread": "white-bread",
  "prd-onion": "onions",
  "prd-shallots": "shallots",
  "prd-tomato": "tomatoes",
  "prd-brinjal": "brinjal",
  "prd-drumstick": "drumstick",
  "prd-coriander-leaves": "coriander",
  "prd-tamarind": "tamarind",
  "prd-scrub-pad": "scrub-pad",
  "prd-horlicks-classic-malt-drink": "horlicks",
  "prd-bru-instant-coffee": "bru-coffee",
  "prd-vim-lemon-dishwash-liquid-gel": "vim-liquid",
  // The seed chicken offers biryani / curry / boneless as a preparation choice (Figma 1:3157).
  "prd-chicken-curry-cut": "chicken",
  "prd-chicken-boneless": "chicken",
  "prd-chicken-biryani-cut": "chicken",
};

const UNITS = new Set<MeasureUnit>(["g", "kg", "ml", "l", "pc", "pack", "bunch"]);
const DIET: Record<string, "vegetarian" | "non-vegetarian" | "vegan" | "eggetarian"> = {
  vegetarian: "vegetarian",
  vegan: "vegan",
  egg: "eggetarian",
  non_vegetarian: "non-vegetarian",
};

const unit = (u: string): MeasureUnit => {
  if (!UNITS.has(u as MeasureUnit)) throw new Error(`Unsupported unit ${u}`);
  return u as MeasureUnit;
};

/** "Ponni boiled rice" in family "Rice" → "Ponni boiled". */
function varietyOf(familyName: string, seedFamilyName: string): string {
  const words = familyName.split(" ");
  const drop = new Set(phraseKey(seedFamilyName).split(" "));
  const kept = words.filter((w) => !drop.has(phraseKey(w)));
  const text = (kept.length > 0 ? kept : words).join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export type ExpansionMerge = {
  dataset: CatalogDatasetInput;
  /** Package product id → app product id (duplicates resolve to the seed id). */
  idMap: Record<string, string>;
  /** Package family / category id → app id. */
  familyMap: Record<string, string>;
  categoryMap: Record<string, string>;
};

export function mergeExpansion(
  seed: CatalogDatasetInput,
  file: Extract<ExpansionFile, { status: "ready" }>,
): ExpansionMerge {
  const seedFamilies = new Map(seed.families.map((f) => [f.id, f]));
  const seedCategories = new Set(seed.categories.map((c) => c.id));
  const seedFamilyWords = new Set(
    seed.families.flatMap((f) => [f.name, ...f.aliases].map(phraseKey)),
  );

  // Categories
  const categoryMap: Record<string, string> = {};
  const categoryAliases = new Map<string, string[]>();
  const newCategories: CatalogDatasetInput["categories"] = [];
  for (const c of file.categories) {
    const target = CATEGORY_MAP[c.id];
    if (target && seedCategories.has(target)) {
      categoryMap[c.id] = target;
      categoryAliases.set(target, [...(categoryAliases.get(target) ?? []), c.name, ...c.aliases]);
    } else {
      categoryMap[c.id] = c.id;
      newCategories.push({ id: c.id, label: c.name, aliases: [c.name, ...c.aliases] });
    }
  }

  // Families
  const familyMap: Record<string, string> = {};
  const familyAliases = new Map<string, string[]>();
  const productAliasesByFamily = new Map<string, string[]>();
  const newFamilies: CatalogDatasetInput["families"] = [];
  const packageFamilies = new Map(file.families.map((f) => [f.id, f]));
  for (const f of file.families) {
    const target = FAMILY_MAP[f.id];
    const names = [f.name, ...f.aliases];
    if (target && seedFamilies.has(target)) {
      familyMap[f.id] = target;
      // Words that already name a seed family ("milk", "paal") stay on the family; specific names
      // ("ponni boiled rice", "seeraga samba") identify the products of that package family.
      const generic = names.filter((n) => seedFamilyWords.has(phraseKey(n)));
      const specific = names.filter((n) => !seedFamilyWords.has(phraseKey(n)));
      familyAliases.set(target, [...(familyAliases.get(target) ?? []), ...generic]);
      productAliasesByFamily.set(f.id, specific);
    } else {
      familyMap[f.id] = f.id;
      newFamilies.push({
        id: f.id,
        name: f.name,
        categoryId: categoryMap[f.categoryId] ?? f.categoryId,
        aliases: names,
        options: [],
      });
    }
  }

  // A variety word shared by several package families of one seed family ("ponni" in Ponni boiled /
  // Ponni raw) names all of them, so saying it asks which one instead of picking one.
  const headFamilies = new Map<string, string[]>();
  for (const f of file.families) {
    const target = familyMap[f.id];
    const seedFamily = target ? seedFamilies.get(target) : undefined;
    if (!seedFamily || target === f.id) continue;
    const head = phraseKey(varietyOf(f.name, seedFamily.name)).split(" ")[0];
    if (!head || seedFamilyWords.has(head)) continue;
    const key = `${target}:${head}`;
    headFamilies.set(key, [...(headFamilies.get(key) ?? []), f.id]);
  }
  for (const [key, ids] of headFamilies) {
    if (ids.length < 2) continue;
    const head = key.split(":")[1]!;
    for (const id of ids)
      productAliasesByFamily.set(id, [...(productAliasesByFamily.get(id) ?? []), head]);
  }

  // Products
  const idMap: Record<string, string> = {};
  /** Aliases of package duplicates, carried over to the seed product they map to. */
  const seedExtraAliases = new Map<string, string[]>();
  const products: CatalogDatasetInput["products"] = [];
  const brandsByFamily = new Map<string, Set<string>>();
  for (const p of file.products) {
    const duplicate = DUPLICATES[p.id];
    if (duplicate) {
      idMap[p.id] = duplicate;
      seedExtraAliases.set(duplicate, [
        ...(seedExtraAliases.get(duplicate) ?? []),
        p.name,
        ...p.aliases,
        ...(productAliasesByFamily.get(p.familyId) ?? []),
      ]);
      continue;
    }
    idMap[p.id] = p.id;
    const familyId = familyMap[p.familyId] ?? p.familyId;
    const seedFamily = seedFamilies.get(familyId);
    const packageFamily = packageFamilies.get(p.familyId);
    const brand = p.brand ?? "Local";
    const attributes: Record<string, string> = { ...p.attributes, brand };
    if (seedFamily && packageFamily)
      attributes.variety = varietyOf(packageFamily.name, seedFamily.name);
    (brandsByFamily.get(familyId) ?? brandsByFamily.set(familyId, new Set()).get(familyId)!).add(
      brand,
    );
    products.push({
      id: p.id,
      name: p.name,
      ...(p.brand ? { brand: p.brand } : {}),
      familyId,
      categoryId: seedFamily?.categoryId ?? categoryMap[p.categoryId] ?? p.categoryId,
      attributes,
      image: p.image,
      aliases: [
        ...p.aliases,
        ...(p.brand ? [p.brand] : []),
        ...(p.brandId ? (file.brandAliases[p.brandId] ?? []) : []),
        ...(productAliasesByFamily.get(p.familyId) ?? []),
      ],
      variants: p.variants.map((v) => ({
        id: v.id,
        sku: v.sku,
        label: v.label,
        measure: { value: v.measure.value, unit: unit(v.measure.unit) },
        pricePaise: v.pricePaise,
        stock: v.stock,
        ...(v.maxPerOrder ? { maxPerOrder: v.maxPerOrder } : {}),
        ...(v.image ? { image: v.image } : {}),
      })),
    });
  }
  // New families offer a brand choice when their products differ by brand.
  for (const f of newFamilies) {
    if ((brandsByFamily.get(f.id)?.size ?? 0) > 1) f.options = [{ key: "brand", label: "Brand:" }];
  }

  // Recipes (the Figma recipes keep their names: package recipes with the same name are skipped).
  const seedRecipeNames = new Set(
    (seed.recipes ?? []).flatMap((r) => [r.title, ...r.aliases].map(phraseKey)),
  );
  const appProductsOfPackageFamily = (packageFamilyId: string) =>
    [
      ...new Set(
        file.products.filter((p) => p.familyId === packageFamilyId).map((p) => idMap[p.id]!),
      ),
    ].filter(Boolean);
  const recipes: NonNullable<CatalogDatasetInput["recipes"]> = file.recipes
    .filter((r) => !r.aliases.some((a) => seedRecipeNames.has(phraseKey(a))))
    .map((r) => ({
      id: r.id,
      title: r.title,
      diet: DIET[r.diet] ?? "vegetarian",
      aliases: r.aliases,
      baseServings: r.baseServings,
      badge: `${r.title} Kit`,
      breadcrumb: `${r.title} Kit`,
      ingredients: r.ingredients.map((i) => ({
        id: i.id,
        label: i.label,
        familyId: familyMap[i.familyId] ?? i.familyId,
        requirement: { value: i.requirement.value, unit: unit(i.requirement.unit) },
        productIds: appProductsOfPackageFamily(i.familyId),
        pantry: i.kind === "pantry_or_packaged",
        optional: i.optional,
        display: { sizeInTitle: "spaced" as const, monoQuantity: false },
      })),
    }));

  const substitutions = file.substitutions
    .map((s) => ({
      productId: idMap[s.productId] ?? s.productId,
      substituteIds: [...new Set(s.substituteIds.map((id) => idMap[id] ?? id))].filter(
        (id) => id !== (idMap[s.productId] ?? s.productId),
      ),
    }))
    .filter((s) => s.substituteIds.length > 0 && !seed.products.some((p) => p.id === s.productId));

  const dataset: CatalogDatasetInput = {
    version: `${seed.version}+${file.version}`,
    categories: [
      ...seed.categories.map((c) => ({
        ...c,
        aliases: [...new Set([...(c.aliases ?? []), ...(categoryAliases.get(c.id) ?? [])])],
      })),
      ...newCategories,
    ],
    families: [
      ...seed.families.map((f) => ({
        ...f,
        aliases: [...new Set([...f.aliases, ...(familyAliases.get(f.id) ?? [])])],
      })),
      ...newFamilies,
    ],
    products: [
      ...seed.products.map((sp) => {
        const extra = seedExtraAliases.get(sp.id);
        return extra ? { ...sp, aliases: [...new Set([...(sp.aliases ?? []), ...extra])] } : sp;
      }),
      ...products,
    ],
    recipes: [...(seed.recipes ?? []), ...recipes],
    substitutions: [...(seed.substitutions ?? []), ...substitutions],
  };
  return { dataset, idMap, familyMap, categoryMap };
}
