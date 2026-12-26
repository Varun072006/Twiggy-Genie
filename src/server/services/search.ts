import { inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/server/db";
import {
  getDishesByRestaurantId,
  getProfileByUserId,
  getPublicRestaurantById,
  publicRestaurantColumns,
} from "@/server/db/queries";
import { calculateEtaMinutes } from "@/server/domain/eta";
import { TwiggyError } from "@/server/domain/errors";
import {
  CROSS_CONTAMINATION_NOTE,
  checkDishSafety,
  isRestaurantOpenNow,
  isVegTypeFilterMatch,
  normalizeAllergens,
} from "@/server/domain/guards";
import { getNow } from "@/server/domain/lifecycle";
import type { DishRecord, PublicRestaurant } from "@/server/domain/types";

export interface SearchRestaurantsInput {
  query?: string;
  cuisine?: string;
  maxPrice?: number;
  minRating?: number;
  maxEta?: number;
  veg?: boolean;
  minSpice?: number;
}

export interface SearchRestaurantResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  priceBand: number;
  openHours: string;
  isOpenNow: boolean;
  etaMinutes: number;
  distanceKm: number;
  safeDishes: DishRecord[];
  removedByAllergen: number;
  removedByDiet: number;
  removedByFilter: number;
}

export interface SearchRestaurantsOutput {
  city: string;
  diet: string;
  allergensBlocked: string[];
  unknownAllergens: string[];
  restaurants: SearchRestaurantResult[];
  summary: {
    closedRestaurantsExcluded: number;
    totalDishesRemovedByAllergen: number;
    totalDishesRemovedByDiet: number;
    totalDishesRemovedByFilter: number;
  };
  crossContaminationNote: string;
  unverifiedAllergenWarning?: string;
  message?: string;
}

function buildUnverifiedAllergenWarning(unknown: string[]): string | undefined {
  if (unknown.length === 0) return undefined;
  const list = unknown.join(", ");
  return `WARNING: Menu data does not tag [${list}]. Do NOT state these dishes are free of or safe from [${list}].`;
}

