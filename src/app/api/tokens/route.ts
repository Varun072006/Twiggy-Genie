import { NextResponse } from "next/server";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/server/db";
import { getNow } from "@/server/domain/lifecycle";
import { handleApiError, requireApiUser } from "@/server/http/auth";
import { issueTokenForUser } from "@/server/services/tokens";

const createTokenSchema = z.object({
  name: z.string().min(1).max(60).default("MCP Client"),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

const revokeTokenSchema = z.object({
  id: z.string().min(1).max(120),
});

export async function GET(req: Request) {
  try {
    const user = await requireApiUser(req);
    const db = getDb();
    const tokens = await db
      .select({
        id: schema.apiTokens.id,
        name: schema.apiTokens.name,
        tokenPrefix: schema.apiTokens.tokenPrefix,
        lastUsedAt: schema.apiTokens.lastUsedAt,
        revokedAt: schema.apiTokens.revokedAt,
        expiresAt: schema.apiTokens.expiresAt,
        createdAt: schema.apiTokens.createdAt,
      })
      .from(schema.apiTokens)
      .where(eq(schema.apiTokens.userId, user.userId))
      .orderBy(desc(schema.apiTokens.createdAt))
      .limit(50);

    return NextResponse.json({ tokens });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireApiUser(req);
    const raw = await req.json().catch(() => ({}));
    const parsed = createTokenSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid token request.",
            hint: "Provide optional `name` (1–60 chars) and `expiresInDays` (1–365).",
          },
        },
        { status: 400 },
      );
    }

    const issued = await issueTokenForUser({
      userId: user.userId,
      name: parsed.data.name.trim(),
      expiresInDays: parsed.data.expiresInDays,
    });

    return NextResponse.json(
      {
        id: issued.id,
        token: issued.token,
        tokenPrefix: issued.tokenPrefix,
        expiresAt: issued.expiresAt?.toISOString() ?? null,
        note: "Store this token securely — it is only shown once.",
      },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireApiUser(req);
    const raw = await req.json().catch(() => null);
    const parsed = revokeTokenSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Missing token `id` to revoke.",
            hint: 'Send JSON {"id": "tok_..."}.',
          },
        },
        { status: 400 },
      );
    }

    const db = getDb();
    const updated = await db
      .update(schema.apiTokens)
      .set({ revokedAt: getNow() })
      .where(
        and(
          eq(schema.apiTokens.id, parsed.data.id),
          eq(schema.apiTokens.userId, user.userId),
          isNull(schema.apiTokens.revokedAt),
        ),
      )
      .returning({ id: schema.apiTokens.id });

    return NextResponse.json({
      revoked: updated.length > 0,
      id: parsed.data.id,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
