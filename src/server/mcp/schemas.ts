import { z } from "zod";

export const searchRestaurantsInputSchema = z.object({
  query: z
    .string()
    .max(120)
    .optional()
    .describe("Dish name, restaurant name, or keyword (e.g. 'biryani', 'dosa')."),
  cuisine: z
    .string()
    .max(60)
    .optional()
    .describe(
      "Cuisine filter (e.g. South Indian, North Indian, Chinese, Biryani, Street Food, Healthy, Desserts, Seafood).",
    ),
  max_price: z
    .number()
    .int()
    .positive()
    .max(10000)
    .optional()
    .describe("Hard maximum dish price in INR (for explicit 'under ₹X' requests)."),
  min_rating: z
    .number()
    .min(0)
    .max(5)
    .optional()
    .describe("Minimum restaurant rating (0 to 5)."),
  max_eta: z
    .number()
    .int()
    .positive()
    .max(180)
    .optional()
    .describe("Maximum estimated delivery time in minutes."),
  veg: z
    .boolean()
    .optional()
    .describe("When true, return only veg dishes (on top of user profile diet)."),
  min_spice: z
    .number()
    .int()
    .min(0)
    .max(5)
    .optional()
    .describe("Minimum spice level (0 = no spice to 5 = very spicy)."),
});

export const getMenuInputSchema = z.object({
  restaurant_id: z
    .string()
    .min(1)
    .max(40)
    .describe("Restaurant ID from search_restaurants (e.g. 'R001')."),
});

export const addToCartInputSchema = z.object({
  dish_id: z
    .string()
    .min(1)
    .max(40)
    .describe("Dish ID from search_restaurants or get_menu (e.g. 'D0001')."),
  quantity: z
    .number()
    .int()
    .min(0)
    .max(50)
    .describe("Desired quantity for this dish. Pass 0 to remove it from the cart."),
  replace_cart: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      "Set true ONLY after the user confirms replacing items from a different restaurant.",
    ),
});

export const viewCartInputSchema = z.object({});

export const previewOrderInputSchema = z.object({});

export const placeOrderInputSchema = z.object({
  confirmation_id: z
    .string()
    .min(1)
    .max(120)
    .describe("Single-use confirmation_id returned by preview_order (valid 5 minutes)."),
  high_value_ack: z
    .boolean()
    .optional()
    .describe(
      "Required true when the order total is strictly above ₹2,000, confirming a second user approval.",
    ),
});

export const trackOrderInputSchema = z.object({
  order_id: z
    .string()
    .min(1)
    .max(120)
    .describe("Order ID returned by place_order."),
});

export const cancelOrderInputSchema = z.object({
  order_id: z
    .string()
    .min(1)
    .max(120)
    .describe("Order ID to cancel (allowed up to ACCEPTED stage)."),
  reason: z
    .string()
    .max(200)
    .optional()
    .describe("Optional cancellation reason."),
});

// --- Shared Output Sub-Schemas ---

const vegTypeSchema = z.enum(["veg", "egg", "nonveg"]);
const dietSchema = z.enum(["veg", "eggetarian", "jain", "nonveg"]);
const orderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

export const dishOutputSchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  vegType: vegTypeSchema,
  jainFriendly: z.boolean(),
  spiceLevel: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number(),
  prepMinutes: z.number(),
  rating: z.number(),
});

export const safetyReceiptOutputSchema = z.object({
  checkedAt: z.string(),
  diet: dietSchema,
  allergensChecked: z.array(z.string()),
  unknownAllergens: z.array(z.string()),
  allDishesDietSafe: z.boolean(),
  allDishesAllergenSafe: z.boolean(),
  nameCrossCheckPassed: z.boolean(),
  restaurantOpenVerified: z.boolean(),
  budgetWarning: z.string().nullable(),
  highValueThresholdInr: z.number(),
  requiresHighValueAck: z.boolean(),
  crossContaminationNote: z.string(),
});

export const timelineEntryOutputSchema = z.object({
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
  ]),
  at: z.string(),
  reached: z.boolean(),
});

// --- Tool Output Schemas ---

