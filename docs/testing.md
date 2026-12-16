# Testing

ProductShell's tests check that the application behaves correctly. They are not an evaluation of
the AI models: the unit tests mock Groq, and the browser tests run with AI disabled. A dedicated
model evaluation (transcription, intent and task accuracy by language, latency and cost) has not
been performed.

This page separates two things: what the curated suite in this repository runs, and the results
recorded for the private production application.

## This repository

| Check      | Result                               | Notes                                               |
| ---------- | ------------------------------------ | --------------------------------------------------- |
| Type check | 0 errors                             | Includes the UI reference components                |
| Lint       | 0 errors, 0 warnings                 | `eslint-config-next` rules, as in production        |
| Format     | Clean                                | Prettier, as in production                          |
| Unit tests | 204 passed, 40 skipped, 0 failed     | 18 files; no network, no keys, no external services |
| Audit      | No known vulnerabilities at checking | `pnpm audit`, point-in-time                         |

The suite runs without provider credentials, and it has been run with outbound network access
denied at the operating-system level. The Groq adapters receive a stubbed `fetch`, the quota store
is the in-memory implementation, and the analytics tests stub transport, so nothing is sent.

Of the 18 files, 17 are production test files; 6 of those carry small, documented changes (see
[SNAPSHOT.md](../SNAPSHOT.md)). `catalog-merge-synthetic.test.ts` is new.

### What is skipped, and why

40 tests assert products, families, recipes and shopping-objective taxonomy entries that exist
only once the two supplied catalogue packages are merged. Those packages are not distributed with
this snapshot, so the cases are declared with `itWithPackages`
(`tests/unit/helpers/catalog-packages.ts`) and reported as skipped, not passed. With the production
importer outputs restored, all 40 pass.

| File                           | Skipped | Examples                                                 |
| ------------------------------ | ------: | -------------------------------------------------------- |
| `shopping-objectives.test.ts`  |      19 | Objective taxonomy grounding; guests, quick meal, weekly |
| `product-intelligence.test.ts` |      17 | Atta, chapati, dosa batter, ragi; brand and size reading |
| `services.test.ts`             |       2 | "Add dragon fruit juice"                                 |
| `llm-intent.test.ts`           |       2 | A rewrite of "godhumai maavu"; the ghee follow-up form   |

The merge code itself is covered by `tests/unit/catalog-merge-synthetic.test.ts`, which runs the
production `mergeExpansion` against a minimal, independently authored synthetic package.

### Image references

No product imagery ships with this snapshot; every image path resolves to
`public/catalog/placeholder.svg`. One test, "every product and variant image is a local asset" in
`services.test.ts`, checks the path contract and passes against the placeholder. It is not
evidence about the original product imagery. `product-image.test.tsx` checks layout with inline
synthetic image shapes.

### Not in this repository

The two catalogue acceptance suites, 21 further unit test files that render full screens or need
production imagery and Figma reference frames, the 14 Playwright browser specs and the visual
comparison script.

## Running the tests

Requirements: Node.js 22 or later; `corepack enable` selects the pinned pnpm.

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm format:check
pnpm test
```

`pnpm verify` runs all four. No `.env` file is needed.

## Test layers in the production application

| Layer                    | Tool                           | Scope                                                                                                                                          |
| ------------------------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Static checks            | TypeScript, ESLint, Prettier   | Types, lint rules and formatting                                                                                                               |
| Unit and component tests | Vitest, Testing Library, jsdom | Domain logic, contracts, the assistant engine, API guards and routes, the Groq adapters with a mocked `fetch`, analytics guards, UI components |
| Catalogue acceptance     | Vitest                         | Package-supplied search cases run through the real deterministic engine                                                                        |
| Browser tests            | Playwright, Chromium           | Journeys, every Figma state, responsive geometry, keyboard and accessibility behaviour, motion                                                 |
| Visual comparison        | Python script                  | Pixel comparison against Figma reference renders                                                                                               |

### What the AI tests cover

`tests/unit/llm-intent.test.ts` (included) checks the integration, not the model:

- the request uses a strict JSON-schema response format;
- Groq is not called when the key is missing or the feature is off;
- a timeout gives up once, without retrying;
- rate limits, upstream errors, network errors and invalid output each map to a fallback reason;
- the route rejects malformed bodies without exposing configuration;
- an unknown item the model names stays unmatched, and the original words win;
- a rewrite that agrees with or narrows the shopper's match is still used.

### Catalogue acceptance (production)

Two suites run package-supplied cases through the deterministic engine. No AI is involved.

| Suite     | Cases |                                         Result on `e44a8c1` | Guard in CI                              |
| --------- | ----: | ----------------------------------------------------------: | ---------------------------------------- |
| Expansion |   363 |                                                     358/363 | Hard invariants; edge cases at least 60% |
| Regional  |   146 | 121/138 run (8 need a prior turn and are not run text-only) | At least 78%                             |

Both suites also enforce hard invariants: no crash, every reply passes the reply schema, and no
request the package marks for clarification is silently resolved. The regional cases cover
English, Tanglish, Tamil, Malayalam and mixed phrasing.

### Browser tests (production)

14 spec files run against a local production build made with AI disabled, with development-only
routes that reproduce each Figma frame. The journeys cover:

- search → type → quantity → cart → checkout → simulated order → home;
- a recipe kit that enters the cart only after confirmation, with servings changing pack counts;
- a fuzzy match ("Add Avon milk" → Aavin), then size and type;
- follow-ups ("make it three", "remove");
- a multi-item review where every item needs a choice;
- no match → a browse suggestion;
- a denied microphone falling back to typing.

Geometry tests check, at many widths from 320 px, that nothing overflows horizontally, the
composer never covers the last message and the cart bar sits above the composer. A guard test
fails if the page makes a network request outside `127.0.0.1`.

## Production results

Recorded for the deployed commit `e44a8c1`, December 15, 2026. They were run in the private
repository and cannot be reproduced from this snapshot.

| Check                   | Result                  | Conditions                                          |
| ----------------------- | ----------------------- | --------------------------------------------------- |
| Unit tests              | 482/482 in 40 files     | Groq mocked; design reference files present         |
| Browser tests           | 567/567                 | Chromium only, local production build, AI disabled  |
| Production smoke checks | 16 passed, 1 not tested | Live site; analytics dashboard ingestion not tested |
| Responsive audit        | No horizontal overflow  | Home, results and checkout at 9 widths, 320–1920 px |

The catalogue acceptance suites were re-run on the same commit on December 16, 2026.

## Not covered

- AI model evaluation.
- Real devices, Safari, Firefox and other non-Chromium browsers.
- Screen readers.
- Malayalam voice input on a real microphone. Real-microphone checks are manual.
- Load testing against the hosted providers. The quotas are designed for free-tier limits and are
  not meant to be load-tested against a live deployment.
