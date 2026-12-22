import { NextResponse } from "next/server";
import { z } from "zod";
import { executeDeterministicConfirm } from "@/server/agent/confirm";
import { handleApiError, requireApiUser } from "@/server/http/auth";

const confirmBodySchema = z.object({
  confirmationId: z.string().min(1).max(120),
  highValueAck: z.boolean().optional(),
});

/**
 * Deterministic order confirmation endpoint invoked by the UI "Confirm & Place"
 * button. The LLM never calls place_order inside Genie.
 */
export async function POST(req: Request) {
  try {
    const user = await requireApiUser(req);
    const body = await req.json().catch(() => null);
    const parsed = confirmBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid confirmation payload.",
            hint: 'Send JSON {"confirmationId": "conf_...", "highValueAck": true}.',
          },
        },
        { status: 400 },
      );
    }

    const order = await executeDeterministicConfirm({
      userId: user.userId,
      confirmationId: parsed.data.confirmationId,
      highValueAck: parsed.data.highValueAck,
    });

    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
