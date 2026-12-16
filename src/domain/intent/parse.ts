import type { Measure, MeasureUnit } from "@/services/contracts/catalog";

import { normalize } from "./text";

/**
 * Utterance parser for English + Tamil-English grocery requests. Pure and catalog-independent:
 * it splits a request into item segments and reads counts, measures and size words. Catalog
 * resolution happens in services/adapters/assistant-engine.ts.
 */

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  oru: 1,
  onnu: 1,
  ondru: 1,
  onu: 1,
  single: 1,
  two: 2,
  rendu: 2,
  irandu: 2,
  randu: 2,
  pair: 2,
  three: 3,
  moonu: 3,
  munu: 3,
  moondru: 3,
  four: 4,
  naalu: 4,
  nalu: 4,
  naangu: 4,
  five: 5,
  anju: 5,
  aindhu: 5,
  ainthu: 5,
  six: 6,
  aaru: 6,
  seven: 7,
  ezhu: 7,
  yezhu: 7,
  eight: 8,
  ettu: 8,
  nine: 9,
  onbadhu: 9,
  ombodhu: 9,
  ten: 10,
  pathu: 10,
  patthu: 10,
  eleven: 11,
  twelve: 12,
  zero: 0,
  // Tamil script
  ஒன்று: 1,
  ஒரு: 1,
  இரண்டு: 2,
  ரெண்டு: 2,
  மூன்று: 3,
  நான்கு: 4,
  ஐந்து: 5,
  ஆறு: 6,
  ஏழு: 7,
  எட்டு: 8,
  ஒன்பது: 9,
  பத்து: 10,
  // Malayalam script
  ഒന്ന്: 1,
  ഒരു: 1,
  രണ്ട്: 2,
  രണ്ടു: 2,
  മൂന്ന്: 3,
  നാല്: 4,
  നാലു: 4,
  അഞ്ച്: 5,
  ആറ്: 6,
  ആറു: 6,
  ഏഴ്: 7,
  എട്ട്: 8,
  ഒമ്പത്: 9,
  പത്ത്: 10,
};

/** Tamil / Malayalam-script number words, longest first (they also occur joined: "ആറുപേർക്ക്"). */
const SCRIPT_NUMBERS = Object.keys(NUMBER_WORDS)
  .filter((w) => /[^\x00-\x7f]/.test(w))
  .sort((a, b) => b.length - a.length);

/**
 * Fractions of the unit that follows ("arai kilo", "mukka kilo", "അര കിലോ"). Covers the
 * measurement phrases of the regional alias dictionary (Tamil, Tanglish, Malayalam, English);
 * tests/unit/regional-catalog.test.ts checks every one of them parses to its declared amount.
 */
const FRACTION_WORDS: Record<string, number> = {
  half: 0.5,
  arai: 0.5,
  ara: 0.5,
  quarter: 0.25,
  kaal: 0.25,
  mukka: 0.75,
  mukkal: 0.75,
  mukkaal: 0.75,
  அரை: 0.5,
  கால்: 0.25,
  முக்கால்: 0.75,
  അര: 0.5,
  കാൽ: 0.25,
  മുക്കാൽ: 0.75,
};

const MEASURE_UNITS: Record<string, MeasureUnit> = {
  kg: "kg",
  kgs: "kg",
  kilo: "kg",
  kilos: "kg",
  kilogram: "kg",
  kilograms: "kg",
  g: "g",
  gm: "g",
  gms: "g",
  gram: "g",
  grams: "g",
  grm: "g",
  l: "l",
  lt: "l",
  ltr: "l",
  ltrs: "l",
  litre: "l",
  litres: "l",
  liter: "l",
  liters: "l",
  ml: "ml",
  mls: "ml",
  millilitre: "ml",
  milliliter: "ml",
  கிலோ: "kg",
  கிராம்: "g",
  லிட்டர்: "l",
  കിലോ: "kg",
  ഗ്രാം: "g",
  ലിറ്റർ: "l",
};

/** Containers: the number before them is a pack count, and they hint the pack size. */
const CONTAINERS = new Set([
  "packet",
  "packets",
  "pack",
  "packs",
  "pocket",
  "pockets",
  "pkt",
  "pkts",
  "paket",
  "bottle",
  "bottles",
  "bag",
  "bags",
  "box",
  "boxes",
  "can",
  "cans",
  "jar",
  "jars",
  "piece",
  "pieces",
  "pcs",
  "pc",
  "nos",
  "cover",
  "covers",
  "sachet",
  "sachets",
  "cup",
  "cups",
  "tub",
  "tubs",
]);

