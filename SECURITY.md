# Security policy

## Reporting a vulnerability

Please report security issues privately. Do not open a public issue, pull request or discussion
for a suspected vulnerability.

Use GitHub's private vulnerability reporting for this repository: open the **Security** tab and
choose **Report a vulnerability**. Include:

- what is affected (route, component or dependency) and the version or commit;
- the impact you expect;
- the minimum steps needed to reproduce it.

Please do not include real personal data, recordings or credentials in a report.

You can expect an acknowledgement within 7 days. Fixes are made in private and released before
details are discussed publicly. Credit is given in the release notes if you would like it.

## Scope

In scope: the code in this repository, including the API routes under `src/app/api/` and the
guards in `src/services/server/`. This repository is a curated snapshot of the deployed
application; a report about code that appears here is also a report about productshell.com.

Out of scope:

- third-party services (Groq, Upstash, PostHog, Tally, Vercel); report those to the provider;
- denial-of-service or load testing against a deployed instance;
- findings that require a compromised device or browser extension;
- the synthetic catalogue, prices and simulated checkout producing unrealistic results.

Testing must not access other people's data, degrade a deployed instance, or use automated
scanning against infrastructure you do not own.

## Supported versions

Only the latest snapshot on the default branch is reviewed. Fixes are made in the private
production repository and appear here in the next snapshot.
