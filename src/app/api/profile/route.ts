import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/server/db";
import { getCityAverageCoords, getProfileByUserId } from "@/server/db/queries";
import { normalizeAllergens } from "@/server/domain/guards";
import { getNow } from "@/server/domain/lifecycle";
import { handleApiError, requireApiUser } from "@/server/http/auth";

const profileUpdateSchema = z.object({
  addressLabel: z.string().min(1).max(160).optional(),
  city: z.string().min(1).max(60),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: z.enum(["veg", "eggetarian", "jain", "nonveg"]),
  allergens: z.array(z.string().min(1).max(40)).max(20).default([]),
  defaultBudget: z.number().int().positive().max(100000).nullable().optional(),
});

export async function GET(req: Request) {
  try {
    const user = await requireApiUser(req);
    const profile = await getProfileByUserId(user.userId);
    return NextResponse.json({
      profile,
      needsOnboarding: !profile,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request) {
  try {
    const user = await requireApiUser(req);
    const raw = await req.json().catch(() => null);
    const parsed = profileUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid profile data.",
            hint: "Provide city, diet, allergens array, and optional defaultBudget/addressLabel.",
            details: parsed.error.flatten(),
          },
        },
        { status: 400 },
      );
    }

    const city = parsed.data.city.trim();
    let lat = parsed.data.lat;
    let lng = parsed.data.lng;
    if (lat === undefined || lng === undefined) {
      const avg = await getCityAverageCoords(city);
      if (!avg) {
        return NextResponse.json(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: `Unknown city "${city}".`,
              hint: "Choose Bengaluru, Mumbai, Delhi, Hyderabad, Pune, or Chennai.",
            },
          },
          { status: 400 },
        );
      }
      lat = avg.lat;
      lng = avg.lng;
    }

    const normalized = normalizeAllergens(parsed.data.allergens);
    const storedAllergens = [...normalized.known, ...normalized.unknown];
    const now = getNow();
    const db = getDb();

    const existing = await db
      .select({ userId: schema.profiles.userId })
      .from(schema.profiles)
      .where(eq(schema.profiles.userId, user.userId))
      .limit(1);

    const payload = {
      addressLabel: parsed.data.addressLabel?.trim() || `${city} Home`,
      city,
      lat,
      lng,
      diet: parsed.data.diet,
      allergens: storedAllergens,
      defaultBudget: parsed.data.defaultBudget ?? null,
      updatedAt: now,
    };

    if (existing[0]) {
      await db
        .update(schema.profiles)
        .set(payload)
        .where(eq(schema.profiles.userId, user.userId));
    } else {
      await db.insert(schema.profiles).values({
        userId: user.userId,
        ...payload,
      });
    }

    const updated = await getProfileByUserId(user.userId);
    return NextResponse.json({
      profile: updated,
      unknownAllergens: normalized.unknown,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
