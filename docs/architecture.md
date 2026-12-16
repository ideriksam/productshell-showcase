# Architecture

ProductShell is one Next.js application. The shopping logic runs in the browser; two server
routes wrap the hosted AI providers. This document describes the module boundaries, the AI
contracts, how requests are matched against the catalogue, and what happens when AI is not used.

> **In this snapshot.** This document describes the deployed application. The modules it names
> are included unless a note says otherwise; [SNAPSHOT.md](../SNAPSHOT.md) lists every included,
> substituted and excluded file.

## Where code runs

```mermaid
flowchart LR
    subgraph Browser
        UI[Composer and conversation UI]
        P[Intelligence pipeline]
        E[Deterministic catalogue engine]
        CS[Cart store]
        CO[Simulated checkout adapter]
        SW[Service worker]
    end
    subgraph Server["Vercel functions"]
        AI["POST /api/intent"]
        TR["POST /api/transcribe"]
        G[API guard]
    end
    subgraph Providers["External services"]
        GQ[Groq]
        RD[Upstash Redis]
    end
    UI --> P
    P --> AI
    UI --> TR
    AI --> G
    TR --> G
    G --> RD
    G --> GQ
    P --> E
    E --> UI
    UI --> CS
    CS --> CO
    SW -.->|Caches the app shell| UI
```

| Folder                    | Responsibility                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| `src/app/`                | Routes, metadata, the web app manifest and the two API route handlers                                  |
| `src/domain/`             | Pure logic with no I/O: utterance parsing, intents, measures, money, pricing, cart rules               |
| `src/services/contracts/` | Zod schemas shared by client and server: intent, transcription, assistant replies, catalogue, checkout |
| `src/services/adapters/`  | Catalogue sources, the assistant engine, retrieval, the intelligence pipeline, speech and Groq clients |
| `src/services/server/`    | Server-only guards: origin checks, quotas, the quota store and audio duration checks                   |
| `src/services/analytics/` | The PostHog wrapper and the typed event allowlist                                                      |
| `src/features/`           | UI by feature: startup, home, voice, conversation, catalog, recipe basket, cart, checkout, feedback    |
| `src/components/`         | Shared UI primitives                                                                                   |
| `src/styles/`             | Design tokens and global CSS                                                                           |
| `public/sw.js`            | Service worker                                                                                         |

In this snapshot, `src/app/` holds only `manifest.ts` and the two API route handlers;
`src/features/` holds the stores, the submit hook, the recipe-basket kit logic and the UI
reference components; `src/components/` holds only the `ui/` primitives they use. Pages, layouts
and the remaining feature UI stay in the private repository.

The Groq adapters import `server-only`, so a client bundle that reaches them fails to build. The
API key is read only on the server.

## Request flow

```mermaid
sequenceDiagram
    participant S as Shopper
    participant B as Browser
    participant R as /api/intent
    participant G as Groq
    S->>B: Types or speaks a request
    B->>R: Text, cart item names, previous reply kind
    R->>R: Origin, size, schema and quota checks
    R->>G: Strict JSON-schema request
    G-->>R: Structured intent
    R->>R: Validate with Zod
    R-->>B: Intent and canonical request, or a fallback reason
    B->>B: Match the canonical request and, if it differs, the original words
    B-->>S: The better grounded reply, for review
    S->>B: Confirms a product, size and quantity
```

Voice adds one step in front: the recording is sent once to `/api/transcribe`, and the transcript
enters the same flow. See [voice.md](voice.md).

## AI contracts

### Intent request (`POST /api/intent`)

Defined by `intentRequestSchema` in `src/services/contracts/intent.ts`. The schema is strict:
unknown keys are rejected.

| Field                   | Constraint                                    |
| ----------------------- | --------------------------------------------- |
| `text`                  | 1–500 characters                              |
| `context.cart`          | Up to 50 cart item names, 120 characters each |
| `context.lastReplyKind` | One of the assistant's reply kinds, or `null` |

The body is read with a hard cap of 32 KB, whatever `Content-Length` claims.

