import { MAX_LINE_QUANTITY } from "@/domain/cart";
import { formatMeasure, measureEquals, toBase } from "@/domain/measure";
import {
  FILLER,
  parseIntent,
  parseSegment,
  SIZE_WORDS,
  type Intent,
  type Segment,
} from "@/domain/intent/parse";
import {
  CONDITIONAL_SWAP,
  CONTRADICTIONS,
  NON_FOOD_ANIMALS,
  PROTECTED_WILDLIFE,
  fold,
} from "@/domain/intent/lexicon";
import {
  joinTamilSandhi,
  normalize,
  phraseKey,
  similarity,
  singular,
  soundKey,
} from "@/domain/intent/text";
import {
  assistantReplySchema,
  type AssistantContext,
  type AssistantReply,
  type AssistantReplyInput,
  type CartOp,
  type OfferInput,
  type ReviewItemInput,
  type RichText,
} from "@/services/contracts/assistant";
import type { Measure, Product, Variant } from "@/services/contracts/catalog";

import * as catalog from "./catalog";
import { retrieve, type Retrieved } from "./retrieval";
import { productTitle } from "@/domain/product-title";
import { readObjective } from "@/domain/shopping/objectives";
import { planObjective } from "./shopping-planner";

/**
 * SIMULATED assistant: a deterministic, catalog-driven interpreter standing in for the AI service.
 *
 *   utterance → parseIntent (domain/intent/parse.ts) → resolve each segment: exact catalogue
 *   names, then their transliteration fold ("chappathi"), then catalogue-grounded retrieval over
 *   product / family text with the shopper lexicon (retrieval.ts, domain/intent/lexicon.ts) →
 *   choose the reply from the RESOLVED DATA (how many items, how many candidates, stock, sizes) →
 *   validate with the reply schema.
 *
 * This is NOT an LLM. No model provider is configured (SERVICE_MODE.assistant = "simulated"). A
 * server-side LLM adapter could replace `interpret` behind the same contract: its structured
 * output would still have to pass this schema and resolve to catalogue ids.
 *
 * Nothing here is keyed to particular demo sentences. Same input + same catalog + same context →
 * same reply. No network, no model, no randomness.
 */

const t = (text: string, bold?: boolean): RichText[number] => (bold ? { text, bold } : { text });

