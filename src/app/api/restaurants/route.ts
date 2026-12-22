import { NextResponse } from "next/server";
import { handleApiError, requireApiUser } from "@/server/http/auth";
import { searchRestaurantsInputSchema } from "@/server/mcp/schemas";
import { searchRestaurantsForUser } from "@/server/services/search";

function parseBool(v: string | null): boolean | undefined {
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  return undefined;
}

function parseIntOpt(v: string | null): number | undefined {
  if (v == null || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : undefined;
}

function parseFloatOpt(v: string | null): number | undefined {
  if (v == null || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export async function GET(req: Request) {
  try {
    const user = await requireApiUser(req);
    const sp = new URL(req.url).searchParams;
    const raw = {
      query: sp.get("query") ?? undefined,
      cuisine: sp.get("cuisine") ?? undefined,
      max_price: parseIntOpt(sp.get("max_price")),
      min_rating: parseFloatOpt(sp.get("min_rating")),
      max_eta: parseIntOpt(sp.get("max_eta")),
      veg: parseBool(sp.get("veg")),
      min_spice: parseIntOpt(sp.get("min_spice")),
    };

    const parsed = searchRestaurantsInputSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid search query parameters.",
            hint: "Check types for max_price, min_rating, max_eta, veg, and min_spice (0..5).",
            details: parsed.error.flatten(),
          },
        },
        { status: 400 },
      );
    }

    const result = await searchRestaurantsForUser(user.userId, {
      query: parsed.data.query,
      cuisine: parsed.data.cuisine,
      maxPrice: parsed.data.max_price,
      minRating: parsed.data.min_rating,
      maxEta: parsed.data.max_eta,
      veg: parsed.data.veg,
      minSpice: parsed.data.min_spice,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