export const searchRestaurantsOutputSchema = z.object({
  city: z.string(),
  diet: z.string(),
  allergensBlocked: z.array(z.string()),
  unknownAllergens: z.array(z.string()),
  restaurants: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      rating: z.number(),
      priceBand: z.number(),
      openHours: z.string(),
      isOpenNow: z.boolean(),
      etaMinutes: z.number(),
      distanceKm: z.number(),
      safeDishes: z.array(dishOutputSchema),
      removedByAllergen: z.number(),
      removedByDiet: z.number(),
      removedByFilter: z.number(),
    }),
  ),
  summary: z.object({
    closedRestaurantsExcluded: z.number(),
    totalDishesRemovedByAllergen: z.number(),
    totalDishesRemovedByDiet: z.number(),
    totalDishesRemovedByFilter: z.number(),
  }),
  crossContaminationNote: z.string(),
  unverifiedAllergenWarning: z.string().optional(),
  message: z.string().optional(),
});

export const getMenuOutputSchema = z.object({
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    rating: z.number(),
    priceBand: z.number(),
    openHours: z.string(),
    isOpenNow: z.boolean(),
    closedReason: z.string().optional(),
    distanceKm: z.number(),
  }),
  allowedDishes: z.array(dishOutputSchema),
  hiddenCount: z.number(),
  hiddenByAllergen: z.number(),
  hiddenByDiet: z.number(),
  unknownAllergens: z.array(z.string()),
  crossContaminationNote: z.string(),
  unverifiedAllergenWarning: z.string().optional(),
});

export const cartViewOutputSchema = z.object({
  restaurantId: z.string().nullable(),
  restaurantName: z.string().nullable(),
  items: z.array(
    z.object({
      dishId: z.string(),
      dishName: z.string(),
      vegType: vegTypeSchema,
      jainFriendly: z.boolean(),
      spiceLevel: z.number(),
      allergens: z.array(z.string()),
      quantity: z.number(),
      unitPrice: z.number(),
      lineTotal: z.number(),
      prepMinutes: z.number(),
    }),
  ),
  subtotal: z.number(),
  deliveryFee: z.number(),
  total: z.number(),
  itemCount: z.number(),
  etaMinutes: z.number().nullable(),
  warnings: z.array(z.string()),
});

export const previewOrderOutputSchema = z.object({
  confirmationId: z.string(),
  expiresAt: z.string(),
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
  }),
  items: z.array(
    z.object({
      dishId: z.string(),
      dishName: z.string(),
      quantity: z.number(),
      unitPrice: z.number(),
      lineTotal: z.number(),
    }),
  ),
  subtotal: z.number(),
  deliveryFee: z.number(),
  total: z.number(),
  etaMinutes: z.number(),
  requiresHighValueAck: z.boolean(),
  safetyReceipt: safetyReceiptOutputSchema,
  highValuePrompt: z.string().optional(),
});

export const placeOrderOutputSchema = z.object({
  orderId: z.string(),
  status: orderStatusSchema,
  restaurantName: z.string(),
  subtotal: z.number(),
  deliveryFee: z.number(),
  total: z.number(),
  etaMinutes: z.number(),
  safetyReceipt: safetyReceiptOutputSchema,
  timeline: z.array(timelineEntryOutputSchema),
});

export const trackOrderOutputSchema = z.object({
  orderId: z.string(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  status: orderStatusSchema,
  canCancel: z.boolean(),
  subtotal: z.number(),
  deliveryFee: z.number(),
  total: z.number(),
  etaMinutes: z.number(),
  placedAt: z.string(),
  cancelledAt: z.string().nullable(),
  items: z.array(
    z.object({
      dishId: z.string(),
      dishName: z.string(),
      quantity: z.number(),
      unitPrice: z.number(),
      lineTotal: z.number(),
    }),
  ),
  timeline: z.array(timelineEntryOutputSchema),
});

export const cancelOrderOutputSchema = z.object({
  orderId: z.string(),
  cancelled: z.boolean(),
  alreadyCancelled: z.boolean(),
  status: z.literal("CANCELLED"),
  cancelledAt: z.string(),
});
