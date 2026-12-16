import { normalize } from "@/domain/intent/text";

/**
 * Shopping objectives: what a shopper is trying to get done ("breakfast", "guests are coming",
 * "cleaning essentials", "I only have ₹300"), as opposed to a product they name.
 *
 * This module only RECOGNISES objectives and preferences in a request, in English, Tanglish,
 * Tamil script and Malayalam. It knows nothing about products: which recipes, categories and
 * families serve an objective is decided from catalogue data in services/adapters/shopping-planner
 * (and validated against the catalogue by tests), so nothing here can invent a product.
 */

export const OBJECTIVE_IDS = [
  "breakfast",
  "lunch",
  "school-lunch",
  "dinner",
  "snacks-time",
  "guests",
  "weekly-vegetables",
  "monthly-groceries",
  "cleaning",
  "non-veg",
  "quick-meal",
  "fish-fry",
] as const;
export type ObjectiveId = (typeof OBJECTIVE_IDS)[number];

export const PREFERENCE_IDS = [
  "high-protein",
  "healthy",
  "vegetarian",
  "non-vegetarian",
  "kerala",
  "tamil",
] as const;
export type PreferenceId = (typeof PREFERENCE_IDS)[number];

/** How a request is classified, for the reply and for privacy-safe analytics. */
export const INTENT_CATEGORIES = [
  "product-search",
  "multi-product",
  "category-discovery",
  "meal-planning",
  "recipe-ingredients",
  "occasion",
  "preference",
  "budget",
  "household-essentials",
  "correction",
  "comparison",
  "clarification",
  "unsupported",
] as const;
export type IntentCategory = (typeof INTENT_CATEGORIES)[number];

type Terms = { kind: IntentCategory; terms: readonly string[] };

/**
 * Words that name each objective. Latin terms match whole words; Tamil and Malayalam terms match
 * the start of a word, so case endings ("உணவுக்கு", "പ്രാതലിന്") still match.
 */
