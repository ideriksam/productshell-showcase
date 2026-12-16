import { roundToRupee, type Paise } from "./money";

/**
 * DEMO checkout pricing rules. These are the rules drawn in Figma 07_Checkout_OrderSummary
 * (1:3344), not real fees or taxes, and the UI labels them as simulated:
 *   delivery ₹20 + service ₹20 + estimated tax 4.5 % (rounded to the rupee),
 *   VOICE10 saving 4 % of the subtotal (rounded to the rupee).
 * For a ₹332 basket: ₹332 + 20 + 20 + 15 = ₹387, minus ₹13 = ₹374 (as in Figma).
 * All values are integer paise.
 */
export const DELIVERY_FEE: Paise = 2000;
export const SERVICE_FEE: Paise = 2000;
export const TAX_RATE_PER_MILLE = 45;
export const VOICE_DISCOUNT = { code: "VOICE10", ratePerMille: 40 } as const;

export type PriceBreakdown = {
  subtotal: Paise;
  deliveryFee: Paise;
  serviceFee: Paise;
  tax: Paise;
  grossTotal: Paise;
  discount: Paise;
  discountCode: string;
  total: Paise;
};

export function priceOrder(subtotal: Paise): PriceBreakdown {
  if (!Number.isSafeInteger(subtotal) || subtotal <= 0) {
    return {
      subtotal: 0,
      deliveryFee: 0,
      serviceFee: 0,
      tax: 0,
      grossTotal: 0,
      discount: 0,
      discountCode: VOICE_DISCOUNT.code,
      total: 0,
    };
  }
  const tax = roundToRupee((subtotal * TAX_RATE_PER_MILLE) / 1000);
  const grossTotal = subtotal + DELIVERY_FEE + SERVICE_FEE + tax;
  const discount = Math.min(
    roundToRupee((subtotal * VOICE_DISCOUNT.ratePerMille) / 1000),
    subtotal,
  );
  return {
    subtotal,
    deliveryFee: DELIVERY_FEE,
    serviceFee: SERVICE_FEE,
    tax,
    grossTotal,
    discount,
    discountCode: VOICE_DISCOUNT.code,
    total: grossTotal - discount,
  };
}
