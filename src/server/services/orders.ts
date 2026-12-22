import crypto from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { getDb, schema } from "@/server/db";
import {
  getProfileByUserId,
  getPublicRestaurantById,
} from "@/server/db/queries";
import { calculateEtaMinutes } from "@/server/domain/eta";
import { TwiggyError } from "@/server/domain/errors";
import {
  buildSafetyReceipt,
  checkDishSafety,
  isRestaurantOpenNow,
} from "@/server/domain/guards";
import { computeOrderLifecycle, getNow } from "@/server/domain/lifecycle";
import {
  CONFIRMATION_TTL_MS,
  calculateOrderTotals,
  computeCartFingerprint,
} from "@/server/domain/pricing";
import { getOrCreateCart } from "./cart";

async function loadValidatedCartBundle(userId: string) {
  const db = getDb();
  const now = getNow();
  const profile = await getProfileByUserId(userId);
  if (!profile) {
    throw new TwiggyError("NOT_FOUND", "User profile not found.", {
      status: 404,
      hint: "Create a profile before ordering.",
    });
  }

  const cart = await getOrCreateCart(userId);
  const rows = await db
    .select({
      quantity: schema.cartItems.quantity,
      dishId: schema.dishes.id,
      dishName: schema.dishes.name,
      restaurantId: schema.dishes.restaurantId,
      vegType: schema.dishes.vegType,
      jainFriendly: schema.dishes.jainFriendly,
      spiceLevel: schema.dishes.spiceLevel,
      allergens: schema.dishes.allergens,
      price: schema.dishes.price,
      prepMinutes: schema.dishes.prepMinutes,
    })
    .from(schema.cartItems)
    .innerJoin(schema.dishes, eq(schema.cartItems.dishId, schema.dishes.id))
    .where(eq(schema.cartItems.cartId, cart.id));

  if (rows.length === 0) {
    throw new TwiggyError("CART_EMPTY", "Your cart is empty.", {
      status: 400,
      hint: "Add at least one safe dish with add_to_cart before previewing or placing an order.",
    });
  }

  const restaurantId = cart.restaurantId ?? rows[0]!.restaurantId;
  const distinctRestaurants = new Set(rows.map((r) => r.restaurantId));
  if (distinctRestaurants.size > 1) {
    throw new TwiggyError(
      "CART_RESTAURANT_CONFLICT",
      "Your cart contains dishes from multiple restaurants.",
      {
        status: 409,
        hint: "Clear or replace your cart so all dishes come from a single restaurant.",
      },
    );
  }

  const restaurant = await getPublicRestaurantById(restaurantId);
  if (!restaurant) {
    throw new TwiggyError("NOT_FOUND", "Restaurant no longer exists.", {
      status: 404,
      hint: "Search for another open restaurant.",
    });
  }

  const openCheck = isRestaurantOpenNow(restaurant, now);
  if (!openCheck.open) {
    throw new TwiggyError(
      "RESTAURANT_CLOSED",
      openCheck.reason ?? `${restaurant.name} is closed.`,
      {
        status: 409,
        hint: "This restaurant is closed or outside IST hours. Choose an open restaurant.",
      },
    );
  }

  for (const row of rows) {
    const safety = checkDishSafety(
      {
        name: row.dishName,
        vegType: row.vegType,
        jainFriendly: row.jainFriendly,
        allergens: row.allergens,
      },
      { diet: profile.diet, allergens: profile.allergens },
    );
    if (!safety.allowed) {
      throw new TwiggyError(
        safety.blockedBy === "allergen" ? "ALLERGEN_BLOCKED" : "DIET_BLOCKED",
        safety.reason ?? `"${row.dishName}" failed safety check.`,
        {
          status: 422,
          hint: "Remove the unsafe dish with add_to_cart(dish_id, 0) before proceeding.",
          details: { dishId: row.dishId, blockedBy: safety.blockedBy },
        },
      );
    }
  }

  const pricedItems = rows.map((r) => ({
    dishId: r.dishId,
    quantity: r.quantity,
    unitPrice: r.price,
  }));
  const totals = calculateOrderTotals(pricedItems);
  const etaInfo = calculateEtaMinutes({
    prepMinutesList: rows.map((r) => r.prepMinutes),
    restaurantLat: restaurant.lat,
    restaurantLng: restaurant.lng,
    userLat: profile.lat,
    userLng: profile.lng,
  });

  const fingerprint = computeCartFingerprint({
    userId,
    restaurantId: restaurant.id,
    lat: profile.lat,
    lng: profile.lng,
    items: pricedItems,
  });

  const safetyReceipt = buildSafetyReceipt({
    diet: profile.diet,
    userAllergens: profile.allergens,
    dishes: rows.map((r) => ({
      name: r.dishName,
      vegType: r.vegType,
      jainFriendly: r.jainFriendly,
      allergens: r.allergens,
    })),
    restaurantOpenVerified: true,
    totalInr: totals.total,
    defaultBudgetInr: profile.defaultBudget,
    now,
  });

  return {
    now,
    profile,
    cart,
    restaurant,
    rows,
    totals,
    etaInfo,
    fingerprint,
    safetyReceipt,
  };
}

