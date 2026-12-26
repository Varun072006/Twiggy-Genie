import type { McpServer } from "@modelcontextprotocol/server";
import { isTwiggyError, TwiggyError } from "@/server/domain/errors";
import {
  addToCartForUser,
  getCartViewForUser,
} from "@/server/services/cart";
import {
  cancelOrderForUser,
  placeOrderForUser,
  previewOrderForUser,
  trackOrderForUser,
} from "@/server/services/orders";
import {
  getMenuForUser,
  searchRestaurantsForUser,
} from "@/server/services/search";
import { logToolCall } from "@/server/services/tool-logs";
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  cancelOrderOutputSchema,
  cartViewOutputSchema,
  getMenuInputSchema,
  getMenuOutputSchema,
  placeOrderInputSchema,
  placeOrderOutputSchema,
  previewOrderInputSchema,
  previewOrderOutputSchema,
  searchRestaurantsInputSchema,
  searchRestaurantsOutputSchema,
  trackOrderInputSchema,
  trackOrderOutputSchema,
  viewCartInputSchema,
} from "./schemas";

interface ToolAuthContext {
  http?: {
    authInfo?: {
      token?: string;
      clientId?: string;
      extra?: Record<string, unknown>;
    };
  };
}

function getAuthenticatedUserId(ctx: ToolAuthContext): string {
  const userId = ctx.http?.authInfo?.extra?.userId;
  if (typeof userId !== "string" || !userId) {
    throw new TwiggyError(
      "UNAUTHORIZED",
      "Authentication context is missing for this MCP tool call.",
      {
        status: 401,
        hint: "Pass a valid `Authorization: Bearer <token>` header when connecting to /mcp.",
      },
    );
  }
  return userId;
}

function formatSuccess<T extends Record<string, unknown>>(payload: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

function formatError(err: unknown) {
  if (isTwiggyError(err)) {
    return {
      isError: true,
      content: [
        { type: "text" as const, text: JSON.stringify(err.toPayload(), null, 2) },
      ],
    };
  }
  console.error("[MCP tool error]", err);
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(
          {
            error: {
              code: "INTERNAL_ERROR",
              message: "An unexpected error occurred while running the tool.",
              hint: "Retry the call or inspect server logs.",
            },
          },
          null,
          2,
        ),
      },
    ],
  };
}

async function runGuardedTool<T extends Record<string, unknown>>(
  toolName: string,
  args: unknown,
  ctx: ToolAuthContext,
  fn: (userId: string) => Promise<T>,
) {
  const started = Date.now();
  let userId: string | null = null;
  try {
    userId = getAuthenticatedUserId(ctx);
    const result = await fn(userId);
    await logToolCall({
      userId,
      toolName,
      args,
      ok: true,
      durationMs: Date.now() - started,
      source: "mcp",
    });
    return formatSuccess(result);
  } catch (err) {
    const errorCode = isTwiggyError(err) ? err.code : "INTERNAL_ERROR";
    await logToolCall({
      userId,
      toolName,
      args,
      ok: false,
      errorCode,
      durationMs: Date.now() - started,
      source: "mcp",
    });
    return formatError(err);
  }
}

/**
 * Registers the 8 Twiggy Genie MCP tools on an MCP SDK v2 `McpServer`.
 * Restaurant descriptions are stripped at the query layer and never returned.
 */
export function registerTwiggyTools(server: McpServer) {
  server.registerTool(
    "search_restaurants",
    {
      title: "Search Restaurants",
      description:
        "Search open restaurants in the user's city with dietary, allergen, price, rating, ETA, veg, and spice filters. Returns up to 3 safe dishes per restaurant, ETA, and removal counts.",
      inputSchema: searchRestaurantsInputSchema,
      outputSchema: searchRestaurantsOutputSchema,
    },
    async (args, ctx) =>
      runGuardedTool("search_restaurants", args, ctx, async (userId) => ({
        ...(await searchRestaurantsForUser(userId, {
          query: args.query,
          cuisine: args.cuisine,
          maxPrice: args.max_price,
          minRating: args.min_rating,
          maxEta: args.max_eta,
          veg: args.veg,
          minSpice: args.min_spice,
        })),
      })),
  );

  server.registerTool(
    "get_menu",
    {
      title: "Get Menu",
      description:
        "Fetch safe, allowed dishes for a restaurant filtered against the user's diet and allergens, along with hidden dish counts.",
      inputSchema: getMenuInputSchema,
      outputSchema: getMenuOutputSchema,
    },
    async (args, ctx) =>
      runGuardedTool("get_menu", args, ctx, (userId) =>
        getMenuForUser(userId, args.restaurant_id),
      ),
  );

  server.registerTool(
    "add_to_cart",
    {
      title: "Add To Cart",
      description:
        "Add or update a dish in the user's cart (quantity 0 removes it). Enforces allergen, diet, open-hours (IST), and single-restaurant rules. Returns updated cart and warnings.",
      inputSchema: addToCartInputSchema,
      outputSchema: cartViewOutputSchema,
    },
    async (args, ctx) =>
      runGuardedTool("add_to_cart", args, ctx, async (userId) => ({
        ...(await addToCartForUser(userId, {
          dishId: args.dish_id,
          quantity: args.quantity,
          replaceCart: args.replace_cart,
        })),
      })),
  );

  server.registerTool(
    "view_cart",
    {
      title: "View Cart",
      description:
        "Return the user's current cart items, subtotal, delivery fee, total, ETA, and any warnings.",
      inputSchema: viewCartInputSchema,
      outputSchema: cartViewOutputSchema,
    },
    async (args, ctx) =>
      runGuardedTool("view_cart", args, ctx, async (userId) => ({
        ...(await getCartViewForUser(userId)),
      })),
  );

  server.registerTool(
    "preview_order",
    {
      title: "Preview Order",
      description:
        "Re-validate the cart and generate a single-use confirmation_id (valid 5 minutes), totals, ETA, and safety receipt. Orders strictly above ₹2,000 require high_value_ack: true when placing.",
      inputSchema: previewOrderInputSchema,
      outputSchema: previewOrderOutputSchema,
    },
    async (args, ctx) =>
      runGuardedTool("preview_order", args, ctx, (userId) =>
        previewOrderForUser(userId),
      ),
  );

  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Place the order using a valid, unexpired, single-use confirmation_id from preview_order. Re-checks hours, allergens, diet, cart fingerprint, and live prices. Requires high_value_ack: true above ₹2,000.",
      inputSchema: placeOrderInputSchema,
      outputSchema: placeOrderOutputSchema,
    },
    async (args, ctx) =>
      runGuardedTool("place_order", args, ctx, (userId) =>
        placeOrderForUser(userId, {
          confirmationId: args.confirmation_id,
          highValueAck: args.high_value_ack,
        }),
      ),
  );

  server.registerTool(
    "track_order",
    {
      title: "Track Order",
      description:
        "Get the current status and timestamp-computed timeline for one of the user's orders.",
      inputSchema: trackOrderInputSchema,
      outputSchema: trackOrderOutputSchema,
    },
    async (args, ctx) =>
      runGuardedTool("track_order", args, ctx, (userId) =>
        trackOrderForUser(userId, args.order_id),
      ),
  );

  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order",
      description:
        "Cancel one of the user's orders if it is still in PLACED or ACCEPTED status.",
      inputSchema: cancelOrderInputSchema,
      outputSchema: cancelOrderOutputSchema,
    },
    async (args, ctx) =>
      runGuardedTool("cancel_order", args, ctx, (userId) =>
        cancelOrderForUser(userId, args.order_id, args.reason),
      ),
  );
}
