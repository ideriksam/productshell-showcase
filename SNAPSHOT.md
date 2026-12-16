# Snapshot manifest

This repository is a curated engineering snapshot of [ProductShell](https://productshell.com/).
The complete application is maintained in a private repository. This file records exactly what
was taken from it, what was changed for publication and what was left out, and why.

| Field           | Value                                                            |
| --------------- | ---------------------------------------------------------------- |
| Source          | Private ProductShell repository, commit `175b070`                |
| Snapshot date   | December 16, 2026                                                |
| Deployed commit | `e44a8c1` (December 15, 2026); `175b070` adds documentation only |
| Git history     | Not carried over; this repository starts fresh                   |

## What this repository is, and is not

It contains the production implementation of the commerce engine, the AI intent contract, the
provider adapters and system prompt, the API guards and quota implementation, the
original-request fallback, the cart and conversation state, the analytics contract, the PWA
service worker and manifest, the design tokens and selected UI components, with their unit tests.

It does not run the application. There are no pages, layouts, imagery, browser tests or
deployment configuration. The live product is at https://productshell.com/.

## File counts

| Kind                                    |   Files |
| --------------------------------------- | ------: |
| Identical to the source commit          |     103 |
| Source code changed for publication     |       5 |
| Tests changed for publication           |       6 |
| Configuration and documentation adapted |      17 |
| New                                     |       6 |
| **Total**                               | **137** |

Every changed TypeScript source and test file carries a `SHOWCASE SUBSTITUTION` or `Showcase`
comment at the change, and gated cases are marked by `itWithPackages`. JSON data files cannot hold
comments; their changes are listed below, and the two rejected package files state the reason
inline. New code files carry `SHOWCASE ADDITION`.

## Substitutions in source code

| File                                          | Change                                                                                                                                                                                    | Why                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `src/config/figma-assets.ts`                  | Every Figma export, illustration, image and Lottie path resolves to `/catalog/placeholder.svg`. Keys, dimensions and Figma node references are unchanged. `/icons/*` paths are unchanged. | The imagery is not distributed                                            |
| `src/config/catalog-images.generated.json`    | The 43 seed image `src` values point to the placeholder. Dimensions and keys are unchanged.                                                                                               | Supplied packshots are not distributed                                    |
| `src/config/catalog-expansion.generated.json` | Replaced by the production importer's `rejected` form, with the reason                                                                                                                    | Redistribution terms of the supplied package are not recorded (see below) |
| `src/config/catalog-regional.generated.json`  | Replaced by the production importer's `rejected` form, with the reason                                                                                                                    | As above                                                                  |
| `src/services/server/api-guard.ts`            | The values in `QUOTAS` are illustrative round numbers. Structure, windows, the atomic reservation, reconciliation and the circuit breaker are unchanged.                                  | Production quota configuration is not published                           |

With both packages in their `rejected` state, `loadCatalogDataset()` takes the same path production
takes when an import fails: the engine runs on the validated seed catalogue (45 products, 72
variants, 9 categories, 2 recipes) instead of the production catalogue (361 products, 666
variants, 18 categories, 63 recipes).

## Changes to tests

| File                                      | Change                                                                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/llm-intent.test.ts`           | Removed the "empty-cart asset" block, which inspects a production image with `sharp`, and its imports. 2 cases gated (below). |
| `tests/unit/product-intelligence.test.ts` | 17 cases gated                                                                                                                |
| `tests/unit/shopping-objectives.test.ts`  | 19 cases gated                                                                                                                |
| `tests/unit/services.test.ts`             | 2 cases gated                                                                                                                 |
| `tests/unit/api-security.test.ts`         | One assertion reads the transcription budget from `QUOTAS` instead of the production literal                                  |
| `tests/unit/analytics-feedback.test.ts`   | The production Tally form id is replaced by the fictional `demo01` (also in `docs/posthog-analytics.md`)                      |

**Gated** means declared with `itWithPackages` (`tests/unit/helpers/catalog-packages.ts`): the case
asserts a product, family, recipe or objective entry that exists only in the withheld packages, so
it is reported as skipped. Mixed test tables were split so that only the dependent rows are gated;
the assertions themselves are unchanged. With the production importer outputs restored, all 40
gated cases pass.

**Image tests.** "Every product and variant image is a local asset" (`services.test.ts`) passes
against the placeholder. It verifies the path contract only. It is not evidence about the original
product imagery.

## New files

| File                                         | Purpose                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `public/catalog/placeholder.svg`             | Neutral 512 × 512 placeholder, written for this snapshot                                         |
| `src/types/server-only.d.ts`                 | Type declaration for the `server-only` guard (Next.js provides it in the full application)       |
| `tests/unit/helpers/catalog-packages.ts`     | `itWithPackages` and the table splitter described above                                          |
| `tests/unit/catalog-merge-synthetic.test.ts` | Runs the production `mergeExpansion` against a minimal, independently authored synthetic package |
| `COPYRIGHT.md`                               | Rights reserved; no licence granted                                                              |
| `SNAPSHOT.md`                                | This file                                                                                        |

## Configuration and documentation adapted

| File                            | Change                                                                                                                                                                                                                                                                            |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                  | Renamed; scripts reduced to type check, lint, format, test and verify; dependencies pruned to what the included code uses, at the production versions; `"license": "UNLICENSED"`                                                                                                  |
| `pnpm-lock.yaml`                | Pruned from the production lockfile: every resolved version is one production already uses                                                                                                                                                                                        |
| `tsconfig.json`                 | Removed the Next.js plugin, incremental builds and `.next` type paths                                                                                                                                                                                                             |
| `eslint.config.mjs`             | Same rules; ignore list reduced to paths that exist here                                                                                                                                                                                                                          |
| `.gitignore`, `.prettierignore` | Reduced to this repository's needs                                                                                                                                                                                                                                                |
| `.github/workflows/ci.yml`      | Same pinned actions; no build, deployment or secrets                                                                                                                                                                                                                              |
| `README.md`                     | Snapshot notice, contents map, separate production and repository validation, new Getting started                                                                                                                                                                                 |
| `docs/*.md` (7)                 | A snapshot note at the top of each; references to excluded files adjusted. `deployment.md` omits the firewall thresholds and shows the illustrative quotas. `posthog-analytics.md` omits the owner setup steps and dashboard recipes. `testing.md` adds this repository's results |
| `CREDITS.md`, `SECURITY.md`     | Scope reduced to this snapshot; the project disclaimer is unchanged                                                                                                                                                                                                               |

## Excluded

381 of the source commit's 512 tracked files are not included.

| Area                                   | Files | Reason                                                                                                                                                       |
| -------------------------------------- | ----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `public/catalog/`                      |   154 | Product packaging images: AI-generated representative packshots with unresolved rights                                                                       |
| `public/figma/`                        |    72 | Exports from the design file: icons, illustrations, patterns                                                                                                 |
| `public/images/`                       |    13 | Splash, brand logo stills and illustrations                                                                                                                  |
| `public/lottie/`                       |     7 | Animations supplied for the project                                                                                                                          |
| `src/features/` (rest)                 |    44 | Screens, conversation replies, checkout, home, startup and cart UI                                                                                           |
| `src/app/` (rest)                      |    16 | Pages, layouts, metadata, icons and development routes                                                                                                       |
| `src/components/`, `src/hooks/` (rest) |    10 | Layout components and hooks used only by excluded screens                                                                                                    |
| Other `src/`                           |     5 | `domain/utterance.ts`, `lib/uuid.ts`, `providers/app-providers.tsx`, `services/delivery-estimate.ts`, `services/geocoding.ts`: used only by excluded screens |
| `tests/unit/` (rest)                   |    23 | 21 screen and asset tests, plus the expansion and regional acceptance suites                                                                                 |
| `tests/e2e/`                           |    15 | Browser tests: need the full application and Figma reference frames                                                                                          |
| `tests/fixtures/` (rest)               |     2 | Search cases supplied with the withheld packages                                                                                                             |
| `scripts/`                             |    12 | Asset pipelines, Figma fetch and package importers: they read private design and package files                                                               |
| Deployment and build                   |     7 | `vercel.json`, `next.config.ts`, `postcss.config.mjs`, `playwright.config.ts`, `.env.example`, Dependabot and CodeQL configuration                           |
| `docs/feedback-tally.md`               |     1 | Describes the feedback embed, which is not included                                                                                                          |

Never tracked, and not included: environment files, the private design folder (Figma sources,
supplied packages, research), internal audits and notes, build output and Git history.

## Catalogue data

**Seed catalogue** (`src/services/adapters/seed-catalog.ts`, included): written in this project.
Products drawn in the ProductShell Figma designs keep their names and demo prices; the remaining
seed products follow the owner-supplied packshots, whose images are not included. Prices and stock
are demo values. Brand names appear as product identifiers only.

**Supplied expansion package** (not included): 264 products. Its source register cites 60
retailer listings, mostly one online grocer, for brand, product name and pack size, accessed
December 12, 2026. No redistribution terms are recorded.

**Supplied regional fresh-food package** (not included): 81 products, editorial with public
reference sources. No licence or redistribution terms are recorded.

Removing images does not establish redistribution rights for the remaining data, so both packages
stay private. The merge code is included and tested with synthetic data instead.

## Test credentials

Three deliberately fake strings appear in tests: `phc_test_project_token` and `phc_test`
(analytics tests) and `gsk_live_not_a_real_key` (provider tests). They are not credentials. The
tests use them to prove that keys are never logged, echoed or sent to the browser.

## Verification

Run on December 16, 2026, against this directory:

| Check                                                           | Result                                     |
| --------------------------------------------------------------- | ------------------------------------------ |
| `pnpm install --frozen-lockfile`                                | Pass                                       |
| `pnpm typecheck`, `lint`, `format:check`                        | 0 errors, 0 warnings, clean                |
| `pnpm test`                                                     | 18 files: 204 passed, 40 skipped, 0 failed |
| Same suite, empty environment, outbound network denied          | Same result                                |
| Gated cases with production catalogue restored (temporary copy) | 40/40 pass                                 |
| `pnpm audit`                                                    | No known vulnerabilities                   |
| Gitleaks over all files                                         | No leaks                                   |

## Refreshing the snapshot

A later snapshot is cut from a new production commit with the same include list and
substitutions, re-verified with the checks above, and recorded here with its own commit and date.