export const SIZE_WORDS = new Set([
  "small",
  "big",
  "large",
  "medium",
  "chinna",
  "periya",
  "mini",
  "family",
  "jumbo",
]);

/** Command words and Tamil-English verb endings that carry no product meaning. */
export const FILLER: ReadonlySet<string> = new Set([
  "add",
  "added",
  "adding",
  "please",
  "pls",
  "plz",
  "kindly",
  "i",
  "we",
  "want",
  "wanted",
  "need",
  "needed",
  "get",
  "me",
  "us",
  "buy",
  "order",
  "give",
  "send",
  "my",
  "our",
  "some",
  "also",
  "the",
  "of",
  "for",
  "to",
  "cart",
  "basket",
  "into",
  "in",
  "pannu",
  "pannunga",
  "pannuga",
  "podu",
  "podunga",
  "venum",
  "vennum",
  "kudunga",
  "kodu",
  "vaanganum",
  "vanganum",
  "vangu",
  "cheythu",
  // "enough" / "from those" in follow-ups ("ara kilo pothum", "അര കിലോ മതി", "athula periya")
  "pothum",
  "podhum",
  "போதும்",
  "മതി",
  "athula",
  "adhula",
  "athil",
  "அதுல",
  "അതിൽ",
  // Weight basis ("500 g net"): the store's weights are already net of preparation.
  "net",
  "cheyth",
  "വേണം",
  "kudu",
  "kodunga",
  "panni",
  "panna",
  "nalla",
  "suggest",
  "sollunga",
  "sollu",
  "வேண்டும்",
  "வேணும்",
  "போடு",
  "கொடு",
  "ok",
  "okay",
  "can",
  "you",
  "could",
  "would",
  "like",
  "just",
  "more",
  "extra",
  "another",
  "a",
  "an",
  "and",
  "ku",
  "kku",
  "um",
  "monthly",
  "weekly",
  "grocery",
  "groceries",
  "list",
  "items",
  "item",
  "things",
  "stuff",
  "essentials",
  "today",
  "now",
  "fresh",
  "good",
  "nice",
  "kit",
  "ingredients",
  "ingredient",
  "something",
  "this",
  "that",
  "with",
]);

const COOKING =
  /\b(make|making|cook|cooking|prepare|preparing|recipe|panom|panna|pannanum|pannalam|seyya|seyyanum|seiyanum|samaikka|samaikkanum|samayal|undakkan|kit|ingredients)\b|ഉണ്ടാക്കാൻ|சமைக்க/;

/** "Meen kuzhambu panna enna venum?" ("what is needed"): the question words name nothing. */
const WHAT_IS_NEEDED = /\benna\s+(?=(?:venum|vendum|venam|veenum|thevai)\b)/g;

const SERVINGS =
  /\b(?:for\s+)?(\d+|[a-z]+)\s+(?:people|persons|person|peru|perukku|perukk|perku|perkku|perkk|perkum|perkkum|per|members|member|pax|servings|serving|guests)\b/;

/**
 * Servings in Tamil and Malayalam script ("நாலு பேருக்கு", "ആറുപേർക്ക്" = for six people). The
 * number and "people" word are often written joined, so no word boundary is required.
 */
const SERVINGS_SCRIPT = new RegExp(
  `(\\d+|${SCRIPT_NUMBERS.join("|")})\\s*(?:பேருக்கு|பேர்க்கு|நபர்களுக்கு|நபருக்கு|പേർക്ക്|പേര്ക്ക്|ആളുകൾക്ക്|ആൾക്ക്)`,
  "u",
);

/** "make idli for 6": a bare number after "for" counts as servings only with a cooking cue. */
const SERVINGS_TAIL = /\bfor\s+(\d+|[a-z]+)$/;

/** Words that make a quantity invalid ("negative five eggs"). */
const NEGATIVE = new Set(["negative", "minus"]);

/** "don't want" in Tamil and Malayalam: the segment declines its item. */
const DECLINE = new Set(["vendaam", "vendam", "venda", "vendaa", "வேண்டாம்", "வேணாம்", "വേണ്ട"]);

