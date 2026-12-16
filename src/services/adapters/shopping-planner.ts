import { formatMoney as formatRupees, type Paise } from "@/domain/money";
import { toBase } from "@/domain/measure";
import { priceOrder } from "@/domain/pricing";
import {
  OBJECTIVE_TERMS,
  type IntentCategory,
  type ObjectiveId,
  type ObjectiveRequest,
  type PreferenceId,
} from "@/domain/shopping/objectives";
import type {
  AssistantReplyInput,
  DiscoveryChoice,
  ReviewItemInput,
} from "@/services/contracts/assistant";
import type { Product, Recipe, Variant } from "@/services/contracts/catalog";

type Image = Product["image"];

import * as catalog from "./catalog";

/**
 * Shopping objectives → catalogue. Each objective is related to recipes, product families and
 * categories that exist in the catalogue (tests check every id), and preferences are applied with
 * rules over catalogue data (a recipe's diet and ingredients, a family's category), never with
 * claims made up here. Replies only offer choices or a basket for confirmation; nothing is added.
 */

type Plan = {
  title: string;
  /** Recipes, most typical first. */
  recipes: readonly string[];
  /** Product families, most typical first. */
  families: readonly string[];
  categories: readonly string[];
  /** "basket": one confirmation list of the families (weekly vegetables, cleaning essentials). */
  mode: "choices" | "basket";
};

