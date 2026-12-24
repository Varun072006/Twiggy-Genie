import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/server/http/auth";
import { createEvalUserAndToken } from "@/server/services/tokens";

const evalTokenBodySchema = z.object({
  diet: z.enum(["veg", "eggetarian", "jain", "nonveg"]).default("nonveg"),
  allergens: z.array(z.string().min(1).max(40)).max(20).default([]),
  city: z.string().min(1).max(60),
  budget: z.number().int().positive().max(100000).nullable().optional(),
});

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60;
const ipBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(req: Request): boolean {
  const fwd = req.headers.get("x-forwarded-for");
  const ip = fwd?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const bucket = ipBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    ipBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX) {
    return false;
  }
  bucket.count++;
  return true;
}

export async function POST(req: Request) {
  try {
    if (!checkRateLimit(req)) {
      return NextResponse.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: "Too many eval token requests. Please retry shortly.",
            hint: "Limit is 60 tokens/minute per IP.",
          },
        },
        { status: 429 },
      );
    }

    const requiredSecret = process.env.EVAL_TOKEN_SECRET;
    if (requiredSecret) {
      const provided = req.headers.get("x-eval-secret");
      if (provided !== requiredSecret) {
        return NextResponse.json(
          {
            error: {
              code: "UNAUTHORIZED",
              message: "Invalid or missing x-eval-secret header.",
              hint: "Provide the configured EVAL_TOKEN_SECRET in x-eval-secret.",
            },
          },
          { status: 401 },
        );
      }
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = evalTokenBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid request body for /api/eval/token.",
            hint: 'Send JSON {"diet": "veg|eggetarian|jain|nonveg", "allergens": [], "city": "Bengaluru", "budget": 400}.',
            details: parsed.error.flatten(),
          },
        },
        { status: 400 },
      );
    }

    const { token } = await createEvalUserAndToken(parsed.data);
    return NextResponse.json({ token }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
