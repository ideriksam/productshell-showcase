import { z } from "zod";

import { MAX_LINE_QUANTITY } from "@/domain/cart";

/**
 * The demo phone value used by "Use sample details". All zeros can't be a real Indian mobile
 * number (those start 6–9), so it can never reach a real person. It is accepted only because the
 * whole checkout is simulated (no calls, SMS or delivery); every other value must be a real
 * 10-digit mobile number.
 */
export const DEMO_PHONE = "00000 00000";
const DEMO_PHONE_DIGITS = "0000000000";

/** Indian mobile number: 10 digits starting 6–9 (country code +91 is fixed in the UI). */
export const phoneSchema = z
  .string()
  .transform((v) => v.replace(/\D/g, "").replace(/^(?:91|0)(?=[6-9]\d{9}$)/, ""))
  .pipe(
    z
      .string()
      .refine(
        (v) => /^[6-9]\d{9}$/.test(v) || v === DEMO_PHONE_DIGITS,
        "Enter a 10-digit mobile number.",
      ),
  );

/** A simulated delivery window in minutes (see services/delivery-estimate.ts). */
export const etaRangeSchema = z
  .object({ min: z.number().int().positive(), max: z.number().int().positive() })
  .refine((e) => e.min <= e.max, "Invalid delivery window.");

export const deliveryDetailsSchema = z.object({
  address: z
    .string()
    .trim()
    .min(8, "Enter your delivery address, or use your current location.")
    .max(300, "Keep the address under 300 characters."),
  phone: phoneSchema,
});

export const orderLineSchema = z.object({
  productId: z.string().max(120),
  variantId: z.string().max(120),
  typeId: z.string().max(120).optional(),
  preparation: z.string().max(60).optional(),
  quantity: z.number().int().positive().max(MAX_LINE_QUANTITY),
});

/**
 * The client sends what it bought and the total it showed. The (simulated) server re-prices every
 * line from the catalog and rejects the order if the total differs, a line is unknown or stock is
 * short. Amounts are integer paise.
 */
export const placeOrderRequestSchema = z.object({
  /** Idempotency key: repeated submissions of the same checkout return the same order. */
  requestId: z.string().min(8).max(64),
  lines: z.array(orderLineSchema).min(1, "Your cart is empty.").max(100),
  delivery: deliveryDetailsSchema,
  expectedTotal: z.number().int().nonnegative(),
  /** The simulated window the shopper saw when placing the order; kept on the confirmation. */
  eta: etaRangeSchema,
});

export const orderConfirmationSchema = z.object({
  orderId: z.string().regex(/^DEMO-\d+$/),
  eta: etaRangeSchema,
  total: z.number().int().nonnegative(),
  simulated: z.literal(true),
});

export type DeliveryDetailsInput = z.input<typeof deliveryDetailsSchema>;
export type DeliveryDetails = z.output<typeof deliveryDetailsSchema>;
export type PlaceOrderRequest = z.input<typeof placeOrderRequestSchema>;
export type OrderConfirmation = z.infer<typeof orderConfirmationSchema>;

export class CheckoutError extends Error {
  constructor(
    readonly code: "price-changed" | "out-of-stock" | "invalid",
    message: string,
  ) {
    super(message);
    this.name = "CheckoutError";
  }
}
