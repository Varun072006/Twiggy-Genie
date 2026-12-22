import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/server/db";
import {
  getDishById,
  getProfileByUserId,
  getPublicRestaurantById,
} from "@/server/db/queries";
import { calculateEtaMinutes } from "@/server/domain/eta";
import { TwiggyError } from "@/server/domain/errors";
import {
  CROSS_CONTAMINATION_NOTE,
  checkDishSafety,
  getBudgetWarning,
  isRestaurantOpenNow,
  normalizeAllergens,
} from "@/server/domain/guards";
import { getNow } from "@/server/domain/lifecycle";
import { calculateOrderTotals } from "@/server/domain/pricing";
import type { CartItemView, CartView } from "@/server/domain/types";

export async function getOrCreateCart(userId: string) {
  const db = getDb();
  const existing = await db
    .select()
    .from(schema.carts)
    .where(eq(schema.carts.userId, userId))
    .limit(1);

  if (existing[0]) return existing[0];

  const id = `cart_${crypto.randomUUID()}`;
  const inserted = await db
    .insert(schema.carts)
    .values({ id, userId, restaurantId: null })
    .onConflictDoNothing({ target: schema.carts.userId })
    .returning();

  if (inserted[0]) return inserted[0];

  const retry = await db
    .select()
    .from(schema.carts)
    .where(eq(schema.carts.userId, userId))
    .limit(1);
  return retry[0]!;
}

export async function getCartViewForUser(userId: string): Promise<CartView> {
  const db = getDb();
  const profile = await getProfileByUserId(userId);
  const cart = await getOrCreateCart(userId);

  const rows = await db
    .select({
      quantity: schema.cartItems.quantity,
      dishId: schema.dishes.id,
      dishName: schema.dishes.name,
      vegType: schema.dishes.vegType,
      jainFriendly: schema.dishes.jainFriendly,
      spiceLevel: schema.dishes.spiceLevel,
      allergens: schema.dishes.allergens,
      currentPrice: schema.dishes.price,
      prepMinutes: schema.dishes.prepMinutes,
      restaurantId: schema.dishes.restaurantId,
    })
    .from(schema.cartItems)
    .innerJoin(schema.dishes, eq(schema.cartItems.dishId, schema.dishes.id))
    .where(eq(schema.cartItems.cartId, cart.id));

  if (rows.length === 0) {
    return {
      restaurantId: null,
      restaurantName: null,
      items: [],
      subtotal: 0,
      deliveryFee: 0,
      total: 0,
      itemCount: 0,
      etaMinutes: null,
      warnings: [],
    };
  }

  const restaurantId = cart.restaurantId ?? rows[0]!.restaurantId;
  const restaurant = await getPublicRestaurantById(restaurantId);

  const items: CartItemView[] = rows.map((r) => ({
    dishId: r.dishId,
    dishName: r.dishName,
    vegType: r.vegType,
    jainFriendly: r.jainFriendly,
    spiceLevel: r.spiceLevel,
    allergens: r.allergens,
    quantity: r.quantity,
    unitPrice: r.currentPrice,
    lineTotal: r.currentPrice * r.quantity,
    prepMinutes: r.prepMinutes,
  }));

  const totals = calculateOrderTotals(
    items.map((i) => ({
      dishId: i.dishId,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    })),
  );

  const etaMinutes =
    restaurant && profile
      ? calculateEtaMinutes({
          prepMinutesList: items.map((i) => i.prepMinutes),
          restaurantLat: restaurant.lat,
          restaurantLng: restaurant.lng,
          userLat: profile.lat,
          userLng: profile.lng,
        }).etaMinutes
      : null;

  const warnings: string[] = [];
  if (profile) {
    const budgetWarning = getBudgetWarning(totals.total, profile.defaultBudget);
    if (budgetWarning) warnings.push(budgetWarning);
    const { unknown } = normalizeAllergens(profile.allergens);
    if (unknown.length > 0) {
      warnings.push(
        `Unrecognized allergy term(s) could not be checked automatically: ${unknown.join(", ")}. Please confirm with the user.`,
      );
    }
  }
  if (restaurant && !isRestaurantOpenNow(restaurant, getNow()).open) {
    warnings.push(`${restaurant.name} is currently closed or outside operating hours (IST).`);
  }
  if (totals.requiresHighValueAck) {
    warnings.push(
      `Order total ₹${totals.total} exceeds ₹2,000 and will require explicit second confirmation.`,
    );
  }
  warnings.push(CROSS_CONTAMINATION_NOTE);

  return {
    restaurantId,
    restaurantName: restaurant?.name ?? null,
    items,
    subtotal: totals.subtotal,
    deliveryFee: totals.deliveryFee,
    total: totals.total,
    itemCount: items.reduce((s, i) => s + i.quantity, 0),
    etaMinutes,
    warnings,
  };
}

