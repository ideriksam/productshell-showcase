import type { IntentCategory } from "@/domain/shopping/objectives";
import type { PipelineResult } from "@/services/adapters/intelligence";
import type { AssistantReply } from "@/services/contracts/assistant";

import { analytics, type InputMethod } from "./index";

/** How many things the reply put in front of the shopper. */
export function resultCount(reply: AssistantReply): number {
  switch (reply.kind) {
    case "search":
      return reply.offers.length;
    case "fuzzy":
      return reply.candidates.length;
    case "multi-item":
      return reply.items.length;
    case "discover":
      return reply.choices.length;
    case "recipe":
    case "type-required":
    case "out-of-stock":
      return 1;
    default:
      return 0;
  }
}

const CORRECTIONS = new Set(["remove", "set_quantity", "change_size", "other_one", "reject"]);

/** The request's category, from the engine's reply and (when used) the LLM's action. */
export function intentCategory(result: Pick<PipelineResult, "reply" | "intentAction">) {
  const { reply, intentAction } = result;
  if (intentAction === "not_grocery") return "unsupported" satisfies IntentCategory;
  if (intentAction && CORRECTIONS.has(intentAction)) return "correction" satisfies IntentCategory;
  if (intentAction === "browse") return "category-discovery" satisfies IntentCategory;
  switch (reply.kind) {
    case "discover":
      return reply.category;
    case "multi-item":
      return reply.category ?? "multi-product";
    case "recipe":
      return "recipe-ingredients";
    case "fuzzy":
    case "type-required":
      return "clarification";
    case "message":
      return reply.cartOps.length > 0 || reply.recipeUpdate ? "correction" : "clarification";
    case "search":
      return reply.cartOps.length > 0
        ? "correction"
        : new Set(reply.offers.map((o) => o.productId)).size > 1 && reply.offers.length > 3
          ? "category-discovery"
          : reply.offers.length > 1
            ? "multi-product"
            : "product-search";
    default:
      return "product-search";
  }
}

/**
 * One resolved request → funnel and AI-observability events. Only categories, counts, timings
 * and model facts: the words said or typed are never part of them.
 */
export function trackResolution(
  result: PipelineResult,
  info: { inputMethod: InputMethod; uiLanguage: string; reviewRequired: boolean },
) {
  const { reply } = result;
  const category = intentCategory(result);
  const fallback = result.source === "deterministic" && result.reason !== "disabled";
  const rateLimited = result.reason === "rate-limited";
  const objective =
    reply.kind === "discover" || reply.kind === "multi-item" ? (reply.objective ?? null) : null;
  const trace = analytics.traceId();
  const t = result.timings;

  analytics.capture("shopping_intent_resolved", {
    input_method: info.inputMethod,
    ui_language: info.uiLanguage,
    intent_source: result.source,
    intent_category: category,
    reply_kind: reply.kind,
    objective,
    result_count: resultCount(reply),
    review_required: info.reviewRequired,
    fallback_reason: fallback ? (result.reason ?? null) : null,
    rate_limited: rateLimited,
    intent_latency_ms: t?.intentMs ?? null,
    retrieval_latency_ms: t?.retrievalMs ?? 0,
    total_latency_ms: t?.totalMs ?? 0,
  });
  analytics.capture("intent_type_classified", {
    intent_category: category,
    llm_action: result.intentAction ?? null,
    intent_source: result.source,
  });
  if (fallback && result.reason)
    analytics.capture("deterministic_fallback", {
      fallback_reason: result.reason,
      rate_limited: rateLimited,
    });

  if (result.llm) {
    analytics.captureAiGeneration({
      $ai_trace_id: trace,
      $ai_span_name: "intent",
      $ai_provider: "groq",
      $ai_model: result.llm.model,
      $ai_latency: result.llm.latencyMs / 1000,
      $ai_http_status: result.llm.httpStatus ?? undefined,
      $ai_is_error:
        result.reason !== undefined &&
        result.reason !== "weaker-match" &&
        result.reason !== "no-canonical",
      $ai_error: result.source === "deterministic" && result.reason ? result.reason : undefined,
      $ai_input_tokens: result.llm.inputTokens ?? undefined,
      $ai_output_tokens: result.llm.outputTokens ?? undefined,
      input_method: info.inputMethod,
      selected_language: info.uiLanguage,
    });
  }
  if (t)
    analytics.captureAiSpan({
      $ai_trace_id: trace,
      $ai_span_name: "catalogue_retrieval",
      $ai_latency: t.retrievalMs / 1000,
      $ai_is_error: false,
      intent_category: category,
      result_count: resultCount(reply),
    });

  if (info.reviewRequired) return;
  if (reply.kind === "no-match")
    analytics.capture("catalogue_no_match", {
      input_method: info.inputMethod,
      ui_language: info.uiLanguage,
    });
  else if (
    reply.kind === "discover"
      ? reply.choices.length > 0
      : reply.kind === "multi-item" || reply.kind === "recipe" || reply.kind === "search"
  )
    analytics.capture("recommendation_displayed", {
      intent_category: category,
      objective,
      reply_kind: reply.kind,
      result_count: resultCount(reply),
    });
  if (category === "clarification" || (reply.kind === "discover" && reply.choices.length === 0))
    analytics.capture("clarification_requested", {
      intent_category: category,
      reply_kind: reply.kind,
    });
}
