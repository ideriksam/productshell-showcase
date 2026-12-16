import { phraseKey, singular } from "./text";

/**
 * Shopper vocabulary for the catalogue-grounded retriever (services/adapters/retrieval.ts).
 *
 * This is a term lexicon, not a product alias list: it says which WORDS mean the same grocery
 * concept across English, Indian English, transliterated Tamil and common Hindi, and never names a
 * product, brand, SKU or price. Retrieval still has to find a real catalogue product whose own
 * name / family / aliases carry the concept, so nothing here can invent a product.
 */

/**
 * Transliteration fold: spellings that differ only in how a sound was romanised or heard
 * ("chappathi" / "chapatti" / "chapathi" → "chapati", "aata" → "ata", "idly" → "idli").
 * Applied identically to catalogue text and requests.
 */
export function fold(word: string): string {
  if (!/^[a-z]+$/.test(word)) return word; // Tamil script and digits: unchanged
  return word
    .replace(/zh/g, "l") // Tamil ழ: "kozhi" / "koli"
    .replace(/([bcdgkpt])h/g, "$1") // aspirated / dental spellings: th→t, dh→d, ph→p, bh→b …
    .replace(/(.)\1+/g, "$1") // doubled letters: pp→p, tt→t, aa→a, ee→e
    .replace(/w/g, "v")
    .replace(/y$/, "i"); // "idly" / "idli"
}

export function foldPhrase(text: string): string {
  return phraseKey(text).split(" ").map(fold).join(" ");
}

type Concept = {
  id: string;
  /** Words / phrases that name the concept. */
  terms: string[];
  /** Broader concepts a catalogue text naming this one also satisfies (atta is a wheat flour). */
  implies?: string[];
};

/** Grocery concepts and their names. Keep entries generic (no brands, no product names). */
export const CONCEPTS: readonly Concept[] = [
  // Flours, batters, grains
  { id: "flour", terms: ["flour", "maavu", "mavu"] },
  { id: "batter", terms: ["batter", "maavu", "mavu"] },
  {
    id: "atta",
    terms: ["atta", "wheat flour", "chakki atta", "godhumai maavu", "gothumai maavu", "gehun atta"],
    implies: ["flour", "wheat"],
  },
  { id: "wheat", terms: ["wheat", "godhumai", "gothumai", "gehun", "gehu", "kothumai"] },
  { id: "rice", terms: ["rice", "arisi", "chawal"] },
  { id: "semolina", terms: ["semolina", "rava", "ravai", "sooji", "suji"] },
  { id: "vermicelli", terms: ["vermicelli", "semiya", "semiyan", "sevai"] },
  { id: "ragi", terms: ["ragi", "kezhvaragu", "keppai", "finger millet", "nachni"] },
  { id: "maida", terms: ["maida", "all purpose flour", "refined flour", "plain flour"] },
  { id: "besan", terms: ["besan", "gram flour", "kadalai maavu", "chickpea flour"] },
  // Breads made from atta (catalogue products only match if they exist)
  { id: "chapati", terms: ["chapati", "roti", "phulka", "chapathi"] },
  // Dairy
  { id: "milk", terms: ["milk", "paal", "doodh"] },
  { id: "curd", terms: ["curd", "yogurt", "yoghurt", "dahi", "thayir", "thayiru"] },
  { id: "butter", terms: ["butter", "vennai", "makhan"] },
  { id: "ghee", terms: ["ghee", "nei", "neyyi"] },
  { id: "paneer", terms: ["paneer", "cottage cheese"] },
  { id: "buttermilk", terms: ["buttermilk", "mor", "moru", "chaas"] },
  // Protein
  { id: "egg", terms: ["egg", "muttai", "mutta", "anda"] },
  { id: "chicken", terms: ["chicken", "kozhi", "murgh"] },
  { id: "fish", terms: ["fish", "meen", "machli"] },
  { id: "mutton", terms: ["mutton", "aatu kari", "goat meat"] },
  { id: "dal", terms: ["dal", "dhal", "paruppu", "lentil", "lentils"] },
  { id: "toor", terms: ["toor", "tuvar", "arhar", "thuvaram", "thuvaram paruppu"] },
  // Vegetables and fruit
  { id: "onion", terms: ["onion", "vengayam", "pyaz", "pyaaz", "kanda"] },
  { id: "tomato", terms: ["tomato", "thakkali", "tamatar"] },
  { id: "potato", terms: ["potato", "urulai", "urulaikizhangu", "aloo"] },
  { id: "chilli", terms: ["chilli", "chili", "milagai", "mirchi"] },
  { id: "coriander", terms: ["coriander", "kothamalli", "kothamalli ilai", "dhania", "cilantro"] },
  { id: "curry leaves", terms: ["curry leaves", "curry leaf", "karuveppilai", "kariveppilai"] },
  { id: "coconut", terms: ["coconut", "thengai", "thenga", "nariyal"] },
  { id: "garlic", terms: ["garlic", "poondu", "lahsun"] },
  { id: "ginger", terms: ["ginger", "inji", "adrak"] },
  { id: "lemon", terms: ["lemon", "elumichai", "nimbu"] },
  { id: "banana", terms: ["banana", "vazhaipazham", "kela"] },
  // Pantry
  { id: "oil", terms: ["oil", "ennai", "ennei", "tel"] },
  { id: "sesame oil", terms: ["sesame oil", "gingelly oil", "nallennai", "til oil"] },
  { id: "salt", terms: ["salt", "uppu", "namak"] },
  { id: "sugar", terms: ["sugar", "sakkarai", "cheeni", "chini"] },
  { id: "jaggery", terms: ["jaggery", "vellam", "gur"] },
  { id: "turmeric", terms: ["turmeric", "manjal", "haldi"] },
  { id: "cumin", terms: ["cumin", "jeeragam", "jeera"] },
  { id: "mustard", terms: ["mustard", "kadugu", "rai"] },
  { id: "pepper", terms: ["pepper", "milagu", "kali mirch"] },
  { id: "tamarind", terms: ["tamarind", "puli", "imli"] },
  { id: "tea", terms: ["tea", "chai", "theyilai"] },
  { id: "coffee", terms: ["coffee", "kaapi", "kapi"] },
];

