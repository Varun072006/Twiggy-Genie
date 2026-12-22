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