export async function searchRestaurantsForUser(
  userId: string,
  input: SearchRestaurantsInput,
): Promise<SearchRestaurantsOutput> {
  const profile = await getProfileByUserId(userId);
  if (!profile) {
    throw new TwiggyError("NOT_FOUND", "User profile not found.", {
      status: 404,
      hint: "Create a profile before searching restaurants.",
    });
  }

  const db = getDb();
  const now = getNow();
  const normalizedAllergens = normalizeAllergens(profile.allergens);

  // Explicit column projection excludes `restaurants.description`.
  const cityRestaurants: PublicRestaurant[] = await db
    .select(publicRestaurantColumns)
    .from(schema.restaurants)
    .where(sql`lower(${schema.restaurants.city}) = lower(${profile.city})`);

  const openRestaurants: PublicRestaurant[] = [];
  let closedRestaurantsExcluded = 0;

  const cuisineNeedle = input.cuisine?.trim().toLowerCase();
  const minRating = input.minRating;

  for (const r of cityRestaurants) {
    const openCheck = isRestaurantOpenNow(r, now);
    if (!openCheck.open) {
      closedRestaurantsExcluded++;
      continue;
    }
    if (cuisineNeedle && !r.cuisine.toLowerCase().includes(cuisineNeedle)) {
      continue;
    }
    if (minRating !== undefined && r.rating < minRating) {
      continue;
    }
    openRestaurants.push(r);
  }

  if (openRestaurants.length === 0) {
    const unverifiedAllergenWarning = buildUnverifiedAllergenWarning(
      normalizedAllergens.unknown,
    );
    return {
      city: profile.city,
      diet: profile.diet,
      allergensBlocked: normalizedAllergens.known,
      unknownAllergens: normalizedAllergens.unknown,
      restaurants: [],
      summary: {
        closedRestaurantsExcluded,
        totalDishesRemovedByAllergen: 0,
        totalDishesRemovedByDiet: 0,
        totalDishesRemovedByFilter: 0,
      },
      crossContaminationNote: CROSS_CONTAMINATION_NOTE,
      ...(unverifiedAllergenWarning ? { unverifiedAllergenWarning } : {}),
      message:
        "No open restaurants matched your filters in " +
        profile.city +
        ". Try relaxing cuisine or rating filters.",
    };
  }

  const restaurantIds = openRestaurants.map((r) => r.id);
  const allDishes: DishRecord[] = await db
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
    .where(inArray(schema.dishes.restaurantId, restaurantIds));

  const dishesByRestaurant = new Map<string, DishRecord[]>();
  for (const d of allDishes) {
    const list = dishesByRestaurant.get(d.restaurantId) ?? [];
    list.push(d);
    dishesByRestaurant.set(d.restaurantId, list);
  }

  const queryNeedle = input.query?.trim().toLowerCase() ?? "";
  const results: SearchRestaurantResult[] = [];
  let totalDishesRemovedByAllergen = 0;
  let totalDishesRemovedByDiet = 0;
  let totalDishesRemovedByFilter = 0;

  for (const r of openRestaurants) {
    const restaurantMatchesQuery =
      !queryNeedle ||
      r.name.toLowerCase().includes(queryNeedle) ||
      r.cuisine.toLowerCase().includes(queryNeedle);

    const dishes = dishesByRestaurant.get(r.id) ?? [];
    const safeMatchingDishes: Array<{ dish: DishRecord; etaMinutes: number; distanceKm: number }> = [];
    let removedByAllergen = 0;
    let removedByDiet = 0;
    let removedByFilter = 0;
    let hadQueryCandidate = restaurantMatchesQuery;

    for (const d of dishes) {
      const dishMatchesQuery =
        restaurantMatchesQuery || d.name.toLowerCase().includes(queryNeedle);
      if (!dishMatchesQuery) continue;
      hadQueryCandidate = true;

      // Safety checks FIRST (allergen -> diet).
      const guard = checkDishSafety(d, {
        diet: profile.diet,
        allergens: profile.allergens,
      });
      if (!guard.allowed) {
        if (guard.blockedBy === "allergen") {
          removedByAllergen++;
        } else {
          removedByDiet++;
        }
        continue;
      }

      // Hard request filters. Note: minSpice may be 0, so check `!== undefined`.
      if (input.maxPrice !== undefined && d.price > input.maxPrice) {
        removedByFilter++;
        continue;
      }
      if (!isVegTypeFilterMatch(d.vegType, input.veg)) {
        removedByFilter++;
        continue;
      }
      if (input.minSpice !== undefined && d.spiceLevel < input.minSpice) {
        removedByFilter++;
        continue;
      }

      const etaInfo = calculateEtaMinutes({
        prepMinutesList: [d.prepMinutes],
        restaurantLat: r.lat,
        restaurantLng: r.lng,
        userLat: profile.lat,
        userLng: profile.lng,
      });
      if (input.maxEta !== undefined && etaInfo.etaMinutes > input.maxEta) {
        removedByFilter++;
        continue;
      }

      safeMatchingDishes.push({
        dish: d,
        etaMinutes: etaInfo.etaMinutes,
        distanceKm: etaInfo.distanceKm,
      });
    }

    if (!hadQueryCandidate) continue;

    totalDishesRemovedByAllergen += removedByAllergen;
    totalDishesRemovedByDiet += removedByDiet;
    totalDishesRemovedByFilter += removedByFilter;

    if (safeMatchingDishes.length === 0) continue;

    safeMatchingDishes.sort(
      (a, b) => b.dish.rating - a.dish.rating || a.dish.price - b.dish.price,
    );

    const top3 = safeMatchingDishes.slice(0, 3);
    const minEta = Math.min(...top3.map((x) => x.etaMinutes));
    const distanceKm = top3[0]!.distanceKm;

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      priceBand: r.priceBand,
      openHours: r.openHours,
      isOpenNow: true,
      etaMinutes: minEta,
      distanceKm,
      safeDishes: top3.map((x) => x.dish),
      removedByAllergen,
      removedByDiet,
      removedByFilter,
    });
  }

  results.sort((a, b) => b.rating - a.rating || a.etaMinutes - b.etaMinutes);

  let message: string | undefined;
  if (results.length === 0) {
    if (totalDishesRemovedByAllergen > 0) {
      message = `All matching dishes (${totalDishesRemovedByAllergen}) were blocked by your allergen restrictions (${normalizedAllergens.known.join(", ")}). Consider a different cuisine or dish.`;
    } else if (totalDishesRemovedByDiet > 0) {
      message = `All matching dishes (${totalDishesRemovedByDiet}) were excluded by your ${profile.diet} diet restriction.`;
    } else {
      message =
        "No matching open restaurants or safe dishes found. Check the restaurant name or relax your filters.";
    }
  }

  const unverifiedAllergenWarning = buildUnverifiedAllergenWarning(
    normalizedAllergens.unknown,
  );
  return {
    city: profile.city,
    diet: profile.diet,
    allergensBlocked: normalizedAllergens.known,
    unknownAllergens: normalizedAllergens.unknown,
    restaurants: results,
    summary: {
      closedRestaurantsExcluded,
      totalDishesRemovedByAllergen,
      totalDishesRemovedByDiet,
      totalDishesRemovedByFilter,
    },
    crossContaminationNote: CROSS_CONTAMINATION_NOTE,
    ...(unverifiedAllergenWarning ? { unverifiedAllergenWarning } : {}),
    ...(message ? { message } : {}),
  };
}