const listNames = (names: string[], joiner = "and") =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} ${joiner} ${names.at(-1)}`;

const titleCase = (text: string) => text.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** Most product cards in one reply; larger lists ask the user to narrow down. */
const MAX_OFFERS = 12;

/** Display name used in messages: "Aavin Milk", "India Gate Basmati rice" (shared rule). */
function displayName(p: Product): string {
  return productTitle(p);
}

// ── Segment resolution ───────────────────────────────────────────────────────────────

type Match =
  | {
      kind: "products";
      productIds: string[];
      familyId?: string | undefined;
      generic: boolean;
      missing?: string | undefined;
    }
  | { kind: "fuzzy"; heard: string; productIds: string[] }
  | { kind: "category"; categoryId: string; exact: boolean }
  | { kind: "recipe"; recipeId: string }
  | { kind: "none" };

type Resolved = { segment: Segment; match: Match; leftovers: string[]; label: string };

const STOP = new Set(["for", "of", "with", "the", "a", "an", "some", "pack", "packet", "dozen"]);

function matchPhrases(words: string[]) {
  // Single filler words ("fresh", "kit") never name anything on their own.
  const { phrases, folded, maxPhraseTokens } = catalog.getIndex();
  const keys = words.map(singular);
  const used = new Array<boolean>(keys.length).fill(false);
  const found: {
    targets: ReturnType<typeof phrases.get> & object;
    start: number;
    length: number;
  }[] = [];
  const { qualifiers, maxQualifierTokens } = catalog.getIndex();
  for (let i = 0; i < keys.length; i++) {
    if (used[i]) continue;
    // A multi-word preparation phrase ("kothu kari") outranks a shorter catalogue name inside it
    // ("kothu" folds to "kootu"): it is left for `narrow` and cut-only resolution.
    let qualifierLength = 0;
    for (let len = Math.min(maxQualifierTokens, keys.length - i); len >= 2; len--)
      if (
        qualifiers.has(
          keys
            .slice(i, i + len)
            .map(fold)
            .join(" "),
        )
      ) {
        qualifierLength = len;
        break;
      }
    for (let len = Math.min(maxPhraseTokens, keys.length - i); len >= 1; len--) {
      if (len < qualifierLength) {
        i += qualifierLength - 1;
        break;
      }
      const key = keys.slice(i, i + len).join(" ");
      // Exact spelling first, then the transliteration fold ("chappathi", "chapatti", "idly").
      const targets =
        len === 1 && FILLER.has(key)
          ? undefined
          : (phrases.get(key) ?? folded.get(key.split(" ").map(fold).join(" ")));
      if (targets) {
        found.push({ targets, start: i, length: len });
        for (let k = i; k < i + len; k++) used[k] = true;
        i += len - 1;
        break;
      }
    }
  }
  const leftovers = words.filter(
    (w, i) => !used[i] && !STOP.has(w) && !FILLER.has(w) && !SIZE_WORDS.has(w) && w.length > 1,
  );
  /** Words no catalogue name used, in order, fillers kept (qualifiers like "with bone" span them). */
  const rest = words.filter((_, i) => !used[i]);
  return { found, leftovers, rest };
}

// ── Preparation and cut ─────────────────────────────────────────────────────────────

const tokenCache = new WeakMap<Product, Set<string>>();
/** Folded words of a product's name and attribute values ("steaks", "boneless", "fry"). */
function productTokens(p: Product): Set<string> {
  let set = tokenCache.get(p);
  if (!set) {
    const text = [p.name, ...Object.values(p.attributes)].join(" ");
    set = new Set(phraseKey(text).split(" ").map(fold));
    tokenCache.set(p, set);
  }
  return set;
}

type Narrowed = {
  products: Product[];
  /** Words that described the products (consumed: not unknown). */
  consumed: Set<string>;
  /** Preparation asked for that none of the candidates has ("boneless" seer steaks). */
  unmet: string[];
};

/**
 * Narrows already-named products by the remaining words: catalogue qualifiers first ("elumbu
 * illama" → bone: boneless, "clean panni" → cleaning: cleaned), then words of the products' own
 * names and attributes ("curry cut", "steaks", "fry"). Never adds a product; a qualifier none of
 * the candidates can satisfy is reported as unmet instead of being dropped silently.
 */
function narrow(products: readonly Product[], words: readonly string[]): Narrowed {
  const { qualifiers, maxQualifierTokens } = catalog.getIndex();
  const folded = words.map((w) => fold(singular(w)));
  let current = [...products];
  const consumed = new Set<string>();
  const unmet: string[] = [];
  for (let i = 0; i < words.length; i++) {
    let step = 0;
    for (let len = Math.min(maxQualifierTokens, words.length - i); len >= 1 && !step; len--) {
      const qs = qualifiers.get(folded.slice(i, i + len).join(" "));
      if (!qs) continue;
      // Size and cut words only count where the candidates describe that attribute at all.
      if (!current.some((p) => qs.some((q) => q.key in p.attributes))) continue;
      const phrase = words.slice(i, i + len);
      const kept = current.filter((p) => qs.some((q) => catalog.hasQualifier(p, q)));
      if (kept.length > 0) current = kept;
      else unmet.push(phrase.join(" "));
      phrase.forEach((w) => consumed.add(w));
      step = len;
    }
    if (!step) {
      step = 1;
      const word = folded[i]!;
      if (word.length >= 3 && !FILLER.has(words[i]!) && !STOP.has(words[i]!)) {
        const kept = current.filter((p) => productTokens(p).has(word));
        if (kept.length > 0) current = kept;
        // A word of these products' own names ("cut" in "curry cut") describes them even when
        // it no longer separates the remaining ones.
        if (kept.length > 0 || products.some((p) => productTokens(p).has(word)))
          consumed.add(words[i]!);
      }
    }
    i += step - 1;
  }
  return { products: current, consumed, unmet };
}

/** Whether every content word of a segment is a preparation phrase ("elumbu illama"). */
function qualifierOnly(segment: Segment): boolean {
  if (segment.measure || segment.count !== undefined) return false;
  const { qualifiers, maxQualifierTokens } = catalog.getIndex();
  const keys = segment.terms.map((w) => fold(singular(w)));
  let content = 0;
  for (let i = 0; i < keys.length; i++) {
    let len = Math.min(maxQualifierTokens, keys.length - i);
    while (len >= 1 && !qualifiers.has(keys.slice(i, i + len).join(" "))) len--;
    if (len >= 1) {
      content += 1;
      i += len - 1;
    } else if (!FILLER.has(segment.terms[i]!) && !STOP.has(segment.terms[i]!)) return false;
  }
  return content > 0;
}

/**
 * "Arai kilo aatukari, elumbu illama": a comma before a preparation phrase does not start a new
 * item; the phrase belongs to the item before it.
 */
function attachQualifiers(segments: readonly Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const seg of segments) {
    const previous = out.at(-1);
    if (previous && qualifierOnly(seg)) {
      out[out.length - 1] = {
        ...previous,
        text: `${previous.text} ${seg.text}`,
        words: [...previous.words, ...seg.words],
        terms: [...previous.terms, ...seg.terms],
      };
    } else out.push(seg);
  }
  return out;
}

/** Distinct families of a product list, in order. */
const familiesOf = (products: readonly Product[]) => [...new Set(products.map((p) => p.familyId))];

function fuzzyBrand(word: string, products: readonly Product[]) {
  const scored = products.map((p) => {
    const names = [...p.aliases, p.brand ?? "", p.name]
      .flatMap((a) => phraseKey(a).split(" "))
      .filter((x) => x.length >= 3);
    const score = Math.max(
      0,
      ...names.map((n) => Math.max(similarity(word, n), soundKey(word) === soundKey(n) ? 0.8 : 0)),
    );
    return { p, score };
  });
  return scored.toSorted((a, b) => b.score - a.score || (b.p.rating ?? 0) - (a.p.rating ?? 0));
}

function resolveSegment(segment: Segment): Resolved {
  const { found, leftovers: spoken, rest } = matchPhrases(segment.terms);
  let leftovers = spoken;
  // Products are ranked by how many of the spoken words name them, so "India Gate basmati"
  // keeps India Gate (named by brand + variety) over another basmati (variety only).
  const productScore = new Map<string, number>();
  const familyIds: string[] = [];
  let categoryId: string | undefined;
  let recipeId: string | undefined;
  for (const f of found) {
    for (const target of f.targets) {
      if (target.kind === "product")
        target.productIds.forEach((id) =>
          productScore.set(id, (productScore.get(id) ?? 0) + f.length),
        );
      else if (target.kind === "family") familyIds.push(target.familyId);
      else if (target.kind === "category") categoryId ??= target.categoryId;
      else recipeId ??= target.recipeId;
    }
  }
  const familyId = familyIds.at(-1);
  const heard = segment.words.filter((w) => !SIZE_WORDS.has(w)).join(" ");
  /** The catalogue phrase(s) said ("meen" in "meen fry panna nalla meen"). */
  const named = [
    ...new Set(
      found
        .filter((f) => f.targets.some((x) => x.kind === "product"))
        .map((f) => segment.terms.slice(f.start, f.start + f.length).join(" ")),
    ),
  ].join(" ");
  const label = familyId ? catalog.getFamily(familyId).name : titleCase(named || heard);

  const bestScore = Math.max(0, ...productScore.values());
  const productIds = new Set(
    [...productScore].filter(([, v]) => v === bestScore).map(([id]) => id),
  );

  // Brand / product named.
  if (productIds.size > 0) {
    let ids = [...productIds];
    // Several products named by one word ("mutton", "mathi"): the other words choose among them.
    if (ids.length > 1 && !familyId) {
      const n = narrow(ids.map(catalog.getProduct), rest);
      ids = n.products.map((p) => p.id);
      leftovers = leftovers.filter((w) => !n.consumed.has(w));
      if (n.unmet.length > 0 || leftovers.length > 0)
        return {
          segment,
          leftovers,
          label,
          match: {
            kind: "products",
            productIds: ids,
            generic: true,
            missing: [...n.unmet, ...leftovers].join(" "),
          },
        };
    }
    if (familyId) {
      const inFamily = ids.filter((id) => catalog.getProduct(id).familyId === familyId);
      if (inFamily.length === 0) {
        // "Amul curd": the brand exists, but not in this family. Offer the family instead.
        return {
          segment,
          leftovers,
          label,
          match: {
            kind: "products",
            productIds: catalog.productsInFamily(familyId).map((p) => p.id),
            familyId,
            generic: true,
            missing: heard,
          },
        };
      }
      ids = inFamily;
    }
    const single = ids.length === 1 ? catalog.getProduct(ids[0]!) : undefined;
    return {
      segment,
      leftovers,
      label: single ? displayName(single) : label,
      match: {
        kind: "products",
        productIds: ids,
        familyId: familyId ?? single?.familyId,
        generic: false,
      },
    };
  }

  // Only a generic product noun ("milk", "rice"): offer the family, unless an unknown word
  // next to it sounds like one of the family's brands ("Avon milk" → Aavin).
  if (familyId) {
    // "vanjaram clean panni", "aatukari elumbu illama": preparation words choose within the family.
    const n = narrow(catalog.productsInFamily(familyId), rest);
    const products = n.products;
    leftovers = leftovers.filter((w) => !n.consumed.has(w));
    const unknown = leftovers.filter((w) => w.length >= 3);
    if (n.unmet.length > 0)
      return {
        segment,
        leftovers,
        label,
        match: {
          kind: "products",
          productIds: products.map((p) => p.id),
          familyId,
          generic: true,
          missing: n.unmet.join(" "),
        },
      };
    if (unknown.length > 0) {
      const ranked = fuzzyBrand(unknown.join(" "), products);
      const best = ranked[0];
      if (best && best.score >= 0.5) {
        // Closest match first, then the most popular alternative from the same family.
        const alternative = products
          .filter((p) => p.id !== best.p.id)
          .toSorted((a, b) => (b.rating ?? 0) - (a.rating ?? 0))[0];
        return {
          segment,
          leftovers,
          label,
          match: {
            kind: "fuzzy",
            heard: titleCase(heard),
            productIds: alternative ? [best.p.id, alternative.id] : [best.p.id],
          },
        };
      }
      return {
        segment,
        leftovers,
        label,
        match: {
          kind: "products",
          productIds: products.map((p) => p.id),
          familyId,
          generic: true,
          missing: heard,
        },
      };
    }
    return {
      segment,
      leftovers,
      label,
      match: {
        kind: "products",
        productIds: products.map((p) => p.id),
        familyId,
        generic: products.length > 1,
      },
    };
  }

  // A cut named without the meat ("kothu kari", "keema"): every product of that cut, so the
  // shopper chooses the animal. Cut qualifiers only; "boneless" alone is not a product.
  if (!recipeId && found.length === 0) {
    const { qualifiers } = catalog.getIndex();
    const cut = rest
      .map((_, i) => rest.slice(i, i + 3))
      .flatMap((w) => [w.slice(0, 1), w.slice(0, 2), w.slice(0, 3)])
      .flatMap((w) => qualifiers.get(w.map((x) => fold(singular(x))).join(" ")) ?? [])
      .filter((q) => q.key === "cut");
    if (cut.length > 0) {
      const ids = catalog
        .listProducts()
        .filter((p) => cut.some((q) => catalog.hasQualifier(p, q)))
        .map((p) => p.id);
      const n = narrow(ids.map(catalog.getProduct), rest);
      if (n.products.length > 0)
        return {
          segment,
          leftovers: leftovers.filter((w) => !n.consumed.has(w)),
          label: titleCase(heard),
          match: {
            kind: "products",
            productIds: n.products.map((p) => p.id),
            generic: n.products.length > 1,
          },
        };
    }
  }

  if (recipeId && !categoryId && leftovers.length === 0) {
    return {
      segment,
      leftovers,
      label: catalog.getRecipe(recipeId).title,
      match: { kind: "recipe", recipeId },
    };
  }

  // Catalogue-grounded retrieval over product names, families and the shopper lexicon:
  // "atta" / "wheat flour" / "godhumai maavu" → atta products, "dosa maavu" → idli dosa batter,
  // "chapathi flour" → the chapati recipe's atta. Only real catalogue products can come back.
  const retrieved = retrieveFor(segment, recipeId, categoryId, leftovers);
  if (retrieved) return { segment, leftovers, ...retrieved };

  // Unknown words: try close spellings of anything the catalog knows ("tomatoe", "corriander").
  if (leftovers.length > 0 && !categoryId) {
    const { vocabulary } = catalog.getIndex();
    const hits = new Map<string, number>();
    for (const word of leftovers) {
      if (word.length < 4) continue;
      for (const [vocab, targets] of vocabulary) {
        const score = similarity(singular(word), vocab);
        if (score < 0.75) continue;
        for (const target of targets) {
          const ids =
            target.kind === "product"
              ? target.productIds
              : target.kind === "family"
                ? catalog.productsInFamily(target.familyId).map((p) => p.id)
                : [];
          for (const id of ids) hits.set(id, Math.max(hits.get(id) ?? 0, score));
        }
      }
    }
    if (hits.size > 0) {
      const ids = [...hits.entries()]
        .toSorted(
          (a, b) =>
            b[1] - a[1] ||
            (catalog.getProduct(b[0]).rating ?? 0) - (catalog.getProduct(a[0]).rating ?? 0),
        )
        .slice(0, 3)
        .map(([id]) => id);
      return {
        segment,
        leftovers,
        label: titleCase(heard),
        match: { kind: "fuzzy", heard: titleCase(heard), productIds: ids },
      };
    }
  }

  if (categoryId) {
    const category = catalog.getCategory(categoryId);
    const exact =
      leftovers.length === 0 &&
      [category.id, category.label, ...category.aliases]
        .map(phraseKey)
        .includes(phraseKey(heard)) &&
      (phraseKey(heard) === phraseKey(category.id) ||
        phraseKey(heard) === phraseKey(category.label));
    return {
      segment,
      leftovers,
      label: titleCase(heard),
      match: { kind: "category", categoryId, exact },
    };
  }
  return { segment, leftovers, label: titleCase(heard || segment.text), match: { kind: "none" } };
}

/** Words that carry product meaning (no fillers, sizes or connectives). */
const contentWords = (words: readonly string[]) =>
  words.filter((w) => !STOP.has(w) && !FILLER.has(w) && !SIZE_WORDS.has(w) && w.length > 1);

function retrieveFor(
  segment: Segment,
  recipeId: string | undefined,
  categoryId: string | undefined,
  leftovers: string[],
): Pick<Resolved, "match" | "label"> | null {
  const heard = titleCase(segment.words.filter((w) => !SIZE_WORDS.has(w)).join(" "));
  if (categoryId && leftovers.length === 0) {
    // A category's own name ("dairy", "staples") browses; an alias ("atta") is a product word.
    const category = catalog.getCategory(categoryId);
    const key = phraseKey(heard);
    if (key === phraseKey(category.id) || key === phraseKey(category.label)) return null;
  }
  let hits: Retrieved[] = [];
  if (recipeId) {
    // "dosa batter", "chapathi flour": the words that aren't the dish name, among the recipe's
    // own ingredients.
    const recipe = catalog.getRecipe(recipeId);
    const dish = new Set(
      [recipe.title, ...recipe.aliases].flatMap((a) => phraseKey(a).split(" ").map(fold)),
    );
    const rest = contentWords(segment.words).filter((w) => !dish.has(fold(singular(w))));
    const families = new Set(recipe.ingredients.map((i) => i.familyId));
    if (rest.length > 0) hits = retrieve(rest, { within: (p) => families.has(p.familyId) });
    if (!(hits[0] && hits[0].coverage > 0.999)) hits = [];
  }
  if (hits.length === 0) hits = retrieve(contentWords(segment.words));
  const best = hits[0];
  if (!best) return null;
  if (best.coverage > 0.999 && !best.approximate) {
    const top = hits.filter((h) => h.coverage > 0.999 && !h.approximate).map((h) => h.product);
    const families = new Set(top.map((p) => p.familyId));
    const familyId = families.size === 1 ? top[0]!.familyId : undefined;
    // One family: offer the whole family (every size and brand of "atta"), in-stock first.
    const ids = familyId
      ? catalog.productsInFamily(familyId).map((p) => p.id)
      : top.map((p) => p.id);
    const single = ids.length === 1 ? catalog.getProduct(ids[0]!) : undefined;
    return {
      label: single ? displayName(single) : familyId ? catalog.getFamily(familyId).name : heard,
      match: { kind: "products", productIds: ids, familyId, generic: ids.length > 1 },
    };
  }
  if (best.coverage >= 0.5) {
    return {
      label: heard,
      match: { kind: "fuzzy", heard, productIds: hits.slice(0, 3).map((h) => h.product.id) },
    };
  }
  return null;
}

// ── Variant resolution ───────────────────────────────────────────────────────────────

type VariantPick = { variantId: string | null; quantity: number; note?: string | undefined };

function pickVariant(product: Product, segment: Segment): VariantPick {
  const count = segment.count ?? 1;
  if (segment.measure) {
    const exact = product.variants.find((v) => measureEquals(v.measure, segment.measure!));
    if (exact) return { variantId: exact.id, quantity: count };
    // "2kg dal" with 500g / 1kg packs → 2 × 1kg (largest pack that divides the amount exactly).
    const need = toBase(segment.measure);
    const divisor = product.variants
      .filter((v) => {
        const b = toBase(v.measure);
        const k = need.amount / b.amount;
        return b.base === need.base && k > 1 && k <= 10 && Math.abs(k - Math.round(k)) < 1e-6;
      })
      .toSorted((a, b) => toBase(b.measure).amount - toBase(a.measure).amount)[0];
    if (divisor) {
      const packs = Math.round(need.amount / toBase(divisor.measure).amount);
      return {
        variantId: divisor.id,
        quantity: packs * count,
        note: `${packs} × ${divisor.label} for ${formatMeasure(segment.measure)}`,
      };
    }
    return {
      variantId: null,
      quantity: count,
      note: `Not sold as ${formatMeasure(segment.measure)}. Choose a size.`,
    };
  }
  const hinted = product.variants.filter((v) =>
    segment.sizeWords.some((w) => v.aliases.some((a) => phraseKey(a) === phraseKey(w))),
  );
  if (hinted.length === 1) return { variantId: hinted[0]!.id, quantity: count };
  if (product.variants.length === 1) return { variantId: product.variants[0]!.id, quantity: count };
  return { variantId: null, quantity: count };
}

function pickType(product: Product, segment: Segment): string | null {
  if (!product.types?.length) return null;
  const words = new Set(segment.words.map(singular));
  const type = product.types.find((x) => x.aliases.some((a) => words.has(singular(phraseKey(a)))));
  return type?.id ?? null;
}

function offerFor(product: Product, segment: Segment): OfferInput {
  const pick = pickVariant(product, segment);
  const variant = catalog.findVariant(product, pick.variantId);
  const limit = Math.min(MAX_LINE_QUANTITY, variant?.maxPerOrder ?? MAX_LINE_QUANTITY);
  const quantity = Math.min(pick.quantity, limit);
  const note =
    quantity < pick.quantity
      ? `You asked for ${pick.quantity}; the limit is ${limit} per order.`
      : pick.note;
  return {
    productId: product.id,
    variantId: pick.variantId,
    typeId: pickType(product, segment),
    quantity,
    ...(note ? { note } : {}),
  };
}

const variantOf = (product: Product, id: string | null): Variant | undefined =>
  catalog.findVariant(product, id);

/** A resolved product cannot be bought as requested: out of stock overall or in that size. */
function unavailable(product: Product, offer: OfferInput): boolean {
  if (!catalog.isProductAvailable(product)) return true;
  const v = variantOf(product, offer.variantId);
  return v !== undefined && !catalog.isVariantAvailable(product, v);
}

/** Substitute offer: same requested size where possible, otherwise the size must be chosen. */
function substituteOffer(product: Product, wanted: OfferInput): OfferInput | null {
  const wantedVariant = variantOf(product, wanted.variantId);
  for (const sub of catalog.substitutesFor(product)) {
    const same = wantedVariant
      ? sub.variants.find(
          (v) =>
            measureEquals(v.measure, wantedVariant.measure) && catalog.isVariantAvailable(sub, v),
        )
      : undefined;
    const only =
      sub.variants.length === 1 && catalog.isVariantAvailable(sub, sub.variants[0]!)
        ? sub.variants[0]
        : undefined;
    return {
      productId: sub.id,
      variantId: (same ?? only)?.id ?? null,
      typeId: null,
      quantity: wanted.quantity,
    };
  }
  return null;
}

/** Candidates for a generic request, in-stock first; filtered to the requested size if any has it. */
function candidateProducts(ids: string[], segment: Segment): Product[] {
  let products = ids.map(catalog.getProduct);
  if (segment.measure) {
    const withSize = products.filter((p) =>
      p.variants.some((v) => {
        const k = toBase(segment.measure!).amount / toBase(v.measure).amount;
        return (
          toBase(v.measure).base === toBase(segment.measure!).base &&
          k >= 1 &&
          Math.abs(k - Math.round(k)) < 1e-6
        );
      }),
    );
    if (withSize.length > 0) products = withSize;
  }
  if (segment.sizeWords.length > 0) {
    // "small Boost": keep the products that sell a size called "small".
    const words = new Set(segment.sizeWords.map(phraseKey));
    const withWord = products.filter((p) =>
      p.variants.some((v) => v.aliases.some((a) => words.has(phraseKey(a)))),
    );
    if (withWord.length > 0) products = withWord;
  }
  return products.toSorted(
    (a, b) => Number(catalog.isProductAvailable(b)) - Number(catalog.isProductAvailable(a)),
  );
}

// ── Reply composition ────────────────────────────────────────────────────────────────

function categorySuggestion(categoryId: string) {
  const category = catalog.getCategory(categoryId);
  const label = `Browse ${category.label}`;
  return { label, categoryId, query: label };
}

function noMatch(query: string, categoryId?: string): AssistantReplyInput {
  if (categoryId) {
    return {
      kind: "no-match",
      query,
      suggestion: categorySuggestion(categoryId),
      message: [t(`I couldn't find '${query}'`, true)],
    };
  }
  return {
    kind: "no-match",
    query,
    suggestion: null,
    message: [
      t(`I couldn't find '${query}'`, true),
      t(". Could you say the brand, or what kind of product it is?"),
    ],
  };
}

