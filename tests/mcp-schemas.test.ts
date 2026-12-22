import { describe, expect, it } from "vitest";
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  getMenuInputSchema,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  trackOrderInputSchema,
  viewCartInputSchema,
} from "@/server/mcp/schemas";
import { hashApiToken, extractBearerToken } from "@/server/services/tokens";

describe("MCP tool Zod 4 schemas", () => {
  it("accepts spice_level 0 in search_restaurants", () => {
    const parsed = searchRestaurantsInputSchema.parse({ min_spice: 0 });
    expect(parsed.min_spice).toBe(0);
  });

  it("rejects out-of-range rating or spice", () => {
    expect(
      searchRestaurantsInputSchema.safeParse({ min_rating: 6 }).success,
    ).toBe(false);
    expect(
      searchRestaurantsInputSchema.safeParse({ min_spice: 6 }).success,
    ).toBe(false);
  });

  it("allows quantity 0 to remove cart items and defaults replace_cart to false", () => {
    const parsed = addToCartInputSchema.parse({ dish_id: "D0001", quantity: 0 });
    expect(parsed.quantity).toBe(0);
    expect(parsed.replace_cart).toBe(false);
  });

  it("rejects negative quantity", () => {
    expect(
      addToCartInputSchema.safeParse({ dish_id: "D0001", quantity: -1 }).success,
    ).toBe(false);
  });

  it("validates remaining tool schemas", () => {
    expect(getMenuInputSchema.parse({ restaurant_id: "R001" }).restaurant_id).toBe(
      "R001",
    );
    expect(viewCartInputSchema.parse({})).toEqual({});
    expect(previewOrderInputSchema.parse({})).toEqual({});
    expect(
      placeOrderInputSchema.parse({
        confirmation_id: "conf_123",
        high_value_ack: true,
      }),
    ).toEqual({ confirmation_id: "conf_123", high_value_ack: true });
    expect(trackOrderInputSchema.parse({ order_id: "ord_1" }).order_id).toBe(
      "ord_1",
    );
    expect(cancelOrderInputSchema.parse({ order_id: "ord_1" }).order_id).toBe(
      "ord_1",
    );
  });
});

describe("API token helpers", () => {
  it("extracts bearer token case-insensitively and rejects malformed headers", () => {
    expect(extractBearerToken("Bearer twg_abc123")).toBe("twg_abc123");
    expect(extractBearerToken("bearer twg_xyz")).toBe("twg_xyz");
    expect(extractBearerToken("Basic abc")).toBeNull();
    expect(extractBearerToken(null)).toBeNull();
  });

  it("hashes tokens deterministically without storing plaintext", () => {
    const raw = "twg_example_secret_token_123456";
    const h1 = hashApiToken(raw);
    const h2 = hashApiToken(raw);
    expect(h1).toBe(h2);
    expect(h1).not.toContain(raw);
    expect(h1).toMatch(/^[a-f0-9]{64}$/);
  });
});