### Provider call

`src/services/adapters/groq-intent.ts` calls Groq's OpenAI-compatible chat completions endpoint:

- model `GROQ_MODEL`, default `openai/gpt-oss-20b`
- `response_format: json_schema` with `strict: true`
- `temperature: 0`, `reasoning_effort: "low"`, `max_completion_tokens: 600`
- one attempt, aborted after 4 seconds

The system prompt limits the model to understanding the request. It must not invent products,
brands, prices, stock or SKU ids.

### Intent response

The model's JSON is parsed and validated again with `llmIntentSchema` before anything uses it.

| Field                                   | Meaning                                                                                                                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `action`                                | One of 14 actions: `add`, `recipe`, `remove`, `set_quantity`, `change_size`, `other_one`, `reject`, `affirm`, `deny`, `clear_cart`, `browse`, `discover`, `not_grocery`, `unclear` |
| `items[]`                               | Up to 12 items: generic English `name`, `count`, `amount`, `unit` (kg, g, l, ml)                                                                                                   |
| `dish`, `servings`                      | For recipes                                                                                                                                                                        |
| `quantity`, `target`                    | For follow-ups such as "make it three" or "remove that"                                                                                                                            |
| `objective`, `preferences`              | A shopping goal and stated preferences, each from a fixed list                                                                                                                     |
| `budget_rupees`, `budget_includes_fees` | A stated spending limit                                                                                                                                                            |

The route answers either `{ ok: true, intent, canonical, model, meta }` or
`{ ok: false, reason }`. `meta` carries the model, latency, HTTP status and token counts; it never
carries the prompt or the completion. `canonical` is the intent rewritten as a plain English
request ("2 curd, 1kg rice") that the deterministic engine understands
(`toCanonicalUtterance`).

### Transcription (`POST /api/transcribe`)

A multipart form with the recording and `language` (`en`, `ta`, `ml` or `auto`). The server checks
the container bytes (WebM, Ogg, MP4, WAV, MP3), size (1 KB to 4 MB) and duration (at most 32
seconds) before calling Groq Whisper (`GROQ_STT_MODEL`, default `whisper-large-v3`). The answer is
the text plus Whisper's quality signals, which decide whether the transcript is held for review.
`GET /api/transcribe` reports whether transcription is available. Details: [voice.md](voice.md).

## Deterministic catalogue matching

The catalogue is bundled with the app and validated by the catalogue Zod schema, including
cross-reference checks, before use.

| Source                      | Records | Notes                                              |
| --------------------------- | ------: | -------------------------------------------------- |
| Seed catalogue              |      45 | Reproduces the Figma frames                        |
| Expansion package           |     264 | Duplicates of seed products are merged             |
| Regional fresh-food package |      81 | Meat, fish and regional produce                    |
| **Runtime catalogue**       | **361** | 666 variants, 61 brands, 18 categories, 63 recipes |

The seed is `src/services/adapters/seed-catalog.ts`. In this snapshot the two packages are not
distributed and their importer outputs are in the production `rejected` state, so the engine runs
on the seed alone: 45 products, 72 variants, 9 categories and 2 recipes. See
[catalog-expansion.md](catalog-expansion.md).

Retrieval (`src/services/adapters/retrieval.ts`) indexes each product as a set of concept keys
built from its name, brand, aliases, family and attributes. A request is reduced to units the same
way, including regional words ("dosa maavu", "vanjaram"). Units that match no key exactly can
match by spelling (similarity of at least 0.8, words of four letters or more). Scores are
IDF-weighted coverage of the request, so rare, specific words decide over common ones. Only
product ids that exist in the catalogue can be returned.

The assistant engine (`src/services/adapters/assistant-engine.ts`) then resolves families,
types, sizes, quantities, stock and substitutions:

- A size or type that was not resolved is asked about, never guessed.
- An ambiguous phrase ("mutton", "ponni") offers a choice.
- Out-of-stock products offer substitutes from the same family.
- Recipes become a kit of ingredients that the shopper reviews as a checklist.

