import { describe, expect, it } from "vitest";
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  cancelOrderOutputSchema,
  cartViewOutputSchema,
  getMenuInputSchema,
  getMenuOutputSchema,
  placeOrderInputSchema,
  placeOrderOutputSchema,
  previewOrderInputSchema,
  previewOrderOutputSchema,
  searchRestaurantsInputSchema,
  searchRestaurantsOutputSchema,
  trackOrderInputSchema,
  trackOrderOutputSchema,
  viewCartInputSchema,
} from "@/server/mcp/schemas";
import { hashApiToken, extractBearerToken } from "@/server/services/tokens";

describe("MCP tool Zod 4 schemas", () => {
  it("accepts spice_level 0 in search_restaurants", () => {
    const parsed = searchRestaurantsInputSchema.parse({ min_spice: 0 });
    expect(parsed.min_spice).toBe(0);
  });

  it("rejects out-of-range rating or spice", () => {
    expect(
      searchRestaurantsInputSchema.safeParse({ min_rating: 6 }).success,
    ).toBe(false);
    expect(
      searchRestaurantsInputSchema.safeParse({ min_spice: 6 }).success,
    ).toBe(false);
  });

  it("allows quantity 0 to remove cart items and defaults replace_cart to false", () => {
    const parsed = addToCartInputSchema.parse({ dish_id: "D0001", quantity: 0 });
    expect(parsed.quantity).toBe(0);
    expect(parsed.replace_cart).toBe(false);
  });

  it("rejects negative quantity", () => {
    expect(
      addToCartInputSchema.safeParse({ dish_id: "D0001", quantity: -1 }).success,
    ).toBe(false);
  });

  it("validates remaining tool schemas", () => {
    expect(getMenuInputSchema.parse({ restaurant_id: "R001" }).restaurant_id).toBe(
      "R001",
    );
    expect(viewCartInputSchema.parse({})).toEqual({});
    expect(previewOrderInputSchema.parse({})).toEqual({});
    expect(
      placeOrderInputSchema.parse({
        confirmation_id: "conf_123",
        high_value_ack: true,
      }),
    ).toEqual({ confirmation_id: "conf_123", high_value_ack: true });
    expect(trackOrderInputSchema.parse({ order_id: "ord_1" }).order_id).toBe(
      "ord_1",
    );
    expect(cancelOrderInputSchema.parse({ order_id: "ord_1" }).order_id).toBe(
      "ord_1",
    );
  });
});