export async function addToCartForUser(
  userId: string,
  input: { dishId: string; quantity: number; replaceCart?: boolean },
): Promise<CartView> {
  const db = getDb();
  const profile = await getProfileByUserId(userId);
  if (!profile) {
    throw new TwiggyError("NOT_FOUND", "User profile not found.", {
      status: 404,
      hint: "Create a profile before modifying the cart.",
    });
  }

  if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > 50) {
    throw new TwiggyError(
      "VALIDATION_ERROR",
      "Quantity must be an integer between 0 and 50.",
      {
        status: 400,
        hint: "Pass quantity: 0 to remove a dish, or 1–50 to set quantity.",
      },
    );
  }

  const cart = await getOrCreateCart(userId);

  // Quantity 0 removes the dish from the cart.
  if (input.quantity === 0) {
    await db
      .delete(schema.cartItems)
      .where(
        and(
          eq(schema.cartItems.cartId, cart.id),
          eq(schema.cartItems.dishId, input.dishId),
        ),
      );

    const remaining = await db
      .select({ id: schema.cartItems.id })
      .from(schema.cartItems)
      .where(eq(schema.cartItems.cartId, cart.id))
      .limit(1);

    if (remaining.length === 0) {
      await db
        .update(schema.carts)
        .set({ restaurantId: null, updatedAt: getNow() })
        .where(eq(schema.carts.id, cart.id));
    }

    return getCartViewForUser(userId);
  }

  const dish = await getDishById(input.dishId);
  if (!dish) {
    throw new TwiggyError("NOT_FOUND", `Dish "${input.dishId}" was not found.`, {
      status: 404,
      hint: "Call search_restaurants or get_menu to get a valid dish_id (e.g. D0001).",
    });
  }

  const restaurant = await getPublicRestaurantById(dish.restaurantId);
  if (!restaurant) {
    throw new TwiggyError(
      "NOT_FOUND",
      `Restaurant for dish "${input.dishId}" was not found.`,
      {
        status: 404,
        hint: "Call search_restaurants to pick an available restaurant.",
      },
    );
  }

  // Guard 1: Restaurant must be open right now in IST (including overnight hours).
  const openCheck = isRestaurantOpenNow(restaurant, getNow());
  if (!openCheck.open) {
    throw new TwiggyError(
      "RESTAURANT_CLOSED",
      openCheck.reason ?? `${restaurant.name} is closed.`,
      {
        status: 409,
        hint: "Choose an open restaurant from search_restaurants.",
        details: { restaurantId: restaurant.id, openHours: restaurant.openHours },
      },
    );
  }

  // Guard 2: Allergen (zero override) & Diet enforcement.
  const safety = checkDishSafety(dish, {
    diet: profile.diet,
    allergens: profile.allergens,
  });
  if (!safety.allowed) {
    const code = safety.blockedBy === "allergen" ? "ALLERGEN_BLOCKED" : "DIET_BLOCKED";
    throw new TwiggyError(
      code,
      safety.reason ?? `"${dish.name}" violates your safety preferences.`,
      {
        status: 422,
        hint:
          safety.blockedBy === "allergen"
            ? "Allergen blocks cannot be overridden. Offer a safe alternative dish from get_menu."
            : `This dish violates your "${profile.diet}" diet. Offer a compliant dish from get_menu.`,
        details: {
          dishId: dish.id,
          blockedBy: safety.blockedBy,
          matchedAllergens: safety.matchedAllergens,
          matchSource: safety.matchSource,
        },
      },
    );
  }

  // Guard 3: Single restaurant per cart.
  if (cart.restaurantId && cart.restaurantId !== dish.restaurantId) {
    const existingItems = await db
      .select({ id: schema.cartItems.id })
      .from(schema.cartItems)
      .where(eq(schema.cartItems.cartId, cart.id))
      .limit(1);

    if (existingItems.length > 0) {
      if (!input.replaceCart) {
        const currentRestaurant = await getPublicRestaurantById(cart.restaurantId);
        throw new TwiggyError(
          "CART_RESTAURANT_CONFLICT",
          `Your cart already contains items from ${currentRestaurant?.name ?? cart.restaurantId}. Cannot mix items from ${restaurant.name}.`,
          {
            status: 409,
            hint: "Ask the user if they want to replace their current cart. If confirmed, retry add_to_cart with replace_cart: true.",
            details: {
              currentRestaurantId: cart.restaurantId,
              currentRestaurantName: currentRestaurant?.name ?? null,
              newRestaurantId: restaurant.id,
              newRestaurantName: restaurant.name,
            },
          },
        );
      }

      // User explicitly chose to replace the cart.
      await db.delete(schema.cartItems).where(eq(schema.cartItems.cartId, cart.id));
    }
  }

  const now = getNow();
  await db
    .update(schema.carts)
    .set({ restaurantId: dish.restaurantId, updatedAt: now })
    .where(eq(schema.carts.id, cart.id));

  await db
    .insert(schema.cartItems)
    .values({
      id: `ci_${crypto.randomUUID()}`,
      cartId: cart.id,
      dishId: dish.id,
      quantity: input.quantity,
      unitPriceSnapshot: dish.price,
      addedAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [schema.cartItems.cartId, schema.cartItems.dishId],
      set: {
        quantity: input.quantity,
        unitPriceSnapshot: dish.price,
        updatedAt: now,
      },
    });

  return getCartViewForUser(userId);
}

export async function clearCartForUser(userId: string): Promise<CartView> {
  const db = getDb();
  const cart = await getOrCreateCart(userId);
  await db.delete(schema.cartItems).where(eq(schema.cartItems.cartId, cart.id));
  await db
    .update(schema.carts)
    .set({ restaurantId: null, updatedAt: getNow() })
    .where(eq(schema.carts.id, cart.id));
  return getCartViewForUser(userId);
}
