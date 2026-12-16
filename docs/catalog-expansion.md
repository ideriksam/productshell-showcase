# Catalog expansion package

> **In this snapshot.** Neither supplied package is distributed: their redistribution terms are
> not recorded (see [SNAPSHOT.md](../SNAPSHOT.md)). The package files, the importer scripts, the
> imported images and both acceptance suites are excluded. `catalog-expansion.generated.json`
> and `catalog-regional.generated.json` in `src/config/` are in the production `rejected` state,
> so the engine here runs on the seed catalogue. The merge code (`catalog-expansion.ts`,
> `catalog-regional.ts`) is included, and `tests/unit/catalog-merge-synthetic.test.ts` exercises
> it with an independently authored synthetic package. The figures below describe the private
> production catalogue.

## Gate

The package at `design-reference/supplied-assets/catalog-expansion/` (supplied separately; not part
of this repository) is consumed only by
`node scripts/import-catalog-expansion.mjs`, and only when all of these hold:

1. Every file listed in `SHA256SUMS` matches its checksum.
2. The validation report status is `passed` or `passed_with_declared_gaps`, with 0 errors.
3. The manifest agrees with the report (version, counts) and the batch is `catalog-v1`
   `validated_data`.

Otherwise the importer writes `src/config/catalog-expansion.generated.json` with
`status: "rejected"` and the app runs on the seed catalog alone.

Current import: **status `ready`**, version `expansion-2026-12-12`, validation
`passed_with_declared_gaps` (0 errors and 278 warnings: the 278 entries of its 308-entry asset manifest that have no image).

| Imported      | Count |
| ------------- | ----- |
| Products      | 264   |
| Families      | 211   |
| Categories    | 21    |
| Recipes       | 44    |
| Substitutions | 88    |
| Images        | 30    |

At runtime `src/services/adapters/catalog-expansion.ts` (`mergeExpansion`) maps the package onto
the seed catalog, then the merged dataset is validated by the catalog Zod schema (with
cross-reference checks) before anything uses it.

## Mapping rules

- **Seed products win.** The seed catalog reproduces the Figma frames. Package products that
  duplicate a seed product (Aavin, Nandini, Hatsun curd, the rice and dal varieties, Gold Winner,
  eggs, paneer, bread, the Figma vegetables, Horlicks, Bru, Vim, the three chicken cuts → Chicken)
  are not added twice. Their names and aliases are carried over to the seed product.
- Package families that are kinds of a seed family (e.g. Ponni boiled rice → `rice`) join the seed
  family. Generic aliases go to the family; specific ones stay on the product.
- A variety word shared by several families of one seed family ("ponni") is attached to all of
  them, so "ponni arisi" asks which one instead of guessing.
- Aliases the package marks as **confirmation only** are not indexed.
- Package recipes whose name matches a seed recipe are skipped (the seed version is the Figma one).
- Substitutions: only `same_family_other_product`.
- Diet "egg" maps to `eggetarian`.

## Images

- 30 images are imported. Their provenance is `owner_supplied_ai_generated`: they were supplied
  with the package and are reused as delivered (WebP copies in `public/catalog/expansion/`). No
  image was generated, redrawn or substituted in this project.
- 234 of the 264 imported products have **no image**. The package asset manifest has 308 entries,
  and 278 of them are missing. `ProductImage` shows a neutral placeholder. Nothing is
  substituted.
- `ProductImage` renders with `object-fit: contain` inside a fixed-ratio slot. It never crops,
  stretches, transforms or uses negative margins. `cover` is reserved for lifestyle images.

## Data honesty

Prices, stock levels and per-order limits in the package are **synthetic demo data**. They are
not real store prices. The checkout is simulated and takes no payment.

## Acceptance

`tests/unit/expansion-acceptance.test.ts` runs the package's 363 search cases through the real
engine. Result: **358 / 363 pass** (re-run on commit `e44a8c1`, December 16, 2026). Running it with `ACCEPTANCE_REPORT=1` writes
`tests/fixtures/expansion-acceptance-results.json` (git-ignored).

Four of the five failures are **expected divergences**, recorded in the test with reasons. The seed
keeps Aavin milk in stock and offers its types, as the Figma frames 1:657 and 1:1926 require,
whereas the package marks it out of stock. The affected cases are "Rendu packet Aavin milk",
"Aavin milk 500 ml", "Substitute unavailable Aavin milk", and "Saffola sunflower oil" (near-match
vs the seed product).

One failure is an **open gap**:

| Utterance                        | Expected                          | Now                                |
| -------------------------------- | --------------------------------- | ---------------------------------- |
| "Another brand of sunflower oil" | Substitutes excluding the current | All sunflower oils (incl. current) |

No size is ever chosen silently: the user still picks the product and size.

## Regional fresh-food package

A second package adds meat, seafood, regional vegetables, ready-to-cook mixes, regional recipes
and region-aware vocabulary: **81 products**, each with a reviewed image. It is imported by
`node scripts/import-regional-catalog.mjs` behind the same kind of gate: a passed validation
report with 0 errors, and every dataset and image matching `SHA256SUMS`. Otherwise the app ignores
it.

`src/services/adapters/catalog-regional.ts` merges it additively: no existing id, variant or price
changes. Meat and fish families never mix species, so a same-family substitute is always the same
species. Regional words become aliases ("vanjaram" → seer fish). A word that names products in
several families ("mutton", "irachi") makes the assistant ask which one.

`tests/unit/regional-catalog.test.ts` runs the package's 146 text cases. 8 need a previous turn
and are not run text-only. Result on commit `e44a8c1`: **121 / 138** pass, against a regression
guard of 78%.

## Runtime catalogue

After merging and removing duplicates, the app serves **361 products** with **666 variants**,
**61 brands**, **18 categories**, **63 recipes** and **83 substitutions**. 149 products have an
image; the others show a neutral placeholder.

Re-import after a new package (production repository):

```sh
node scripts/import-catalog-expansion.mjs && pnpm test
```