describe("API token helpers", () => {
  it("extracts bearer token case-insensitively and rejects malformed headers", () => {
    expect(extractBearerToken("Bearer twg_abc123")).toBe("twg_abc123");
    expect(extractBearerToken("bearer twg_xyz")).toBe("twg_xyz");
    expect(extractBearerToken("Basic abc")).toBeNull();
    expect(extractBearerToken(null)).toBeNull();
  });

  it("hashes tokens deterministically without storing plaintext", () => {
    const raw = "twg_example_secret_token_123456";
    const h1 = hashApiToken(raw);
    const h2 = hashApiToken(raw);
    expect(h1).toBe(h2);
    expect(h1).not.toContain(raw);
    expect(h1).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("MCP tool Zod 4 output schemas", () => {
  const sampleDish = {
    id: "D0001",
    restaurantId: "R001",
    name: "Mysore Masala Dosa",
    vegType: "veg" as const,
    jainFriendly: false,
    spiceLevel: 4,
    allergens: [],
    price: 250,
    prepMinutes: 10,
    rating: 4.5,
  };

  const sampleReceipt = {
    checkedAt: "2026-12-26T15:00:00.000Z",
    diet: "veg" as const,
    allergensChecked: ["peanut"],
    unknownAllergens: ["sesame"],
    allDishesDietSafe: true,
    allDishesAllergenSafe: true,
    nameCrossCheckPassed: true,
    restaurantOpenVerified: true,
    budgetWarning: null,
    highValueThresholdInr: 2000,
    requiresHighValueAck: false,
    crossContaminationNote: "Cross-contamination cannot be guaranteed.",
  };

  const sampleTimeline = [
    { status: "PLACED" as const, at: "2026-12-26T15:00:00.000Z", reached: true },
    { status: "ACCEPTED" as const, at: "2026-12-26T15:01:00.000Z", reached: false },
    { status: "PREPARING" as const, at: "2026-12-26T15:03:00.000Z", reached: false },
    {
      status: "OUT_FOR_DELIVERY" as const,
      at: "2026-12-26T15:10:00.000Z",
      reached: false,
    },
    { status: "DELIVERED" as const, at: "2026-12-26T15:25:00.000Z", reached: false },
  ];

  it("validates search_restaurants and get_menu output schemas including unverifiedAllergenWarning", () => {
    const searchOk = searchRestaurantsOutputSchema.safeParse({
      city: "Bengaluru",
      diet: "veg",
      allergensBlocked: ["peanut"],
      unknownAllergens: ["sesame"],
      restaurants: [
        {
          id: "R001",
          name: "Chaat Hub 1",
          city: "Bengaluru",
          cuisine: "South Indian",
          rating: 4.7,
          priceBand: 2,
          openHours: "10:00-23:00",
          isOpenNow: true,
          etaMinutes: 22,
          distanceKm: 3.1,
          safeDishes: [sampleDish],
          removedByAllergen: 1,
          removedByDiet: 2,
          removedByFilter: 3,
        },
      ],
      summary: {
        closedRestaurantsExcluded: 2,
        totalDishesRemovedByAllergen: 1,
        totalDishesRemovedByDiet: 2,
        totalDishesRemovedByFilter: 3,
      },
      crossContaminationNote: "Cross-contamination cannot be guaranteed.",
      unverifiedAllergenWarning: "WARNING: Menu data does not tag [sesame].",
    });
    expect(searchOk.success).toBe(true);

    const menuOk = getMenuOutputSchema.safeParse({
      restaurant: {
        id: "R001",
        name: "Chaat Hub 1",
        city: "Bengaluru",
        cuisine: "South Indian",
        rating: 4.7,
        priceBand: 2,
        openHours: "10:00-23:00",
        isOpenNow: true,
        distanceKm: 3.1,
      },
      allowedDishes: [sampleDish],
      hiddenCount: 5,
      hiddenByAllergen: 2,
      hiddenByDiet: 3,
      unknownAllergens: [],
      crossContaminationNote: "Cross-contamination cannot be guaranteed.",
    });
    expect(menuOk.success).toBe(true);
  });

  it("validates cart, preview, place, track, and cancel output schemas", () => {
    expect(
      cartViewOutputSchema.safeParse({
        restaurantId: "R001",
        restaurantName: "Chaat Hub 1",
        items: [
          {
            dishId: "D0001",
            dishName: "Mysore Masala Dosa",
            vegType: "veg",
            jainFriendly: false,
            spiceLevel: 4,
            allergens: [],
            quantity: 1,
            unitPrice: 250,
            lineTotal: 250,
            prepMinutes: 10,
          },
        ],
        subtotal: 250,
        deliveryFee: 30,
        total: 280,
        itemCount: 1,
        etaMinutes: 22,
        warnings: [],
      }).success,
    ).toBe(true);

    expect(
      previewOrderOutputSchema.safeParse({
        confirmationId: "conf_abc",
        expiresAt: "2026-12-26T15:05:00.000Z",
        restaurant: { id: "R001", name: "Chaat Hub 1", city: "Bengaluru" },
        items: [
          {
            dishId: "D0001",
            dishName: "Mysore Masala Dosa",
            quantity: 1,
            unitPrice: 250,
            lineTotal: 250,
          },
        ],
        subtotal: 250,
        deliveryFee: 30,
        total: 280,
        etaMinutes: 22,
        requiresHighValueAck: false,
        safetyReceipt: sampleReceipt,
      }).success,
    ).toBe(true);

    expect(
      placeOrderOutputSchema.safeParse({
        orderId: "ord_abc",
        status: "PLACED",
        restaurantName: "Chaat Hub 1",
        subtotal: 250,
        deliveryFee: 30,
        total: 280,
        etaMinutes: 22,
        safetyReceipt: sampleReceipt,
        timeline: sampleTimeline,
      }).success,
    ).toBe(true);

    expect(
      trackOrderOutputSchema.safeParse({
        orderId: "ord_abc",
        restaurantId: "R001",
        restaurantName: "Chaat Hub 1",
        status: "PLACED",
        canCancel: true,
        subtotal: 250,
        deliveryFee: 30,
        total: 280,
        etaMinutes: 22,
        placedAt: "2026-12-26T15:00:00.000Z",
        cancelledAt: null,
        items: [
          {
            dishId: "D0001",
            dishName: "Mysore Masala Dosa",
            quantity: 1,
            unitPrice: 250,
            lineTotal: 250,
          },
        ],
        timeline: sampleTimeline,
      }).success,
    ).toBe(true);

    expect(
      cancelOrderOutputSchema.safeParse({
        orderId: "ord_abc",
        cancelled: true,
        alreadyCancelled: false,
        status: "CANCELLED",
        cancelledAt: "2026-12-26T15:00:30.000Z",
      }).success,
    ).toBe(true);
  });
});
