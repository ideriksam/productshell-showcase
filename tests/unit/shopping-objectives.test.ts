// SHOWCASE SUBSTITUTION (see SNAPSHOT.md): cases that need the withheld catalogue packages are
// declared with itWithPackages and reported as skipped; their assertions are unchanged.
import { describe, expect, it } from "vitest";

import { priceOrder } from "@/domain/pricing";
import { OBJECTIVE_IDS, readObjective } from "@/domain/shopping/objectives";
import * as catalog from "@/services/adapters/catalog";
import { interpretUtterance } from "@/services/adapters/intelligence";
import { OBJECTIVE_PLANS } from "@/services/adapters/shopping-planner";
import { services } from "@/services";
import type { AssistantReply } from "@/services/contracts/assistant";
import { llmIntentSchema, toCanonicalUtterance } from "@/services/contracts/intent";
import { itWithPackages, splitByPackages } from "./helpers/catalog-packages";

const ask = (text: string) => services.assistant.interpret(text, {});
type Of<K extends AssistantReply["kind"]> = Extract<AssistantReply, { kind: K }>;

describe("objective taxonomy is grounded in the catalogue", () => {
  itWithPackages.each(OBJECTIVE_IDS)(
    "%s names only recipes, families and categories that exist",
    (id) => {
      const plan = OBJECTIVE_PLANS[id];
      for (const r of plan.recipes) expect(catalog.findRecipe(r), r).toBeDefined();
      for (const f of plan.families) expect(catalog.findFamily(f), f).toBeDefined();
      for (const c of plan.categories) expect(catalog.findCategory(c), c).toBeDefined();
    },
  );
});

describe("semantic shopping requests (deterministic, LLM disabled)", () => {
  // Acceptance examples from the brief; the reader works from a taxonomy, not these sentences.
  const [DISCOVER, DISCOVER_WITH_PACKAGES] = splitByPackages<[string, string]>(
    [
      ["breakfast", "breakfast"],
      ["Breakfast", "breakfast"],
      ["Morning breakfast things", "breakfast"],
      ["Morning breakfast ku items", "breakfast"],
      ["Naalaiku breakfast ku enna venum", "breakfast"],
      ["High-protein breakfast", "breakfast"],
      ["School lunch", "school-lunch"],
      ["Evening snacks", "snacks-time"],
      ["Weekend snacks", "snacks-time"],
      ["Guests are coming tomorrow", "guests"],
      ["Something easy to cook tonight", "quick-meal"],
      ["Kerala-style breakfast", "breakfast"],
      ["Non-veg items for Sunday", "non-veg"],
      // Tamil script, Malayalam and mixed forms of the same goals
      ["காலை உணவுக்கு என்ன வேண்டும்", "breakfast"],
      ["நாளைக்கு காலை டிபன் என்ன வேணும்", "breakfast"],
      ["നാളെ പ്രാതലിന് എന്ത് വേണം", "breakfast"],
      ["விருந்தாளிகள் வர்றாங்க", "guests"],
      ["asaivam sunday ku", "non-veg"],
    ],
    ["Guests are coming tomorrow", "Something easy to cook tonight", "விருந்தாளிகள் வர்றாங்க"],
  );

  const offersChoices = (text: string, objective: string) => {
    const reply = ask(text);
    expect(reply.kind, JSON.stringify(reply.message)).toBe("discover");
    const r = reply as Of<"discover">;
    expect(r.objective).toBe(objective);
    expect(r.choices.length).toBeGreaterThan(1);
    expect(r.message.map((m) => m.text).join("")).not.toMatch(/brand/i);
    // Every choice is something the catalogue has.
    for (const c of r.choices) {
      if (c.kind === "recipe") expect(catalog.findRecipe(c.id)).toBeDefined();
      if (c.kind === "products") expect(catalog.productsInFamily(c.id).length).toBeGreaterThan(0);
      if (c.kind === "category") expect(catalog.findCategory(c.id)).toBeDefined();
    }
  };
  it.each(DISCOVER)("%s → choices for %s, never a brand question", offersChoices);
  itWithPackages.each(DISCOVER_WITH_PACKAGES)(
    "%s → choices for %s, never a brand question",
    offersChoices,
  );

  it("choices resolve through the normal engine to a dish or products (nothing added)", () => {
    const r = ask("breakfast") as Of<"discover">;
    for (const c of r.choices) {
      const next = ask(c.query);
      expect(["recipe", "search", "fuzzy", "multi-item", "type-required"]).toContain(next.kind);
      if (next.kind === "message") expect(next.cartOps).toEqual([]);
    }
  });

  itWithPackages("preferences are applied from catalogue data", () => {
    const protein = ask("High-protein breakfast") as Of<"discover">;
    expect(protein.choices.map((c) => c.id)).toEqual(
      expect.arrayContaining(["recipe-adai", "eggs", "paneer"]),
    );
    expect(protein.choices.map((c) => c.id)).not.toContain("recipe-idli");
    const kerala = ask("Kerala-style breakfast") as Of<"discover">;
    const recipes = kerala.choices.filter((c) => c.kind === "recipe").map((c) => c.id);
    expect(recipes).toEqual(["recipe-appam", "recipe-puttu"]);
    const veg = ask("vegetarian dinner") as Of<"discover">;
    for (const c of veg.choices.filter((c) => c.kind === "recipe"))
      expect(["vegetarian", "vegan"]).toContain(catalog.getRecipe(c.id).diet);
  });

  const [LISTS, LISTS_WITH_PACKAGES] = splitByPackages(
    [
      ["Vegetables for the week", "weekly-vegetables", "vegetables"],
      ["Monthly groceries", "monthly-groceries", undefined],
      ["Cleaning essentials", "cleaning", "household"],
    ] as const,
    ["Vegetables for the week", "Cleaning essentials"],
  );
  const listsWithSizesOpen = (text: string, objective: string, category: string | undefined) => {
    const reply = ask(text);
    expect(reply.kind).toBe("multi-item");
    const r = reply as Of<"multi-item">;
    expect(r.objective).toBe(objective);
    expect(r.items.length).toBeGreaterThan(4);
    for (const item of r.items) {
      expect(item.status).toBe("choose"); // nothing preselected or added
      expect(item.productId).toBeNull();
      for (const id of item.candidates) {
        expect(catalog.findProduct(id)).toBeDefined();
        if (category) expect(catalog.getProduct(id).categoryId).toBe(category);
      }
    }
  };
  it.each(LISTS)("%s → a confirmation list with sizes left to the shopper", listsWithSizesOpen);
  itWithPackages.each(LISTS_WITH_PACKAGES)(
    "%s → a confirmation list with sizes left to the shopper",
    listsWithSizesOpen,
  );

  it.each([
    ["Healthy breakfast under 500 rupees", 500, false],
    ["breakfast under ₹150", 150, false],
    ["breakfast under 150 rupees including fees", 150, true],
    ["cleaning essentials within 200 rs", 200, false],
  ] as const)("%s → a basket priced from the catalogue within ₹%i", (text, budget, fees) => {
    const reply = ask(text);
    expect(reply.kind).toBe("multi-item");
    const r = reply as Of<"multi-item">;
    expect(r.category).toBe("budget");
    let subtotal = 0;
    for (const item of r.items) {
      expect(item.status).toBe("ready");
      const product = catalog.getProduct(item.productId!);
      const variant = catalog.findVariant(product, item.variantId)!;
      expect(catalog.isVariantAvailable(product, variant)).toBe(true);
      expect(item.note).toContain(variant.label); // the pack size is shown
      subtotal += variant.pricePaise * item.quantity;
    }
    const spent = fees ? priceOrder(subtotal).total : subtotal;
    expect(spent).toBeLessThanOrEqual(budget * 100);
    const text_ = r.message.map((m) => m.text).join("");
    // Says whether the simulated fees are included.
    expect(text_).toMatch(fees ? /total is ₹/ : /items only/);
  });

  it("a budget alone asks what it is for, with choices", () => {
    const reply = ask("I only have 300 rupees") as Of<"discover">;
    expect(reply.kind).toBe("discover");
    expect(reply.category).toBe("clarification");
    expect(reply.choices.map((c) => c.query)).toContain("breakfast under 300 rupees");
    expect(reply.message.map((m) => m.text).join("")).toMatch(/fees/);
  });

  itWithPackages("named products and recipes keep working; the goal is context", () => {
    expect(["search", "type-required"]).toContain(ask("eggs for breakfast").kind);
    const aviyal = ask("Aviyal for four people");
    expect(aviyal.kind).toBe("recipe");
    expect((aviyal as Of<"recipe">).servings).toBe(4);
    expect(ask("snacks").kind).toBe("search"); // the aisle, as before
    expect(["search", "type-required"]).toContain(ask("2 packets of Aavin milk").kind);
  });

  it("does not turn unrelated words into a goal", () => {
    expect(readObjective("2 kg tomato")).toBeNull();
    expect(readObjective("breakdown truck")).toBeNull();
    expect(readObjective("vanjaram 500g")).toBeNull();
  });
});

