import { eq } from "drizzle-orm";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { tool, type ToolSet } from "ai";
import { getDb, schema } from "@/server/db";
import { getNow } from "@/server/domain/lifecycle";
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  getMenuInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  trackOrderInputSchema,
  viewCartInputSchema,
} from "@/server/mcp/schemas";
import { issueTokenForUser } from "@/server/services/tokens";

/**
 * Hard allowlist of MCP tools exposed to Genie's LLM.
 * `place_order` is intentionally excluded: only deterministic server code may
 * place orders after explicit user confirmation.
 */
export const GENIE_ALLOWED_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "track_order",
  "cancel_order",
] as const;

export type GenieAllowedToolName = (typeof GENIE_ALLOWED_TOOLS)[number];

export interface ConnectedMcpSession {
  client: Client;
  tools: ToolSet;
  close: () => Promise<void>;
}

function resolveMcpEndpoint(requestUrl?: string, headers?: Headers): string {
  if (process.env.MCP_INTERNAL_URL) {
    return process.env.MCP_INTERNAL_URL;
  }
  if (headers) {
    const fwdHost = headers.get("x-forwarded-host") ?? headers.get("host");
    const fwdProto =
      headers.get("x-forwarded-proto") ??
      (fwdHost?.includes("localhost") || fwdHost?.includes("127.0.0.1")
        ? "http"
        : "https");
    if (fwdHost) {
      return `${fwdProto}://${fwdHost}/mcp`;
    }
  }
  if (process.env.BETTER_AUTH_URL) {
    return `${process.env.BETTER_AUTH_URL.replace(/\/$/, "")}/mcp`;
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}/mcp`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}/mcp`;
  }
  if (requestUrl) {
    const u = new URL(requestUrl);
    return `${u.origin}/mcp`;
  }
  return "http://localhost:3000/mcp";
}

function parseToolResultPayload(result: unknown): unknown {
  if (!result || typeof result !== "object") return result;
  const r = result as {
    content?: Array<{ type: string; text?: string }>;
    isError?: boolean;
  };
  const text = r.content?.find((c) => c.type === "text")?.text;
  if (!text) return result;
  try {
    const parsed = JSON.parse(text);
    if (r.isError && parsed && typeof parsed === "object") {
      return { ok: false, ...parsed };
    }
    return parsed;
  } catch {
    return r.isError ? { ok: false, message: text } : { text };
  }
}

async function callMcpTool(
  client: Client,
  name: GenieAllowedToolName,
  args: Record<string, unknown>,
) {
  const result = await client.callTool({ name, arguments: args });
  return parseToolResultPayload(result);
}

/**
 * Connects Genie to the live `/mcp` Streamable HTTP endpoint using the user's
 * Bearer token (or a short-lived ephemeral token revoked on close).
 */
export async function connectGenieMcpSession(params: {
  userId: string;
  requestUrl?: string;
  requestHeaders?: Headers;
  bearerToken?: string;
}): Promise<ConnectedMcpSession> {
  let tokenToUse = params.bearerToken;
  let ephemeralTokenId: string | null = null;

  if (!tokenToUse) {
    const issued = await issueTokenForUser({
      userId: params.userId,
      name: "genie-ephemeral",
      expiresInDays: 1,
    });
    tokenToUse = issued.token;
    ephemeralTokenId = issued.id;
  }

  const mcpUrl = resolveMcpEndpoint(params.requestUrl, params.requestHeaders);
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${tokenToUse}`,
      },
    },
  });

  const client = new Client({
    name: "twiggy-genie-web-agent",
    version: "0.1.0",
  });

  const revokeEphemeral = async () => {
    if (!ephemeralTokenId) return;
    try {
      const db = getDb();
      await db
        .update(schema.apiTokens)
        .set({ revokedAt: getNow() })
        .where(eq(schema.apiTokens.id, ephemeralTokenId));
    } catch {
      // Best-effort cleanup.
    }
  };

  try {
    await client.connect(transport);
  } catch (err) {
    await revokeEphemeral();
    throw err;
  }

  const tools: ToolSet = {
    search_restaurants: tool({
      description:
        "Search open restaurants in the user's city with dietary, allergen, price, rating, ETA, veg, and spice filters. Returns up to 3 safe dishes per restaurant, ETA, and removal counts.",
      inputSchema: searchRestaurantsInputSchema,
      execute: async (args) =>
        callMcpTool(client, "search_restaurants", args as Record<string, unknown>),
    }),
    get_menu: tool({
      description:
        "Fetch allowed dishes for a restaurant filtered by the user's diet and allergens, plus hidden dish counts.",
      inputSchema: getMenuInputSchema,
      execute: async (args) =>
        callMcpTool(client, "get_menu", args as Record<string, unknown>),
    }),
    add_to_cart: tool({
      description:
        "Add or update a dish in the cart (quantity 0 removes it). Enforces allergen, diet, IST hours, and single-restaurant rules.",
      inputSchema: addToCartInputSchema,
      execute: async (args) =>
        callMcpTool(client, "add_to_cart", args as Record<string, unknown>),
    }),
    view_cart: tool({
      description:
        "View the current cart items, subtotal, delivery fee, total, ETA, and warnings.",
      inputSchema: viewCartInputSchema,
      execute: async () => callMcpTool(client, "view_cart", {}),
    }),
    preview_order: tool({
      description:
        "Re-validate the cart and generate a single-use confirmation_id (valid 5 min), totals, ETA, and safety receipt before asking the user to confirm.",
      inputSchema: previewOrderInputSchema,
      execute: async () => callMcpTool(client, "preview_order", {}),
    }),
    track_order: tool({
      description: "Track order status and timestamp-computed timeline.",
      inputSchema: trackOrderInputSchema,
      execute: async (args) =>
        callMcpTool(client, "track_order", args as Record<string, unknown>),
    }),
    cancel_order: tool({
      description: "Cancel an order while in PLACED or ACCEPTED status.",
      inputSchema: cancelOrderInputSchema,
      execute: async (args) =>
        callMcpTool(client, "cancel_order", args as Record<string, unknown>),
    }),
  };

  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    try {
      await client.close();
    } catch {
      // ignore close errors
    }
    await revokeEphemeral();
  };

  return { client, tools, close };
}
