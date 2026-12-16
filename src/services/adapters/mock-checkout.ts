import { priceOrder } from "@/domain/pricing";
import {
  CheckoutError,
  orderConfirmationSchema,
  placeOrderRequestSchema,
  type OrderConfirmation,
  type PlaceOrderRequest,
} from "@/services/contracts/checkout";

import * as catalog from "./catalog";

/**
 * SIMULATED checkout. No payment is taken and nothing leaves the browser.
 * - Every line is re-priced from the catalog; the client's total is only compared, never trusted.
 * - Requests are idempotent by `requestId`, so a double click cannot place two orders.
 * - Order IDs are sequential from DEMO-9042 (the ID drawn in Figma 1:3477).
 * - The delivery window is the simulated estimate the shopper was shown (delivery-estimate.ts),
 *   recorded on the order as agreed; there is no logistics system behind it.
 */

let nextOrderNumber = 9042;
const placed = new Map<string, OrderConfirmation>();

export function resetMockOrders(start = 9042) {
  nextOrderNumber = start;
  placed.clear();
}

export function quote(lines: PlaceOrderRequest["lines"]) {
  let subtotal = 0;
  // Lines of the same pack (different cut or packaging type) draw on the same stock.
  const demand = new Map<string, number>();
  for (const line of lines) {
    const product = catalog.findProduct(line.productId);
    const variant = product && catalog.findVariant(product, line.variantId);
    if (!product || !variant)
      throw new CheckoutError("invalid", "An item in your cart is no longer sold.");
    try {
      catalog.toCartLine(product.id, variant.id, line.typeId, line.preparation);
    } catch {
      throw new CheckoutError("invalid", `${product.name}: choose a valid option.`);
    }
    const key = `${product.id}:${variant.id}`;
    const wanted = (demand.get(key) ?? 0) + line.quantity;
    demand.set(key, wanted);
    if (catalog.orderLimit(product, variant) < wanted) {
      throw new CheckoutError(
        "out-of-stock",
        `${product.name} ${variant.label} doesn't have enough stock.`,
      );
    }
    subtotal += variant.pricePaise * line.quantity;
  }
  return priceOrder(subtotal);
}

export async function placeOrder(request: PlaceOrderRequest): Promise<OrderConfirmation> {
  const valid = placeOrderRequestSchema.parse(request);
  const previous = placed.get(valid.requestId);
  if (previous) return previous;
  const price = quote(valid.lines);
  if (price.total !== valid.expectedTotal) {
    throw new CheckoutError(
      "price-changed",
      "Prices changed since you opened checkout. Review the new total.",
    );
  }
  const confirmation = orderConfirmationSchema.parse({
    orderId: `DEMO-${nextOrderNumber++}`,
    eta: valid.eta,
    total: price.total,
    simulated: true,
  });
  placed.set(valid.requestId, confirmation);
  return confirmation;
}