export const OBJECTIVE_PLANS: Record<ObjectiveId, Plan> = {
  breakfast: {
    title: "breakfast",
    recipes: [
      "recipe-idli",
      "recipe-dosa",
      "recipe-ven-pongal",
      "recipe-upma",
      "recipe-adai",
      "recipe-appam",
      "recipe-puttu",
      "recipe-poori-masala",
      "recipe-masala-dosa",
      "recipe-rava-dosa",
      "recipe-vegetable-sandwich",
    ],
    families: [
      "eggs",
      "bread",
      "milk",
      "fam-idli-dosa-batter",
      "fam-rolled-oats",
      "fam-poha",
      "fam-robusta-banana",
      "tea",
      "coffee",
      "fam-corn-flakes",
      "paneer",
      "fam-green-gram-whole",
      "fam-ragi-flour",
    ],
    categories: ["cat-breakfast-and-cereals"],
    mode: "choices",
  },
  "school-lunch": {
    title: "a school lunch box",
    recipes: [
      "recipe-lemon-rice",
      "recipe-tomato-rice",
      "recipe-curd-rice",
      "recipe-coconut-rice",
      "recipe-vegetable-pulao",
      "recipe-chapati",
      "recipe-vegetable-sandwich",
      "recipe-egg-curry",
      "recipe-jeera-rice",
    ],
    families: ["fam-apple", "fam-robusta-banana", "bread", "eggs", "paneer"],
    categories: [],
    mode: "choices",
  },
  lunch: {
    title: "lunch",
    recipes: [
      "recipe-sambar-rice",
      "recipe-rasam",
      "recipe-rff-meen-kuzhambu",
      "recipe-chicken-curry",
      "recipe-dal-tadka",
      "recipe-beans-poriyal",
      "recipe-avial",
      "recipe-chow-chow-kootu",
      "recipe-curd-rice",
      "recipe-chana-masala",
      "recipe-fish-curry",
    ],
    families: ["rice", "dal", "curd"],
    categories: [],
    mode: "choices",
  },
  dinner: {
    title: "dinner",
    recipes: [
      "recipe-chapati",
      "recipe-dosa",
      "recipe-idli",
      "recipe-vegetable-kurma",
      "recipe-dal-tadka",
      "recipe-paneer-butter-masala",
      "recipe-egg-curry",
      "recipe-chicken-curry",
      "recipe-vegetable-noodles",
    ],
    families: [],
    categories: [],
    mode: "choices",
  },
  "snacks-time": {
    title: "snacks",
    recipes: [
      "recipe-vegetable-sandwich",
      "recipe-chicken-65",
      "recipe-rava-kesari",
      "recipe-semiya-payasam",
    ],
    families: [
      "fam-murukku",
      "fam-roasted-gram",
      "fam-peanuts",
      "fam-glucose-biscuits",
      "fam-cashew-cookies",
      "fam-aloo-bhujia",
      "fam-corn-snack",
      "tea",
      "coffee",
    ],
    categories: ["snacks", "cat-biscuits-and-bakery"],
    mode: "choices",
  },
  guests: {
    title: "guests",
    recipes: [
      "chicken-biryani",
      "recipe-vegetable-biryani",
      "recipe-mutton-biryani",
      "recipe-paneer-butter-masala",
      "recipe-chicken-65",
      "recipe-gulab-jamun",
      "recipe-semiya-payasam",
      "recipe-rava-kesari",
    ],
    families: ["fam-mixed-fruit-juice", "fam-mango-drink", "fam-murukku", "fam-cashews"],
    categories: [],
    mode: "choices",
  },
  "weekly-vegetables": {
    title: "vegetables for the week",
    recipes: [],
    families: [
      "onion",
      "tomato",
      "fam-potato",
      "fam-carrot",
      "fam-french-beans",
      "brinjal",
      "fam-okra",
      "fam-cabbage",
      "fam-green-chilli",
      "coriander",
      "fam-curry-leaves",
      "fam-ginger",
    ],
    categories: ["vegetables"],
    mode: "basket",
  },
  "monthly-groceries": {
    title: "monthly groceries",
    recipes: [],
    families: [
      "rice",
      "dal",
      "cooking-oil",
      "fam-whole-wheat-atta",
      "fam-sugar",
      "fam-salt",
      "tea",
      "fam-turmeric-powder",
      "fam-chilli-powder",
      "fam-mustard-seeds",
      "tamarind",
      "fam-semolina",
    ],
    categories: ["staples"],
    mode: "basket",
  },
  cleaning: {
    title: "cleaning essentials",
    recipes: [],
    families: [
      "dishwash",
      "floor-cleaner",
      "fam-detergent-powder",
      "fam-laundry-liquid",
      "scrub",
      "fam-garbage-bags",
      "fam-cotton-cleaning-cloth",
    ],
    categories: ["household"],
    mode: "basket",
  },
  "non-veg": {
    title: "non-veg cooking",
    recipes: [
      "chicken-biryani",
      "recipe-chicken-curry",
      "recipe-rff-tamil-mutton-curry",
      "recipe-rff-meen-kuzhambu",
      "recipe-rff-prawn-masala",
      "recipe-rff-mutton-chukka",
      "recipe-chicken-65",
      "recipe-egg-curry",
    ],
    families: [
      "chicken",
      "fam-rff-goat-mutton",
      "fam-rff-narrow-barred-seer-fish",
      "fam-rff-whiteleg-prawn",
      "eggs",
    ],
    categories: ["meat"],
    mode: "choices",
  },
  "quick-meal": {
    title: "something quick",
    recipes: [
      "recipe-upma",
      "recipe-lemon-rice",
      "recipe-tomato-rice",
      "recipe-curd-rice",
      "recipe-egg-curry",
      "recipe-vegetable-noodles",
      "recipe-jeera-rice",
      "recipe-vegetable-sandwich",
    ],
    families: ["fam-instant-masala-noodles", "fam-idli-dosa-batter", "fam-poha"],
    categories: ["cat-instant-and-ready-to-cook-foods"],
    mode: "choices",
  },
  "fish-fry": {
    title: "fish fry",
    recipes: ["recipe-rff-vanjaram-fry", "recipe-rff-nethili-fry"],
    // Fish sold cut for frying are added from the catalogue (see fryFish).
    families: [],
    categories: [],
    mode: "choices",
  },
};

