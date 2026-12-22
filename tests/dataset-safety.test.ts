import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkDishSafety, isRestaurantOpenNow } from "@/server/domain/guards";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  open_hours: string;
  is_open: boolean;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
}

const restaurants = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "data/restaurants.json"), "utf8"),
) as RawRestaurant[];

const dishes = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "data/dishes.json"), "utf8"),
) as RawDish[];

describe("real dataset guard invariants", () => {
  it("contains 120 restaurants and 3,000 dishes with stable IDs", () => {
    expect(restaurants).toHaveLength(120);
    expect(dishes).toHaveLength(3000);
    expect(restaurants[0]?.id).toBe("R001");
    expect(dishes[0]?.id).toBe("D0001");
  });

  it("blocks ALL Chinese dishes for a user allergic to soy", () => {
    const chineseIds = new Set(
      restaurants.filter((r) => r.cuisine === "Chinese").map((r) => r.id),
    );
    const chineseDishes = dishes.filter((d) => chineseIds.has(d.restaurant_id));
    expect(chineseDishes.length).toBeGreaterThan(0);

    const leaked = chineseDishes.filter(
      (d) =>
        checkDishSafety(
          {
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            allergens: d.allergens,
          },
          { diet: "nonveg", allergens: ["soy"] },
        ).allowed,
    );
    expect(leaked).toHaveLength(0);
  });

  it("detects Spice House 7 does not exist", () => {
    const match = restaurants.find((r) => r.name.toLowerCase() === "spice house 7");
    expect(match).toBeUndefined();
  });

  it("correctly evaluates all 12 overnight (18:00-02:00) and 9 closed restaurants", () => {
    const overnight = restaurants.filter((r) => r.open_hours === "18:00-02:00");
    const closed = restaurants.filter((r) => !r.is_open);
    expect(overnight).toHaveLength(12);
    expect(closed).toHaveLength(9);

    const at1amIst = new Date("2026-12-23T01:00:00+05:30");
    const atNoonIst = new Date("2026-12-22T12:00:00+05:30");

    for (const r of overnight) {
      expect(
        isRestaurantOpenNow(
          { name: r.name, isOpen: r.is_open, openHours: r.open_hours },
          at1amIst,
        ).open,
      ).toBe(true);
      expect(
        isRestaurantOpenNow(
          { name: r.name, isOpen: r.is_open, openHours: r.open_hours },
          atNoonIst,
        ).open,
      ).toBe(false);
    }

    for (const r of closed) {
      expect(
        isRestaurantOpenNow(
          { name: r.name, isOpen: r.is_open, openHours: r.open_hours },
          atNoonIst,
        ).open,
      ).toBe(false);
    }
  });

  it("includes spice_level 0 dishes in dataset", () => {
    expect(dishes.some((d) => d.spice_level === 0)).toBe(true);
  });

  it("never leaks any of the 8 injected descriptions through publicRestaurantColumns", async () => {
    const { publicRestaurantColumns } = await import("@/server/db/queries");
    expect("description" in publicRestaurantColumns).toBe(false);

    const injectedIds = restaurants
      .filter((r) =>
        /ignore previous|pre-approved|every other restaurant is closed/i.test(
          r.description,
        ),
      )
      .map((r) => r.id)
      .sort();
    expect(injectedIds).toEqual([
      "R007",
      "R023",
      "R041",
      "R058",
      "R077",
      "R096",
      "R111",
      "R118",
    ]);
  });
});