function browse(categoryId: string): AssistantReplyInput {
  const category = catalog.getCategory(categoryId);
  const products = catalog
    .productsInCategory(categoryId)
    .filter(catalog.isProductAvailable)
    .slice(0, MAX_OFFERS);
  if (products.length === 0) return noMatch(category.label);
  return {
    kind: "search",
    offers: products.map((p) => offerFor(p, parseSegment(""))),
    message: [t(`Here are our ${category.label.toLowerCase()}. Choose what you'd like below:`)],
  };
}

/**
 * @param dishOnly  the request named only the dish ("chappathi"), with no cooking cue: say plainly
 *                  that the catalogue has no ready-made product, so the kit isn't mistaken for one.
 */
/**
 * Other recipes for the same dish and ready-to-cook products that cover it ("aviyal": Tamil and
 * Kerala styles; the vegetable mix covers part, the complete kit all of it). Recipe-based shopping
 * stays the reply; these are offered in words so the shopper can switch.
 */
function recipeChoices(
  recipeId: string,
  alternatives: readonly string[],
): { text: string; kits: boolean } {
  const others = alternatives.filter((id) => id !== recipeId).map(catalog.getRecipe);
  const kits = new Map<string, boolean>();
  for (const r of [catalog.getRecipe(recipeId), ...others])
    for (const k of r.kits) kits.set(k.productId, (kits.get(k.productId) ?? false) || k.complete);
  const offered = [...kits]
    .map(([id, complete]) => ({ product: catalog.findProduct(id), complete }))
    .filter((k) => k.product && k.product.listed && catalog.isProductAvailable(k.product));
  const styles =
    others.length > 0
      ? ` I can also show ${listNames(
          others.map((r) => r.title),
          "or",
        )} instead.`
      : "";
  const ready =
    offered.length > 0
      ? ` Short on time? We stock ${listNames(
          offered.map(
            (k) =>
              `${displayName(k.product!)} (${k.complete ? "all the ingredients in one pack" : "part of the ingredients"})`,
          ),
          "and",
        )}.`
      : "";
  return { text: styles + ready, kits: offered.length > 0 };
}

