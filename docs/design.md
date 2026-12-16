# Design

> **In this snapshot.** The design tokens (`src/styles/tokens.css`), the global styles and the UI
> reference components are included and type-checked; the ProductShell app icons are the
> originals. The Figma file, frame renders, exported imagery, illustrations and animations are
> not. See the [live product](https://productshell.com/) for the rendered design.

ProductShell was designed in Figma and implemented from it. This document records how the design
maps to the product and the decisions where the implementation deliberately differs. Figma source
files are not part of this repository.

## Design assumptions

The product was designed around a shopper in South India ordering groceries online, often in
Chennai, Kanyakumari / Nagercoil or Kerala. The working assumptions were:

- people think in lists, meals and budgets rather than single product searches;
- they mix English with Tamil, Tanglish or Malayalam, and use local units ("2 packets", "half
  kilo", "arai kilo");
- regional product names ("thayir", "vanjaram", "dosa maavu") should resolve without translation
  by the shopper.

These assumptions shaped the catalogue vocabulary, the language options and the intent prompt.
They have not been validated through a usability study.

## From Figma frames to product states

The Figma file has 22 product frames plus the splash screen (desktop and mobile). Each frame is a
reproducible state of the running product:

| Area                     | Frames                                                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Start                    | Splash, home voice hub, recommendation carousel                                                                                               |
| Voice                    | Input idle, low volume (two variants)                                                                                                         |
| Search and clarification | Search results, quantity selected, cart review, fuzzy match, type required, out of stock, multi-item confirmation, option selection, no match |
| Recipe basket            | Initial, review, product detail                                                                                                               |
| Checkout                 | Delivery, order summary, order success                                                                                                        |

In development and test builds, `/dev/inspector/<state>` renders each frame's state through the
real components, so browser tests can check them at every width. States the design did not draw,
such as microphone permission errors, the cart sheet and an empty checkout, were added in the
same visual language.

## Design tokens

`src/styles/tokens.css` holds the tokens taken from Figma in three layers:

1. **Primitive:** raw values exactly as authored in Figma.
2. **Semantic:** role-based aliases that components use (`brand`, `on-brand`, `text-muted`,
   `voice`, `success`, `danger`).
3. **Component:** measured geometry specific to one component, such as the splash.

`src/styles/globals.css` exposes the semantic layer to Tailwind through `@theme`. One token was
added for accessibility: `brand-text`, a darker coral for small text that meets WCAG AA contrast
on white and on the home header tint.

## Deliberate departures from Figma

Where a frame implied behaviour that would surprise the shopper or the order, the implementation
changed the behaviour and kept the visual language.

| Area             | Figma                                          | Implementation                                                                                                  |
| ---------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Recipe basket    | The kit appears already in the cart            | The kit is a checklist. Ticking rows changes the kit, not the cart; one "Add N items · ₹X to cart" step adds it |
| Search results   | "Add" adds a product straight away             | Products with packaging types ask for the type first; a type or size is never guessed                           |
| Option selection | Each item has a pre-selected option            | Nothing is pre-selected; Add stays disabled until every choice is made                                          |
| Recipe rows      | "Chicken (1kg)"                                | What the recipe needs is shown apart from the packs bought (for example 2 × 500 g)                              |
| Composer         | Floats over the conversation                   | Docked in the page flow, so it never covers the last message or the cart bar                                    |
| Voice control    | A floating waveform pill and a separate banner | One 44 px voice button inside the composer                                                                      |
| Top navigation   | Location, delivery time and login look live    | Location is labelled as pinned, the time as a demo estimate, and login explains it is not connected             |
| Product images   | Some are cropped or offset                     | Shown with `contain` in a fixed slot; never cropped or distorted                                                |
| Checkout         | One screen switching steps                     | Separate routes for delivery, summary and success, so back and refresh behave predictably                       |

## Voice and text

- **Text is always available.** Voice is an option in the same composer, not a separate mode.
- **Recording ends when the shopper taps Stop.** Stopping on silence cut real requests at the
  first pause between items, so it was turned off.
- **Uncertain transcripts are held for review.** The transcript is placed, editable, in the
  composer instead of being acted on.
- **Consent comes first.** Before the first recording, the shopper is told it goes to Groq.

Details: [voice.md](voice.md).

## Motion

Lottie animations are used for a few branded moments, including the splash, listening, adding to
the cart and order success. With `prefers-reduced-motion`, each is replaced by a static image and the
player is never loaded.

## Platform and cost

The decision to ship a PWA rather than a native app, and to stay within free-tier
infrastructure, is explained in the [README](../README.md#why-a-pwa) and in
[deployment.md](deployment.md).