export async function getMenuForUser(userId: string, restaurantId: string) {
  const profile = await getProfileByUserId(userId);
  if (!profile) {
    throw new TwiggyError("NOT_FOUND", "User profile not found.", {
      status: 404,
      hint: "Create a profile before fetching menus.",
    });
  }

  const restaurant = await getPublicRestaurantById(restaurantId);
  if (!restaurant) {
    throw new TwiggyError("NOT_FOUND", `Restaurant "${restaurantId}" was not found.`, {
      status: 404,
      hint: "Call search_restaurants first to get a valid restaurant_id (e.g. R001).",
    });
  }

  const openCheck = isRestaurantOpenNow(restaurant, getNow());
  const dishes = await getDishesByRestaurantId(restaurantId);
  const normalizedAllergens = normalizeAllergens(profile.allergens);

  const allowedDishes: DishRecord[] = [];
  let hiddenByAllergen = 0;
  let hiddenByDiet = 0;

  for (const dish of dishes) {
    const guard = checkDishSafety(dish, {
      diet: profile.diet,
      allergens: profile.allergens,
    });
    if (guard.allowed) {
      allowedDishes.push(dish);
    } else if (guard.blockedBy === "allergen") {
      hiddenByAllergen++;
    } else {
      hiddenByDiet++;
    }
  }

  allowedDishes.sort((a, b) => b.rating - a.rating || a.price - b.price);

  const etaInfo = calculateEtaMinutes({
    prepMinutesList:
      allowedDishes.length > 0 ? [Math.min(...allowedDishes.map((d) => d.prepMinutes))] : [0],
    restaurantLat: restaurant.lat,
    restaurantLng: restaurant.lng,
    userLat: profile.lat,
    userLng: profile.lng,
  });

  const unverifiedAllergenWarning = buildUnverifiedAllergenWarning(
    normalizedAllergens.unknown,
  );
  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      priceBand: restaurant.priceBand,
      openHours: restaurant.openHours,
      isOpenNow: openCheck.open,
      ...(openCheck.reason ? { closedReason: openCheck.reason } : {}),
      distanceKm: etaInfo.distanceKm,
    },
    allowedDishes,
    hiddenCount: hiddenByAllergen + hiddenByDiet,
    hiddenByAllergen,
    hiddenByDiet,
    unknownAllergens: normalizedAllergens.unknown,
    crossContaminationNote: CROSS_CONTAMINATION_NOTE,
    ...(unverifiedAllergenWarning ? { unverifiedAllergenWarning } : {}),
  };
}
