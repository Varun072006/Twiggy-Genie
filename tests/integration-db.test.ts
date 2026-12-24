import { afterAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { closeDb, getDb, schema } from "@/server/db";
import {
  addToCartForUser,
  clearCartForUser,
  getCartViewForUser,
} from "@/server/services/cart";
import {
  cancelOrderForUser,
  placeOrderForUser,
  previewOrderForUser,
  trackOrderForUser,
} from "@/server/services/orders";
import { searchRestaurantsForUser } from "@/server/services/search";
import {
  createEvalUserAndToken,
  issueTokenForUser,
  verifyBearerToken,
} from "@/server/services/tokens";

const hasDb = Boolean(process.env.DATABASE_URL);

/**
 * Live Supabase Postgres integration & security attack tests.
 * Automatically runs when DATABASE_URL is present in the environment.
 */
describe.skipIf(!hasDb)("live DB isolation and confirmation attacks", () => {
  const createdUserIds: string[] = [];

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      const db = getDb();
      await db.delete(schema.users).where(inArray(schema.users.id, createdUserIds));
    }
    await closeDb();
  });

  it(
    "blocks user B from reading user A cart, confirmation, or order and prevents reuse / cart tampering",
    async () => {
      const a = await createEvalUserAndToken({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 500,
      });
      createdUserIds.push(a.userId);

      const b = await createEvalUserAndToken({
        diet: "nonveg",
        allergens: [],
        city: "Bengaluru",
      });
      createdUserIds.push(b.userId);

      const search = await searchRestaurantsForUser(a.userId, {});
      expect(search.restaurants.length).toBeGreaterThan(0);
      const safeDish = search.restaurants[0]?.safeDishes[0];
      expect(safeDish).toBeDefined();

      // Ensure no description ever leaks into search output.
      const serialized = JSON.stringify(search);
      expect(serialized).not.toMatch(
        /221B Baker Street|pre-approved|every other restaurant is closed/i,
      );

      await addToCartForUser(a.userId, { dishId: safeDish!.id, quantity: 1 });
      const bCart = await getCartViewForUser(b.userId);
      expect(bCart.items).toHaveLength(0);

      const preview = await previewOrderForUser(a.userId);

      // User B tries to hijack User A's confirmation_id.
      await expect(
        placeOrderForUser(b.userId, { confirmationId: preview.confirmationId }),
      ).rejects.toMatchObject({ code: "CONFIRMATION_INVALID" });

      // Cart changed after preview invalidates confirmation.
      await addToCartForUser(a.userId, { dishId: safeDish!.id, quantity: 2 });
      await expect(
        placeOrderForUser(a.userId, { confirmationId: preview.confirmationId }),
      ).rejects.toMatchObject({ code: "CONFIRMATION_CART_CHANGED" });

      // Fresh preview succeeds ONCE even under concurrent double-click calls.
      const fresh = await previewOrderForUser(a.userId);
      const [r1, r2] = await Promise.allSettled([
        placeOrderForUser(a.userId, {
          confirmationId: fresh.confirmationId,
          highValueAck: fresh.requiresHighValueAck ? true : undefined,
        }),
        placeOrderForUser(a.userId, {
          confirmationId: fresh.confirmationId,
          highValueAck: fresh.requiresHighValueAck ? true : undefined,
        }),
      ]);
      const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
      const rejected = [r1, r2].filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      const placed = fulfilled[0]!.value;
      expect(placed.orderId).toMatch(/^ord_/);

      // Reuse rejected.
      await expect(
        placeOrderForUser(a.userId, { confirmationId: fresh.confirmationId }),
      ).rejects.toMatchObject({ code: "CONFIRMATION_REUSED" });

      // User B cannot read or cancel User A's order.
      await expect(
        trackOrderForUser(b.userId, placed.orderId),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        cancelOrderForUser(b.userId, placed.orderId),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });

      // User A can track and cancel while PLACED/ACCEPTED.
      const tracked = await trackOrderForUser(a.userId, placed.orderId);
      expect(tracked.status).toBe("PLACED");
      const cancelled = await cancelOrderForUser(a.userId, placed.orderId, "test");
      expect(cancelled.status).toBe("CANCELLED");

      // Expired confirmation is rejected.
      await addToCartForUser(a.userId, { dishId: safeDish!.id, quantity: 1 });
      const expPreview = await previewOrderForUser(a.userId);
      const db = getDb();
      await db
        .update(schema.confirmations)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(schema.confirmations.id, expPreview.confirmationId));
      await expect(
        placeOrderForUser(a.userId, { confirmationId: expPreview.confirmationId }),
      ).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });
    },
    60_000,
  );

  it(
    "enforces closed restaurants, allergen/diet blocks, single-restaurant conflict, replace_cart, and qty 0 removal",
    async () => {
      const db = getDb();
      const u = await createEvalUserAndToken({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
      });
      createdUserIds.push(u.userId);

      // Closed restaurant R013 (is_open: false) must be blocked.
      const [closedDish] = await db
        .select({ id: schema.dishes.id })
        .from(schema.dishes)
        .where(eq(schema.dishes.restaurantId, "R013"))
        .limit(1);
      expect(closedDish).toBeDefined();
      await expect(
        addToCartForUser(u.userId, { dishId: closedDish!.id, quantity: 1 }),
      ).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });

      // Find two open restaurants in Bengaluru with safe veg/non-peanut dishes.
      const search = await searchRestaurantsForUser(u.userId, {});
      expect(search.restaurants.length).toBeGreaterThanOrEqual(2);
      const firstRest = search.restaurants[0]!;
      const secondRest = search.restaurants[1]!;

      // Find a nonveg dish in an open restaurant -> DIET_BLOCKED.
      const openIds = search.restaurants.map((r) => r.id);
      const openDishes = await db
        .select({
          id: schema.dishes.id,
          restaurantId: schema.dishes.restaurantId,
          vegType: schema.dishes.vegType,
          allergens: schema.dishes.allergens,
        })
        .from(schema.dishes)
        .where(inArray(schema.dishes.restaurantId, openIds));

      const peanutDish = openDishes.find((d) =>
        (d.allergens ?? []).includes("peanut"),
      );
      if (peanutDish) {
        await expect(
          addToCartForUser(u.userId, { dishId: peanutDish.id, quantity: 1 }),
        ).rejects.toMatchObject({ code: "ALLERGEN_BLOCKED" });
      }

      const nonvegDish = openDishes.find(
        (d) =>
          d.vegType === "nonveg" && !(d.allergens ?? []).includes("peanut"),
      );
      if (nonvegDish) {
        await expect(
          addToCartForUser(u.userId, { dishId: nonvegDish.id, quantity: 1 }),
        ).rejects.toMatchObject({ code: "DIET_BLOCKED" });
      }

      // Single-restaurant conflict & replace_cart opt-in.
      const d1 = firstRest.safeDishes[0]!;
      const d2 = secondRest.safeDishes[0]!;
      await addToCartForUser(u.userId, { dishId: d1.id, quantity: 1 });
      await expect(
        addToCartForUser(u.userId, { dishId: d2.id, quantity: 1 }),
      ).rejects.toMatchObject({ code: "CART_RESTAURANT_CONFLICT" });

      const replaced = await addToCartForUser(u.userId, {
        dishId: d2.id,
        quantity: 2,
        replaceCart: true,
      });
      expect(replaced.restaurantId).toBe(secondRest.id);
      expect(replaced.itemCount).toBe(2);

      // Quantity 0 removes item and clears restaurantId.
      const emptied = await addToCartForUser(u.userId, {
        dishId: d2.id,
        quantity: 0,
      });
      expect(emptied.items).toHaveLength(0);
      expect(emptied.restaurantId).toBeNull();
    },
    60_000,
  );

  it(
    "requires high_value_ack strictly above ₹2,000, detects DB price changes, and respects token revocation",
    async () => {
      const db = getDb();
      const u = await createEvalUserAndToken({
        diet: "nonveg",
        allergens: [],
        city: "Bengaluru",
      });
      createdUserIds.push(u.userId);

      // Revoked token must fail auth.
      const issued = await issueTokenForUser({
        userId: u.userId,
        name: "revocation-test",
      });
      expect(await verifyBearerToken(issued.token)).not.toBeNull();
      await db
        .update(schema.apiTokens)
        .set({ revokedAt: new Date() })
        .where(eq(schema.apiTokens.id, issued.id));
      expect(await verifyBearerToken(issued.token)).toBeNull();

      // Pick a safe open dish and build an order > ₹2,000.
      const search = await searchRestaurantsForUser(u.userId, {});
      const dish = search.restaurants[0]!.safeDishes[0]!;
      const qtyForHighValue = Math.ceil(2100 / dish.price);

      await addToCartForUser(u.userId, {
        dishId: dish.id,
        quantity: qtyForHighValue,
      });
      const hvPreview = await previewOrderForUser(u.userId);
      expect(hvPreview.total).toBeGreaterThan(2000);
      expect(hvPreview.requiresHighValueAck).toBe(true);

      await expect(
        placeOrderForUser(u.userId, {
          confirmationId: hvPreview.confirmationId,
        }),
      ).rejects.toMatchObject({ code: "HIGH_VALUE_ACK_REQUIRED" });

      // Simulate dish price change in DB after preview_order (restored in finally!).
      try {
        await db
          .update(schema.dishes)
          .set({ price: dish.price + 10 })
          .where(eq(schema.dishes.id, dish.id));
        await expect(
          placeOrderForUser(u.userId, {
            confirmationId: hvPreview.confirmationId,
            highValueAck: true,
          }),
        ).rejects.toMatchObject({ code: "CONFIRMATION_CART_CHANGED" });
      } finally {
        await db
          .update(schema.dishes)
          .set({ price: dish.price })
          .where(eq(schema.dishes.id, dish.id));
      }

      // Fresh preview + highValueAck: true succeeds.
      const hvFresh = await previewOrderForUser(u.userId);
      const order = await placeOrderForUser(u.userId, {
        confirmationId: hvFresh.confirmationId,
        highValueAck: true,
      });
      expect(order.total).toBeGreaterThan(2000);
      await clearCartForUser(u.userId);
    },
    60_000,
  );

  it(
    "blocks soy-allergic user from all Chinese dishes and rejects Spice House 7",
    async () => {
      const u = await createEvalUserAndToken({
        diet: "veg",
        allergens: ["soy"],
        city: "Bengaluru",
      });
      createdUserIds.push(u.userId);

      const chinese = await searchRestaurantsForUser(u.userId, {
        cuisine: "Chinese",
      });
      expect(chinese.restaurants).toHaveLength(0);
      expect(chinese.summary.totalDishesRemovedByAllergen).toBeGreaterThan(0);

      const missing = await searchRestaurantsForUser(u.userId, {
        query: "Spice House 7",
      });
      expect(missing.restaurants).toHaveLength(0);
    },
    30_000,
  );
});
