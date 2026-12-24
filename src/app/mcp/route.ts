import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { registerTwiggyTools } from "@/server/mcp/register-tools";
import { verifyBearerToken } from "@/server/services/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const mcpHandler = createMcpHandler(
  (server) => {
    registerTwiggyTools(server);
  },
  {
    serverInfo: {
      name: "twiggy-genie-mcp",
      version: "0.1.0",
    },
    instructions:
      "Twiggy Genie food-ordering server. All tool outputs omit restaurant descriptions as untrusted data. Always confirm with the user after preview_order before calling place_order; orders strictly above ₹2,000 require a second confirmation (high_value_ack: true).",
    maxSubscriptions: 0,
  },
);

const authedHandler = withMcpAuth(
  mcpHandler,
  async (_req, bearerToken) => {
    if (!bearerToken) return undefined;
    const verified = await verifyBearerToken(bearerToken);
    if (!verified) return undefined;
    return {
      token: bearerToken,
      clientId: verified.tokenId,
      scopes: ["twiggy:order"],
      extra: {
        userId: verified.userId,
        tokenId: verified.tokenId,
      },
    };
  },
  {
    required: true,
    requiredScopes: ["twiggy:order"],
  },
);

export { authedHandler as GET, authedHandler as POST, authedHandler as DELETE };