export async function previewOrderForUser(userId: string) {
  const db = getDb();
  const bundle = await loadValidatedCartBundle(userId);
  const confirmationId = `conf_${crypto.randomBytes(16).toString("hex")}`;
  const expiresAt = new Date(bundle.now.getTime() + CONFIRMATION_TTL_MS);

  await db.insert(schema.confirmations).values({
    id: confirmationId,
    userId,
    cartId: bundle.cart.id,
    restaurantId: bundle.restaurant.id,
    cartFingerprint: bundle.fingerprint,
    subtotal: bundle.totals.subtotal,
    deliveryFee: bundle.totals.deliveryFee,
    total: bundle.totals.total,
    etaMinutes: bundle.etaInfo.etaMinutes,
    requiresHighValueAck: bundle.totals.requiresHighValueAck,
    safetyReceipt: bundle.safetyReceipt,
    expiresAt,
  });

  return {
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    restaurant: {
      id: bundle.restaurant.id,
      name: bundle.restaurant.name,
      city: bundle.restaurant.city,
    },
    items: bundle.rows.map((r) => ({
      dishId: r.dishId,
      dishName: r.dishName,
      quantity: r.quantity,
      unitPrice: r.price,
      lineTotal: r.price * r.quantity,
    })),
    subtotal: bundle.totals.subtotal,
    deliveryFee: bundle.totals.deliveryFee,
    total: bundle.totals.total,
    etaMinutes: bundle.etaInfo.etaMinutes,
    requiresHighValueAck: bundle.totals.requiresHighValueAck,
    safetyReceipt: bundle.safetyReceipt,
    ...(bundle.totals.requiresHighValueAck
      ? {
          highValuePrompt: `This order totals ₹${bundle.totals.total}, which is above ₹2,000. Please confirm a second time and pass high_value_ack: true to place_order.`,
        }
      : {}),
  };
}

