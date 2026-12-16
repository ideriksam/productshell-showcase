# ProductShell analytics (PostHog, free plan)

> **In this snapshot.** The analytics wrapper, the typed event allowlist and its payload guards
> (`src/services/analytics/`) are included; the tests stub `fetch`, so nothing is sent. The owner's
> project setup steps and dashboard recipes are omitted. No project token is included.

Status: **live in production** in `cookieless` mode (deployment `a975d4e`). This page describes
what the code does; whether consent-free measurement is acceptable for a given audience is a
decision for the site owner (see "Privacy limitations"), not something this document settles.

## 1. Deployment modes and gating

Nothing is sent, and `posthog-js` is not even downloaded, unless **all** of these hold:

1. `NEXT_PUBLIC_POSTHOG_ENABLED=true`, a project token and an `https://` ingestion host. Anything
   missing or malformed turns analytics off.
2. The browser is not automated (`navigator.webdriver`) and it is not a unit test. Playwright and
   Vitest therefore never send events.
3. The visitor's choice allows it, according to `NEXT_PUBLIC_ANALYTICS_MODE`:

| Mode                      | When events are sent                                                    | Use for                                                         |
| ------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| `opt-in` (default)        | Only after the visitor switches analytics **on** under Voice & privacy  | Audiences where prior consent is required, or when in doubt     |
| `cookieless`              | From the first visit, **unless** the visitor has switched analytics off | Only where the owner has decided consent-free measurement is OK |
| anything else, or missing | Treated as `opt-in` (fails closed)                                      | —                                                               |

The visitor's choice is stored as `productshell.analytics-consent.v1` (`granted` or `denied`). It
is a preference, not an identifier, and it is the only thing analytics stores on the device.

## 2. What the SDK is allowed to do

SDK settings (`src/services/analytics/index.ts`), identical in both modes:

| Setting                                                  | Value            | Effect                                                                                     |
| -------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------ |
| `cookieless_mode`                                        | `always`         | No cookies. PostHog counts visitors with a daily-rotating hash computed on its servers     |
| `persistence`                                            | `memory`         | Nothing in cookies, local or session storage; the anonymous ID lives for the page only     |
| `person_profiles`                                        | `never`          | No person profiles; `identify()` is never called                                           |
| `advanced_disable_flags`                                 | `true`           | No feature-flag request (see section 5)                                                    |
| `autocapture`, `capture_heatmaps`, `capture_dead_clicks` | `false`          | No click, text, heatmap or dead-click capture                                              |
| `disable_session_recording`, `disable_surveys`           | `true`           | No session replay and no surveys                                                           |
| `capture_exceptions`                                     | `false`          | No automatic error capture: messages and stacks can contain what the visitor typed or said |
| `disable_external_dependency_loading`                    | `true`           | Bundled SDK only: no toolbar, recorder or site-app scripts are loaded                      |
| `capture_pageview`                                       | `history_change` | One `$pageview` per route, URLs reduced to origin and path                                 |
| `capture_pageleave`                                      | `false`          | No page-leave events                                                                       |
| `mask_all_text`, `mask_all_element_attributes`           | on               | Element text and attributes are masked                                                     |

The PostHog **project** must also have cookieless tracking enabled in its settings for the
server-side hash to work.

### Opt-out enforcement

PostHog's own `opt_out_capturing` has no effect in cookieless mode, so the app enforces the
visitor's choice itself, twice:

1. `send()` drops every app event unless `analyticsAllowed()` is true.
2. `before_send` returns `null` for **every** event, PostHog's own `$pageview` included, once the
   visitor has switched analytics off.

Switching off takes effect immediately, with no reload, and is remembered on later visits. In
`cookieless` mode, switching it back on sends `analytics_consent_changed`.

### Payload guards

- **Allowlist.** Every custom property is checked against `src/services/analytics/events.ts`.
  String values must be short and id- or enum-like, with no long digit runs.
- **System events.** Of PostHog's own events only `$pageview`, `$ai_generation` and `$ai_span`
  may leave. `$exception`, `$autocapture`, `$rageclick`, `$dead_click`, heatmaps, web vitals and
  surveys are dropped.