/**
 * "மத்தி வேண்டாம் அயிலை வேணும்" (no sardine, want mackerel): a decline word followed by more
 * words ends its clause, so the declined item and the wanted one become separate segments.
 */
function declineSplits(text: string): string {
  const words = [...DECLINE].join("|");
  return text.replace(new RegExp(`(^|\\s)(${words})(?=\\s+[^\\s,;.!?])`, "giu"), "$1$2,");
}

/**
 * "Aviyal complete kit with curd and coconut", "Poriyal mix beans carrot 500g": after "kit" or
 * "mix", the words up to the quantity describe what is inside the pack; they are not more items.
 * Without "with", only a plain list of words counts (an "and" keeps them separate items).
 */
function describedContents(text: string): string {
  return text
    .split(/([,;\n]+)/)
    .map((clause) =>
      clause
        .replace(/\b(kit|mix)\s+with\s+.*?(?=\s+\d|\s+for\s|\s*[.!?]*\s*$)/i, "$1")
        .replace(
          /\b(mix|kit)\s+((?:(?!and\b|plus\b|also\b|for\b)[a-z]+\s*)+?)(?=\s+\d|\s*[.!?]*\s*$)/i,
          "$1",
        ),
    )
    .join("");
}

/** Spoken forms that are a quantity only as a phrase ("three quarter kilo", ASR "or kilo"). */
function joinQuantityPhrases(text: string): string {
  return text.replace(/\bthree quarters?\b/g, "mukkaal").replace(/\bor (kilo|kg)\b/g, "oru $1");
}

export type Segment = {
  /** The segment as said, normalised. */
  text: string;
  /** Product words (fillers, numbers and units removed). Size and type words are kept. */
  words: string[];
  count?: number | undefined;
  measure?: Measure | undefined;
  /** Container and size words ("packet", "small"): hints for the variant. */
  sizeWords: string[];
  /** A zero or negative quantity was asked for. */
  invalid?: boolean;
  /** "vanjaram vendaam": the item is declined, not requested. */
  negated?: boolean;
  /** Every non-quantity word in order, fillers included, for matching names ("fresh cream"). */
  terms: string[];
};

export type Intent =
  | { kind: "remove"; phrase: string; ambiguous?: boolean }
  | { kind: "set-quantity"; count: number; phrase?: string | undefined }
  | { kind: "change-size"; measure?: Measure | undefined; sizeWords: string[] }
  | { kind: "other-one" }
  | { kind: "reject" }
  | { kind: "affirm" }
  | { kind: "deny" }
  | { kind: "clear-cart" }
  | { kind: "browse"; phrase: string }
  | {
      kind: "request";
      /** "idli for two": a trailing "for N", used as servings only when a recipe is named. */
      tailServings?: number | undefined;
      segments: Segment[];
      servings?: number | undefined;
      cooking: boolean;
      text: string;
    };

export function numberValue(word: string): number | undefined {
  if (/^\d+(\.\d+)?$/.test(word)) return Number(word);
  return NUMBER_WORDS[word] ?? FRACTION_WORDS[word];
}

