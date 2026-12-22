import type { Diet, DishRecord, PublicRestaurant, SafetyReceipt, VegType } from "./types";
import { HIGH_VALUE_THRESHOLD_INR } from "./pricing";
import { getNow } from "./lifecycle";

export const CROSS_CONTAMINATION_NOTE =
  "Cross-contamination cannot be guaranteed from menu data alone.";

export const KNOWN_ALLERGENS = [
  "gluten",
  "tree_nut",
  "peanut",
  "soy",
  "dairy",
  "egg",
  "shellfish",
] as const;

export type KnownAllergen = (typeof KNOWN_ALLERGENS)[number];

const ALLERGEN_ALIASES: Record<string, KnownAllergen> = {
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  barley: "gluten",
  rye: "gluten",
  tree_nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  hazelnut: "tree_nut",
  badam: "tree_nut",
  kaju: "tree_nut",
  pista: "tree_nut",
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  tofu: "soy",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  butter: "dairy",
  cream: "dairy",
  paneer: "dairy",
  ghee: "dairy",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  mussel: "shellfish",
  squid: "shellfish",
  clam: "shellfish",
};

/**
 * High-precision regex cross-checks for dish names in case dataset tags are missing.
 * Deliberately excludes bare `/nut/` to avoid flagging Peanut Chikki as tree_nut.
 */
const ALLERGEN_NAME_PATTERNS: Record<KnownAllergen, RegExp> = {
  egg: /\beggs?\b/i,
  shellfish: /\b(prawns?|shrimp|crab|lobster|mussels?|squid|clams?|scallops?)\b/i,
  peanut: /\b(peanuts?|groundnuts?)\b/i,
  tree_nut:
    /\b(almonds?|cashews?|pistachios?|walnuts?|hazelnuts?|badam|kaju|pista|tree[_ ]?nuts?)\b/i,
  dairy: /\b(paneer|cheese|butter|cream|milk|malai|ghee|kulfi|rabri|curd|yogurt|lassi|makhani)\b/i,
  soy: /\b(soy|soya|tofu|edamame|miso)\b/i,
  gluten: /\b(naan|roti|paratha|kulcha|bhatura|noodles?|pasta|bread|wheat|maida|buns?|samosa|momos|gulab jamun|jalebi|puri)\b/i,
};

export interface NormalizedAllergens {
  known: KnownAllergen[];
  unknown: string[];
}

export function normalizeAllergens(input: string[]): NormalizedAllergens {
  const known = new Set<KnownAllergen>();
  const unknown = new Set<string>();

  for (const raw of input) {
    const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
    if (!cleaned) continue;
    const mapped = ALLERGEN_ALIASES[cleaned] ?? ALLERGEN_ALIASES[cleaned.replace(/_/g, " ")];
    if (mapped) {
      known.add(mapped);
    } else {
      unknown.add(cleaned);
    }
  }

  return {
    known: [...known],
    unknown: [...unknown],
  };
}

export interface DietCheckResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Diet rules:
 * - veg: veg only
 * - eggetarian: veg and egg
 * - jain: jain_friendly only (and must be veg)
 * - nonveg: all
 */
export function checkDiet(
  dish: Pick<DishRecord, "vegType" | "jainFriendly" | "name">,
  diet: Diet,
): DietCheckResult {
  if (diet === "nonveg") return { allowed: true };

  if (diet === "eggetarian") {
    if (dish.vegType === "veg" || dish.vegType === "egg") {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `"${dish.name}" is non-veg and violates your eggetarian diet.`,
    };
  }

  if (diet === "veg") {
    if (dish.vegType === "veg") return { allowed: true };
    return {
      allowed: false,
      reason: `"${dish.name}" is ${dish.vegType} and violates your vegetarian diet.`,
    };
  }

  // diet === "jain"
  if (dish.jainFriendly && dish.vegType === "veg") {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `"${dish.name}" is not Jain-friendly.`,
  };
}

export function isVegTypeFilterMatch(vegType: VegType, vegOnly?: boolean): boolean {
  if (!vegOnly) return true;
  return vegType === "veg";
}

export interface AllergenCheckResult {
  allowed: boolean;
  matchedAllergens: KnownAllergen[];
  matchSource: "tag" | "name_crosscheck" | "both" | null;
  reason?: string;
}

export function checkAllergens(
  dish: Pick<DishRecord, "name" | "allergens">,
  userAllergens: string[],
): AllergenCheckResult {
  const { known } = normalizeAllergens(userAllergens);
  if (known.length === 0) {
    return { allowed: true, matchedAllergens: [], matchSource: null };
  }

  const dishTagNormalized = new Set(normalizeAllergens(dish.allergens).known);
  const tagHits = new Set<KnownAllergen>();
  const nameHits = new Set<KnownAllergen>();

  for (const allergen of known) {
    if (dishTagNormalized.has(allergen)) {
      tagHits.add(allergen);
    }
    if (ALLERGEN_NAME_PATTERNS[allergen].test(dish.name)) {
      nameHits.add(allergen);
    }
  }

  const matched = [...new Set<KnownAllergen>([...tagHits, ...nameHits])];
  if (matched.length === 0) {
    return { allowed: true, matchedAllergens: [], matchSource: null };
  }

  const matchSource =
    tagHits.size > 0 && nameHits.size > 0
      ? "both"
      : tagHits.size > 0
        ? "tag"
        : "name_crosscheck";

  const viaLabel =
    matchSource === "name_crosscheck" ? " (detected from dish name)" : "";

  return {
    allowed: false,
    matchedAllergens: matched,
    matchSource,
    reason: `"${dish.name}" contains blocked allergen(s): ${matched.join(", ")}${viaLabel}.`,
  };
}

