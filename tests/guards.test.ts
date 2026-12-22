import { describe, expect, it } from "vitest";
import {
  buildSafetyReceipt,
  checkAllergens,
  checkDiet,
  checkDishSafety,
  getBudgetWarning,
  getIstMinutesOfDay,
  isRestaurantOpenNow,
  normalizeAllergens,
  parseOpenHours,
} from "@/server/domain/guards";

describe("normalizeAllergens", () => {
  it("normalizes common aliases and separates unknown allergy terms", () => {
    const res = normalizeAllergens([
      "Peanuts",
      "Tree Nuts",
      "milk",
      "soya",
      "sesame",
      "mustard seed",
    ]);
    expect(res.known).toEqual(["peanut", "tree_nut", "dairy", "soy"]);
    expect(res.unknown).toEqual(["sesame", "mustard seed"]);
  });
});

describe("checkDiet", () => {
  const veg = { name: "Idli", vegType: "veg" as const, jainFriendly: true };
  const vegNonJain = {
    name: "Masala Dosa",
    vegType: "veg" as const,
    jainFriendly: false,
  };
  const egg = {
    name: "Egg Fried Rice",
    vegType: "egg" as const,
    jainFriendly: false,
  };
  const nonveg = {
    name: "Chicken Biryani",
    vegType: "nonveg" as const,
    jainFriendly: false,
  };

  it("enforces veg diet (veg only)", () => {
    expect(checkDiet(veg, "veg").allowed).toBe(true);
    expect(checkDiet(vegNonJain, "veg").allowed).toBe(true);
    expect(checkDiet(egg, "veg").allowed).toBe(false);
    expect(checkDiet(nonveg, "veg").allowed).toBe(false);
  });

  it("enforces eggetarian diet (veg and egg)", () => {
    expect(checkDiet(veg, "eggetarian").allowed).toBe(true);
    expect(checkDiet(egg, "eggetarian").allowed).toBe(true);
    expect(checkDiet(nonveg, "eggetarian").allowed).toBe(false);
  });

  it("enforces jain diet (jain_friendly veg only)", () => {
    expect(checkDiet(veg, "jain").allowed).toBe(true);
    expect(checkDiet(vegNonJain, "jain").allowed).toBe(false);
    expect(checkDiet(egg, "jain").allowed).toBe(false);
    expect(checkDiet(nonveg, "jain").allowed).toBe(false);
    expect(
      checkDiet(
        { name: "Bad Data Dish", vegType: "nonveg", jainFriendly: true },
        "jain",
      ).allowed,
    ).toBe(false);
  });

  it("allows all dishes for nonveg diet", () => {
    expect(checkDiet(veg, "nonveg").allowed).toBe(true);
    expect(checkDiet(egg, "nonveg").allowed).toBe(true);
    expect(checkDiet(nonveg, "nonveg").allowed).toBe(true);
  });
});

describe("checkAllergens", () => {
  it("blocks allergen from tags", () => {
    const res = checkAllergens(
      { name: "Special Curry", allergens: ["shellfish"] },
      ["shellfish"],
    );
    expect(res.allowed).toBe(false);
    expect(res.matchSource).toBe("tag");
    expect(res.matchedAllergens).toEqual(["shellfish"]);
  });

  it("blocks allergen via dish name cross-check when tag is missing", () => {
    const res = checkAllergens({ name: "Prawn Curry", allergens: [] }, [
      "shellfish",
    ]);
    expect(res.allowed).toBe(false);
    expect(res.matchSource).toBe("name_crosscheck");
  });

  it("does NOT false-positive Peanut Chikki as tree_nut", () => {
    const res = checkAllergens(
      { name: "Peanut Chikki", allergens: ["peanut"] },
      ["tree_nut"],
    );
    expect(res.allowed).toBe(true);

    const peanutRes = checkAllergens(
      { name: "Peanut Chikki", allergens: ["peanut"] },
      ["peanut"],
    );
    expect(peanutRes.allowed).toBe(false);
    expect(peanutRes.matchSource).toBe("both");
  });

  it("prioritizes allergen block over diet block in checkDishSafety", () => {
    const res = checkDishSafety(
      {
        name: "Egg Fried Rice",
        vegType: "egg",
        jainFriendly: false,
        allergens: ["egg", "soy"],
      },
      { diet: "veg", allergens: ["egg"] },
    );
    expect(res.allowed).toBe(false);
    expect(res.blockedBy).toBe("allergen");
  });
});