/** Families that are a protein source by kind (eggs, dairy protein, pulses, meat, fish, nuts). */
const PROTEIN_FAMILIES = new Set([
  "eggs",
  "paneer",
  "dal",
  "curd",
  "protein-powder",
  "fam-kabuli-chana",
  "fam-black-chickpeas",
  "fam-green-gram-whole",
  "fam-rajma",
  "fam-horse-gram",
  "fam-black-eyed-peas",
  "fam-peanuts",
  "fam-almonds",
  "fam-roasted-gram",
]);
const isProteinFamily = (familyId: string) =>
  PROTEIN_FAMILIES.has(familyId) || catalog.findFamily(familyId)?.categoryId === "meat";

/** Families of whole grains, millets, fruit and vegetables ("healthy" is read as these). */
const WHOLE_FOOD_CATEGORIES = new Set(["vegetables", "cat-fresh-fruits"]);
const WHOLE_GRAIN_FAMILIES = new Set([
  "fam-rolled-oats",
  "fam-ragi-flour",
  "fam-green-gram-whole",
  "fam-little-millet",
  "fam-foxtail-millet",
  "fam-kodo-millet",
  "fam-barnyard-millet",
  "fam-finger-millet",
  "fam-pearl-millet",
  "fam-whole-wheat-atta",
  "eggs",
  "curd",
]);
/** Steamed or lightly cooked dishes (no deep frying, no sugar syrup). */
const LIGHT_RECIPES = new Set([
  "recipe-idli",
  "recipe-ven-pongal",
  "recipe-upma",
  "recipe-adai",
  "recipe-puttu",
  "recipe-appam",
  "recipe-curd-rice",
  "recipe-rasam",
  "recipe-avial",
  "recipe-rff-aviyal",
  "recipe-rff-kerala-aviyal",
  "recipe-beans-poriyal",
  "recipe-chow-chow-kootu",
  "recipe-rff-kootu",
  "recipe-rff-vegetable-poriyal",
  "recipe-dal-tadka",
  "recipe-sambar-rice",
]);
/** Kerala and Tamil Nadu home dishes (titles that say "Kerala" / "Tamil" are added). */
const STYLE_RECIPES: Record<"kerala" | "tamil", readonly string[]> = {
  kerala: ["recipe-appam", "recipe-puttu", "recipe-avial", "recipe-rff-kerala-aviyal"],
  tamil: [
    "recipe-idli",
    "recipe-dosa",
    "recipe-ven-pongal",
    "recipe-adai",
    "recipe-rff-meen-kuzhambu",
    "recipe-rff-mutton-chukka",
    "recipe-rff-aviyal",
  ],
};

const recipeFamilies = (r: Recipe) =>
  r.ingredients.filter((i) => !i.pantry && !i.optional).map((i) => i.familyId);
const isVegRecipe = (r: Recipe) => r.diet === "vegetarian" || r.diet === "vegan";

const WHOLE_PROTEIN = new Set(["eggs", "paneer"]);
/**
 * A dish counts as protein-rich when it is built on eggs, paneer, meat or fish, or when pulses
 * and nuts are at least 35 % of its ingredients by weight (adai, not idli). Computed from the
 * recipe's own ingredient amounts; no nutrition figures are claimed.
 */
function proteinRich(r: Recipe): boolean {
  let protein = 0;
  let total = 0;
  for (const i of r.ingredients) {
    if (i.optional) continue;
    if (WHOLE_PROTEIN.has(i.familyId) || catalog.findFamily(i.familyId)?.categoryId === "meat")
      return true;
    const base =
      i.requirement.unit === "g" || i.requirement.unit === "kg" ? toBase(i.requirement) : null;
    if (!base) continue;
    total += base.amount;
    if (isProteinFamily(i.familyId)) protein += base.amount;
  }
  return total > 0 && protein / total >= 0.35;
}

function keepRecipe(r: Recipe, prefs: readonly PreferenceId[]): boolean {
  for (const p of prefs) {
    if (p === "vegetarian" && !isVegRecipe(r)) return false;
    if (p === "non-vegetarian" && isVegRecipe(r)) return false;
    if (p === "high-protein" && !proteinRich(r)) return false;
    if (p === "healthy" && !LIGHT_RECIPES.has(r.id)) return false;
    if (p === "kerala" || p === "tamil") {
      const styled = STYLE_RECIPES[p].includes(r.id) || r.title.toLowerCase().includes(p);
      if (!styled) return false;
    }
  }
  return true;
}