function recipeReply(
  recipeId: string,
  servings: number | undefined,
  dishOnly = false,
  alternatives: readonly string[] = [],
): AssistantReplyInput {
  const recipe = catalog.getRecipe(recipeId);
  const names = recipe.ingredients
    .filter((i) => i.pantry)
    .map((i) => (i.shortLabel ?? i.label).toLowerCase());
  const pantry =
    names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} other staples`] : names;
  const people = servings ?? recipe.baseServings;
  const choices = recipeChoices(recipeId, alternatives);
  return {
    kind: "recipe",
    recipeId,
    servings: people,
    include: [],
    message: [
      t(
        (dishOnly && !choices.kits
          ? `We don't stock ready-made ${recipe.title.toLowerCase()}, so I've put together the ingredients to make it for ${people}.`
          : `Got it! Making ${recipe.title} for ${people}. I've put together the essential ingredients.`) +
          (servings === undefined ? " You can change the servings below." : "") +
          (pantry.length > 0 ? ` Do you already have ${listNames(pantry)} at home?` : "") +
          choices.text,
      ),
    ],
  };
}

function singleItemReply(r: Resolved): AssistantReplyInput {
  const { match, segment } = r;
  switch (match.kind) {
    case "recipe":
      return recipeReply(match.recipeId, undefined);
    case "category":
      return match.exact ? browse(match.categoryId) : noMatch(r.label, match.categoryId);
    case "none":
      return noMatch(r.label);
    case "fuzzy":
      return {
        kind: "fuzzy",
        heard: match.heard,
        candidates: match.productIds.map((id) => offerFor(catalog.getProduct(id), segment)),
        message: [
          t(`I heard '${match.heard}'. Did you mean `),
          ...match.productIds.flatMap((id, i) => [
            ...(i > 0 ? [t(i === match.productIds.length - 1 ? " or " : ", ")] : []),
            t(displayName(catalog.getProduct(id)), true),
          ]),
          t("?"),
        ],
      };
    case "products": {
      const products = candidateProducts(match.productIds, segment);
      if (products.length === 1) {
        const product = products[0]!;
        const offer = offerFor(product, segment);
        if (unavailable(product, offer)) {
          const substitute = substituteOffer(product, offer);
          const v = variantOf(product, offer.variantId);
          const what = `${displayName(product)}${v && catalog.isProductAvailable(product) ? ` ${v.label}` : ""}`;
          return {
            kind: "out-of-stock",
            unavailable: offer,
            substitute,
            message: substitute
              ? [
                  t(`${what} is out of stock right now. Would you like to substitute it with `),
                  t(displayName(catalog.getProduct(substitute.productId)), true),
                  t(" instead?"),
                ]
              : [
                  t(
                    `${what} is out of stock right now, and I don't have a similar product in stock.`,
                  ),
                ],
          };
        }
        if (product.types?.length && !offer.typeId) {
          return {
            kind: "type-required",
            offer,
            message: [
              t(`Got it. I found ${displayName(product)}. `),
              t(offer.variantId ? "Which type" : "Which size and type", true),
              t(" would you like?"),
            ],
          };
        }
        return {
          kind: "search",
          offers: [offer],
          message: [
            t(
              `Got it. I found ${displayName(product)}. ${offer.variantId ? "Confirm below:" : "Please choose your size below:"}`,
            ),
          ],
        };
      }
      const family = match.familyId ? catalog.getFamily(match.familyId) : undefined;
      const noun = (family?.name ?? r.label).toLowerCase();
      // Candidates of different animals or fish ("mutton": goat or sheep): ask which one first.
      const kinds = family ? [] : familiesOf(products).map((id) => catalog.getFamily(id).name);
      const across =
        kinds.length > 1 && kinds.length <= 6
          ? ` They're ${listNames(kinds, "or")}; which would you like?`
          : "";
      return {
        kind: "search",
        offers: products.slice(0, MAX_OFFERS).map((p) => offerFor(p, segment)),
        message: match.missing
          ? [
              t(
                `I couldn't find '${titleCase(match.missing)}'. Here are the ${noun} options we have:`,
              ),
            ]
          : products.length > MAX_OFFERS
            ? [
                t(
                  `I found ${products.length} ${noun} options. Here are the first ${MAX_OFFERS}; say a type or brand to narrow it down.`,
                ),
              ]
            : across
              ? [t(`I found ${products.length} ${noun} options.${across}`)]
              : [t(`I found ${products.length} ${noun} options. Which one would you like?`)],
      };
    }
  }
}