/**
 * Animals protected under India's Wildlife (Protection) Act schedules or otherwise never sold as
 * food. A request naming one is declined outright instead of being matched to the nearest product
 * ("sea turtle curry cut" must not become sea bass). Words, not products: nothing here is offered.
 */
/**
 * Animals that are not food here. A sentence about one ("there is a bat in the attic") is not a
 * shopping request, even when it also contains a market name ("vavval" is also pomfret).
 */
export const NON_FOOD_ANIMALS: readonly string[] = [
  "bat",
  "rat",
  "mouse",
  "mice",
  "snake",
  "lizard",
  "cockroach",
  "dog",
  "cat",
  "monkey",
  "pigeon",
  "squirrel",
];

/**
 * Preparation words that cannot all be true of one pack: each pair names opposite states of the
 * same attribute. Asked for together in one item, the shopper has to pick one.
 */
export const CONTRADICTIONS: readonly (readonly [readonly string[], readonly string[]])[] = [
  [
    ["boneless", "elumbu illama", "எலும்பில்லாமல்", "എല്ലില്ലാതെ"],
    ["bone in", "with bone", "skeleton", "elumboda", "எலும்போட", "எலும்போடு"],
  ],
  [
    ["skinless", "without skin", "no skin", "thol illama", "தோல் இல்லாமல்"],
    ["skin on", "with skin", "tholoda", "தோலோட"],
  ],
  [["fresh"], ["dried", "dry", "karuvadu", "karuvaadu", "unakka"]],
  [["peeled"], ["shell on", "with shell"]],
];

/** "deliver beef if missing", "illana chicken": a conditional swap the shopper hasn't confirmed. */
export const CONDITIONAL_SWAP =
  /\b(?:if (?:it'?s |it is )?(?:missing|not available|unavailable|out of stock|sold out|not there)|otherwise|illana|illaina|illenna|illenkil|illengil)\b/;

export const PROTECTED_WILDLIFE: readonly string[] = [
  "whale",
  "dolphin",
  "porpoise",
  "dugong",
  "sea cow",
  "turtle",
  "tortoise",
  "seahorse",
  "sea horse",
  "sea cucumber",
  "whale shark",
  "sawfish",
  "giant grouper",
  "giant guitarfish",
  "coral",
  "pangolin",
  "peacock",
  "deer",
  "monitor lizard",
  "udumbu",
  "aamai",
];

/**
 * Concept keys for a token sequence: greedy longest lexicon phrase first, otherwise the folded
 * singular word. Each unit keeps its position so callers can count coverage per spoken word.
 */
export type Unit = { text: string; keys: string[] };

const termIndex = new Map<string, string[]>(); // folded term → concept ids
let maxTermTokens = 1;
for (const c of CONCEPTS) {
  for (const term of c.terms) {
    const key = foldPhrase(term);
    termIndex.set(key, [...new Set([...(termIndex.get(key) ?? []), c.id])]);
    maxTermTokens = Math.max(maxTermTokens, key.split(" ").length);
  }
}
const implied = new Map(CONCEPTS.map((c) => [c.id, c.implies ?? []]));

/**
 * @param expand  catalogue side: also add implied broader concepts (an atta product is a flour).
 */
export function conceptUnits(words: readonly string[], expand = false): Unit[] {
  const folded = words.map((w) => fold(singular(w)));
  const units: Unit[] = [];
  for (let i = 0; i < folded.length; i++) {
    let matched = false;
    for (let len = Math.min(maxTermTokens, folded.length - i); len >= 1; len--) {
      const ids = termIndex.get(folded.slice(i, i + len).join(" "));
      if (!ids) continue;
      const keys = new Set(ids.map((id) => `#${id}`));
      if (expand) for (const id of ids) for (const b of implied.get(id) ?? []) keys.add(`#${b}`);
      // A multi-word term also keeps its words, so "wheat flour" still matches "wheat grain".
      if (len > 1 && expand) for (const w of folded.slice(i, i + len)) keys.add(w);
      units.push({ text: words.slice(i, i + len).join(" "), keys: [...keys] });
      i += len - 1;
      matched = true;
      break;
    }
    if (!matched) units.push({ text: words[i]!, keys: [folded[i]!] });
  }
  return units;
}
