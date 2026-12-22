import { NextResponse } from "next/server";
import { isTwiggyError, TwiggyError } from "@/server/domain/errors";
import {
  extractBearerToken,
  verifyBearerToken,
} from "@/server/services/tokens";

export async function requireApiUser(req: Request): Promise<{
  userId: string;
  tokenId: string;
}> {
  const token = extractBearerToken(req.headers.get("authorization"));
  if (!token) {
    throw new TwiggyError(
      "UNAUTHORIZED",
      "Missing Bearer token in Authorization header.",
      {
        status: 401,
        hint: "Pass `Authorization: Bearer <token>`. You can mint a test token via POST /api/eval/token.",
      },
    );
  }

  const verified = await verifyBearerToken(token);
  if (!verified) {
    throw new TwiggyError("UNAUTHORIZED", "Invalid, revoked, or expired token.", {
      status: 401,
      hint: "Mint a fresh token via POST /api/eval/token or your account token settings.",
    });
  }

  return { userId: verified.userId, tokenId: verified.tokenId };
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