export const OBJECTIVE_TERMS: Record<ObjectiveId, Terms> = {
  breakfast: {
    kind: "meal-planning",
    terms: [
      "breakfast",
      "break fast",
      "brekfast",
      "tiffin",
      "morning tiffin",
      "morning food",
      "kaalai unavu",
      "kalai unavu",
      "kaalai tiffin",
      "nashta",
      "nashtha",
      "prathal",
      "praathal",
      "காலை உணவு",
      "காலை டிபன்",
      "காலைச் சாப்பாடு",
      "காலை சாப்பாடு",
      "டிபன்",
      "பிரேக்ஃபாஸ்ட்",
      "பிரேக்பாஸ்ட்",
      "പ്രാതൽ",
      "പ്രാതല", // case endings replace the chillu: പ്രാതലിന്, പ്രാതലിനു
      "പ്രഭാതഭക്ഷണം",
      "രാവിലത്തെ ഭക്ഷണം",
      "ബ്രേക്ക്ഫാസ്റ്റ്",
    ],
  },
  "school-lunch": {
    kind: "meal-planning",
    terms: [
      "school lunch",
      "lunch box",
      "lunchbox",
      "tiffin box",
      "kids lunch",
      "school tiffin",
      "school box",
      "ஸ்கூல் லஞ்ச்",
      "லஞ்ச் பாக்ஸ்",
    ],
  },
  lunch: {
    kind: "meal-planning",
    terms: [
      "lunch",
      "madhiya unavu",
      "mathiya saapadu",
      "mathiyam",
      "uchakku",
      "ucha bhakshanam",
      "மதிய உணவு",
      "மதியச் சாப்பாடு",
      "மதிய சாப்பாடு",
      "ഉച്ചഭക്ഷണം",
      "ഉച്ചയ്ക്ക്",
    ],
  },
  dinner: {
    kind: "meal-planning",
    terms: [
      "dinner",
      "supper",
      "iravu unavu",
      "night food",
      "இரவு உணவு",
      "இரவுச் சாப்பாடு",
      "அத்தாழம்",
      "അത്താഴം",
      "രാത്രി ഭക്ഷണം",
    ],
  },
  "snacks-time": {
    kind: "meal-planning",
    terms: [
      "evening snacks",
      "evening snack",
      "weekend snacks",
      "tea time snacks",
      "tea time",
      "tea snacks",
      "snacks for kids",
      "munchies",
      "palaharam",
      "naalumani palaharam",
      "sitrundi",
      "சிற்றுண்டி",
      "பலகாரம்",
      "மாலை நேர",
      "ലഘുഭക്ഷണം",
      "നാലുമണി പലഹാരം",
      "പലഹാരം",
    ],
  },
  guests: {
    kind: "occasion",
    terms: [
      "guests",
      "guest",
      "visitors",
      "relatives coming",
      "people coming",
      "friends coming",
      "party",
      "get together",
      "get-together",
      "virunthu",
      "virundhu",
      "virunthali",
      "விருந்து",
      "விருந்தாளி",
      "விருந்தினர்",
      "വിരുന്ന്",
      "വിരുന്നുകാർ",
      "അതിഥി",
    ],
  },
  "weekly-vegetables": {
    kind: "household-essentials",
    terms: [
      "vegetables for the week",
      "veggies for the week",
      "weekly vegetables",
      "week vegetables",
      "vegetables for a week",
      "vegetables for one week",
      "week ku kaikari",
      "vaarathukku kaikari",
      "வாரத்துக்கு காய்கறி",
      "ஒரு வாரத்துக்கு காய்கறி",
      "ആഴ്ചത്തേക്ക് പച്ചക്കറി",
    ],
  },
  "monthly-groceries": {
    kind: "household-essentials",
    terms: [
      "monthly groceries",
      "monthly grocery",
      "month groceries",
      "groceries for the month",
      "monthly provisions",
      "monthly shopping",
      "monthly saman",
      "masa saman",
      "maasa samaan",
      "மாத மளிகை",
      "மாதச் சாமான்",
      "மளிகை சாமான்",
      "മാസത്തെ സാധനങ്ങൾ",
      "പലചരക്ക്",
    ],
  },
  cleaning: {
    kind: "household-essentials",
    terms: [
      "cleaning essentials",
      "cleaning items",
      "cleaning supplies",
      "cleaning things",
      "cleaning products",
      "household essentials",
      "house cleaning",
      "home cleaning",
      "suthampanna",
      "veedu suththam",
      "சுத்தம் செய்ய",
      "வீடு சுத்தம்",
      "വൃത്തിയാക്കാൻ",
    ],
  },
  "non-veg": {
    kind: "occasion",
    terms: [
      "non veg",
      "non-veg",
      "nonveg",
      "non vegetarian",
      "non-vegetarian",
      "asaivam",
      "asaivam saapadu",
      "அசைவம்",
      "അസൈവം",
      "നോൺ വെജ്",
    ],
  },
  "quick-meal": {
    kind: "meal-planning",
    terms: [
      "easy to cook",
      "easy to make",
      "quick to cook",
      "quick to make",
      "something easy",
      "something quick",
      "quick meal",
      "quick dinner",
      "quick lunch",
      "simple meal",
      "simple dinner",
      "easy dinner",
      "easy meal",
      "no time to cook",
      "seekiram panna",
      "sulabama",
      "சுலபமா",
      "சீக்கிரம்",
      "എളുപ്പത്തിൽ",
    ],
  },
  "fish-fry": {
    kind: "recipe-ingredients",
    terms: [
      "meen fry",
      "fish fry",
      "meen varuval",
      "meen porichathu",
      "மீன் வறுவல்",
      "മീൻ പൊരിച്ചത്",
      "മീൻ ഫ്രൈ",
    ],
  },
};

export const PREFERENCE_TERMS: Record<PreferenceId, readonly string[]> = {
  "high-protein": [
    "high protein",
    "high-protein",
    "protein rich",
    "protein-rich",
    "more protein",
    "protein",
    "புரதம்",
    "പ്രോട്ടീൻ",
  ],
  healthy: ["healthy", "health", "light", "nutritious", "aarogiyamana", "ஆரோக்கியமான", "ആരോഗ്യകരമായ"],
  vegetarian: ["vegetarian", "veg only", "pure veg", "saivam", "சைவம்", "സസ്യാഹാരം"],
  "non-vegetarian": [],
  kerala: ["kerala", "kerala style", "malayali", "nadan", "കേരള", "கேரள", "கேரளா"],
  tamil: ["tamil", "tamil style", "chettinad", "தமிழ்"],
};

/** "ku"-style endings and question words that carry no meaning for the objective. */
const FILLERS = [
  "ku",
  "kku",
  "ukku",
  "for",
  "the",
  "a",
  "some",
  "items",
  "item",
  "things",
  "stuff",
  "essentials",
  "enna",
  "venum",
  "vendum",
  "venam",
  "veenum",
  "thevai",
  "what",
  "do",
  "i",
  "we",
  "need",
  "want",
  "get",
  "buy",
  "shop",
  "shopping",
  "to",
  "is",
  "are",
  "coming",
  "tomorrow",
  "naalaiku",
  "nalaiku",
  "nalaikku",
  "naalaikku",
  "today",
  "tonight",
  "inniku",
  "innaikku",
  "morning",
  "kaalai",
  "evening",
  "sunday",
  "saturday",
  "weekend",
  "this",
  "next",
  "please",
  "pls",
  "suggest",
  "ideas",
  "idea",
  "something",
  "style",
  "with",
  "and",
  "or",
  "of",
  "in",
  "under",
  "within",
  "only",
  "have",
  "has",
  "budget",
  "rupees",
  "rupee",
  "rs",
  "inr",
  "₹",
  "சாப்பாடு",
  "என்ன",
  "வேண்டும்",
  "வேணும்",
  "நாளைக்கு",
  "ക്ക്",
  "എന്ത്",
  "വേണം",
  "നാളെ",
];