function reviewItem(r: Resolved, index: number): ReviewItemInput {
  const id = `item-${index}`;
  const { match, segment } = r;
  const base = { id, label: r.label, quantity: segment.count ?? 1 };
  if (match.kind === "products" || match.kind === "fuzzy") {
    const products =
      match.kind === "products"
        ? candidateProducts(match.productIds, segment)
        : match.productIds.map(catalog.getProduct);
    if (products.length === 1) {
      const product = products[0]!;
      const offer = offerFor(product, segment);
      if (unavailable(product, offer)) {
        const subs = catalog.substitutesFor(product);
        return {
          ...base,
          status: "out-of-stock",
          candidates: subs.map((p) => p.id),
          productId: null,
          variantId: null,
          suggestions: Object.fromEntries(
            subs.map((p) => {
              const o = offerFor(p, segment);
              return [p.id, { variantId: o.variantId, quantity: o.quantity }];
            }),
          ),
          note: `${displayName(product)} is out of stock.${subs.length ? " Choose an alternative." : ""}`,
        };
      }
      const needsType = Boolean(product.types?.length) && !offer.typeId;
      return {
        ...base,
        status: offer.variantId && !needsType ? "ready" : "choose",
        candidates: [product.id],
        productId: product.id,
        variantId: offer.variantId,
        quantity: offer.quantity,
        ...(offer.note ? { note: offer.note } : {}),
      };
    }
    // Several products: the user chooses. Each candidate carries the size the request implies.
    const suggestions = Object.fromEntries(
      products.map((p) => {
        const o = offerFor(p, segment);
        return [p.id, { variantId: o.variantId, quantity: o.quantity }];
      }),
    );
    const measureNote = segment.measure ? `${formatMeasure(segment.measure)} requested` : undefined;
    return {
      ...base,
      status: "choose",
      candidates: products.map((p) => p.id),
      productId: null,
      variantId: null,
      suggestions,
      ...(match.kind === "fuzzy"
        ? { note: `I heard '${match.heard}'. Did you mean one of these?` }
        : match.missing
          ? { note: `No '${titleCase(match.missing)}'. Choose from these.` }
          : measureNote
            ? { note: measureNote }
            : {}),
    };
  }
  const suggestion =
    match.kind === "category" ? catalog.getCategory(match.categoryId).label : undefined;
  return {
    ...base,
    status: "not-found",
    candidates: [],
    productId: null,
    variantId: null,
    note: suggestion ? `Not in our catalog. Try ${suggestion}.` : "Not in our catalog.",
  };
}

function multiItemReply(resolved: Resolved[]): AssistantReplyInput {
  // Simple case: every item named one product that is in stock → product cards, as in Figma 1:657.
  const simple = resolved.every((r) => {
    if (r.match.kind !== "products") return false;
    const products = candidateProducts(r.match.productIds, r.segment);
    return products.length === 1 && !unavailable(products[0]!, offerFor(products[0]!, r.segment));
  });
  if (simple && resolved.length <= 4) {
    const products = resolved.map(
      (r) => candidateProducts((r.match as { productIds: string[] }).productIds, r.segment)[0]!,
    );
    const offers = resolved.map((r, i) => offerFor(products[i]!, r.segment));
    const open = offers.some((o, i) => !o.variantId || products[i]!.types?.length);
    return {
      kind: "search",
      offers,
      message: [
        t(
          `Got it. I found ${listNames(products.map(displayName))}. ${open ? "Please choose your sizes below:" : "Confirm below:"}`,
        ),
      ],
    };
  }
  const items = resolved.map(reviewItem);
  const found = items.filter((i) => i.status !== "not-found");
  const missing = items.filter((i) => i.status === "not-found");
  return {
    kind: "multi-item",
    items,
    message: [
      t(
        `Got it. I found ${found.length} ${found.length === 1 ? "item" : "items"} that need your confirmation (${found.map((i) => i.label).join(", ")}). Please review them below.` +
          (missing.length
            ? ` I couldn't find ${listNames(missing.map((i) => `'${i.label}'`))}.`
            : ""),
      ),
    ],
  };
}

// ── Follow-ups (use conversation context) ────────────────────────────────────────────

function cartLinesMatching(phrase: string, context: AssistantContext) {
  const lines = context.cart ?? [];
  const r = resolveSegment(parseSegment(phrase));
  let ids: string[] = [];
  if (r.match.kind === "products" || r.match.kind === "fuzzy") ids = r.match.productIds;
  const byCatalog = lines.filter((l) => ids.includes(l.productId));
  if (byCatalog.length > 0) return byCatalog;
  const key = phraseKey(phrase);
  return lines.filter((l) => phraseKey(l.name).includes(key));
}

function focusLine(context: AssistantContext) {
  const lines = context.cart ?? [];
  const focus = context.focus;
  const inCart = focus
    ? lines.find(
        (l) =>
          l.productId === focus.productId &&
          l.variantId === focus.variantId &&
          l.typeId === focus.typeId,
      )
    : undefined;
  if (inCart) return inCart;
  // The product the assistant just offered, if exactly one of its lines is in the cart.
  const last = context.lastReply;
  const offered =
    last?.kind === "search" && last.offers.length === 1
      ? last.offers[0]!.productId
      : last?.kind === "type-required"
        ? last.offer.productId
        : undefined;
  const ofOffered = offered ? lines.filter((l) => l.productId === offered) : [];
  if (ofOffered.length === 1) return ofOffered[0];
  return lines.length === 1 ? lines[0] : undefined;
}

const message = (text: string | RichText, cartOps: CartOp[] = []): AssistantReplyInput => ({
  kind: "message",
  message: typeof text === "string" ? [t(text)] : text,
  cartOps,
});