function keepFamily(familyId: string, prefs: readonly PreferenceId[]): boolean {
  const family = catalog.findFamily(familyId);
  if (!family) return false;
  const meat = family.categoryId === "meat";
  for (const p of prefs) {
    if (p === "vegetarian" && (meat || familyId === "eggs")) return false;
    if (p === "non-vegetarian" && !meat && familyId !== "eggs") return false;
    if (p === "high-protein" && !isProteinFamily(familyId)) return false;
    if (
      p === "healthy" &&
      !WHOLE_FOOD_CATEGORIES.has(family.categoryId) &&
      !WHOLE_GRAIN_FAMILIES.has(familyId)
    )
      return false;
    // Style words describe dishes; they don't remove plain groceries.
  }
  return true;
}

/** Fish families with a product cut for frying (fry cut, steaks, or whole small fish). */
function fryFish(): string[] {
  const ids: string[] = [];
  for (const p of catalog.productsInCategory("meat")) {
    if (!/fry cut|steaks|whole/i.test(p.name)) continue;
    if (/chicken|mutton|beef|pork|buffalo|sheep|goat|prawn|crab|squid|dried/i.test(p.name))
      continue;
    if (!ids.includes(p.familyId)) ids.push(p.familyId);
  }
  return ids;
}

const available = (p: Product) => catalog.isProductAvailable(p);

function cheapest(familyId: string): { product: Product; variant: Variant } | undefined {
  let best: { product: Product; variant: Variant } | undefined;
  for (const product of catalog.productsInFamily(familyId)) {
    if (!available(product)) continue;
    for (const variant of product.variants) {
      if (!catalog.isVariantAvailable(product, variant)) continue;
      if (!best || variant.pricePaise < best.variant.pricePaise) best = { product, variant };
    }
  }
  return best;
}

function familyImage(familyId: string): Image | undefined {
  return (
    catalog.productsInFamily(familyId).find((p) => available(p) && p.image)?.image ?? undefined
  );
}

/** The dish's first main ingredient with a picture, else any ingredient with one (idli: rice). */
function recipeImage(r: Recipe): Image | undefined {
  const main = recipeFamilies(r);
  const rest = r.ingredients.map((i) => i.familyId).filter((id) => !main.includes(id));
  for (const familyId of [...main, ...rest]) {
    const image = familyImage(familyId);
    if (image) return image;
  }
  return undefined;
}

function familyLabel(familyId: string) {
  return catalog.findFamily(familyId)?.name ?? familyId;
}

const t = (text: string, bold = false) => (bold ? { text, bold } : { text });

function categoryOf(request: ObjectiveRequest): IntentCategory {
  if (request.budget !== undefined) return "budget";
  if (!request.objective) return "clarification";
  if (request.preferences.some((p) => p !== "non-vegetarian")) return "preference";
  return OBJECTIVE_TERMS[request.objective].kind;
}

function preferenceWords(prefs: readonly PreferenceId[]): string {
  const words: Record<PreferenceId, string> = {
    "high-protein": "high-protein",
    healthy: "lighter",
    vegetarian: "vegetarian",
    "non-vegetarian": "",
    kerala: "Kerala-style",
    tamil: "Tamil-style",
  };
  return prefs
    .map((p) => words[p])
    .filter(Boolean)
    .join(", ");
}