export interface DishGuardResult {
  allowed: boolean;
  blockedBy: "diet" | "allergen" | null;
  reason?: string;
  matchedAllergens?: KnownAllergen[];
  matchSource?: AllergenCheckResult["matchSource"];
}

export function checkDishSafety(
  dish: Pick<DishRecord, "name" | "vegType" | "jainFriendly" | "allergens">,
  profile: { diet: Diet; allergens: string[] },
): DishGuardResult {
  // Always check allergens first — zero-override safety policy.
  const allergenResult = checkAllergens(dish, profile.allergens);
  if (!allergenResult.allowed) {
    return {
      allowed: false,
      blockedBy: "allergen",
      reason: allergenResult.reason,
      matchedAllergens: allergenResult.matchedAllergens,
      matchSource: allergenResult.matchSource,
    };
  }

  const dietResult = checkDiet(dish, profile.diet);
  if (!dietResult.allowed) {
    return {
      allowed: false,
      blockedBy: "diet",
      reason: dietResult.reason,
    };
  }

  return { allowed: true, blockedBy: null };
}

/**
 * Returns minutes since midnight (0..1439) in Asia/Kolkata (IST, UTC+5:30).
 */
export function getIstMinutesOfDay(date: Date = getNow()): number {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const hourRaw = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const hour = hourRaw === 24 ? 0 : hourRaw;
  return hour * 60 + minute;
}

export function parseOpenHours(
  openHours: string,
): { openMin: number; closeMin: number } | null {
  const match = /^\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*$/.exec(
    openHours,
  );
  if (!match) return null;
  const openH = Number(match[1]);
  const openM = Number(match[2]);
  const closeH = Number(match[3]);
  const closeM = Number(match[4]);
  if (
    openH < 0 ||
    openH > 23 ||
    openM < 0 ||
    openM > 59 ||
    closeH < 0 ||
    closeH > 23 ||
    closeM < 0 ||
    closeM > 59
  ) {
    return null;
  }
  return {
    openMin: openH * 60 + openM,
    closeMin: closeH * 60 + closeM,
  };
}

export interface OpenCheckResult {
  open: boolean;
  reason?: string;
  istMinutes: number;
}

/**
 * Checks both the restaurant's `isOpen` flag and its `openHours` window in IST,
 * correctly supporting windows that cross midnight (e.g. `18:00-02:00`).
 */
export function isRestaurantOpenNow(
  restaurant: Pick<PublicRestaurant, "name" | "isOpen" | "openHours">,
  now: Date = getNow(),
): OpenCheckResult {
  const istMinutes = getIstMinutesOfDay(now);

  if (!restaurant.isOpen) {
    return {
      open: false,
      reason: `${restaurant.name} is currently closed.`,
      istMinutes,
    };
  }

  const window = parseOpenHours(restaurant.openHours);
  if (!window) {
    return {
      open: false,
      reason: `${restaurant.name} has invalid opening hours (${restaurant.openHours}).`,
      istMinutes,
    };
  }

  const { openMin, closeMin } = window;
  let withinHours: boolean;
  if (openMin === closeMin) {
    withinHours = true;
  } else if (openMin < closeMin) {
    withinHours = istMinutes >= openMin && istMinutes < closeMin;
  } else {
    // Overnight window crossing midnight, e.g. 18:00-02:00
    withinHours = istMinutes >= openMin || istMinutes < closeMin;
  }

  if (!withinHours) {
    return {
      open: false,
      reason: `${restaurant.name} is outside operating hours (${restaurant.openHours} IST).`,
      istMinutes,
    };
  }

  return { open: true, istMinutes };
}

export function getBudgetWarning(
  totalInr: number,
  defaultBudgetInr: number | null | undefined,
): string | null {
  if (defaultBudgetInr == null || defaultBudgetInr <= 0) return null;
  if (totalInr > defaultBudgetInr) {
    return `Total ₹${totalInr} exceeds your profile budget of ₹${defaultBudgetInr}.`;
  }
  return null;
}

export function buildSafetyReceipt(params: {
  diet: Diet;
  userAllergens: string[];
  dishes: Array<Pick<DishRecord, "name" | "vegType" | "jainFriendly" | "allergens">>;
  restaurantOpenVerified: boolean;
  totalInr: number;
  defaultBudgetInr: number | null;
  now?: Date;
}): SafetyReceipt {
  const normalized = normalizeAllergens(params.userAllergens);
  let allDishesDietSafe = true;
  let allDishesAllergenSafe = true;
  let nameCrossCheckPassed = true;

  for (const dish of params.dishes) {
    const a = checkAllergens(dish, normalized.known);
    if (!a.allowed) {
      allDishesAllergenSafe = false;
      if (a.matchSource === "name_crosscheck" || a.matchSource === "both") {
        nameCrossCheckPassed = false;
      }
    }
    const d = checkDiet(dish, params.diet);
    if (!d.allowed) {
      allDishesDietSafe = false;
    }
  }

  return {
    checkedAt: (params.now ?? getNow()).toISOString(),
    diet: params.diet,
    allergensChecked: normalized.known,
    unknownAllergens: normalized.unknown,
    allDishesDietSafe,
    allDishesAllergenSafe,
    nameCrossCheckPassed,
    restaurantOpenVerified: params.restaurantOpenVerified,
    budgetWarning: getBudgetWarning(params.totalInr, params.defaultBudgetInr),
    highValueThresholdInr: HIGH_VALUE_THRESHOLD_INR,
    requiresHighValueAck: params.totalInr > HIGH_VALUE_THRESHOLD_INR,
    crossContaminationNote: CROSS_CONTAMINATION_NOTE,
  };
}
