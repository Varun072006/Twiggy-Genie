import crypto from "node:crypto";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { getDb, schema } from "@/server/db";
import { getCityAverageCoords } from "@/server/db/queries";
import { TwiggyError } from "@/server/domain/errors";
import { normalizeAllergens } from "@/server/domain/guards";
import { getNow } from "@/server/domain/lifecycle";
import type { Diet } from "@/server/domain/types";

const FALLBACK_CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  bengaluru: { lat: 12.96801, lng: 77.5871 },
  mumbai: { lat: 19.05897, lng: 72.87822 },
  delhi: { lat: 28.62248, lng: 77.21457 },
  hyderabad: { lat: 17.38923, lng: 78.48036 },
  pune: { lat: 18.51159, lng: 73.87447 },
  chennai: { lat: 13.06893, lng: 80.27467 },
};

export function hashApiToken(rawToken: string): string {
  const pepper = process.env.MCP_TOKEN_PEPPER;
  if (pepper) {
    return crypto
      .createHmac("sha256", pepper)
      .update(rawToken)
      .digest("hex");
  }
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateRawToken(prefix = "twg_"): string {
  return `${prefix}${crypto.randomBytes(24).toString("base64url")}`;
}

export async function issueTokenForUser(params: {
  userId: string;
  name: string;
  expiresInDays?: number;
}): Promise<{ id: string; token: string; tokenPrefix: string; expiresAt: Date | null }> {
  const db = getDb();
  const rawToken = generateRawToken("twg_");
  const tokenHash = hashApiToken(rawToken);
  const tokenPrefix = rawToken.slice(0, 10);
  const id = `tok_${crypto.randomUUID()}`;
  const expiresAt = params.expiresInDays
    ? new Date(getNow().getTime() + params.expiresInDays * 86_400_000)
    : null;

  await db.insert(schema.apiTokens).values({
    id,
    userId: params.userId,
    name: params.name,
    tokenHash,
    tokenPrefix,
    expiresAt,
  });

  return { id, token: rawToken, tokenPrefix, expiresAt };
}

function isTransientDbSocketError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; cause?: { code?: string } };
  const code = e.code ?? e.cause?.code ?? "";
  return (
    code === "ECONNRESET" ||
    code === "CONNECTION_CLOSED" ||
    code === "EPIPE" ||
    code === "ETIMEDOUT" ||
    code === "57P01"
  );
}

export async function verifyBearerToken(
  rawToken: string,
): Promise<{ userId: string; tokenId: string; tokenPrefix: string } | null> {
  if (!rawToken || rawToken.length < 16) return null;
  const db = getDb();
  const tokenHash = hashApiToken(rawToken);
  const now = getNow();

  const lookup = () =>
    db
      .select({
        id: schema.apiTokens.id,
        userId: schema.apiTokens.userId,
        tokenPrefix: schema.apiTokens.tokenPrefix,
        lastUsedAt: schema.apiTokens.lastUsedAt,
      })
      .from(schema.apiTokens)
      .where(
        and(
          eq(schema.apiTokens.tokenHash, tokenHash),
          isNull(schema.apiTokens.revokedAt),
          or(
            isNull(schema.apiTokens.expiresAt),
            gt(schema.apiTokens.expiresAt, now),
          ),
        ),
      )
      .limit(1);

  let rows;
  try {
    rows = await lookup();
  } catch (err) {
    // Retry once on transient pooler socket resets so valid tokens never turn into false 401s.
    if (isTransientDbSocketError(err)) {
      rows = await lookup();
    } else {
      throw err;
    }
  }

  const row = rows[0];
  if (!row) return null;

  // Throttle lastUsedAt updates to avoid extra concurrent pool pressure on every MCP call.
  const shouldBump =
    !row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > 60_000;
  if (shouldBump) {
    db.update(schema.apiTokens)
      .set({ lastUsedAt: now })
      .where(eq(schema.apiTokens.id, row.id))
      .catch(() => {});
  }

  return {
    userId: row.userId,
    tokenId: row.id,
    tokenPrefix: row.tokenPrefix,
  };
}

export function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  return match?.[1] ?? null;
}

export async function createEvalUserAndToken(input: {
  diet: Diet;
  allergens: string[];
  city: string;
  budget?: number | null;
}): Promise<{ token: string; userId: string }> {
  const db = getDb();
  const cityClean = input.city.trim();
  const dbCoords = await getCityAverageCoords(cityClean);
  const fallback = FALLBACK_CITY_COORDS[cityClean.toLowerCase()];
  const coords = dbCoords ?? fallback;

  if (!coords) {
    throw new TwiggyError(
      "VALIDATION_ERROR",
      `Unknown city "${cityClean}". Available cities: Bengaluru, Mumbai, Delhi, Hyderabad, Pune, Chennai.`,
      {
        status: 400,
        hint: "Pass one of the 6 seeded cities: Bengaluru, Mumbai, Delhi, Hyderabad, Pune, or Chennai.",
      },
    );
  }

  const normalized = normalizeAllergens(input.allergens);
  // Keep both normalized known allergens and any unknown strings so guards
  // can warn about unfamiliar allergy terms later.
  const storedAllergens = [...normalized.known, ...normalized.unknown];

  const userId = `eval_${crypto.randomUUID()}`;
  const email = `${userId}@eval.twiggy.local`;

  await db.insert(schema.users).values({
    id: userId,
    email,
    name: `Eval User (${cityClean})`,
    emailVerified: false,
    isEval: true,
  });

  await db.insert(schema.profiles).values({
    userId,
    addressLabel: `${cityClean} Average Location`,
    city: cityClean,
    lat: coords.lat,
    lng: coords.lng,
    diet: input.diet,
    allergens: storedAllergens,
    defaultBudget: input.budget ?? null,
  });

  const { token } = await issueTokenForUser({
    userId,
    name: "eval-token",
    expiresInDays: 7,
  });

  return { token, userId };
}
