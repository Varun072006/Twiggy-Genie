import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireApiUser } from "@/server/http/auth";
import { cancelOrderForUser } from "@/server/services/orders";

const cancelBodySchema = z
  .object({
    reason: z.string().max(200).optional(),
  })
  .optional();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireApiUser(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => undefined);
    const parsed = cancelBodySchema.safeParse(body);
    const result = await cancelOrderForUser(
      user.userId,
      id,
      parsed.success ? parsed.data?.reason : undefined,
    );
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
