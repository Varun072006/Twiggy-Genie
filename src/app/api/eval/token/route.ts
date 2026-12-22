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

export async function POST(req: Request) {
  try {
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