/** Parses "<count> <unit>" style quantities out of one segment. */
export function parseSegment(text: string): Segment {
  const ws = joinQuantityPhrases(normalize(text)).split(" ").filter(Boolean);
  const words: string[] = [];
  const terms: string[] = [];
  const sizeWords: string[] = [];
  let count: number | undefined;
  let measure: Measure | undefined;
  let invalid = false;
  let negated = false;

  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]!;
    if (DECLINE.has(w)) {
      negated = true;
      continue;
    }
    if (NEGATIVE.has(w)) {
      invalid = true;
      continue;
    }
    if (numberValue(w) === 0) {
      invalid = true;
      if (ws[i + 1] && MEASURE_UNITS[ws[i + 1]!]) i += 1;
      continue;
    }
    const next = ws[i + 1];
    const value = numberValue(w);
    const isArticle = w === "a" || w === "an";

    if (w === "dozen") {
      measure = { value: 12 * (count ?? 1), unit: "pc" };
      if (count !== undefined && count !== 1) count = undefined;
      sizeWords.push("dozen");
      continue;
    }
    if ((value !== undefined || isArticle) && next !== undefined) {
      const amount = value ?? 1;
      // "half kg", "arai kilo"
      if (MEASURE_UNITS[next]) {
        measure = { value: amount, unit: MEASURE_UNITS[next]! };
        i += 1;
        continue;
      }
      if (next === "dozen") {
        measure = { value: 12 * amount, unit: "pc" };
        sizeWords.push(amount === 0.5 ? "half dozen" : "dozen");
        i += 1;
        continue;
      }
      if (CONTAINERS.has(next)) {
        if (Number.isInteger(amount)) count = amount;
        sizeWords.push(next.replace(/e?s$/, "") || next);
        i += 1;
        continue;
      }
    }
    if (value !== undefined && Number.isInteger(value) && value > 0) {
      count = value;
      continue;
    }
    if (MEASURE_UNITS[w] && measure === undefined && count !== undefined) {
      // "2 litre" written as "2 l" after a count already read
      measure = { value: count, unit: MEASURE_UNITS[w]! };
      count = undefined;
      continue;
    }
    if (CONTAINERS.has(w)) {
      sizeWords.push(w.replace(/e?s$/, "") || w);
      continue;
    }
    terms.push(w);
    if (FILLER.has(w)) continue;
    if (SIZE_WORDS.has(w)) sizeWords.push(w);
    words.push(w);
  }
  return {
    text: ws.join(" "),
    words,
    terms,
    count,
    measure,
    sizeWords,
    ...(invalid ? { invalid } : {}),
    ...(negated ? { negated } : {}),
  };
}

const SPLIT = /\s*(?:,|;|\band\b|&|\bplus\b|\balso\b|\bthen\b|\bum\b)\s*/;

/**
 * Splits a request into item segments. Punctuation (",", ";", ":", new lines) is read from the
 * raw text because normalisation removes it; then joining words ("and", "plus", …) split further.
 * A heading before a colon becomes a segment too and is dropped later if only filler remains.
 */
export function splitSegments(raw: string, joined: readonly RegExp[] = []): string[] {
  // Upper case: SPLIT is case-sensitive and normalised text is lower case.
  const GLUE = "\u2060AND\u2060";
  return raw
    .split(/[,;:\n]+/)
    .map(normalize)
    .map((part) =>
      // Names that contain "and" ("rice bran and sunflower oil") are not two items.
      joined.reduce((text, re) => text.replace(re, (m) => m.replace(/ and /g, ` ${GLUE} `)), part),
    )
    .flatMap((part) => part.split(SPLIT))
    .map((s) => s.replaceAll(GLUE, "and").trim())
    .filter(Boolean);
}

function parseCount(word: string | undefined): number | undefined {
  if (!word) return undefined;
  const v = numberValue(word);
  return v !== undefined && Number.isInteger(v) && v > 0 ? v : undefined;
}

export type ParseOptions = {
  /** Catalog names containing "and", as patterns over normalised text. */
  joinedPhrases?: readonly RegExp[];
  /**
   * Read a trailing "venam" as Malayalam "want" rather than Tamil "don't want". The engine asks
   * for this when the item is not in the cart, so nothing is removed or added by the guess.
   */
  venamMeansWant?: boolean;
};

/** "venam": Malayalam "want", but Tamil speakers also say it for "don't want" (vendaam). */
const AMBIGUOUS_WANT = /\s+(?:venam|വേണം)$/;