describe("LLM contract: discover is structured, then grounded by the engine", () => {
  const base = {
    items: [],
    dish: null,
    servings: null,
    quantity: null,
    target: null,
    budget_includes_fees: false,
  };

  it("turns a discover intent into words the deterministic reader resolves", () => {
    const intent = llmIntentSchema.parse({
      ...base,
      action: "discover",
      objective: "breakfast",
      preferences: ["high-protein"],
      budget_rupees: null,
    });
    const canonical = toCanonicalUtterance(intent)!;
    const reply = ask(canonical) as Of<"discover">;
    expect(reply.objective).toBe("breakfast");
    expect(reply.category).toBe("preference");
  });

  it("budget-only intent and the fee flag survive the conversion", () => {
    const canonical = toCanonicalUtterance(
      llmIntentSchema.parse({
        ...base,
        action: "discover",
        objective: null,
        preferences: [],
        budget_rupees: 300,
        budget_includes_fees: true,
      }),
    )!;
    expect(canonical).toBe("under 300 rupees including fees");
    expect(ask(canonical).kind).toBe("discover");
  });

  it("older model output without the new fields still parses", () => {
    const parsed = llmIntentSchema.parse({
      ...base,
      action: "add",
      items: [{ name: "curd", count: 1, amount: null, unit: null }],
    });
    expect(parsed.preferences).toEqual([]);
    expect(parsed.objective).toBeNull();
  });

  it("when Groq is rate-limited the deterministic engine still answers breakfast", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ ok: false, reason: "rate-limited" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;
    const result = await interpretUtterance(
      "Naalaiku breakfast ku enna venum",
      {},
      services.assistant.interpret,
      { enabled: true, fetchImpl },
    );
    expect(result.source).toBe("deterministic");
    expect(result.reason).toBe("rate-limited");
    expect(result.reply.kind).toBe("discover");
  });

  it("an LLM reading of a goal as an item name is still understood", async () => {
    // The failure seen in testing: the model returned add { name: "breakfast" }.
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({ ok: true, intent: {}, canonical: "breakfast", model: "test" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;
    const result = await interpretUtterance(
      "காலை உணவுக்கு என்ன வேண்டும்",
      {},
      services.assistant.interpret,
      { enabled: true, fetchImpl },
    );
    expect(result.reply.kind).toBe("discover");
  });
});
