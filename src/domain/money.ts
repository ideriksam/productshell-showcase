/**
 * Money is stored and calculated as integer paise (minor units) everywhere. Only formatting
 * converts to rupees. Whole-rupee amounts render as in the Figma frames ("₹332"); fractional
 * amounts keep two decimals ("₹14.50").
 */
export type Paise = number;

export const PAISE_PER_RUPEE = 100;

/** Converts a rupee amount from data authoring into integer paise. */
export function rupees(amount: number): Paise {
  return Math.round(amount * PAISE_PER_RUPEE);
}

export function isPaise(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/** Rounds to the nearest whole rupee (demo fee rules round to rupees, as Figma does). */
export function roundToRupee(value: Paise): Paise {
  return Math.round(value / PAISE_PER_RUPEE) * PAISE_PER_RUPEE;
}

export function formatMoney(value: Paise): string {
  const whole = value % PAISE_PER_RUPEE === 0;
  const amount = value / PAISE_PER_RUPEE;
  return `₹${amount.toLocaleString("en-IN", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })}`;
}