export function parseIntent(input: string, options: ParseOptions = {}): Intent {
  const n = normalize(input);

  if (/\b(clear|empty|reset)\s+(my |the )?(cart|basket)\b/.test(n)) return { kind: "clear-cart" };

  const remove =
    /^(?:please |pls )?(?:remove|delete|drop|take out|take off|cancel)\s+(?:the |my )?(.+?)(?:\s+from (?:my |the )?(?:cart|basket))?$/.exec(
      n,
    );
  if (remove) return { kind: "remove", phrase: remove[1]! };
  const text = options.venamMeansWant ? n.replace(AMBIGUOUS_WANT, "") : n;
  const removeTa =
    /^(.+?)\s+(?:venam|vendam|vendaam|venda|vendaa|remove pannu|eduthudu|eduthu vidu)$/.exec(text);
  if (removeTa) {
    // "Venda, njandu venda": the repeated "don't want" is not part of the item name.
    const phrase = removeTa[1]!
      .split(" ")
      .filter((w) => !DECLINE.has(w))
      .join(" ");
    if (phrase)
      return { kind: "remove", phrase, ...(AMBIGUOUS_WANT.test(text) ? { ambiguous: true } : {}) };
  }

  if (/\b(the )?other (one|brand|option|product)\b|\binnoru\b|\binnonu\b|^other$/.test(n)) {
    return { kind: "other-one" };
  }
  if (
    /^(?:no|nope|wrong|illa|illai)\b.*\b(not (that|this|the)|wrong)\b/.test(n) ||
    /^(?:not (that|this)( one| product| item)?|wrong (one|product|item)|that's wrong|thats wrong)$/.test(
      n,
    )
  ) {
    return { kind: "reject" };
  }

  const setQty =
    /^(?:make it|make that|make|change it to|change to|change quantity to|set it to|set to|update to|update it to)\s+(\S+)(?:\s+(?:packs?|packets?|pieces?|of (?:them|it)))?$/.exec(
      n,
    ) ?? /^(\S+)\s+(?:aakku|aakkunga|aaku|podu|podunga|instead|pannu)$/.exec(n);
  if (setQty) {
    const count = parseCount(setQty[1]);
    if (count !== undefined) return { kind: "set-quantity", count };
  }

  const sizeChange =
    /^(?:make it |change (?:it )?to |switch to |change size to )?(.+?)\s+instead$/.exec(n) ??
    /^(?:make it|change (?:it )?to|switch to|change size to)\s+(.+)$/.exec(n);
  if (sizeChange) {
    const seg = parseSegment(sizeChange[1]!);
    const productWords = seg.words.filter((w) => !SIZE_WORDS.has(w));
    if ((seg.measure || seg.sizeWords.length > 0) && productWords.length === 0) {
      return { kind: "change-size", measure: seg.measure, sizeWords: seg.sizeWords };
    }
  }

  if (
    /^(?:yes|yeah|yep|yup|ama|aama|aamaa|irukku|iruku|irukku ma|we have|i have|have it|already have|got it)\b/.test(
      n,
    )
  ) {
    return { kind: "affirm" };
  }
  if (
    /^(?:no|nope|illa|illai|don'?t have|dont have|we don'?t|i don'?t|need them|add them|add both)\b/.test(
      n,
    )
  ) {
    return { kind: "deny" };
  }

  const browse = /^(?:browse|show(?: me)?|see|open|list)(?: all| the| me)?\s+(.+)$/.exec(n);
  if (browse) return { kind: "browse", phrase: browse[1]! };

  let servings: number | undefined;
  const cooking = COOKING.test(n);
  const s = SERVINGS.exec(n);
  const script = s ? null : SERVINGS_SCRIPT.exec(n);
  let servingsPattern: RegExp | undefined;
  // "for 6" ends a clause, not only the whole request ("Mutton biryani for six, goat than venum").
  const tail = input
    .split(/[,;\n]+/)
    .map((clause) => SERVINGS_TAIL.exec(normalize(clause)))
    .find((m) => m && parseCount(m[1]) !== undefined);
  if (s) {
    servings = parseCount(s[1]);
    servingsPattern = SERVINGS;
  } else if (script) {
    servings = parseCount(script[1]);
    servingsPattern = SERVINGS_SCRIPT;
  } else if (cooking) {
    servings = tail ? parseCount(tail[1]) : undefined;
    servingsPattern = SERVINGS_TAIL;
  }
  const tailServings = tail ? parseCount(tail[1]) : undefined;
  const source = describedContents(
    declineSplits(
      (options.venamMeansWant
        ? input.replace(/\s*(?:venam|വേണം)\s*[.!?]*\s*$/i, "")
        : input
      ).replace(WHAT_IS_NEEDED, ""),
    ),
  );
  const segments = splitSegments(source, options.joinedPhrases)
    .map((seg) =>
      servings !== undefined && servingsPattern ? seg.replace(servingsPattern, " ").trim() : seg,
    )
    .map(parseSegment)
    .filter((seg) => seg.words.length > 0 || seg.measure || seg.sizeWords.length > 0);
  return { kind: "request", segments, servings, tailServings, cooking, text: n };
}
