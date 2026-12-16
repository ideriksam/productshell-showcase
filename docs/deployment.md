# Deployment, environment and API protection

> **In this snapshot.** This describes the production deployment. The API routes and the guard
> code in `src/services/server/` are included. `vercel.json`, `next.config.ts`, `.env.example` and
> the production workflows are not. Quota values in this repository are illustrative; see
> [Quotas](#quotas).

ProductShell runs on Vercel with its functions in Mumbai (`bom1`). Two
routes call Groq: `POST /api/intent` and `POST /api/transcribe`. Everything else is static or runs
in the browser. Without any configuration the app runs on the deterministic engine and the
browser's own speech recognition.

## Environment

`.env.example` lists every variable with a comment. Copy it to `.env.local`, which Git ignores.
Never prefix a secret with `NEXT_PUBLIC_`: those values are compiled into the browser bundle.

| Variable                                                    | Purpose                                                               |
| ----------------------------------------------------------- | --------------------------------------------------------------------- |
| `LLM_INTENT_ENABLED`, `GROQ_API_KEY`, `GROQ_MODEL`          | Groq intent understanding; the key is read only on the server         |
| `GROQ_STT_ENABLED`, `GROQ_STT_MODEL`                        | Groq Whisper transcription (uses the same key)                        |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`        | Shared quota store; required for AI in production                     |
| `QUOTA_SALT`                                                | Secret mixed into hashed client keys; at least 16 characters          |
| `AI_KILL_SWITCH`                                            | `true` turns every Groq call off                                      |
| `AI_FIREWALL_CONFIGURED`                                    | Production only: set to `true` once the firewall rule below is active |
| `AI_PREVIEW_ENABLED`                                        | Preview only: allows Groq on preview deployments                      |
| `AI_LOCAL_QUOTA`                                            | In-memory quotas for a single long-lived server off Vercel (weaker)   |
| `PRODUCTSHELL_ALLOWED_ORIGINS`                              | Extra exact origins allowed to call the AI routes                     |
| `NEXT_PUBLIC_POSTHOG_*`, `NEXT_PUBLIC_ANALYTICS_*`          | Optional analytics; see [posthog-analytics.md](posthog-analytics.md)  |
| `NEXT_PUBLIC_FEEDBACK_ENABLED`, `NEXT_PUBLIC_TALLY_FORM_ID` | Optional feedback form (its embed is not part of this snapshot)       |

## Production gates

In production the Groq routes answer `disabled`, and the app falls back to the deterministic
engine and browser speech, unless all of these hold:

1. A shared quota store is configured (Upstash Redis REST). A missing store never means unmetered
   provider access.
2. `QUOTA_SALT` is a random value of at least 16 characters (for example `openssl rand -hex 24`).
3. `AI_FIREWALL_CONFIGURED=true`. The owner sets it only after the Vercel Firewall rule is active;
   the app cannot detect the rule itself.
4. `AI_KILL_SWITCH` is not `true`.

Preview deployments never call Groq unless `AI_PREVIEW_ENABLED=true` is set for the Preview
environment. That should be done only with its own quota store, a separate Redis database. Quota
counters are also namespaced by `VERCEL_ENV`.

### Firewall rule

The Vercel Hobby plan includes one WAF rate-limit rule. ProductShell uses it on `POST` requests to
paths starting with `/api/`, keyed by IP, answering 429. It stops floods before any function or
Redis call. The application's own quotas stay authoritative. The rule's thresholds are not
published.

## API protection

`src/services/server/api-guard.ts` runs before any provider call:

1. **Origin.** Browser requests are accepted only from `https://productshell.com`, the project's
   Vercel production domain and any origin in `PRODUCTSHELL_ALLOWED_ORIGINS`. Previews accept
   their own deployment URLs. This stops other sites from spending the quota through a visitor's
   browser. It is not authentication: scripts can send any `Origin`.
2. **Body.** Read with a hard byte cap (32 KB for intent, 4 MB for audio), whatever
   `Content-Length` claims, then validated with a strict Zod schema. Audio is also checked for a
   real container signature and a duration of at most 32 seconds.
3. **Reservation.** One atomic operation, a Lua script on Redis, checks and commits the client's
   and the app's request windows, the usage budget and the circuit breaker together. Concurrent
   requests on any instance cannot oversubscribe a budget.
4. **Concurrency.** A per-instance cap on requests in flight.
5. **Provider call.** One attempt with a timeout: 4 seconds for intent, 12 seconds for
   transcription.
6. **Reconciliation.** Unused reservation is returned, extra usage is added and failures are
   recorded. When the outcome is unknown, the reservation stands.

Clients are counted by a salted hash of their address. The address itself is never stored or
logged. Every refusal maps to a reason the client handles by falling back.

### Quotas

The limits sit below Groq's free-plan limits, which are recorded in a comment next to the table in
`src/services/server/api-guard.ts`. The values in this snapshot are illustrative round numbers
with the same structure; the production values are not published.

| Route             | Per client           | App-wide                 | Usage budget                         | Concurrency |
| ----------------- | -------------------- | ------------------------ | ------------------------------------ | ----------: |
| `/api/intent`     | 5 / minute, 50 / day | 15 / minute, 500 / day   | 7,500 tokens / minute, 150,000 / day |           4 |
| `/api/transcribe` | 4 / minute, 40 / day | 10 / minute, 1,000 / day | 3,600 audio s / hour, 18,000 / day   |           2 |

Token budgets are reserved from an upper bound of the request's size and settled from the usage
Groq reports. Transcription is budgeted in billed audio seconds (at least 10 per request). A Tamil
re-decode counts as a second provider request. After 5 provider failures within a minute the
circuit breaker skips the provider for the rest of that minute.

## Security headers

Set in `next.config.ts` (not part of this snapshot): a Content Security Policy, HSTS, `X-Frame-Options: DENY`,
`X-Content-Type-Options: nosniff`, a referrer policy, `Permissions-Policy` limiting the microphone
to this origin, and a cross-origin opener policy. Browser source maps are not generated for
production builds (the Next.js default).

## Search indexing

Indexing is on only for the production deployment (`VERCEL_ENV=production`). Local, development
and preview builds send `noindex` and a `robots.txt` that disallows crawling.

## Continuous integration

In the production repository, CI runs on pushes to `main` and on pull requests, with read-only
repository permissions and actions pinned to commit SHAs. It installs with the frozen lockfile,
then runs the type check, lint, format check, unit tests, production build and
`pnpm audit --prod --audit-level high`, with AI disabled.

This snapshot has its own [workflow](../.github/workflows/ci.yml) with the same pinned actions:
frozen install, type check, lint, format check, unit tests and the dependency audit. It has no
build, no deployment and no secrets.
