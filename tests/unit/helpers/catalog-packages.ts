/**
 * SHOWCASE ADDITION (see SNAPSHOT.md).
 *
 * Some production tests assert products, families, recipes and objective taxonomy entries that only
 * exist once the supplied catalogue packages are merged. Those packages are not distributed with
 * this snapshot, so those cases are declared with `itWithPackages` and reported as skipped. They run
 * unchanged as soon as both importer outputs in src/config are "ready".
 */
import { it } from "vitest";

import { CATALOG_SOURCE } from "@/services/adapters/catalog-source";

export const CATALOG_PACKAGES_LOADED =
  CATALOG_SOURCE.expansion === "ready" && CATALOG_SOURCE.regional === "ready";

export const itWithPackages = it.skipIf(!CATALOG_PACKAGES_LOADED);

/** Splits a test table by its first column: rows listed in `needPackages` move to the second list. */
export function splitByPackages<T extends readonly [string, ...unknown[]]>(
  rows: readonly T[],
  needPackages: readonly string[],
): [T[], T[]] {
  const need = new Set(needPackages);
  return [rows.filter((r) => !need.has(r[0])), rows.filter((r) => need.has(r[0]))];
}
