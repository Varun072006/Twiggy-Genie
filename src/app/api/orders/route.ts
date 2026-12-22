import { NextResponse } from "next/server";
import { handleApiError, requireApiUser } from "@/server/http/auth";
import { placeOrderInputSchema } from "@/server/mcp/schemas";
import {
  listOrdersForUser,
  placeOrderForUser,
} from "@/server/services/orders";

export async function GET(req: Request) {
  try {
    const user = await requireApiUser(req);
    const orders = await listOrdersForUser(user.userId);
    return NextResponse.json({ orders });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireApiUser(req);
    const body = await req.json().catch(() => null);
    const parsed = placeOrderInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid place_order payload.",
            hint: 'Send JSON {"confirmation_id": "...", "high_value_ack": true}.',
            details: parsed.error.flatten(),
          },
        },
        { status: 400 },
      );
    }

    const result = await placeOrderForUser(user.userId, {
      confirmationId: parsed.data.confirmation_id,
      highValueAck: parsed.data.high_value_ack,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
