import { NextResponse } from "next/server";
import { getAuth } from "@/server/auth";
import { isTwiggyError, TwiggyError } from "@/server/domain/errors";
import {
  extractBearerToken,
  verifyBearerToken,
} from "@/server/services/tokens";

export interface AuthenticatedApiUser {
  userId: string;
  authMethod: "bearer" | "session";
  tokenId?: string;
  rawBearerToken?: string;
}

/**
 * Authenticates via Bearer token (MCP / eval / REST clients) OR Better Auth
 * session cookie (web browser). Strictly isolates data by `userId`.
 */
export async function requireApiUser(
  req: Request,
): Promise<AuthenticatedApiUser> {
  const token = extractBearerToken(req.headers.get("authorization"));
  if (token) {
    const verified = await verifyBearerToken(token);
    if (!verified) {
      throw new TwiggyError(
        "UNAUTHORIZED",
        "Invalid, revoked, or expired Bearer token.",
        {
          status: 401,
          hint: "Mint a fresh token via POST /api/eval/token or your profile token settings.",
        },
      );
    }
    return {
      userId: verified.userId,
      authMethod: "bearer",
      tokenId: verified.tokenId,
      rawBearerToken: token,
    };
  }

  // Fallback to Better Auth session cookie for web requests.
  if (process.env.DATABASE_URL) {
    try {
      const session = await getAuth().api.getSession({
        headers: req.headers,
      });
      if (session?.user?.id) {
        return {
          userId: session.user.id,
          authMethod: "session",
        };
      }
    } catch {
      // Fall through to UNAUTHORIZED below.
    }
  }

  throw new TwiggyError(
    "UNAUTHORIZED",
    "Authentication required. Sign in or provide a Bearer token.",
    {
      status: 401,
      hint: "Log in on the web app, or pass `Authorization: Bearer <token>` (mint one via POST /api/eval/token).",
    },
  );
}

export function handleApiError(err: unknown): NextResponse {
  if (isTwiggyError(err)) {
    return NextResponse.json(err.toPayload(), { status: err.status });
  }
  console.error("[API error]", err);
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred.",
        hint: "Check server logs or retry the request.",
      },
    },
    { status: 500 },
  );
}