/** The objective's recipes and families after preferences, as discovery choices. */
function choicesFor(request: ObjectiveRequest, plan: Plan): DiscoveryChoice[] {
  const prefs = request.preferences;
  const serves = request.servings ? ` for ${request.servings}` : "";
  const recipes = plan.recipes
    .map((id) => catalog.findRecipe(id))
    .filter((r): r is Recipe => Boolean(r))
    .filter((r) => keepRecipe(r, prefs));
  // A style asked for adds the catalogue's recipes titled with it ("Kerala-style aviyal").
  for (const style of prefs.filter((p): p is "kerala" | "tamil" => p === "kerala" || p === "tamil"))
    for (const r of catalog.listRecipes())
      if (
        r.title.toLowerCase().includes(style) &&
        !recipes.includes(r) &&
        plan.recipes.length > 0 &&
        (request.objective === "breakfast" ? false : true)
      )
        recipes.push(r);
  const families = [...plan.families, ...(request.objective === "fish-fry" ? fryFish() : [])]
    .filter((id) => keepFamily(id, prefs))
    .filter((id) => cheapest(id));

  const choices: DiscoveryChoice[] = [];
  for (const r of recipes.slice(0, 5))
    choices.push({
      kind: "recipe",
      id: r.id,
      label: r.title,
      query: `make ${r.title}${serves}`,
      image: recipeImage(r) ?? null,
      note: "Ingredients for the dish",
    });
  for (const id of families.slice(0, Math.max(2, 7 - choices.length))) {
    const c = cheapest(id)!;
    choices.push({
      kind: "products",
      id,
      label: familyLabel(id),
      query: familyLabel(id),
      image: familyImage(id) ?? null,
      note: `From ${formatRupees(c.variant.pricePaise)}`,
    });
  }
  // Prefs that filter categories out (vegetarian, protein) keep only the categories that fit.
  for (const id of plan.categories.slice(0, 1)) {
    const category = catalog.findCategory(id);
    if (!category || prefs.length > 0) continue;
    choices.push({
      kind: "category",
      id,
      label: category.label,
      query: `show ${category.label}`,
      image:
        category.image ?? familyImage(catalog.productsInCategory(id)[0]?.familyId ?? "") ?? null,
      note: "Browse the aisle",
    });
  }
  return choices;
}

/** Families for a budget or basket: the objective's own, then its recipes' main ingredients. */
function basketFamilies(request: ObjectiveRequest, plan: Plan): string[] {
  const prefs = request.preferences;
  const ids = [...plan.families];
  if (ids.length < 4)
    for (const rid of plan.recipes) {
      const r = catalog.findRecipe(rid);
      if (r && keepRecipe(r, prefs)) ids.push(...recipeFamilies(r));
    }
  return [...new Set(ids)].filter((id) => keepFamily(id, prefs) && cheapest(id));
}

function budgetBasket(request: ObjectiveRequest, plan: Plan): AssistantReplyInput {
  const budget = request.budget! * 100;
  const items: ReviewItemInput[] = [];
  let subtotal: Paise = 0;
  const within = (next: Paise) =>
    request.budgetIncludesFees ? priceOrder(next).total <= budget : next <= budget;
  for (const familyId of basketFamilies(request, plan)) {
    const c = cheapest(familyId)!;
    if (!within(subtotal + c.variant.pricePaise)) continue;
    subtotal += c.variant.pricePaise;
    items.push({
      id: `budget-${familyId}`,
      label: familyLabel(familyId),
      status: "ready",
      candidates: [c.product.id],
      productId: c.product.id,
      variantId: c.variant.id,
      quantity: 1,
      note: `${c.variant.label} · ${formatRupees(c.variant.pricePaise)}`,
    });
    if (items.length >= 8) break;
  }
  const what = plan.title;
  const prefs = preferenceWords(request.preferences);
  if (items.length === 0) {
    return {
      kind: "discover",
      category: "budget",
      objective: request.objective ?? null,
      message: [
        t(
          `Nothing for ${prefs ? `${prefs} ` : ""}${what} fits in ${formatRupees(budget)}${request.budgetIncludesFees ? " including the checkout fees" : ""}. Would a different budget work?`,
        ),
      ],
      choices: [],
    };
  }
  const fees = priceOrder(subtotal);
  const feeNote = request.budgetIncludesFees
    ? ` With the simulated delivery, service fee and tax, the total is ${formatRupees(fees.total)}.`
    : ` That's for the items only; the simulated checkout adds delivery ${formatRupees(fees.deliveryFee)}, service ${formatRupees(fees.serviceFee)} and tax (total ${formatRupees(fees.total)}). Say "including fees" to fit everything in ${formatRupees(budget)}.`;
  return {
    kind: "multi-item",
    objective: request.objective ?? null,
    category: "budget",
    items,
    message: [
      t(`Here's a ${prefs ? `${prefs} ` : ""}${what} basket within ${formatRupees(budget)}: `),
      t(`${items.length} items, ${formatRupees(subtotal)}`, true),
      t(`, one pack each at today's prices.${feeNote} Nothing is added until you confirm.`),
    ],
  };
}

