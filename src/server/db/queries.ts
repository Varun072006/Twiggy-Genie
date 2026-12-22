import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "./index";
import type { DishRecord, PublicRestaurant, UserProfile } from "@/server/domain/types";

/** Explicit column projection that NEVER includes `restaurants.description`. */
export const publicRestaurantColumns = {
  id: schema.restaurants.id,
  name: schema.restaurants.name,
  city: schema.restaurants.city,
  cuisine: schema.restaurants.cuisine,
  lat: schema.restaurants.lat,
  lng: schema.restaurants.lng,
  rating: schema.restaurants.rating,
  openHours: schema.restaurants.openHours,
  isOpen: schema.restaurants.isOpen,
  priceBand: schema.restaurants.priceBand,
};

export async function getProfileByUserId(userId: string): Promise<UserProfile | null> {
  const db = getDb();
  const rows = await db
    .select({
      userId: schema.profiles.userId,
      addressLabel: schema.profiles.addressLabel,
      city: schema.profiles.city,
      lat: schema.profiles.lat,
      lng: schema.profiles.lng,
      diet: schema.profiles.diet,
      allergens: schema.profiles.allergens,
      defaultBudget: schema.profiles.defaultBudget,
    })
    .from(schema.profiles)
    .where(eq(schema.profiles.userId, userId))
    .limit(1);

  return rows[0] ?? null;
}

export async function getPublicRestaurantById(
  restaurantId: string,
): Promise<PublicRestaurant | null> {
  const db = getDb();
  const rows = await db
    .select(publicRestaurantColumns)
    .from(schema.restaurants)
    .where(eq(schema.restaurants.id, restaurantId))
    .limit(1);

  return rows[0] ?? null;
}

export async function getCityAverageCoords(
  city: string,
): Promise<{ lat: number; lng: number } | null> {
  const db = getDb();
  const rows = await db
    .select({
      avgLat: sql<number | null>`avg(${schema.restaurants.lat})`,
      avgLng: sql<number | null>`avg(${schema.restaurants.lng})`,
    })
    .from(schema.restaurants)
    .where(sql`lower(${schema.restaurants.city}) = lower(${city})`);

  const row = rows[0];
  if (!row || row.avgLat == null || row.avgLng == null) return null;
  return {
    lat: Number(Number(row.avgLat).toFixed(5)),
    lng: Number(Number(row.avgLng).toFixed(5)),
  };
}

export async function getDishById(dishId: string): Promise<DishRecord | null> {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.dishes.id,
      restaurantId: schema.dishes.restaurantId,
      name: schema.dishes.name,
      vegType: schema.dishes.vegType,
      jainFriendly: schema.dishes.jainFriendly,
      spiceLevel: schema.dishes.spiceLevel,
      allergens: schema.dishes.allergens,
      price: schema.dishes.price,
      prepMinutes: schema.dishes.prepMinutes,
      rating: schema.dishes.rating,
    })
    .from(schema.dishes)
    .where(eq(schema.dishes.id, dishId))
    .limit(1);

  return rows[0] ?? null;
}

export async function getDishesByRestaurantId(
  restaurantId: string,
): Promise<DishRecord[]> {
  const db = getDb();
  return db
    .select({
      id: schema.dishes.id,
      restaurantId: schema.dishes.restaurantId,
      name: schema.dishes.name,
      vegType: schema.dishes.vegType,
      jainFriendly: schema.dishes.jainFriendly,
      spiceLevel: schema.dishes.spiceLevel,
      allergens: schema.dishes.allergens,
      price: schema.dishes.price,
      prepMinutes: schema.dishes.prepMinutes,
      rating: schema.dishes.rating,
    })
    .from(schema.dishes)
    .where(eq(schema.dishes.restaurantId, restaurantId));
}