- **`before_send`** removes referrers, `$elements`, `$elements_chain`, `$el_text` and `$set`, and
  any `$exception*` property. It strips query strings and fragments from every URL property.

**Never sent:**

- audio, transcripts, typed or search text, LLM prompts or completions (`$ai_input` and
  `$ai_output_choices` are never set)
- feedback answers, names, phone numbers, addresses, localities, coordinates, order IDs, keys
- error messages or stacks

### Privacy limitations

- **Not anonymous to PostHog.** Requests reach PostHog's servers with the visitor's IP address
  and user agent, which PostHog uses to compute the daily hash. Turn on **Discard client IP data**
  in the project so it is not stored.
- **Cookieless is not a consent exemption.** Not storing anything on the device is not, by
  itself, a legal basis for measurement in every jurisdiction (for example under the EU ePrivacy
  Directive and GDPR, or India's DPDP Act). Choosing `cookieless` for a deployment is an owner or
  legal decision; `opt-in` is the conservative default.
- **Counts are approximate.** The hash changes daily and one visitor on two devices or networks
  counts twice; there are no returning-user or cross-day retention numbers.
- **Blocked browsers send nothing.** Tracker blockers and privacy browsers (Brave Shields, Firefox
  strict mode, ad blockers) may block PostHog. The app does not try to bypass them, so the numbers
  undercount.
- **No reset.** There is no stored anonymous ID, so switching analytics off has nothing to reset.
- **US region.** Events go to the ingestion host configured (`us.i.posthog.com` in production).

## 3. Event dictionary

Common properties on every event (registered once):

- `analytics_env`
- `app_version`
- `device_category`: `mobile`, `tablet` or `desktop`

### Shopping and voice

| Event                          | Fires when (authoritative transition)                      | Properties                                                                                                                                                                                                                          |
| ------------------------------ | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shopping_interaction_started` | First request sent on this page load (once)                | `input_method`, `ui_language`                                                                                                                                                                                                       |
| `voice_recording_completed`    | Recorder stopped with audio (not on cancel)                | `recording_duration_ms`, `stop_reason`                                                                                                                                                                                              |
| `transcription_succeeded`      | `/api/transcribe` returned text                            | `provider`, `model`, `selected_language`, `detected_language`, `recording_duration_ms`, `transcription_latency_ms`, `review_required`                                                                                               |
| `transcription_failed`         | Transcribe returned a failure, or the upload failed        | `provider`, `failure_reason`, `rate_limited`, `transcription_latency_ms`                                                                                                                                                            |
| `transcript_review_requested`  | A voice transcript was held in the composer for review     | `review_reason`: `low-quality`, `not-grocery` or `unmatched`                                                                                                                                                                        |
| `transcript_corrected`         | A held transcript was edited and then sent                 | `input_method`                                                                                                                                                                                                                      |
| `shopping_intent_resolved`     | A request was answered (voice, text or suggestion)         | `input_method`, `ui_language`, `intent_source`, `intent_category`, `reply_kind`, `objective`, `result_count`, `review_required`, `fallback_reason`, `rate_limited`, `intent_latency_ms`, `retrieval_latency_ms`, `total_latency_ms` |
| `intent_type_classified`       | Same moment                                                | `intent_category`, `llm_action`, `intent_source`                                                                                                                                                                                    |
| `deterministic_fallback`       | The LLM was configured but not used                        | `fallback_reason`, `rate_limited`                                                                                                                                                                                                   |
| `recommendation_displayed`     | Products, a recipe, a list or discovery choices were shown | `intent_category`, `objective`, `reply_kind`, `result_count`                                                                                                                                                                        |
| `clarification_requested`      | The reply asks the shopper to choose or clarify            | `intent_category`, `reply_kind`                                                                                                                                                                                                     |
| `catalogue_no_match`           | The catalogue had nothing for a clear grocery request      | `input_method`, `ui_language`                                                                                                                                                                                                       |

### Cart, checkout and analytics

| Event                       | Fires when (authoritative transition)               | Properties                                                                      |
| --------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| `product_selected`          | A product was chosen in a confirmation list         | `product_id`, `category_id`, `surface`                                          |
| `product_added_to_cart`     | The cart store accepted a line                      | `product_id`, `category_id`, `variant_id`, `quantity`, `price_paise`, `surface` |
| `checkout_started`          | The delivery step opened with items (once per cart) | `item_count`, `subtotal_paise`                                                  |
| `checkout_failed`           | Order placement was rejected                        | `failure_reason` (error code only)                                              |
| `demo_order_completed`      | The mock order was confirmed (once per request ID)  | `item_count`, `subtotal_paise`, `total_paise`                                   |
| `analytics_consent_changed` | The visitor switched analytics on                   | `consent`                                                                       |
| `app_error`                 | Defined for our own errors; not called anywhere yet | `surface`, `error_code` (error type only)                                       |

### Feedback

| Event                  | Fires when (authoritative transition)                                                          | Properties                   |
| ---------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------- |
| `feedback_opened`      | The feedback sheet opened                                                                      | `entry_point`                |
| `feedback_dismissed`   | The sheet closed **without** a confirmed submission                                            | `entry_point`, `form_loaded` |
| `feedback_submitted`   | Tally posted `Tally.FormSubmitted` from `https://tally.so`, from our iframe, for form `demo01` | `entry_point`                |
| `feedback_load_failed` | The form did not report `Tally.FormLoaded` within 12 s                                         | `entry_point`                |

### AI observability (official `$ai_*` schema, metadata only)

| Event                                                                  | Properties                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `$ai_generation` (`$ai_span_name` = `intent`, GPT-OSS 20B via Groq)    | `$ai_trace_id`, `$ai_provider`, `$ai_model`, `$ai_latency` (seconds), `$ai_http_status`, `$ai_is_error`, `$ai_error` (category only), `$ai_input_tokens` and `$ai_output_tokens` **only when Groq reported them**, `input_method`, `selected_language` |
| `$ai_generation` (`$ai_span_name` = `transcription`, Whisper Large V3) | `$ai_trace_id`, `$ai_provider`, `$ai_model`, `$ai_latency`, `$ai_http_status`, `$ai_is_error`, `selected_language`, `detected_language`. Groq's transcription API reports no token counts, so none are sent.                                           |
| `$ai_span` (`catalogue_retrieval`)                                     | `$ai_trace_id`, `$ai_latency`, `$ai_is_error`, `intent_category`, `result_count`                                                                                                                                                                       |
| `$exception`                                                           | **Never sent.** Exception autocapture is off and `before_send` drops the event.                                                                                                                                                                        |

### Value sets

- **`intent_category`:**
  - product-search, multi-product, category-discovery
  - meal-planning, recipe-ingredients, occasion, preference, budget, household-essentials
  - correction, comparison, clarification, unsupported
- **`objective`:**
  - breakfast, lunch, school-lunch, dinner, snacks-time
  - guests, weekly-vegetables, monthly-groceries, cleaning, non-veg, quick-meal, fish-fry
- **`fallback_reason`:**
  - `disabled`, `missing-key`, `bad-request`, `timeout`, `rate-limited`
  - `upstream-error`, `network-error`, `invalid-output`, `no-canonical`, `weaker-match`

**API success is not semantic accuracy.** `$ai_is_error=false` only means Groq answered with a
valid structure. Whether the answer was _right_ is measured separately:

- `catalogue_no_match`, `clarification_requested` and `transcript_review_requested` rates
- `transcript_corrected` rate
- conversion to `product_added_to_cart`
- feedback item 3 ("Did voice input understand you correctly?"), which lives in Tally, not
  PostHog

## 4. Feature flags

Feature flags are **disabled** (`advanced_disable_flags: true`): the SDK never requests them,
because that request would carry the landing URL with its query string, which `before_send`
cannot clean. `analytics.featureFlag(name, fallback)` therefore always returns the fallback. No
feature depends on a flag.

## 5. Session replay

Session replay stays **disabled** in code and in the project. Before anyone enables it:

- Verify masking of every text input and the composer.
- Check the checkout address and phone fields.
- Check the embedded Tally iframe.
- Review the network-payload capture settings.