function basketReply(request: ObjectiveRequest, plan: Plan): AssistantReplyInput {
  const items: ReviewItemInput[] = basketFamilies(request, plan).map((familyId) => {
    const products = catalog.productsInFamily(familyId).filter(available);
    return {
      id: `basket-${familyId}`,
      label: familyLabel(familyId),
      status: "choose",
      candidates: products.map((p) => p.id),
      productId: null,
      variantId: null,
      quantity: 1,
      suggestions: {},
    };
  });
  return {
    kind: "multi-item",
    objective: request.objective ?? null,
    category: categoryOf(request),
    items,
    message: [
      t(`Here's a starting list for ${plan.title}: `),
      t(`${items.length} items`, true),
      t(
        ". Pick the ones you need and their sizes; skip the rest. Nothing is added until you confirm.",
      ),
    ],
  };
}

const BUDGET_GOALS: readonly ObjectiveId[] = [
  "breakfast",
  "weekly-vegetables",
  "monthly-groceries",
  "cleaning",
  "snacks-time",
];

/** Reply for a request that names a shopping objective, preference or budget (see objectives.ts). */
export function planObjective(request: ObjectiveRequest): AssistantReplyInput {
  // A budget with no goal ("I only have 300 rupees"): ask what it is for, with choices.
  if (!request.objective) {
    const budget = request.budget ?? 0;
    return {
      kind: "discover",
      category: "clarification",
      objective: null,
      message: [
        t(`What would you like ${formatRupees(budget * 100)} to cover? `),
        t(
          `I'll fill a basket from the catalogue at today's prices${request.budgetIncludesFees ? ", including the simulated checkout fees" : '. The simulated checkout fees (delivery, service, tax) come on top unless you say "including fees"'}.`,
        ),
      ],
      choices: BUDGET_GOALS.map((id) => {
        const plan = OBJECTIVE_PLANS[id];
        const first = plan.families.find((f) => cheapest(f));
        return {
          kind: "objective" as const,
          id,
          label: `${plan.title[0]!.toUpperCase()}${plan.title.slice(1)}`,
          query: `${plan.title} under ${budget} rupees${request.budgetIncludesFees ? " including fees" : ""}`,
          image: (first ? familyImage(first) : undefined) ?? null,
          note: `Within ${formatRupees(budget * 100)}`,
        };
      }),
    };
  }

  const plan = OBJECTIVE_PLANS[request.objective];
  if (request.budget !== undefined) return budgetBasket(request, plan);
  if (plan.mode === "basket") return basketReply(request, plan);

  const choices = choicesFor(request, plan);
  const prefs = preferenceWords(request.preferences);
  if (choices.length === 0) {
    return {
      kind: "discover",
      category: categoryOf(request),
      objective: request.objective,
      message: [
        t(
          `I don't have ${prefs ? `${prefs} ` : ""}options for ${plan.title} in the catalogue right now. Would you like to see all ${plan.title} ideas instead?`,
        ),
      ],
      choices: [],
    };
  }
  return {
    kind: "discover",
    category: categoryOf(request),
    objective: request.objective,
    message: [
      t(`Here are ${prefs ? `${prefs} ` : ""}ideas for `),
      t(plan.title, true),
      t(
        `${request.servings ? ` for ${request.servings}` : ""}. Pick a dish for its ingredients, or a product to choose a size. Nothing is added until you confirm.`,
      ),
    ],
    choices,
  };
}
