# ProductShell

### A new way to shop for groceries.

Speak or type your grocery list, discover ingredients and build your cart through conversation.

ProductShell is a mobile-first Progressive Web App (PWA) that combines natural-language intent interpretation with a deterministic commerce engine.

**Try the live product: [productshell.com](https://productshell.com/)**

> **Curated engineering snapshot.** This repository is a curated slice of the deployed ProductShell application, taken from production commit `175b070` on December 16, 2026. It contains the commerce engine, the AI intent contract and provider adapters, the API guards and quota implementation, the PWA service worker and manifest, the design tokens and selected UI components, with their tests. The complete application, its imagery and its browser tests stay in a private repository. This repository does not run the application. [SNAPSHOT.md](SNAPSHOT.md) lists every included, substituted and excluded file.

[Live product](https://productshell.com/) · [What is here](#what-is-in-this-repository) · [Architecture](#architecture) · [Why a PWA?](#why-a-pwa) · [Validation](#validation) · [Getting started](#getting-started) · [Documentation](#documentation)

**Production catalogue: 361 products · 666 variants · 61 brands · 18 categories · 63 recipes**

Independent, non-commercial product demonstration. Catalogue prices and stock are synthetic; orders, payments and delivery are simulated.

## The problem

Grocery apps work well when you know what to search for. A grocery list, however, can start with a meal, a quantity, a budget or simply what is running out at home. Turning each of those needs into individual searches takes effort.

ProductShell explores a different starting point: tell the application what you need, review the matches and build a basket.

The goal is not to replace established retailers or compete on delivery speed. It is to test whether a more natural interaction can make an existing shopping task easier. Better UX alone does not guarantee adoption: distribution, price, availability, fulfilment and trust still matter.

## What is in this repository

| Area                        | Where                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| AI intent contract          | `src/services/contracts/intent.ts`: the strict JSON schema, Zod validation, 14 actions     |
| Provider adapters           | `src/services/adapters/groq-intent.ts`, `groq-transcribe.ts`, `groq-speech.ts`             |
| System prompt               | `src/services/adapters/groq-intent.ts`, as deployed                                        |
| Original-request fallback   | `src/services/adapters/intelligence.ts`                                                    |
| Deterministic matching      | `src/services/adapters/retrieval.ts`, `assistant-engine.ts`, `shopping-planner.ts`         |
| Quantity, variant and price | `src/domain/`: measures, money, pricing, cart rules, intent parsing                        |
| Cart and confirmation state | `src/features/cart/cart-store.ts`, `src/features/conversation/`                            |
| API routes and guards       | `src/app/api/`, `src/services/server/`: origin, body, atomic quota reservation, breaker    |
| Analytics contract          | `src/services/analytics/`: typed allowlist and payload guards                              |
| PWA                         | `public/sw.js`, `src/app/manifest.ts`, `src/providers/service-worker.tsx`                  |
| Design system               | `src/styles/tokens.css`, `src/components/ui/`, product card, recipe basket, voice composer |
| Tests                       | `tests/unit/`: 18 files, 244 tests (204 run, 40 skipped; see [Validation](#validation))    |

The code is the production implementation. The few showcase substitutions are marked in the files and listed in [SNAPSHOT.md](SNAPSHOT.md):

- Image and animation paths point to one neutral placeholder; the ProductShell app icons are the originals.
- The two supplied catalogue packages are not included. Their redistribution terms are not recorded, so the engine runs on the 45-product seed catalogue. The merge code is included and tested with a synthetic package.
- Quota limits are illustrative round numbers. The reservation, reconciliation and circuit-breaker logic is unchanged.

## Architecture

### AI interprets intent. The application retains authority.

Speech and natural language are probabilistic. Product identity, pricing and cart operations need to be deterministic. ProductShell keeps these responsibilities separate.

```mermaid
flowchart TD
    V[Voice input] --> S[Speech-to-text]
    T[Text input] --> I[Shopper request]
    S --> I
    I --> L[LLM intent interpretation]
    L --> J[Validate structured response]
    J --> M[Deterministic catalogue matching]
    I -->|AI off, failed or matched worse| M
    M --> R[Product, variant and price resolution]
    R --> U[Shopper review and confirmation]
    U --> C[Cart and simulated checkout]
```

| Layer       | Responsibility                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------- |
| Input       | Voice capture, text entry and language selection                                               |
| Speech      | Whisper Large V3 through Groq; the browser's own speech recognition when Groq is not available |
| Intent      | GPT-OSS 20B through Groq by default; strict JSON-schema response supporting 14 actions         |
| Commerce    | Catalogue matching, product identifiers, variants, quantities and pricing, in the browser      |
| Interaction | Clarification, recommendations, user confirmation and cart edits                               |
| Operations  | Request validation, quotas, provider failure handling and observability                        |

The model does not select catalogue products or set prices. It returns a structured intent that the server validates, which is rewritten into a plain request for the catalogue engine. When AI is disabled, fails or produces a worse catalogue match than the shopper's own words, the application uses the original request instead.

New products require explicit selection before entering the cart. Supported spoken edits to existing items can change quantities, sizes or remove items through application logic. Voice cannot clear the entire cart.

Catalogue retrieval uses deterministic matching, not embeddings or vector search. ProductShell integrates hosted models; it does not train a model or implement RAG. Models are configurable within the Groq integration, not interchangeable across providers without engineering work.

Details: [docs/architecture.md](docs/architecture.md).

## The experience

Try: **“Two packets of curd and one kilo of rice.”**

| Express                 | Resolve                       | Review                                  | Complete                                |
| ----------------------- | ----------------------------- | --------------------------------------- | --------------------------------------- |
| Speak or type a request | Interpret the shopping intent | Compare products and confirm selections | Manage the basket and simulate checkout |

The application supports product and brand matching, variant selection, clarification, alternative suggestions, recipe baskets and conversational cart edits. Text remains available when speaking is inconvenient or voice is unavailable.

English and Tamil have been exercised with live AI integration. Malayalam is implemented as a language option; its voice path still needs manual validation.

## Why a PWA?

Grocery shopping is a mobile-first use case. A native app is a familiar format for repeat shopping, but requiring a download before someone can try a new interaction model adds friction.

ProductShell takes a web-first approach to distribution and an app-like approach to the experience. A shopper can open a shared URL, try the product without mandatory installation, and optionally add it to their home screen on a supported device.

| Decision                 | Rationale                                                               | Trade-off                                              |
| ------------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------ |
| Link-first distribution  | Easier first access through channels such as messaging and QR codes     | No built-in app-store discovery                        |
| One responsive codebase  | Support mobile and desktop without separate native implementations      | Less access to platform-specific capabilities          |
| Web deployment           | Iterate on interaction and AI behaviour without separate store releases | Browser differences require testing                    |
| Server-side AI           | Keep provider credentials and usage controls off the client             | Network and service availability matter                |
| Free-tier infrastructure | Keep the cost of a long-lived demonstration bounded                     | Provider quotas and platform limits constrain capacity |

This is a design choice for an early product exploration, not a claim that PWAs outperform native apps. Native clients could be considered if repeated usage or platform-specific requirements justify them. Native apps can also use secure server-side APIs; security is a property of the architecture, not of the PWA format itself.

The PWA includes a manifest and service worker, both in this repository. API, checkout and development routes are never served from the service-worker cache. Offline, the cached home shell opens and typed requests still match against the bundled catalogue; checkout and AI need a connection. Installability and microphone behaviour depend on browser and platform support; physical-device testing remains open. Offline voice inference is not claimed.

## Engineering decisions

| Decision                  | Implementation                                                         |
| ------------------------- | ---------------------------------------------------------------------- |
| Deterministic commerce    | Catalogue and application logic own product matching and pricing       |
| Structured AI integration | Validate intent responses and retain the original-request fallback     |
| Mobile-first UI           | Responsive components, typed contracts and reusable interaction states |
| User control              | Explicit new-product confirmation and predictable cart operations      |
| Cost containment          | Atomic quota reservations, rate limits and bounded provider requests   |
| Deployment isolation      | Production and preview AI gates with an emergency kill switch          |

The interface is built with Next.js App Router, React, TypeScript and Tailwind CSS, with Zustand for client state, TanStack Query (React Query) for server requests and Zod for typed contracts. Reusable components and typed application contracts support the shopping flow, including loading, error, clarification and empty states.

### API reliability and security

- Provider credentials stay on the server.
- Requests are checked for origin, method, body shape and size. Audio requests have format and duration checks.
- Upstash Redis coordinates atomic quota reservations and usage reconciliation.
- Provider timeouts, circuit-breaker behaviour and fail-closed quota enforcement bound failure modes.
- Production AI stays off until a Vercel Firewall rate-limit rule is in place; an AI kill switch turns every provider call off.
- Preview deployments restrict AI access. Security headers and restricted CI permissions provide further safeguards.

Details: [docs/deployment.md](docs/deployment.md).

### Deployment

The live demonstration runs on Vercel, with serverless functions in Mumbai (`bom1`), Upstash Redis and Cloudflare DNS. GitHub Actions supports continuous integration. The custom domain uses HTTPS.

Services are configured within free-tier limits; the domain is purchased separately. This keeps recurring service costs low without relying on expiring promotional cloud credits. It does not guarantee zero cost or unlimited capacity at scale.

## Privacy and observability

Microphone processing requires consent. AI requests may send audio, entered or transcribed text and relevant cart context to Groq. Personal information voluntarily included in a request is not automatically redacted. Simulated checkout details stay in the browser.

PostHog runs in cookieless mode with event allowlisting and an in-app opt-out control, without session replay or person profiles. The allowlist includes 26 events (23 application events and three system events); one defined application event is not emitted. AI latency and token measurements are instrumented, but aggregate results have not been extracted and dashboard ingestion has not been independently confirmed.

Cookieless measurement is not equivalent to anonymity or a guarantee of legal compliance. Tally provides a feedback channel.

Details: [docs/posthog-analytics.md](docs/posthog-analytics.md) and [docs/voice.md](docs/voice.md#privacy).

## Validation

### In this repository

| Check                    | Result                                                   |
| ------------------------ | -------------------------------------------------------- |
| Type check, lint, format | Clean                                                    |
| Unit tests               | 204 passed · 40 skipped · 0 failed (18 files)            |
| Network and credentials  | None needed; suite verified with outbound network denied |

The 40 skipped tests assert products and taxonomy entries that exist only in the withheld catalogue packages. They are reported as skipped, not passed, and all of them pass when the production catalogue is present. One passing test checks that image paths are local; here it runs against the placeholder and says nothing about the original imagery. Details: [docs/testing.md](docs/testing.md).

### Production application

These results were recorded in the private repository and cannot be reproduced from this snapshot. Application validation reported on December 15, 2026, against the deployed commit:

| Check                                |                   Result | Scope                                                            |
| ------------------------------------ | -----------------------: | ---------------------------------------------------------------- |
| Unit tests                           |                  482/482 | AI provider mocked                                               |
| Browser regression tests             |                  567/567 | Chromium, local production build, AI disabled                    |
| Production smoke checks              | 16 passed / 1 not tested | Analytics dashboard ingestion not tested                         |
| Responsive audit                     |        9 viewport widths | Home, results and checkout, 320–1920 px, no horizontal overflow  |
| Catalogue matching — expansion suite |                  358/363 | Deterministic matching (re-run December 16, 2026)                |
| Catalogue matching — regional suite  |                  121/138 | Deterministic, multilingual phrasing; 8 multi-turn cases not run |

A release audit reported no detected secrets in the scanned Git history and no known dependency vulnerabilities at the time of checking. These are point-in-time results.

### Lighthouse

| Metric                   | Mobile | Desktop |
| ------------------------ | -----: | ------: |
| Performance              |     89 |      90 |
| Accessibility            |    100 |     100 |
| Best Practices           |     96 |      96 |
| SEO                      |    100 |     100 |
| First Contentful Paint   |  0.9 s |   0.2 s |
| Largest Contentful Paint |  1.2 s |   0.6 s |
| Total Blocking Time      | 430 ms |  250 ms |
| Cumulative Layout Shift  |      0 |   0.002 |
| Speed Index              |  2.8 s |   1.2 s |

Google PageSpeed Insights, Lighthouse 13.8.0, December 15, 2026. Mobile emulated Moto G Power on Slow 4G. Lab measurements, not real-user Core Web Vitals or proof of full accessibility compliance.

Application regression and deterministic catalogue tests are not AI model evaluations. A dedicated model evaluation has not yet been performed. See [docs/testing.md](docs/testing.md).

## Technology

| Responsibility  | Implementation                                                                    |
| --------------- | --------------------------------------------------------------------------------- |
| Application     | Next.js App Router, React, TypeScript, Tailwind CSS, Zustand, TanStack Query, Zod |
| AI              | Groq, Whisper Large V3, GPT-OSS 20B                                               |
| Infrastructure  | Vercel, Upstash Redis, Cloudflare DNS                                             |
| Measurement     | PostHog, Tally                                                                    |
| Testing and CI  | Vitest, Testing Library, Playwright, GitHub Actions                               |
| Security checks | Dependency audit in CI, Gitleaks during release audits, Vercel Firewall           |
| Design          | Figma                                                                             |

## Getting started

This repository runs the engine and its tests, not the application. To use ProductShell, open [productshell.com](https://productshell.com/).

Requirements: Node.js 22 or later and pnpm. The pnpm version is pinned in `package.json` (`packageManager`); `corepack enable` selects it.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm verify
```

No environment file, provider key or network service is needed. The Groq adapters are exercised with a stubbed `fetch`, quotas use the in-memory store, and analytics transport is stubbed.

| Command                                              | What it runs                                  |
| ---------------------------------------------------- | --------------------------------------------- |
| `pnpm typecheck` / `pnpm lint` / `pnpm format:check` | Static checks                                 |
| `pnpm test`                                          | Unit and component tests (Vitest, jsdom)      |
| `pnpm verify`                                        | Type check, lint, format check and unit tests |

## What remains open

The next question is whether the experience delivers enough value for people to choose it repeatedly. A comparative usability study could measure time to build the same basket, corrections, task completion and voluntary repeat usage. A dedicated AI evaluation could measure transcription, intent and task-level accuracy by language, along with latency and cost per successful request.

ProductShell does not implement real inventory, payment, delivery or order fulfilment. It has no validated commercial traction. Malayalam voice testing, physical-device and non-Chromium testing, screen-reader testing, AI model evaluation and analytics dashboard verification remain open.

## Documentation

- [Architecture](docs/architecture.md) — module boundaries, AI contracts, catalogue matching, fallback, PWA and data handling
- [Deployment](docs/deployment.md) — environment, API protection, quotas and deployment gates
- [Testing](docs/testing.md) — test layers, reproducibility and what is not covered
- [Design](docs/design.md) — Figma-to-product mapping and design decisions
- [Voice](docs/voice.md) — voice implementation and configuration
- [Catalogue](docs/catalog-expansion.md) — catalogue sources, import gates and matching acceptance
- [Analytics](docs/posthog-analytics.md) — event measurement and privacy configuration
- [Snapshot manifest](SNAPSHOT.md) — what is included, substituted and excluded, and why
- [Security reporting](SECURITY.md) — reporting instructions
- [Credits](CREDITS.md) — third-party libraries, services and asset disclosures
- [Copyright](COPYRIGHT.md) — rights reserved; no licence granted

## About

Designed and engineered by Derik Sam as an independent product exploration, from interaction design to deployed software.

The idea is simple: make technology fit how people express a need, without taking control away from them.

## Project Disclaimer & Intellectual Property

ProductShell is an independent, non-commercial portfolio project developed to demonstrate
product design, conversational commerce, AI integration and software engineering.

- Product imagery includes AI-generated representative packaging and illustrations.
- Brand names and trademarks are used solely for product identification and demonstration
  purposes.
- ProductShell is not affiliated with, endorsed by, sponsored by or partnered with any depicted
  brand.
- All product prices, shopping experiences, orders, payments and delivery operations are
  simulated.
- No products are sold, no payments are collected and no revenue is generated through the
  application.
- Third-party trademarks, brand identities and packaging artwork remain the property of their
  respective rights holders.
- No ownership of or permission to redistribute third-party brand artwork is claimed.
- Original ProductShell source code and design materials remain All Rights Reserved, subject to
  applicable third-party rights and licences.

No open-source licence has been granted. This snapshot contains no product imagery, illustrations, animations or fonts; see [CREDITS.md](CREDITS.md) for third-party libraries and asset sources, and [COPYRIGHT.md](COPYRIGHT.md).
