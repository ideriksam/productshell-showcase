import expansion from "@/config/catalog-expansion.generated.json";
import regional from "@/config/catalog-regional.generated.json";
import {
  catalogDatasetSchema,
  type CatalogDataset,
  type CatalogDatasetInput,
} from "@/services/contracts/catalog";

import { mergeExpansion, type ExpansionFile } from "./catalog-expansion";
import { mergeRegional, type RegionalFile } from "./catalog-regional";
import { SEED_CATALOG } from "./seed-catalog";

/**
 * Chooses and validates the catalog dataset.
 *
 * - The seed catalog (Figma products + supplied packshots) is always present.
 * - The expansion package is merged only after scripts/import-catalog-expansion.mjs has confirmed
 *   its manifest + validation report and written catalog-expansion.generated.json with
 *   status "ready". Expansion entries extend the seed; ids already in the seed keep the seed
 *   (Figma) definition so the drawn journeys keep working.
 * - The merged dataset is parsed with the same Zod schema; an invalid merge fails loudly at
 *   startup instead of rendering wrong prices.
 */
function mergeById<T extends { id: string }>(base: readonly T[], extra: readonly T[] = []): T[] {
  const seen = new Set(base.map((x) => x.id));
  return [...base, ...extra.filter((x) => !seen.has(x.id))];
}

export function mergeDatasets(
  seed: CatalogDatasetInput,
  extra: CatalogDatasetInput | undefined,
): CatalogDatasetInput {
  if (!extra) return seed;
  return {
    version: `${seed.version}+${extra.version}`,
    categories: mergeById(seed.categories, extra.categories),
    families: mergeById(seed.families, extra.families),
    products: mergeById(seed.products, extra.products),
    recipes: mergeById(seed.recipes ?? [], extra.recipes ?? []),
    substitutions: [...(seed.substitutions ?? []), ...(extra.substitutions ?? [])],
  };
}

const file = expansion as ExpansionFile;
const regionalFile = regional as RegionalFile;

/**
 * Seed → expansion → regional fresh food (scripts/import-regional-catalog.mjs). Each layer is
 * merged only when its importer marked it "ready"; the regional layer adds meat, seafood,
 * regional vegetables, ready-to-cook mixes and regional recipes on top of the other two.
 */
export function loadCatalogDataset(): CatalogDataset {
  const legacy = file.status === "ready" ? mergeExpansion(SEED_CATALOG, file) : null;
  const base = legacy?.dataset ?? SEED_CATALOG;
  const merged =
    regionalFile.status === "ready"
      ? mergeRegional(
          base,
          regionalFile,
          legacy && file.status === "ready" ? { merge: legacy, file } : null,
        ).dataset
      : base;
  return catalogDatasetSchema.parse(merged);
}

export const CATALOG_SOURCE = {
  expansion: file.status,
  version: file.status === "ready" ? file.version : null,
  regional: regionalFile.status,
  regionalVersion: regionalFile.status === "ready" ? regionalFile.version : null,
} as const;