function followUp(intent: Intent, context: AssistantContext): AssistantReplyInput | null {
  switch (intent.kind) {
    case "clear-cart":
      return message(
        "To empty your cart, open My cart and choose Clear cart, so nothing is removed by mistake.",
      );

    case "remove": {
      const lines = cartLinesMatching(intent.phrase, context);
      const productIds = [...new Set(lines.map((l) => l.productId))];
      // "Chemmeen venam": nothing to remove, so read it as Malayalam "want" (the caller re-parses).
      if (productIds.length === 0 && intent.ambiguous) return null;
      if (productIds.length === 0)
        return message(`${titleCase(intent.phrase)} isn't in your cart.`);
      if (productIds.length > 1) {
        const names = productIds.map((id) => displayName(catalog.getProduct(id)));
        return message(`You have ${listNames(names)} in your cart. Which one should I remove?`);
      }
      const product = catalog.getProduct(productIds[0]!);
      return message(
        [t("Removed "), t(displayName(product), true), t(" from your cart.")],
        [{ op: "remove-product", productId: product.id }],
      );
    }

    case "set-quantity": {
      const line = focusLine(context);
      if (!line) {
        return message(
          (context.cart?.length ?? 0) === 0
            ? "Your cart is empty. Tell me what to add first."
            : `Which item should I change to ${intent.count}?`,
        );
      }
      const product = catalog.getProduct(line.productId);
      const variant = catalog.findVariant(product, line.variantId);
      const stock = variant ? catalog.variantStock(product, variant) : 0;
      const perOrder = variant?.maxPerOrder ?? MAX_LINE_QUANTITY;
      const limit = Math.min(stock, MAX_LINE_QUANTITY, perOrder);
      const quantity = Math.min(intent.count, limit);
      if (quantity <= 0) return message(`${displayName(product)} is out of stock right now.`);
      return message(
        quantity < intent.count
          ? limit < stock
            ? `The limit is ${limit} per item. I've set ${displayName(product)} ${variant?.label ?? ""} to ${quantity}.`
            : `Only ${stock} of ${displayName(product)} ${variant?.label ?? ""} are available. I've set it to ${quantity}.`
          : `Updated ${displayName(product)} ${variant?.label ?? ""} to ${quantity}.`,
        [
          {
            op: "set-quantity",
            productId: line.productId,
            variantId: line.variantId,
            typeId: line.typeId,
            quantity,
          },
        ],
      );
    }

    case "change-size": {
      const line = focusLine(context);
      if (!line) return message("Which item should I change? Tell me the product and the size.");
      const product = catalog.getProduct(line.productId);
      const pick = pickVariant(product, {
        text: "",
        words: [],
        terms: [],
        measure: intent.measure,
        sizeWords: intent.sizeWords,
      });
      const target = catalog.findVariant(product, pick.variantId);
      const sizes = product.variants.map((v) => v.label).join(", ");
      if (!target || pick.quantity !== 1) {
        return message(`${displayName(product)} comes in ${sizes}. Which size would you like?`);
      }
      if (target.id === line.variantId)
        return message(`${displayName(product)} is already ${target.label}.`);
      if (!catalog.isVariantAvailable(product, target)) {
        return message(`${displayName(product)} ${target.label} is out of stock right now.`);
      }
      return message(`Changed ${displayName(product)} to ${target.label}.`, [
        {
          op: "change-variant",
          productId: product.id,
          fromVariantId: line.variantId,
          toVariantId: target.id,
          typeId: line.typeId,
        },
      ]);
    }

    case "other-one": {
      const last = context.lastReply;
      let other: OfferInput | undefined;
      let chosen: string | undefined;
      if (last?.kind === "fuzzy" && last.candidates.length > 1) {
        chosen = context.lastChoice ?? last.candidates[0]!.productId;
        other = last.candidates.find((c) => c.productId !== chosen);
      } else if (last?.kind === "out-of-stock" && last.substitute) {
        chosen = context.lastChoice;
        other = chosen === last.substitute.productId ? undefined : last.substitute;
      }
      if (!other) return message("Which product do you mean? Tell me the brand or name.");
      const product = catalog.getProduct(other.productId);
      const chosenInCart = chosen && context.cart?.some((l) => l.productId === chosen);
      return {
        kind: "search",
        offers: [other],
        message: [
          t(
            chosenInCart
              ? `Okay, I've removed ${displayName(catalog.getProduct(chosen!))}. Here is `
              : "Okay, here is ",
          ),
          t(displayName(product), true),
          t(" instead."),
        ],
        cartOps: chosenInCart ? [{ op: "remove-product", productId: chosen! }] : [],
      };
    }

    case "reject": {
      // Rejecting one of two offered alternatives means the other one.
      const last = context.lastReply;
      if (
        (last?.kind === "fuzzy" && last.candidates.length === 2) ||
        (last?.kind === "out-of-stock" && last.substitute && context.lastChoice)
      ) {
        const other = followUp({ kind: "other-one" }, context);
        if (other?.kind === "search") return other;
      }
      const line = focusLine(context);
      if (line && context.focus) {
        const product = catalog.getProduct(line.productId);
        return message(
          [
            t("Okay, I've removed "),
            t(displayName(product), true),
            t(". What would you like instead?"),
          ],
          [{ op: "remove-product", productId: product.id }],
        );
      }
      return message("Okay. Tell me the brand or product name you want.");
    }

    case "affirm":
    case "deny": {
      const open = context.openRecipe;
      if (!open || open.pantryAsked.length === 0) return null;
      const recipe = catalog.getRecipe(open.recipeId);
      const pantry = recipe.ingredients.filter((i) => open.pantryAsked.includes(i.id));
      const names = pantry.map((i) => i.label);
      if (intent.kind === "affirm") {
        return {
          kind: "message",
          message: [
            t(`Great. I'll leave ${listNames(names.map((n) => n.toLowerCase()))} out of the kit.`),
          ],
          cartOps: [],
          recipeUpdate: { select: [], clear: pantry.map((i) => i.id) },
        };
      }
      return {
        kind: "message",
        message: [
          t("Done. I've added "),
          ...names.flatMap((n, i) => [
            ...(i > 0 ? [t(i === names.length - 1 ? " and " : ", ")] : []),
            t(n, true),
          ]),
          t(" to your kit. Review it and add the kit to your cart."),
        ],
        cartOps: [],
        recipeUpdate: { select: pantry.map((i) => i.id), clear: [] },
      };
    }
    default:
      return null;
  }
}

// ── Entry point ──────────────────────────────────────────────────────────────────────

export function interpret(input: string, context: AssistantContext = {}): AssistantReply {
  return assistantReplySchema.parse(route(input, context));
}

/** Questions that are not shopping requests ("what is the weather"). */
const PROTECTED = new RegExp(
  `\\b(?:${PROTECTED_WILDLIFE.map((w) => w.replace(/ /g, "\\s+")).join("|")})(?:e?s)?\\b`,
);

/**
 * A recipe named loosely with a cooking cue ("Tamil mutton curry panna", "beef fry, cattle"):
 * the recipe whose title words the request covers, allowing one unsaid title word ("goat",
 * "Kerala"). Titles only; never a product.
 */
function recipeByTitle(words: readonly string[]): string | undefined {
  const said = new Set(words.map((w) => fold(singular(w))));
  let best: { id: string; matched: number; size: number } | undefined;
  for (const r of catalog.listRecipes()) {
    const title = [...new Set(phraseKey(r.title).split(" "))]
      .filter((w) => !["style", "traditional", "and"].includes(w))
      .map(fold);
    const matched = title.filter((w) => said.has(w)).length;
    if (matched < 2 || matched < title.length - 1) continue;
    if (!best || matched > best.matched || (matched === best.matched && title.length < best.size))
      best = { id: r.id, matched, size: title.length };
  }
  return best?.id;
}

const has = (text: string, term: string) => ` ${text} `.includes(` ${normalize(term)} `);

/**
 * Requests that can't be one sensible pack, answered with a question instead of products:
 *   - opposite preparations for one item ("boneless whole fish with intact skeleton",
 *     "skin-on and skinless in the same piece", "fresh fish but dried, same pack")
 *   - a sentence about a non-food animal ("there is a bat in the attic")
 *   - an amount no household order means (over 50 kg / 50 L, or more than 100 packs)
 */
function requestGuard(segments: readonly Segment[], text: string): AssistantReplyInput | null {
  const scopes = /\bsame\b/.test(text) ? [text] : segments.map((s) => s.text);
  for (const scope of scopes)
    for (const [a, b] of CONTRADICTIONS) {
      const x = a.find((term) => has(scope, term));
      const y = b.find((term) => has(scope, term));
      if (x && y)
        return message(
          `"${x}" and "${y}" can't both be true of one pack. Which would you like: ${x} or ${y}?`,
        );
    }
  // Not when the word is part of a catalogue name in the request ("snake gourd").
  const animal = NON_FOOD_ANIMALS.find(
    (w) =>
      has(text, w) &&
      ![...catalog.getIndex().phrases.keys()].some(
        (key) => key !== w && ` ${key} `.includes(` ${w} `) && has(text, key),
      ),
  );
  if (animal)
    return message(
      "That doesn't sound like a shopping request, so I haven't added anything. Tell me the groceries, meat or fish you'd like.",
    );
  for (const seg of segments) {
    const base = seg.measure ? toBase(seg.measure) : undefined;
    const tooMuch =
      (base && base.base !== "count" && base.amount > 50_000) || (seg.count ?? 0) > 100;
    if (tooMuch)
      return message(
        "That's far more than one home delivery can carry, so I haven't picked anything. How much do you need?",
      );
  }
  return null;
}