const isScript = (s: string) => /[஀-௿ഀ-ൿ]/.test(s);

function findTerm(text: string, term: string): number {
  const t = normalize(term);
  if (!t) return -1;
  if (isScript(t)) {
    const i = ` ${text}`.indexOf(` ${t}`);
    return i;
  }
  const re = new RegExp(`(?:^|\\s)${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\s|$)`);
  const m = re.exec(text);
  return m ? m.index : -1;
}

/** Removes a matched term (and a script term's case ending) from the text. */
function strip(text: string, term: string): string {
  const t = normalize(term);
  if (isScript(t)) return ` ${text} `.replace(new RegExp(`\\s${t}\\S*`, "g"), " ").trim();
  return ` ${text} `.split(` ${t} `).join(" ").trim();
}

export type ObjectiveRequest = {
  objective?: ObjectiveId | undefined;
  preferences: PreferenceId[];
  /** Budget in whole rupees ("under 500 rupees", "I only have ₹300"). */
  budget?: number | undefined;
  /** The budget is meant to cover the simulated checkout fees too ("including delivery"). */
  budgetIncludesFees: boolean;
  servings?: number | undefined;
  /** Words left once the objective, preferences, budget and fillers are removed. */
  rest: string[];
};

const BUDGET = [
  /(?:₹|rs\.?|inr|rupees?)\s*(\d{2,6})/,
  /(\d{2,6})\s*(?:₹|rs\.?|inr|rupees?|ruba|roobai|രൂപ|ரூபாய்|ரூபா)/,
  /(?:budget|under|within|below|less than|only have|have only)\s*(?:of\s*)?(\d{2,6})\b/,
];
const INCLUDES_FEES =
  /\b(?:including|incl\.?|inclusive of|with)\s+(?:all\s+)?(?:fees|delivery|charges|taxes|tax)\b|\ball[- ]inclusive\b|\btotal\b/;
const SERVINGS =
  /\bfor\s+(\d{1,2})\s*(?:people|persons|members|pax)?\b|(\d{1,2})\s*(?:people|persons|members|per)\b/;

/**
 * Finds the objective, preferences and budget in a request. Returns null when the request names
 * none of them, so ordinary product requests are untouched.
 */
export function readObjective(input: string): ObjectiveRequest | null {
  let text = normalize(input);
  let budget: number | undefined;
  for (const re of BUDGET) {
    const m = re.exec(text);
    if (m) {
      budget = Number(m[1]);
      text = text.replace(m[0], " ").replace(/\s+/g, " ").trim();
      break;
    }
  }
  const budgetIncludesFees = budget !== undefined && INCLUDES_FEES.test(text);
  if (budgetIncludesFees) text = text.replace(INCLUDES_FEES, " ");

  let objective: ObjectiveId | undefined;
  let best = -1;
  let bestLength = 0;
  for (const id of OBJECTIVE_IDS) {
    for (const term of OBJECTIVE_TERMS[id].terms) {
      const at = findTerm(text, term);
      // The longest naming wins ("school lunch" over "lunch", "evening snacks" over "snacks").
      if (at >= 0 && normalize(term).length > bestLength) {
        objective = id;
        best = at;
        bestLength = normalize(term).length;
      }
    }
  }
  if (objective) {
    for (const term of [...OBJECTIVE_TERMS[objective].terms].sort((a, b) => b.length - a.length))
      if (findTerm(text, term) >= 0) text = strip(text, term);
  }
  void best;

  const preferences: PreferenceId[] = [];
  for (const id of PREFERENCE_IDS) {
    for (const term of [...PREFERENCE_TERMS[id]].sort((a, b) => b.length - a.length)) {
      if (findTerm(text, term) >= 0) {
        if (!preferences.includes(id)) preferences.push(id);
        text = strip(text, term);
      }
    }
  }
  if (objective === "non-veg" && !preferences.includes("non-vegetarian"))
    preferences.push("non-vegetarian");

  const s = SERVINGS.exec(text);
  const servings = s ? Number(s[1] ?? s[2]) : undefined;
  if (s) text = text.replace(s[0], " ");

  if (!objective && budget === undefined) return null;
  const fillers = new Set(FILLERS.map((w) => normalize(w)));
  const rest = text
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !fillers.has(w) && !/^\d+$/.test(w))
    // Tamil / Malayalam question and time words carry their case endings.
    .filter((w) => ![...fillers].some((f) => isScript(f) && w.startsWith(f)));
  return { objective, preferences, budget, budgetIncludesFees, servings, rest };
}
