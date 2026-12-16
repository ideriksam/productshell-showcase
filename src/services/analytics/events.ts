import type { IntentCategory, ObjectiveId } from "@/domain/shopping/objectives";

/**
 * The analytics event catalogue: every event ProductShell may send, with its exact properties.
 * Nothing else can be captured (`capture` only accepts these names and property shapes, and
 * `sanitize` drops any key not listed in ALLOWED_PROPERTIES at runtime too).
 *
 * Never part of any event: audio, transcripts, typed or search text, LLM prompts or completions,
 * feedback answers, addresses, phone numbers, coordinates or locality names, order ids, keys.
 */

export type InputMethod = "voice" | "text" | "suggestion";
export type FeedbackEntry = "header" | "order-success" | "no-match" | "transcript-review";

type Latency = number; // milliseconds, rounded

export type AnalyticsEvents = {
  shopping_interaction_started: { input_method: InputMethod; ui_language: string };
  voice_recording_completed: { recording_duration_ms: Latency; stop_reason: string };
  transcription_succeeded: {
    provider: "groq" | "browser";
    model: string;
    selected_language: string;
    detected_language: string | null;
    recording_duration_ms: Latency | null;
    transcription_latency_ms: Latency;
    review_required: boolean;
  };
  transcription_failed: {
    provider: "groq" | "browser";
    failure_reason: string;
    rate_limited: boolean;
    transcription_latency_ms: Latency | null;
  };
  transcript_review_requested: { review_reason: "low-quality" | "not-grocery" | "unmatched" };
  transcript_corrected: { input_method: InputMethod };
  shopping_intent_resolved: {
    input_method: InputMethod;
    ui_language: string;
    intent_source: "llm" | "deterministic";
    intent_category: IntentCategory;
    reply_kind: string;
    objective: ObjectiveId | null;
    result_count: number;
    review_required: boolean;
    fallback_reason: string | null;
    rate_limited: boolean;
    intent_latency_ms: Latency | null;
    retrieval_latency_ms: Latency;
    total_latency_ms: Latency;
  };
  intent_type_classified: {
    intent_category: IntentCategory;
    llm_action: string | null;
    intent_source: "llm" | "deterministic";
  };
  deterministic_fallback: { fallback_reason: string; rate_limited: boolean };
  recommendation_displayed: {
    intent_category: IntentCategory;
    objective: ObjectiveId | null;
    reply_kind: string;
    result_count: number;
  };
  clarification_requested: { intent_category: IntentCategory; reply_kind: string };
  catalogue_no_match: { input_method: InputMethod; ui_language: string };
  product_selected: { product_id: string; category_id: string; surface: string };
  product_added_to_cart: {
    product_id: string;
    category_id: string;
    variant_id: string;
    quantity: number;
    price_paise: number;
    surface: string;
  };
  checkout_started: { item_count: number; subtotal_paise: number };
  checkout_failed: { failure_reason: string };
  demo_order_completed: { item_count: number; subtotal_paise: number; total_paise: number };
  analytics_consent_changed: { consent: "granted" | "denied" };
  feedback_opened: { entry_point: FeedbackEntry };
  feedback_dismissed: { entry_point: FeedbackEntry; form_loaded: boolean };
  feedback_submitted: { entry_point: FeedbackEntry };
  feedback_load_failed: { entry_point: FeedbackEntry };
  /** An error in our own code, as a stable code: never its message, stack or any data. */
  app_error: { surface: string; error_code: ErrorCode };
};

