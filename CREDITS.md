# Credits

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

## Fonts

The production application self-hosts Outfit, Urbanist, Passero One and Roboto Mono through
Fontsource, all under the SIL Open Font License 1.1. No font files are part of this snapshot; the
CSS here refers to the family names only.

## Libraries

Dependencies are installed from the npm registry and keep their own licences; none is vendored
into this repository. Runtime: Next.js, React and React DOM (MIT), Zustand (MIT), TanStack Query
(MIT), Zod (MIT), lottie-web (MIT), posthog-js (Apache-2.0 and MIT). Development: TypeScript
(Apache-2.0), Vitest, Testing Library, jsdom, ESLint, Prettier and Tailwind CSS (MIT).
`pnpm licenses list` prints the full inventory.

## Visual assets in this snapshot

- **App icons** (`public/icons/`): the ProductShell wordmark tile, its maskable variant and the
  microphone and "Try saying" glyphs, exported from the ProductShell design file. Original
  ProductShell work.
- **Placeholder** (`public/catalog/placeholder.svg`): a neutral rectangle written for this
  snapshot. Every product image, illustration and animation path resolves to it.
- **Not included:** product packaging images, Figma exports, illustrations and Lottie animations
  used by the live application.

## Test fixtures

The audio files in `tests/fixtures/audio/` are generated sine tones and one capture of Chromium's
built-in fake microphone. They contain no recordings of anyone.

## Services

Speech-to-text and optional intent extraction use [Groq](https://groq.com). Optional analytics
use [PostHog](https://posthog.com), and optional feedback uses [Tally](https://tally.so). None of
them is contacted by this repository's tests.