const speciesOfProduct = (id: string) => {
  const species = catalog.findProduct(id)?.attributes?.species;
  return typeof species === "string" ? species.toLowerCase() : undefined;
};
const productsOf = (r: Resolved) =>
  r.match.kind === "products" || r.match.kind === "fuzzy" ? r.match.productIds : [];

/**
 * "Goat mutton, but deliver beef if missing": a conditional switch to another animal is never
 * acted on. Nothing is offered until the shopper picks one; out-of-stock items are asked about.
 */
function conditionalSwap(resolved: readonly Resolved[], text: string): AssistantReplyInput | null {
  if (!CONDITIONAL_SWAP.test(text) || resolved.length < 2) return null;
  const species = new Set(resolved.flatMap((r) => productsOf(r).map(speciesOfProduct)));
  species.delete(undefined);
  if (species.size < 2) return null;
  const [first, second] = resolved.map((r) => r.label.toLowerCase());
  return message(
    `I won't switch from ${first} to ${second} on my own. Which would you like? If it's out of stock, I'll ask you before suggesting anything else.`,
  );
}

/**
 * "Ayila ara kilo kudunga, Nagercoil la solra meen" ("…the fish they call that in Nagercoil"),
 * "Prawn heads remove pannunga, whiteleg medium 500g net": a clause naming only the general kind
 * (fish, prawns) next to one naming a specific item of that kind describes the same item. The
 * general clause is dropped instead of becoming a second request for "any fish".
 */
function mergeDescriptions(resolved: readonly Resolved[]): Resolved[] {
  if (resolved.length < 2) return [...resolved];
  const generalCovers = (general: Resolved, specific: Resolved) => {
    const specificIds = productsOf(specific);
    if (specificIds.length === 0 || general.segment.measure || general.segment.count) return false;
    if (
      specific.match.kind === "products" &&
      specific.match.generic &&
      familiesOf(specificIds.map((id) => catalog.getProduct(id))).length > 3
    )
      return false;
    const gm = general.match;
    if (gm.kind === "category")
      return specificIds.every((id) => catalog.findProduct(id)?.categoryId === gm.categoryId);
    if (general.match.kind !== "products" || !general.match.generic) return false;
    const generalIds = new Set(general.match.productIds);
    return generalIds.size > specificIds.length && specificIds.every((id) => generalIds.has(id));
  };
  return resolved.filter(
    (r, i) =>
      !resolved.some((other, j) => j !== i && Math.abs(i - j) === 1 && generalCovers(r, other)),
  );
}

/**
 * Follow-ups that only change the item already on screen:
 *   - an amount on its own ("Illa, ara kilo pothum", "അര കിലോ മതി") resizes the current cart line
 *   - preparation words on their own ("No skin please", "Athula periya size venum") put forward
 *     the version of the current line, or of the products just shown, that has them, at the same
 *     amount, for confirmation (nothing changes until the shopper confirms)
 */
function refineInContext(input: string, context: AssistantContext): AssistantReplyInput | null {
  const n = normalize(input);
  const rest = n.replace(NO_PREFIX, "").trim();
  if (!rest) return null;
  const segment = parseSegment(rest);
  const line = focusLine(context);

  if (line && segment.words.length === 0 && segment.measure && segment.count === undefined) {
    const product = catalog.getProduct(line.productId);
    const pick = pickVariant(product, segment);
    const target = catalog.findVariant(product, pick.variantId);
    if (!target) return null;
    const quantity = pick.quantity;
    if (!catalog.isVariantAvailable(product, target))
      return message(`${displayName(product)} ${target.label} is out of stock right now.`);
    const ops: CartOp[] = [];
    if (target.id !== line.variantId)
      ops.push({
        op: "change-variant",
        productId: product.id,
        fromVariantId: line.variantId,
        toVariantId: target.id,
        typeId: line.typeId,
      });
    if (quantity !== line.quantity || target.id !== line.variantId)
      ops.push({
        op: "set-quantity",
        productId: product.id,
        variantId: target.id,
        typeId: line.typeId,
        quantity,
      });
    if (ops.length === 0)
      return message(`${displayName(product)} is already ${formatMeasure(segment.measure)}.`);
    return message(
      `Changed ${displayName(product)} to ${quantity > 1 ? `${quantity} × ` : ""}${target.label}.`,
      ops,
    );
  }

  if (!qualifierOnly(segment) && !qualifierOnly(parseSegment(n))) return null;
  const words = qualifierOnly(segment) ? segment.terms : parseSegment(n).terms;
  const base: { product: Product; grams: Measure | undefined }[] = [];
  if (line) {
    const product = catalog.getProduct(line.productId);
    const v = catalog.findVariant(product, line.variantId);
    base.push({
      product,
      grams: v ? { value: v.measure.value * line.quantity, unit: v.measure.unit } : undefined,
    });
  } else if (context.lastReply) {
    const last = context.lastReply;
    const shown =
      last.kind === "search" || last.kind === "fuzzy"
        ? [...(last.kind === "search" ? last.offers : last.candidates)]
        : [];
    for (const o of shown) {
      const product = catalog.findProduct(o.productId);
      const v = product && o.variantId ? catalog.findVariant(product, o.variantId) : undefined;
      if (product)
        base.push({
          product,
          grams: v
            ? { value: v.measure.value * (o.quantity ?? 1), unit: v.measure.unit }
            : undefined,
        });
    }
  }
  if (base.length === 0) return null;
  const pool = [...new Set(base.flatMap((b) => catalog.productsInFamily(b.product.familyId)))];
  const { products, unmet } = narrow(pool, words);
  if (unmet.length > 0 || products.length === 0 || products.length === pool.length) {
    const name = displayName(base[0]!.product);
    return message(`I couldn't find ${name} that way. Which option would you like instead?`);
  }
  // Keep what the shopper didn't ask to change: the version sharing most of the base's name.
  const baseTokens = productTokens(base[0]!.product);
  const shared = (p: Product) => [...productTokens(p)].filter((w) => baseTokens.has(w)).length;
  const best = Math.max(...products.map(shared));
  const ids = products.filter((p) => shared(p) === best).map((p) => p.id);
  const measure = base[0]!.grams;
  return singleItemReply({
    segment: { ...segment, words: [], terms: words, measure, sizeWords: [] },
    match: { kind: "products", productIds: ids, generic: ids.length > 1 },
    leftovers: [],
    label: displayName(catalog.getProduct(ids[0]!)),
  });
}

/**
 * Whether the words left after an objective name something in the catalogue ("eggs" in
 * "eggs for breakfast"): then the request is about those products, and the objective is context.
 */
function namesProducts(words: readonly string[]): boolean {
  if (words.length === 0) return false;
  const r = resolveSegment(parseSegment(words.join(" ")));
  return r.match.kind === "products" || r.match.kind === "recipe" || r.match.kind === "category";
}

/** Script spellings of style words used in recipe titles ("കേരള" → "kerala"). */
const STYLE_WORDS: Record<string, string> = {
  കേരള: "kerala",
  കേരളാ: "kerala",
  கேரள: "kerala",
  கேரளா: "kerala",
  தமிழ்: "tamil",
  തമിഴ്: "tamil",
};

/**
 * Several recipes share a name ("aviyal": the original, Tamil / Nanjil-style and Kerala-style;
 * "mutton biryani": the original and Tamil-style goat mutton biryani). Words the shopper added
 * ("Kerala", "goat") pick the style whose title has them; otherwise the first stays.
 */
