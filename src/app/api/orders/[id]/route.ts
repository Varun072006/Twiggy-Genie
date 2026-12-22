import { NextResponse } from "next/server";
import { handleApiError, requireApiUser } from "@/server/http/auth";
import { trackOrderForUser } from "@/server/services/orders";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireApiUser(req);
    const { id } = await context.params;
    const order = await trackOrderForUser(user.userId, id);
    return NextResponse.json(order);
  } catch (err) {
    return handleApiError(err);
  }
}
