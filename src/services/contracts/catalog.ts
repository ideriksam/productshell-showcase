import { z } from "zod";

/**
 * Catalog contracts: the validated boundary between the UI and any catalog source (the seed data in
 * services/adapters/seed-catalog.ts today; the incoming expansion package or a FastAPI + PostgreSQL
 * service later). Every dataset is parsed with `catalogDatasetSchema` before it is indexed.
 *
 * Money is always integer paise (minor units). Measures are normalised to g / ml / pc for comparison.
 */
export const imageSchema = z.object({
  src: z.string().min(1),
  width: z.number().positive(),
  height: z.number().positive(),
});

export const measureUnitSchema = z.enum(["g", "kg", "ml", "l", "pc", "pack", "bunch"]);

export const measureSchema = z.object({
  value: z.number().positive(),
  unit: measureUnitSchema,
});

export const variantSchema = z.object({
  /** Stable within a product ("500ml"). Cart lines key on productId + variantId. */
  id: z.string().min(1),
  sku: z.string().min(1),
  /** Display label: "500ml", "1 litre", "1 pack (50g)", "200g cup". */
  label: z.string().min(1),
  /** Short size for titles ("50g" for "1 pack (50g)"). */
  short: z.string().optional(),
  measure: measureSchema,
  pricePaise: z.number().int().nonnegative(),
  /** Units available. 0 = out of stock. */
  stock: z.number().int().nonnegative(),
  /** Store limit per order for this SKU (stock may lower it further). */
  maxPerOrder: z.number().int().positive().optional(),
  /** Spoken size words that select this variant ("small", "packet", "sachet"). */
  aliases: z.array(z.string()).default([]),
  /** Size-specific packshot, when the source provides one. */
  image: imageSchema.optional(),
});

export const productTypeSchema = z.object({
  id: z.string(),
  label: z.string(),
  aliases: z.array(z.string()).default([]),
  image: imageSchema,
});

export const productSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  brand: z.string().optional(),
  familyId: z.string().min(1),
  categoryId: z.string().min(1),
  subcategoryId: z.string().optional(),
  /** Option attributes used to choose between products of one family ({ variety: "Basmati" }). */
  attributes: z.record(z.string(), z.string()).default({}),
  /** Packshot; null when the source has no approved image (the UI shows a neutral placeholder). */
  image: imageSchema.nullable(),
  /** Greyed packshot shown when out of stock (Figma 1:2236), if the design provides one. */
  unavailableImage: imageSchema.optional(),
  rating: z.number().min(0).max(5).optional(),
  variants: z.array(variantSchema).min(1),
  types: z.array(productTypeSchema).optional(),
  /** How the store prepares the item (chicken cut). The chosen option is kept on the cart line. */
  preparation: z.object({ label: z.string(), options: z.array(z.string()).min(1) }).optional(),
  /** Brand and product names people say ("aavin", "avin paal"). Family nouns live on the family. */
  aliases: z.array(z.string()).default([]),
  /**
   * false: kept only so existing cart lines and orders still resolve (a legacy record replaced by a
   * more specific one); never searched, browsed or offered.
   */
  listed: z.boolean().default(true),
});

export const familySchema = z.object({
  id: z.string().min(1),
  /** Generic name shown when asking the user to choose ("Rice", "Cooking oil"). */
  name: z.string().min(1),
  categoryId: z.string().min(1),
  /** Generic nouns, English and Tamil-English ("milk", "paal"). */
  aliases: z.array(z.string()).min(1),
  /** Attribute keys offered as choices, in display order, with their labels. */
  options: z.array(z.object({ key: z.string(), label: z.string() })).default([]),
});

export const categorySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** Words that indicate the category even when no product matches ("juice" → Beverages). */
  aliases: z.array(z.string()).default([]),
  image: imageSchema.optional(),
});

export const quantitySchema = z.object({ value: z.number().positive(), unit: measureUnitSchema });

export const recipeIngredientSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** How the assistant names it in questions ("rice" for "Basmati rice"); defaults to the label. */
  shortLabel: z.string().optional(),
  familyId: z.string().min(1),
  /** Amount needed for `recipe.baseServings`; scaled linearly with servings. */
  requirement: quantitySchema,
  /** Preferred products (first is the default); defaults to every product in the family. */
  productIds: z.array(z.string()).default([]),
  /** Pantry staples are not pre-selected; the assistant asks whether the user has them. */
  pantry: z.boolean().default(false),
  /** Optional ingredients are listed but never pre-selected. */
  optional: z.boolean().default(false),
  description: z.string().default(""),
  /** Default preparation option for this recipe (must be one of the product's options). */
  preparation: z.string().optional(),
  /** Presentation hints kept from the Figma recipe rows. */
  display: z
    .object({
      sizeInTitle: z.enum(["spaced", "tight", "none"]).default("spaced"),
      monoQuantity: z.boolean().default(false),
    })
    .default({ sizeInTitle: "spaced", monoQuantity: false }),
});

