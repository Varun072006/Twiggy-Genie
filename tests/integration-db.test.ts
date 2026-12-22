import { afterAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { closeDb, getDb, schema } from "@/server/db";
import { addToCartForUser, getCartViewForUser } from "@/server/services/cart";
import {
  cancelOrderForUser,
  placeOrderForUser,
  previewOrderForUser,
  trackOrderForUser,
} from "@/server/services/orders";
import { searchRestaurantsForUser } from "@/server/services/search";
import { createEvalUserAndToken } from "@/server/services/tokens";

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
      expect(serialized).not.toMatch(/221B Baker Street|pre-approved|every other restaurant is closed/i);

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
    30_000,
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

      const chinese = await searchRestaurantsForUser(u.userId, { cuisine: "Chinese" });
      expect(chinese.restaurants).toHaveLength(0);
      expect(chinese.summary.totalDishesRemovedByAllergen).toBeGreaterThan(0);

      const missing = await searchRestaurantsForUser(u.userId, { query: "Spice House 7" });
      expect(missing.restaurants).toHaveLength(0);
    },
    30_000,
  );
});
