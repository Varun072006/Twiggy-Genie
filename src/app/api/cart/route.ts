import { NextResponse } from "next/server";
import { handleApiError, requireApiUser } from "@/server/http/auth";
import { addToCartInputSchema } from "@/server/mcp/schemas";
import {
  addToCartForUser,
  clearCartForUser,
  getCartViewForUser,
} from "@/server/services/cart";

export async function GET(req: Request) {
  try {
    const user = await requireApiUser(req);
    const cart = await getCartViewForUser(user.userId);
    return NextResponse.json(cart);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireApiUser(req);
    const body = await req.json().catch(() => null);
    const parsed = addToCartInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid add_to_cart payload.",
            hint: 'Send JSON {"dish_id": "D0001", "quantity": 1, "replace_cart": false}.',
            details: parsed.error.flatten(),
          },
        },
        { status: 400 },
      );
    }

    const cart = await addToCartForUser(user.userId, {
      dishId: parsed.data.dish_id,
      quantity: parsed.data.quantity,
      replaceCart: parsed.data.replace_cart,
    });
    return NextResponse.json(cart);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireApiUser(req);
    const cart = await clearCartForUser(user.userId);
    return NextResponse.json(cart);
  } catch (err) {
    return handleApiError(err);
  }
}
