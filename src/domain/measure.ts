import type { Measure, MeasureUnit } from "@/services/contracts/catalog";

/** Measures normalised to a base unit so "1 litre", "1L" and "1000ml" compare equal. */
type Base = "g" | "ml" | "count";

const TO_BASE: Record<MeasureUnit, { base: Base; factor: number }> = {
  g: { base: "g", factor: 1 },
  kg: { base: "g", factor: 1000 },
  ml: { base: "ml", factor: 1 },
  l: { base: "ml", factor: 1000 },
  pc: { base: "count", factor: 1 },
  pack: { base: "count", factor: 1 },
  bunch: { base: "count", factor: 1 },
};

export function toBase(m: Measure): { base: Base; amount: number } {
  const { base, factor } = TO_BASE[m.unit];
  return { base, amount: m.value * factor };
}

export function sameDimension(a: Measure, b: Measure): boolean {
  return TO_BASE[a.unit].base === TO_BASE[b.unit].base;
}

export function measureEquals(a: Measure, b: Measure): boolean {
  const x = toBase(a);
  const y = toBase(b);
  return x.base === y.base && Math.abs(x.amount - y.amount) < 1e-6;
}

export function scaleMeasure(m: Measure, factor: number): Measure {
  return { value: m.value * factor, unit: m.unit };
}

/** "1 kg", "500 g", "200 ml", "1.5 l", "2 pc". */
export function formatMeasure(m: Measure): string {
  const { base, amount } = toBase(m);
  const n = (x: number) => Number(x.toFixed(2)).toString();
  if (base === "g") return amount >= 1000 ? `${n(amount / 1000)} kg` : `${n(amount)} g`;
  if (base === "ml") return amount >= 1000 ? `${n(amount / 1000)} l` : `${n(amount)} ml`;
  return `${n(amount)} ${m.unit === "bunch" ? (amount === 1 ? "bunch" : "bunches") : "pc"}`;
}

/**
 * Packs needed to cover a requirement: the smallest single pack that covers it, otherwise the
 * fewest packs of the largest size. Returns null when the dimensions differ (e.g. g vs ml).
 */
export function packsFor<V extends { measure: Measure; stock?: number }>(
  requirement: Measure,
  variants: readonly V[],
): { variant: V; packs: number } | null {
  const need = toBase(requirement);
  const usable = variants
    .filter((v) => toBase(v.measure).base === need.base)
    .sort((a, b) => toBase(a.measure).amount - toBase(b.measure).amount);
  if (usable.length === 0) return null;
  const single = usable.find((v) => toBase(v.measure).amount >= need.amount - 1e-6);
  if (single) return { variant: single, packs: 1 };
  const largest = usable.at(-1)!;
  return { variant: largest, packs: Math.ceil(need.amount / toBase(largest.measure).amount) };
}
