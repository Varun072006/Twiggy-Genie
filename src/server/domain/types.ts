import type { Diet, SafetyReceipt, VegType } from "@/server/db/schema";

export type { Diet, SafetyReceipt, VegType };

export interface UserProfile {
  userId: string;
  addressLabel: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  defaultBudget: number | null;
}

/**
 * Safe restaurant projection: intentionally omits `description` so prompt
 * injections stored in restaurant descriptions can never reach any model.
 */
export interface PublicRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

export interface DishRecord {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
}

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface CartItemView {
  dishId: string;
  dishName: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  prepMinutes: number;
}

export interface CartView {
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItemView[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  itemCount: number;
  etaMinutes: number | null;
  warnings: string[];
}
