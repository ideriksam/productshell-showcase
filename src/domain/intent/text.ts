/**
 * Text normalisation for English + Tamil-English (Tanglish) grocery requests.
 * Pure functions; shared by the catalog index and the intent engine so both see the same tokens.
 */

/**
 * Tamil word joining (kutriyalugaram sandhi): a word ending in a hard consonant + "u" (டு, று,
 * கு, சு, து, பு) drops the "u" before a vowel-initial word, and the two are written as one
 * ("ஆட்டு இறைச்சி" → "ஆட்டிறைச்சி", "எலும்பு இல்லாமல்" → "எலும்பில்லாமல்"). Speech and typing
 * use both forms. The catalogue index stores both forms of its own phrases, and a request's
 * words are joined only where the joined word is one the index knows, so unrelated neighbours
 * ("பிரியாணிக்கு ஆட்டுக்கறி", for biryani + goat meat) are never fused.
 */
const TAMIL_VOWEL_SIGN: Record<string, string> = {
  அ: "",
  ஆ: "\u0BBE",
  இ: "\u0BBF",
  ஈ: "\u0BC0",
  உ: "\u0BC1",
  ஊ: "\u0BC2",
  எ: "\u0BC6",
  ஏ: "\u0BC7",
  ஐ: "\u0BC8",
  ஒ: "\u0BCA",
  ஓ: "\u0BCB",
  ஔ: "\u0BCC",
};

export function joinTamilSandhi(text: string, accept: (joined: string) => boolean = () => true) {
  return text.replace(
    /(\S*[கசடதபற])\u0BC1 ([அஆஇஈஉஊஎஏஐஒஓஔ]\S*)/g,
    (whole, left: string, right: string) => {
      const joined = left + TAMIL_VOWEL_SIGN[right[0]!]! + right.slice(1);
      return accept(joined) ? joined : whole;
    },
  );
}

/** Lowercase, unify quotes, keep letters/digits/decimal points, split "5kg" → "5 kg". */
export function normalize(text: string): string {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/(\d),(\d{3})/g, "$1$2")
      .replace(/(\d)\.(\d)/g, "$1·$2")
      // \p{M}: Tamil vowel signs and viramas are combining marks, not letters.
      .replace(/[^\p{L}\p{M}\p{N}·' ]+/gu, " ")
      .replace(/'(?!s\b)/g, " ")
      .replace(/·/g, ".")
      .replace(/(\d)([a-z])/g, "$1 $2")
      .replace(/([a-z])(\d)/g, "$1 $2")
      .replace(/\s+/g, " ")
      .trim()
  );
}

export function tokens(text: string): string[] {
  const n = normalize(text);
  return n ? n.split(" ") : [];
}

/** Light plural folding so "onions" finds "onion" and "tomatoes" finds "tomato". */
export function singular(word: string): string {
  if (word.length > 4 && word.endsWith("oes")) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function phraseKey(text: string): string {
  return tokens(text).map(singular).join(" ");
}

/** Optimal-string-alignment (Damerau-Levenshtein) distance. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  }
  return d[m]![n]!;
}

/** 1 = identical, 0 = nothing in common. */
export function similarity(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 1 : 1 - editDistance(a, b) / longest;
}

/**
 * Phonetic-ish key for spoken brand names: collapses doubled letters and vowels so that
 * "aavin" / "avin" / "aavan" and "avon" compare closely. Used only to rank fuzzy candidates.
 */
export function soundKey(word: string): string {
  return word
    .replace(/(.)\1+/g, "$1")
    .replace(/[aeiou]+/g, "a")
    .replace(/^a(?=.)/, "");
}