export const recipeSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  diet: z.enum(["vegetarian", "non-vegetarian", "vegan", "eggetarian"]),
  aliases: z.array(z.string()).min(1),
  baseServings: z.number().int().positive(),
  badge: z.string().min(1),
  breadcrumb: z.string().min(1),
  ingredients: z.array(recipeIngredientSchema).min(1),
  /**
   * Ready-to-cook products that cover this recipe: `complete` buys every purchasable ingredient,
   * otherwise the product covers part of it (the vegetables). Offered beside the ingredient list.
   */
  kits: z.array(z.object({ productId: z.string(), complete: z.boolean() })).default([]),
});

export const substitutionSchema = z.object({
  productId: z.string(),
  substituteIds: z.array(z.string()).min(1),
});

/**
 * A spoken preparation word and the product attribute it selects ("elumbu illama" → bone:
 * boneless). Qualifiers narrow products that were already named; they never name a product alone.
 */
export const qualifierSchema = z.object({
  phrase: z.string().min(1),
  key: z.string().min(1),
  value: z.string().min(1),
});

export const catalogDatasetSchema = z
  .object({
    version: z.string().min(1),
    categories: z.array(categorySchema).min(1),
    families: z.array(familySchema).min(1),
    products: z.array(productSchema).min(1),
    recipes: z.array(recipeSchema).default([]),
    /** Explicit substitutions; otherwise substitutes come from the same family. */
    substitutions: z.array(substitutionSchema).default([]),
    qualifiers: z.array(qualifierSchema).default([]),
  })
  .superRefine((data, ctx) => {
    const categories = new Set(data.categories.map((c) => c.id));
    const families = new Map(data.families.map((f) => [f.id, f]));
    const products = new Set<string>();
    for (const f of data.families) {
      if (!categories.has(f.categoryId))
        ctx.addIssue({
          code: "custom",
          message: `family ${f.id}: unknown category ${f.categoryId}`,
        });
    }
    for (const p of data.products) {
      if (products.has(p.id))
        ctx.addIssue({ code: "custom", message: `duplicate product ${p.id}` });
      products.add(p.id);
      const family = families.get(p.familyId);
      if (!family)
        ctx.addIssue({ code: "custom", message: `${p.id}: unknown family ${p.familyId}` });
      else if (family.categoryId !== p.categoryId)
        ctx.addIssue({ code: "custom", message: `${p.id}: category differs from its family` });
      const variantIds = new Set<string>();
      for (const v of p.variants) {
        if (variantIds.has(v.id))
          ctx.addIssue({ code: "custom", message: `${p.id}: duplicate variant ${v.id}` });
        variantIds.add(v.id);
      }
    }
    const stocked = new Set(data.products.map((p) => p.familyId));
    for (const r of data.recipes) {
      for (const i of r.ingredients) {
        if (families.has(i.familyId) && !stocked.has(i.familyId))
          ctx.addIssue({
            code: "custom",
            message: `${r.id}/${i.id}: family ${i.familyId} has no products`,
          });
        if (!families.has(i.familyId))
          ctx.addIssue({
            code: "custom",
            message: `${r.id}/${i.id}: unknown family ${i.familyId}`,
          });
        for (const id of i.productIds)
          if (!products.has(id))
            ctx.addIssue({ code: "custom", message: `${r.id}/${i.id}: unknown product ${id}` });
      }
    }
    for (const r of data.recipes)
      for (const k of r.kits)
        if (!products.has(k.productId))
          ctx.addIssue({ code: "custom", message: `${r.id}: unknown kit ${k.productId}` });
    for (const s of data.substitutions) {
      for (const id of [s.productId, ...s.substituteIds])
        if (!products.has(id))
          ctx.addIssue({ code: "custom", message: `substitution: unknown product ${id}` });
    }
  });

export type ProductImage = z.infer<typeof imageSchema>;
export type Qualifier = z.infer<typeof qualifierSchema>;
export type MeasureUnit = z.infer<typeof measureUnitSchema>;
export type Measure = z.infer<typeof measureSchema>;
export type Variant = z.infer<typeof variantSchema>;
export type ProductType = z.infer<typeof productTypeSchema>;
export type Product = z.infer<typeof productSchema>;
export type Family = z.infer<typeof familySchema>;
export type Category = z.infer<typeof categorySchema>;
export type RecipeIngredient = z.infer<typeof recipeIngredientSchema>;
export type Recipe = z.infer<typeof recipeSchema>;
export type CatalogDataset = z.infer<typeof catalogDatasetSchema>;
export type CatalogDatasetInput = z.input<typeof catalogDatasetSchema>;