/** Error categories that may be reported; anything else is "unknown". */
export const ERROR_CODES = [
  "type-error",
  "range-error",
  "syntax-error",
  "reference-error",
  "abort",
  "network",
  "timeout",
  "quota-exceeded",
  "not-allowed",
  "unknown",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** Maps an error to its code from its type alone (Error.name), never from its message. */
export function errorCode(error: unknown): ErrorCode {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  switch (name) {
    case "TypeError":
      return "type-error";
    case "RangeError":
      return "range-error";
    case "SyntaxError":
      return "syntax-error";
    case "ReferenceError":
      return "reference-error";
    case "AbortError":
      return "abort";
    case "NetworkError":
      return "network";
    case "TimeoutError":
      return "timeout";
    case "QuotaExceededError":
      return "quota-exceeded";
    case "NotAllowedError":
      return "not-allowed";
    default:
      return "unknown";
  }
}

/**
 * PostHog's own events that may leave the browser. Others it can generate ($exception, $autocapture,
 * $rageclick, $dead_click, heatmaps, web vitals, surveys) are dropped before sending.
 */
export const SYSTEM_EVENTS = new Set(["$pageview", "$ai_generation", "$ai_span"]);

export type AnalyticsEventName = keyof AnalyticsEvents;

/**
 * PostHog AI observability events (official $ai_* schema), metadata only. $ai_input,
 * $ai_output_choices, $ai_input_state and $ai_output_state are deliberately never sent.
 */
export type AiGeneration = {
  $ai_trace_id: string;
  $ai_span_name: "intent" | "transcription";
  $ai_provider: "groq";
  $ai_model: string;
  /** Seconds (PostHog's unit). */
  $ai_latency: number;
  $ai_http_status?: number | undefined;
  $ai_is_error: boolean;
  /** A failure category ("rate-limited"), never a provider message. */
  $ai_error?: string | undefined;
  /** Only when the provider reported them; never estimated. */
  $ai_input_tokens?: number | undefined;
  $ai_output_tokens?: number | undefined;
  input_method?: InputMethod | undefined;
  selected_language?: string | undefined;
  detected_language?: string | null | undefined;
};

export type AiSpan = {
  $ai_trace_id: string;
  $ai_span_name: "catalogue_retrieval";
  $ai_latency: number;
  $ai_is_error: boolean;
  intent_category: IntentCategory;
  result_count: number;
};

/** Every property name any event may carry (runtime allowlist; PostHog's own $ properties aside). */
export const ALLOWED_PROPERTIES = new Set<string>([
  "input_method",
  "ui_language",
  "recording_duration_ms",
  "stop_reason",
  "provider",
  "model",
  "selected_language",
  "detected_language",
  "transcription_latency_ms",
  "review_required",
  "failure_reason",
  "rate_limited",
  "review_reason",
  "intent_source",
  "intent_category",
  "reply_kind",
  "objective",
  "result_count",
  "fallback_reason",
  "intent_latency_ms",
  "retrieval_latency_ms",
  "total_latency_ms",
  "llm_action",
  "product_id",
  "category_id",
  "variant_id",
  "quantity",
  "price_paise",
  "surface",
  "item_count",
  "subtotal_paise",
  "total_paise",
  "consent",
  "entry_point",
  "form_loaded",
  "error_code",
  "app_version",
  "analytics_env",
  "device_category",
  "$ai_trace_id",
  "$ai_span_name",
  "$ai_provider",
  "$ai_model",
  "$ai_latency",
  "$ai_http_status",
  "$ai_is_error",
  "$ai_error",
  "$ai_input_tokens",
  "$ai_output_tokens",
]);

/** PostHog-added properties that can carry page text or the full URL: removed or trimmed. */
export const STRIPPED_SYSTEM_PROPERTIES = [
  "$el_text",
  "$elements",
  "$elements_chain",
  "$initial_referrer",
  "$initial_referring_domain",
  "$referrer",
  "$referring_domain",
  "$set",
  "$set_once",
];

const SAFE_VALUE = /^[\w .:/@()+-]{0,80}$/u;

/**
 * Keeps only allow-listed properties with short, plain values (ids, enums, numbers, booleans).
 * A string that doesn't look like an id or enum (spaces and words of free text are fine up to a
 * few words, but nothing long, multi-line or with digits that could be a phone number) is dropped.
 */
export function sanitize(properties: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (!ALLOWED_PROPERTIES.has(key)) continue;
    if (value === null || typeof value === "boolean") out[key] = value;
    else if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    else if (typeof value === "string" && SAFE_VALUE.test(value) && !/\d{6,}/.test(value))
      out[key] = value;
  }
  return out;
}

/** "https://host/path?x=y#z" → "https://host/path" (no query or fragment leaves the app). */
export function stripUrl(url: unknown): unknown {
  if (typeof url !== "string") return url;
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return undefined;
  }
}
