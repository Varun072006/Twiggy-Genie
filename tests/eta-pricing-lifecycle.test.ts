import { describe, expect, it } from "vitest";
import { calculateEtaMinutes, haversineKm } from "@/server/domain/eta";
import { computeOrderLifecycle } from "@/server/domain/lifecycle";
import {
  calculateOrderTotals,
  computeCartFingerprint,
  HIGH_VALUE_THRESHOLD_INR,
  isHighValueTotal,
} from "@/server/domain/pricing";

describe("ETA calculation", () => {
  it("returns 0 km for identical coordinates and uses prep time", () => {
    const res = calculateEtaMinutes({
      prepMinutesList: [15, 22, 10],
      restaurantLat: 12.9716,
      restaurantLng: 77.5946,
      userLat: 12.9716,
      userLng: 77.5946,
    });
    expect(res.distanceKm).toBe(0);
    expect(res.prepMinutes).toBe(22);
    expect(res.etaMinutes).toBe(22);
  });

  it("matches longest prep + (straight-line km * 1.3) / 20 km/h", () => {
    const dKm = haversineKm(12.9716, 77.5946, 13.0216, 77.5946); // ~5.56 km
    const expectedTravel = ((dKm * 1.3) / 20) * 60;
    const res = calculateEtaMinutes({
      prepMinutesList: [10, 20],
      restaurantLat: 12.9716,
      restaurantLng: 77.5946,
      userLat: 13.0216,
      userLng: 77.5946,
    });
    expect(res.etaMinutes).toBe(Math.ceil(20 + expectedTravel));
  });
});

describe("pricing and high-value boundary", () => {
  it("applies ₹30 delivery under ₹500 and ₹0 at/above ₹500", () => {
    expect(
      calculateOrderTotals([{ dishId: "D1", quantity: 1, unitPrice: 499 }]),
    ).toEqual({
      subtotal: 499,
      deliveryFee: 30,
      total: 529,
      requiresHighValueAck: false,
    });

    expect(
      calculateOrderTotals([{ dishId: "D1", quantity: 1, unitPrice: 500 }]),
    ).toEqual({
      subtotal: 500,
      deliveryFee: 0,
      total: 500,
      requiresHighValueAck: false,
    });
  });

  it("enforces strict > ₹2,000 high-value boundary", () => {
    expect(HIGH_VALUE_THRESHOLD_INR).toBe(2000);
    expect(isHighValueTotal(1999)).toBe(false);
    expect(isHighValueTotal(2000)).toBe(false);
    expect(isHighValueTotal(2001)).toBe(true);
  });

  it("produces stable fingerprint regardless of item order and changes on price/qty/user change", () => {
    const base = computeCartFingerprint({
      userId: "u1",
      restaurantId: "R001",
      lat: 12.97,
      lng: 77.59,
      items: [
        { dishId: "D1", quantity: 2, unitPrice: 100 },
        { dishId: "D2", quantity: 1, unitPrice: 200 },
      ],
    });
    const reordered = computeCartFingerprint({
      userId: "u1",
      restaurantId: "R001",
      lat: 12.97,
      lng: 77.59,
      items: [
        { dishId: "D2", quantity: 1, unitPrice: 200 },
        { dishId: "D1", quantity: 2, unitPrice: 100 },
      ],
    });
    const priceChanged = computeCartFingerprint({
      userId: "u1",
      restaurantId: "R001",
      lat: 12.97,
      lng: 77.59,
      items: [
        { dishId: "D1", quantity: 2, unitPrice: 105 },
        { dishId: "D2", quantity: 1, unitPrice: 200 },
      ],
    });
    const userChanged = computeCartFingerprint({
      userId: "u2",
      restaurantId: "R001",
      lat: 12.97,
      lng: 77.59,
      items: [
        { dishId: "D1", quantity: 2, unitPrice: 100 },
        { dishId: "D2", quantity: 1, unitPrice: 200 },
      ],
    });

    expect(base).toBe(reordered);
    expect(base).not.toBe(priceChanged);
    expect(base).not.toBe(userChanged);
  });
});

describe("order lifecycle", () => {
  const placedAt = new Date("2026-12-22T12:00:00Z");

  it("advances through all stages based on elapsed timestamps", () => {
    expect(
      computeOrderLifecycle({
        placedAt,
        cancelledAt: null,
        etaMinutes: 25,
        now: new Date("2026-12-22T12:00:30Z"),
      }),
    ).toMatchObject({ status: "PLACED", canCancel: true });

    expect(
      computeOrderLifecycle({
        placedAt,
        cancelledAt: null,
        etaMinutes: 25,
        now: new Date("2026-12-22T12:02:00Z"),
      }),
    ).toMatchObject({ status: "ACCEPTED", canCancel: true });

    expect(
      computeOrderLifecycle({
        placedAt,
        cancelledAt: null,
        etaMinutes: 25,
        now: new Date("2026-12-22T12:05:00Z"),
      }),
    ).toMatchObject({ status: "PREPARING", canCancel: false });

    expect(
      computeOrderLifecycle({
        placedAt,
        cancelledAt: null,
        etaMinutes: 25,
        now: new Date("2026-12-22T12:15:00Z"),
      }),
    ).toMatchObject({ status: "OUT_FOR_DELIVERY", canCancel: false });

    expect(
      computeOrderLifecycle({
        placedAt,
        cancelledAt: null,
        etaMinutes: 25,
        now: new Date("2026-12-22T12:30:00Z"),
      }),
    ).toMatchObject({ status: "DELIVERED", canCancel: false });
  });

  it("reports CANCELLED and disables cancel when cancelledAt is set", () => {
    const res = computeOrderLifecycle({
      placedAt,
      cancelledAt: new Date("2026-12-22T12:01:30Z"),
      etaMinutes: 25,
      now: new Date("2026-12-22T12:30:00Z"),
    });
    expect(res.status).toBe("CANCELLED");
    expect(res.canCancel).toBe(false);
  });
});