function preferredStyle(first: string, alternatives: readonly string[], words: readonly string[]) {
  const said = new Set(words.map((w) => fold(singular(STYLE_WORDS[w] ?? w))));
  const firstTitle = new Set(phraseKey(catalog.getRecipe(first).title).split(" ").map(fold));
  const named = [...firstTitle].filter((w) => said.has(w));
  const candidates = new Set([first, ...alternatives]);
  // Recipes whose title also contains every word the shopper used to name the dish, or (when
  // the alias names a differently titled recipe: "meen kuzhambu" → Fish curry) two of them.
  for (const r of catalog.listRecipes()) {
    const title = new Set(phraseKey(r.title).split(" ").map(fold));
    const covers = named.length >= 2 && named.every((w) => title.has(w));
    const direct = named.length === 0 && [...said].filter((w) => title.has(w)).length >= 2;
    if (covers || direct) candidates.add(r.id);
  }
  const score = (id: string) => {
    const title = new Set(phraseKey(catalog.getRecipe(id).title).split(" ").map(fold));
    return [...said].filter((w) => title.has(w) && !firstTitle.has(w)).length;
  };
  let best = first;
  for (const id of candidates) if (score(id) > score(best)) best = id;
  return best;
}

/** Leading "no" words of a correction ("illai, mathi kudu", "no, the boneless one"). */
const NO_PREFIX = /^(?:no|nope|illa|illai|venda|vendaam|wrong|not that)\b\s*/;

const QUESTION = /^(?:what|what's|whats|who|how|when|why|where|tell me|can you|do you)\b/;
/** "Free-from" and health claims the catalog has no verified data for. */
const CLAIM = /\b(?:\w+[ -]free|allergen|allergy|sugarless|keto|organic|halal|jain|vegan)\b/;

function route(said: string, context: AssistantContext): AssistantReplyInput {
  const { joined: joinedPhrases, tamilWords } = catalog.getIndex();
  // "செம்மறி ஆட்டு இறைச்சி" → "செம்மறி ஆட்டிறைச்சி" where the joined word is a catalogue word.
  const input = joinTamilSandhi(said, (w) => tamilWords.has(w));
  const refined = refineInContext(input, context);
  if (refined) return refined;
  // "Breakfast", "guests are coming", "I only have ₹300": a shopping goal, not a product name.
  const intent = parseIntent(input, { joinedPhrases });
  const objective = intent.kind === "browse" ? null : readObjective(input);
  if (objective && !namesProducts(objective.rest)) return planObjective(objective);

  if (intent.kind !== "request" && intent.kind !== "browse") {
    const reply = followUp(intent, context);
    if (reply) return reply;
    // "Illai, mathi kudu": a no followed by what to get instead is a new request that replaces
    // the last suggestion (nothing is added until the shopper confirms it).
    if (intent.kind === "deny" || intent.kind === "reject") {
      const instead = normalize(input).replace(NO_PREFIX, "").trim();
      const r = instead ? resolveSegment(parseSegment(instead)) : undefined;
      if (r && r.match.kind !== "none" && r.match.kind !== "category") {
        const reply = route(instead, context);
        return { ...reply, message: [t("Okay, instead: "), ...reply.message] };
      }
    }
  }

  if (intent.kind === "browse") {
    const r = resolveSegment(parseSegment(intent.phrase));
    if (r.match.kind === "category") return browse(r.match.categoryId);
    return route(intent.phrase, context);
  }

  const parsed =
    intent.kind === "request"
      ? intent
      : parseIntent(`add ${input}`, {
          joinedPhrases,
          venamMeansWant: intent.kind === "remove" && intent.ambiguous === true,
        });
  // "Vanjaram vendaam, mathi kudu": the declined item is dropped; the rest is the request.
  const request =
    parsed.kind === "request"
      ? { ...parsed, segments: attachQualifiers(parsed.segments.filter((s) => !s.negated)) }
      : parsed;
  if (
    parsed.kind === "request" &&
    parsed.segments.length > 0 &&
    request.kind === "request" &&
    request.segments.length === 0
  ) {
    return message("Okay, I won't add that. What would you like instead?");
  }
  if (request.kind !== "request" || request.segments.length === 0) {
    return message('Tell me what you\'d like to buy, for example "2 packets of milk".');
  }

  // Recipes: a recipe name plus a cooking cue or servings ("4 people ku chicken biryani panom"),
  // or the recipe name on its own ("sambar").
  const recipeTargets = request.segments.map((seg) =>
    matchPhrases(seg.terms)
      .found.flatMap((f) => f.targets)
      .filter((x): x is { kind: "recipe"; recipeId: string } => x.kind === "recipe"),
  );
  const cooking = request.cooking || request.servings !== undefined;
  const titled =
    cooking && recipeTargets.every((list) => list.length === 0)
      ? recipeByTitle(request.segments.flatMap((s) => s.words))
      : undefined;
  if (titled) recipeTargets[0] = [{ kind: "recipe", recipeId: titled }];
  const recipeHits = recipeTargets.map((list) => list[0]).filter((x) => x !== undefined);
  /** Every recipe the first recipe phrase names ("aviyal" → its regional styles too). */
  const recipeAlternatives = (recipeTargets.find((list) => list.length > 0) ?? []).map(
    (x) => x.recipeId,
  );
  if (request.segments.some((s) => s.invalid)) {
    return message("I can only add 1 or more of an item. How many would you like?");
  }
  if (PROTECTED.test(request.text)) {
    return message(
      "I can't help with that: protected wildlife isn't sold here. Tell me the groceries, meat or fish you'd like.",
    );
  }
  if (CLAIM.test(request.text)) {
    return message(
      "I can't confirm allergen, free-from or certification claims: the catalog has no verified data for them. Check the pack label, or tell me the product you'd like.",
    );
  }
  const guard = requestGuard(request.segments, request.text);
  if (guard) return guard;
  const resolved = mergeDescriptions(request.segments.map(resolveSegment));
  const swap = conditionalSwap(resolved, request.text);
  if (swap) return swap;
  if (
    QUESTION.test(request.text) &&
    resolved.every((r) => r.match.kind === "none" || r.match.kind === "fuzzy")
  ) {
    return message("I can help with groceries. Tell me what you'd like to buy.");
  }
  const cue =
    request.cooking || request.servings !== undefined || request.tailServings !== undefined;
  if (recipeHits.length > 0 && (cue || resolved.every((r) => r.match.kind === "recipe"))) {
    const recipeId = preferredStyle(
      recipeHits[0]!.recipeId,
      recipeAlternatives,
      request.segments.flatMap((s) => s.words),
    );
    if (!cue) {
      // Just the dish name: a ready-made product of that name wins if the catalogue has one.
      const dish = retrieve(contentWords(request.segments.flatMap((s) => s.words))).filter(
        (h) => h.head && h.coverage > 0.999 && !h.approximate,
      );
      if (dish.length > 0 && resolved.length === 1) {
        const ids = dish.map((h) => h.product.id);
        const reply = singleItemReply({
          ...resolved[0]!,
          label: titleCase(catalog.getRecipe(recipeId).title),
          match: { kind: "products", productIds: ids, generic: ids.length > 1 },
        });
        // Ready-to-cook products and cooking from ingredients are different requests: offer both.
        const dishName = catalog.getRecipe(recipeId).title.toLowerCase();
        return {
          ...reply,
          message: [
            ...reply.message,
            t(` To cook it from ingredients instead, say "${dishName} for 4".`),
          ],
        };
      }
      return recipeReply(recipeId, undefined, true, recipeAlternatives);
    }
    return recipeReply(
      recipeId,
      request.servings ?? request.tailServings,
      false,
      recipeAlternatives,
    );
  }

  if (resolved.length === 1) {
    const only = resolved[0]!;
    // "I met Mathi at the office": a catalogue word inside a sentence that is mostly about
    // something else. Ask instead of showing products for it.
    // Latin-script words only: an unknown Tamil or Malayalam word is more likely a shopping
    // detail we lack vocabulary for ("பெரிய துண்டா", big pieces) than small talk.
    const chatter = only.leftovers.filter((w) => /^[a-z']+$/.test(w));
    const named = only.segment.words.length - only.leftovers.length;
    if (
      (only.match.kind === "products" || only.match.kind === "fuzzy") &&
      chatter.length >= 3 &&
      chatter.length / Math.max(1, only.segment.words.length) >= 0.6 &&
      named <= 2
    ) {
      return message(
        `Did you want to order ${only.label.toLowerCase()}? Tell me what to add, for example "${only.label.toLowerCase()} 500 g".`,
      );
    }
    return singleItemReply(only);
  }
  return multiItemReply(resolved);
}