There are no embeddings, vector search or retrieval-augmented generation. Matching is lexical and
rule-based, which keeps results explainable, testable offline and independent of AI
availability. Catalogue sources and import rules: [catalog-expansion.md](catalog-expansion.md).

## Original-request fallback

`src/services/adapters/intelligence.ts` decides which reading of a request is used. The
deterministic engine receives the shopper's own words when:

| Reason                                                       | Cause                                                   |
| ------------------------------------------------------------ | ------------------------------------------------------- |
| `disabled`, `missing-key`                                    | LLM intent is turned off or not configured              |
| `bad-request`                                                | The request failed validation                           |
| `timeout`, `rate-limited`, `upstream-error`, `network-error` | The provider or network failed (server 4 s, client 5 s) |
| `invalid-output`                                             | The model returned JSON that fails the schema           |
| `no-canonical`                                               | The model found nothing to act on                       |
| `weaker-match`                                               | The LLM reading resolved worse against the catalogue    |

For `weaker-match`, both readings go through the engine. A reply grounded in catalogue products
ranks above a generic message, which ranks above no match. On equal rank, a rewrite that loses
products the original matched is dropped. The fallback reason is recorded in analytics as
`deterministic_fallback`.

## Cart and checkout rules

- **Additions are proposals.** A reply offers products; the cart changes only when the shopper
  confirms a product, type and size.
- **Edits to existing lines** ("make it three", a different size, "remove the milk") are applied
  as cart operations that reference lines already in the cart and are re-validated against the
  catalogue.
- **"Clear cart" is never applied from a request.** The shopper is pointed to the cart's own
  button.
- **Simulated checkout** (`src/services/adapters/mock-checkout.ts`) runs in the browser. It
  re-prices every line from the catalogue, compares rather than trusts the client's total, checks
  quantities against stock and order limits, and is idempotent by request id, so a double click places one order. No payment is
  taken and nothing is sent to a server.

## PWA

| Part          | Implementation                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------- |
| Manifest      | `src/app/manifest.ts`: standalone display, scope `/`, 192 px, 512 px and maskable icons           |
| Registration  | `src/providers/service-worker.tsx`: production builds only, never in the end-to-end test build    |
| Cache naming  | `productshell-<build id>`; a new deployment installs a new worker that deletes the previous cache |
| Navigations   | Network first; offline falls back to the cached page, then to the home shell                      |
| Static assets | `/_next/static` is content-hashed and served cache first                                          |
| Images        | Product and brand imagery: stale-while-revalidate                                                 |
| Never cached  | Non-GET requests, cross-origin requests, `/api/*`, every `/checkout` route and `/dev/*`           |

Pages hold no user data: the cart is in local storage and the conversation is in memory. Offline,
the home shell opens and typed requests are matched against the bundled catalogue. Checkout,
AI understanding and Groq transcription need a connection; an offline `/checkout` shows the
browser's own error page.

## Data handling

- **Cart:** local storage (`productshell.cart.v2`), product ids, variants and quantities only.
- **Delivery area:** the locality name, never coordinates. Pinned coordinates are named from a
  bundled gazetteer on the device; no geocoding service is called.
- **Checkout details:** held in memory for the session and never sent to a server.
- **AI requests:** the text, cart item names and the previous reply kind go to Groq; recordings go
  to Groq for transcription. Nothing is redacted, so personal information a shopper chooses to
  say or type reaches the provider. ProductShell does not log or store requests, transcripts or
  recordings.
- **Analytics:** see [posthog-analytics.md](posthog-analytics.md).

## Known limitations

- The catalogue, prices, stock, delivery areas and slots are synthetic. Checkout is simulated.
- Speech quality depends on the microphone, noise and the provider. Tamil is less reliable than
  English; Malayalam voice has not been validated.
- Groq free-tier limits are low. Under load the AI routes refuse requests and the app falls back
  to the deterministic engine.
- Per-instance concurrency caps are not shared across serverless instances. Request and usage
  quotas are shared through Upstash.
- No AI model evaluation has been performed. See [testing.md](testing.md).
