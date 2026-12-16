import { conceptUnits } from "@/domain/intent/lexicon";
import { similarity, tokens } from "@/domain/intent/text";
import type { Product } from "@/services/contracts/catalog";

import * as catalog from "./catalog";

/**
 * Catalogue-grounded retrieval: ranks REAL catalogue products against the words of a request.
 *
 * Each product is indexed once as a bag of concept keys built from its own name, brand, aliases,
 * family and attribute values (domain/intent/lexicon.ts turns "Whole wheat atta" into
 * #atta + #wheat + #flour, "Idli dosa batter" into idli + dosa + #batter). A request is turned into
 * units the same way ("dosa maavu" → dosa + #batter/#flour, "chappathi" → #chapati). Units that
 * match no key exactly may still match a key by spelling (≥ 0.8 similarity, ≥ 4 letters).
 *
 * Scores are IDF-weighted coverage of the request's units, so rare words ("atta", "batter")
 * decide over common ones ("rice"). Only product ids that exist in the catalogue can come out.
 */

/** `heads`: keys of the last unit of each name ("drink" in "Mango fruit drink"). */
type Doc = { product: Product; keys: Set<string>; heads: Set<string> };
type Built = { version: string; docs: Doc[]; df: Map<string, number> };
let built: Built | null = null;

function textOf(p: Product): string[] {
  const family = catalog.getFamily(p.familyId);
  return [
    p.name,
    p.brand ?? "",
    ...p.aliases,
    family.name,
    ...family.aliases,
    ...Object.entries(p.attributes ?? {})
      .filter(([key]) => !DESCRIPTIVE_ONLY.has(key))
      .map(([, v]) => v),
  ];
}

/**
 * Attributes that describe a product but do not name it: a raw mango used in aviyal is not
 * "aviyal", and a Latin species name is not what shoppers say. They still narrow a choice that was
 * already named (assistant-engine.ts `narrow`).
 */
const DESCRIPTIVE_ONLY = new Set(["uses", "species"]);

function build(): Built {
  const version = catalog.datasetVersion();
  if (built?.version === version) return built;
  const docs = catalog.listProducts().map((product) => {
    const keys = new Set<string>();
    const heads = new Set<string>();
    for (const text of textOf(product)) {
      const units = conceptUnits(tokens(text), true);
      units.forEach((unit) => unit.keys.forEach((k) => keys.add(k)));
      units.at(-1)?.keys.forEach((k) => heads.add(k));
    }
    return { product, keys, heads };
  });
  const df = new Map<string, number>();
  for (const d of docs) for (const k of d.keys) df.set(k, (df.get(k) ?? 0) + 1);
  built = { version, docs, df };
  return built;
}

export type Retrieved = {
  product: Product;
  /** Share of the request's (IDF-weighted) meaning found in this product, 0–1. */
  coverage: number;
  /** Units matched only by spelling similarity (a typo or mishearing). */
  approximate: boolean;
  /** A request word names what the product IS (its head noun), not just a modifier. */
  head: boolean;
};

/** Catalogue words within spelling distance of a request word (computed once per request). */
function nearKeys(keys: readonly string[], df: ReadonlyMap<string, number>): string[] {
  const near: string[] = [];
  for (const k of keys) {
    if (k.startsWith("#") || k.length < 4 || df.has(k)) continue;
    for (const d of df.keys())
      if (!d.startsWith("#") && d.length >= 4 && similarity(k, d) >= 0.8) near.push(d);
  }
  return near;
}

function unitMatch(keys: readonly string[], near: readonly string[], doc: Doc) {
  if (keys.some((k) => doc.keys.has(k))) return "exact";
  return near.some((k) => doc.keys.has(k)) ? "approx" : null;
}

/**
 * Products for the request words, best first. `within` restricts the search (e.g. to a recipe's
 * ingredient families). Returns [] when no product carries the request's rarest unit.
 */
export function retrieve(
  words: readonly string[],
  { within, limit = 12 }: { within?: (p: Product) => boolean; limit?: number } = {},
): Retrieved[] {
  const units = conceptUnits(words.filter((w) => w.length > 1));
  if (units.length === 0) return [];
  const { docs, df } = build();
  const n = docs.length;
  const idf = (keys: readonly string[]) =>
    Math.log(1 + n / (1 + Math.min(...keys.map((k) => df.get(k) ?? 0))));
  const weights = units.map((u) => idf(u.keys));
  const near = units.map((u) => nearKeys(u.keys, df));
  const total = weights.reduce((a, b) => a + b, 0);
  // The most specific word the catalogue knows must match ("atta" in "whole wheat atta"); words
  // the catalogue has never seen only lower coverage (they may be typos matched by spelling).
  const known = units.map((u, i) => (u.keys.some((k) => df.has(k)) ? i : -1)).filter((i) => i >= 0);
  const rarest = known.length
    ? known.reduce((best, i) => (weights[i]! > weights[best]! ? i : best), known[0]!)
    : -1;

  const results: Retrieved[] = [];
  for (const doc of docs) {
    if (within && !within(doc.product)) continue;
    let got = 0;
    let approximate = false;
    let hasRarest = false;
    let head = false;
    units.forEach((u, i) => {
      const m = unitMatch(u.keys, near[i]!, doc);
      if (!m) return;
      head ||= u.keys.some((k) => doc.heads.has(k));
      got += weights[i]!;
      approximate ||= m === "approx";
      if (i === rarest || rarest === -1) hasRarest = true;
    });
    if (got === 0 || !hasRarest) continue;
    results.push({ product: doc.product, coverage: got / total, approximate, head });
  }
  // "fruits" means fruit, not "fruit drink": when some full matches name the request as what the
  // product is, products that only mention it as a modifier drop out.
  const headFirst = results.some((r) => r.head && r.coverage > 0.999)
    ? results.filter((r) => r.head || r.coverage <= 0.999)
    : results;
  return headFirst
    .toSorted(
      (a, b) =>
        b.coverage - a.coverage ||
        Number(a.approximate) - Number(b.approximate) ||
        Number(b.head) - Number(a.head) ||
        Number(catalog.isProductAvailable(b.product)) -
          Number(catalog.isProductAvailable(a.product)),
    )
    .slice(0, limit);
}