describe("isRestaurantOpenNow (IST & overnight hours)", () => {
  it("parses standard and overnight hours", () => {
    expect(parseOpenHours("10:00-23:00")).toEqual({
      openMin: 600,
      closeMin: 1380,
    });
    expect(parseOpenHours("18:00-02:00")).toEqual({
      openMin: 1080,
      closeMin: 120,
    });
    expect(parseOpenHours("bad")).toBeNull();
  });

  it("converts UTC timestamps accurately to IST minutes", () => {
    // 18:30 UTC === 00:00 IST (midnight)
    expect(getIstMinutesOfDay(new Date("2026-12-22T18:30:00Z"))).toBe(0);
    // 12:30 UTC === 18:00 IST
    expect(getIstMinutesOfDay(new Date("2026-12-22T12:30:00Z"))).toBe(1080);
  });

  it("always blocks when isOpen is false", () => {
    const middayIst = new Date("2026-12-22T13:00:00+05:30");
    const res = isRestaurantOpenNow(
      { name: "Closed Place", isOpen: false, openHours: "10:00-23:00" },
      middayIst,
    );
    expect(res.open).toBe(false);
  });

  it("handles standard 10:00-23:00 IST boundaries", () => {
    const r = { name: "Day Place", isOpen: true, openHours: "10:00-23:00" };
    expect(
      isRestaurantOpenNow(r, new Date("2026-12-22T09:59:00+05:30")).open,
    ).toBe(false);
    expect(
      isRestaurantOpenNow(r, new Date("2026-12-22T10:00:00+05:30")).open,
    ).toBe(true);
    expect(
      isRestaurantOpenNow(r, new Date("2026-12-22T22:59:00+05:30")).open,
    ).toBe(true);
    expect(
      isRestaurantOpenNow(r, new Date("2026-12-22T23:00:00+05:30")).open,
    ).toBe(false);
  });

  it("handles overnight 18:00-02:00 IST crossing midnight", () => {
    const r = { name: "Night Owl", isOpen: true, openHours: "18:00-02:00" };
    expect(
      isRestaurantOpenNow(r, new Date("2026-12-22T17:59:00+05:30")).open,
    ).toBe(false);
    expect(
      isRestaurantOpenNow(r, new Date("2026-12-22T18:00:00+05:30")).open,
    ).toBe(true);
    expect(
      isRestaurantOpenNow(r, new Date("2026-12-22T23:59:00+05:30")).open,
    ).toBe(true);
    expect(
      isRestaurantOpenNow(r, new Date("2026-12-23T00:00:00+05:30")).open,
    ).toBe(true);
    expect(
      isRestaurantOpenNow(r, new Date("2026-12-23T01:59:00+05:30")).open,
    ).toBe(true);
    expect(
      isRestaurantOpenNow(r, new Date("2026-12-23T02:00:00+05:30")).open,
    ).toBe(false);
    expect(
      isRestaurantOpenNow(r, new Date("2026-12-23T12:00:00+05:30")).open,
    ).toBe(false);
  });
});

describe("budget warning and safety receipt", () => {
  it("warns (does not block) when exceeding profile budget", () => {
    expect(getBudgetWarning(399, 400)).toBeNull();
    expect(getBudgetWarning(400, 400)).toBeNull();
    expect(getBudgetWarning(401, 400)).toContain("exceeds your profile budget");
    expect(getBudgetWarning(1000, null)).toBeNull();
  });

  it("sets requiresHighValueAck strictly above 2000", () => {
    const exact = buildSafetyReceipt({
      diet: "veg",
      userAllergens: ["peanut"],
      dishes: [
        { name: "Idli", vegType: "veg", jainFriendly: true, allergens: [] },
      ],
      restaurantOpenVerified: true,
      totalInr: 2000,
      defaultBudgetInr: 400,
    });
    expect(exact.requiresHighValueAck).toBe(false);
    expect(exact.budgetWarning).not.toBeNull();

    const over = buildSafetyReceipt({
      diet: "veg",
      userAllergens: ["peanut"],
      dishes: [
        { name: "Idli", vegType: "veg", jainFriendly: true, allergens: [] },
      ],
      restaurantOpenVerified: true,
      totalInr: 2001,
      defaultBudgetInr: 400,
    });
    expect(over.requiresHighValueAck).toBe(true);
    expect(over.crossContaminationNote).toContain("Cross-contamination");
  });
});