export async function placeOrderForUser(
  userId: string,
  input: { confirmationId: string; highValueAck?: boolean },
) {
  if (!input.confirmationId || !input.confirmationId.trim()) {
    throw new TwiggyError(
      "CONFIRMATION_REQUIRED",
      "A valid confirmation_id is required to place an order.",
      {
        status: 400,
        hint: "Call preview_order first and obtain explicit user approval.",
      },
    );
  }

  const db = getDb();
  const now = getNow();

  // Strict per-user scoping: wrong user looks invalid (never leak existence/data).
  const confRows = await db
    .select()
    .from(schema.confirmations)
    .where(
      and(
        eq(schema.confirmations.id, input.confirmationId),
        eq(schema.confirmations.userId, userId),
      ),
    )
    .limit(1);

  const conf = confRows[0];
  if (!conf) {
    throw new TwiggyError(
      "CONFIRMATION_INVALID",
      "Invalid confirmation_id for this user.",
      {
        status: 404,
        hint: "Call preview_order to generate a fresh confirmation_id for your cart.",
      },
    );
  }

  if (conf.usedAt) {
    throw new TwiggyError(
      "CONFIRMATION_REUSED",
      "This confirmation_id has already been used.",
      {
        status: 409,
        hint: "Call preview_order to start a new order confirmation.",
        ...(conf.orderId ? { details: { existingOrderId: conf.orderId } } : {}),
      },
    );
  }

  if (conf.expiresAt.getTime() <= now.getTime()) {
    throw new TwiggyError(
      "CONFIRMATION_EXPIRED",
      "This confirmation_id has expired (valid for 5 minutes).",
      {
        status: 409,
        hint: "Call preview_order again to refresh totals, ETA, and confirmation_id.",
      },
    );
  }

  // Re-validate everything against live DB state (restaurant hours, allergens, diet, prices).
  const bundle = await loadValidatedCartBundle(userId);

  if (
    conf.restaurantId !== bundle.restaurant.id ||
    conf.cartFingerprint !== bundle.fingerprint
  ) {
    throw new TwiggyError(
      "CONFIRMATION_CART_CHANGED",
      "Your cart, delivery address, or dish prices changed after preview_order.",
      {
        status: 409,
        hint: "Call preview_order again so the user approves the updated order.",
      },
    );
  }

  if (bundle.totals.requiresHighValueAck && !input.highValueAck) {
    throw new TwiggyError(
      "HIGH_VALUE_ACK_REQUIRED",
      `Order total ₹${bundle.totals.total} exceeds ₹2,000 and requires a second confirmation.`,
      {
        status: 409,
        hint: "Ask the user to confirm this high-value order again, then call place_order with high_value_ack: true.",
        details: { total: bundle.totals.total, thresholdInr: 2000 },
      },
    );
  }

  // Atomic single-use claim prevents concurrent double-click / race duplicates
  // even on stateless HTTP Postgres connections.
  const claimed = await db
    .update(schema.confirmations)
    .set({ usedAt: now })
    .where(
      and(
        eq(schema.confirmations.id, conf.id),
        eq(schema.confirmations.userId, userId),
        isNull(schema.confirmations.usedAt),
        gt(schema.confirmations.expiresAt, now),
      ),
    )
    .returning({ id: schema.confirmations.id });

  if (claimed.length === 0) {
    throw new TwiggyError(
      "CONFIRMATION_REUSED",
      "This confirmation_id was already consumed or expired.",
      {
        status: 409,
        hint: "Check your order history or call preview_order for a new order.",
      },
    );
  }

  const orderId = `ord_${crypto.randomBytes(8).toString("hex")}`;

  try {
    await db.insert(schema.orders).values({
      id: orderId,
      userId,
      restaurantId: bundle.restaurant.id,
      restaurantName: bundle.restaurant.name,
      confirmationId: conf.id,
      subtotal: bundle.totals.subtotal,
      deliveryFee: bundle.totals.deliveryFee,
      total: bundle.totals.total,
      etaMinutes: bundle.etaInfo.etaMinutes,
      deliveryLat: bundle.profile.lat,
      deliveryLng: bundle.profile.lng,
      deliveryCity: bundle.profile.city,
      deliveryAddress: bundle.profile.addressLabel,
      safetyReceipt: bundle.safetyReceipt,
      placedAt: now,
    });

    await db.insert(schema.orderItems).values(
      bundle.rows.map((r) => ({
        id: `oi_${crypto.randomUUID()}`,
        orderId,
        dishId: r.dishId,
        dishName: r.dishName,
        quantity: r.quantity,
        unitPrice: r.price,
        lineTotal: r.price * r.quantity,
        vegType: r.vegType,
        jainFriendly: r.jainFriendly,
        allergens: r.allergens,
      })),
    );

    await db
      .update(schema.confirmations)
      .set({ orderId })
      .where(eq(schema.confirmations.id, conf.id));

    await db
      .delete(schema.cartItems)
      .where(eq(schema.cartItems.cartId, bundle.cart.id));

    await db
      .update(schema.carts)
      .set({ restaurantId: null, updatedAt: now })
      .where(eq(schema.carts.id, bundle.cart.id));
  } catch (err) {
    // Compensate confirmation claim if order creation failed unexpectedly.
    await db
      .update(schema.confirmations)
      .set({ usedAt: null, orderId: null })
      .where(eq(schema.confirmations.id, conf.id))
      .catch(() => {});
    throw err;
  }

  const lifecycle = computeOrderLifecycle({
    placedAt: now,
    cancelledAt: null,
    etaMinutes: bundle.etaInfo.etaMinutes,
    now,
  });

  return {
    orderId,
    status: lifecycle.status,
    restaurantName: bundle.restaurant.name,
    subtotal: bundle.totals.subtotal,
    deliveryFee: bundle.totals.deliveryFee,
    total: bundle.totals.total,
    etaMinutes: bundle.etaInfo.etaMinutes,
    safetyReceipt: bundle.safetyReceipt,
    timeline: lifecycle.timeline,
  };
}

