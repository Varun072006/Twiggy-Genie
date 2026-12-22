import crypto from "node:crypto";

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000; // 5 minutes

export interface PricedLineItem {
  dishId: string;
  quantity: number;
  unitPrice: number;
}

export interface PriceBreakdown {
  subtotal: number;
  deliveryFee: number;
  total: number;
  requiresHighValueAck: boolean;
}

/**
 * Simple transparent pricing rule (assumption documented in ARCHITECTURE.md):
 * Delivery fee is ₹0 for empty cart or orders >= ₹500, otherwise ₹30.
 */
export function calculateOrderTotals(items: PricedLineItem[]): PriceBreakdown {
  const subtotal = items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0,
  );
  const deliveryFee = subtotal === 0 ? 0 : subtotal >= 500 ? 0 : 30;
  const total = subtotal + deliveryFee;
  return {
    subtotal,
    deliveryFee,
    total,
    requiresHighValueAck: total > HIGH_VALUE_THRESHOLD_INR,
  };
}

export function isHighValueTotal(totalInr: number): boolean {
  return totalInr > HIGH_VALUE_THRESHOLD_INR;
}

/**
 * Deterministic fingerprint binding a confirmation to exact user, restaurant,
 * delivery coordinates, line items, and current DB unit prices.
 */
export function computeCartFingerprint(params: {
  userId: string;
  restaurantId: string;
  lat: number;
  lng: number;
  items: PricedLineItem[];
}): string {
  const sortedItems = [...params.items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => ({
      dishId: i.dishId,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    }));

  const payload = JSON.stringify({
    userId: params.userId,
    restaurantId: params.restaurantId,
    lat: Number(params.lat.toFixed(5)),
    lng: Number(params.lng.toFixed(5)),
    items: sortedItems,
  });

  return crypto.createHash("sha256").update(payload).digest("hex");
}
