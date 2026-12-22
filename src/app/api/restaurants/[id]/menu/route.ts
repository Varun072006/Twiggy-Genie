import { NextResponse } from "next/server";
import { handleApiError, requireApiUser } from "@/server/http/auth";
import { getMenuForUser } from "@/server/services/search";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireApiUser(req);
    const { id } = await context.params;
    const menu = await getMenuForUser(user.userId, id);
    return NextResponse.json(menu);
  } catch (err) {
    return handleApiError(err);
  }
}