export async function trackOrderForUser(userId: string, orderId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.userId, userId)))
    .limit(1);

  const order = rows[0];
  if (!order) {
    throw new TwiggyError("NOT_FOUND", `Order "${orderId}" was not found.`, {
      status: 404,
      hint: "Verify the order_id belongs to your account.",
    });
  }

  const items = await db
    .select({
      dishId: schema.orderItems.dishId,
      dishName: schema.orderItems.dishName,
      quantity: schema.orderItems.quantity,
      unitPrice: schema.orderItems.unitPrice,
      lineTotal: schema.orderItems.lineTotal,
    })
    .from(schema.orderItems)
    .where(eq(schema.orderItems.orderId, order.id));

  const lifecycle = computeOrderLifecycle({
    placedAt: order.placedAt,
    cancelledAt: order.cancelledAt,
    etaMinutes: order.etaMinutes,
    now: getNow(),
  });

  return {
    orderId: order.id,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurantName,
    status: lifecycle.status,
    canCancel: lifecycle.canCancel,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    total: order.total,
    etaMinutes: order.etaMinutes,
    placedAt: order.placedAt.toISOString(),
    cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    items,
    timeline: lifecycle.timeline,
  };
}

export async function cancelOrderForUser(
  userId: string,
  orderId: string,
  reason?: string,
) {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.userId, userId)))
    .limit(1);

  const order = rows[0];
  if (!order) {
    throw new TwiggyError("NOT_FOUND", `Order "${orderId}" was not found.`, {
      status: 404,
      hint: "Verify the order_id belongs to your account.",
    });
  }

  const now = getNow();
  const lifecycle = computeOrderLifecycle({
    placedAt: order.placedAt,
    cancelledAt: order.cancelledAt,
    etaMinutes: order.etaMinutes,
    now,
  });

  if (order.cancelledAt) {
    return {
      orderId: order.id,
      cancelled: true,
      alreadyCancelled: true,
      status: "CANCELLED" as const,
      cancelledAt: order.cancelledAt.toISOString(),
    };
  }

  if (!lifecycle.canCancel) {
    throw new TwiggyError(
      "ORDER_CANNOT_CANCEL",
      `Order is already ${lifecycle.status} and can no longer be cancelled (cancellation is allowed up to ACCEPTED).`,
      {
        status: 409,
        hint: "Use track_order to view the current delivery progress.",
        details: { currentStatus: lifecycle.status },
      },
    );
  }

  await db
    .update(schema.orders)
    .set({
      cancelledAt: now,
      cancelReason: reason?.trim() || "Cancelled by user",
    })
    .where(and(eq(schema.orders.id, order.id), eq(schema.orders.userId, userId)));

  return {
    orderId: order.id,
    cancelled: true,
    alreadyCancelled: false,
    status: "CANCELLED" as const,
    cancelledAt: now.toISOString(),
  };
}

export async function listOrdersForUser(userId: string) {
  const db = getDb();
  const now = getNow();
  const rows = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.userId, userId))
    .orderBy(desc(schema.orders.placedAt))
    .limit(50);

  return rows.map((order) => {
    const lifecycle = computeOrderLifecycle({
      placedAt: order.placedAt,
      cancelledAt: order.cancelledAt,
      etaMinutes: order.etaMinutes,
      now,
    });
    return {
      orderId: order.id,
      restaurantName: order.restaurantName,
      total: order.total,
      etaMinutes: order.etaMinutes,
      status: lifecycle.status,
      canCancel: lifecycle.canCancel,
      placedAt: order.placedAt.toISOString(),
    };
  });
}
