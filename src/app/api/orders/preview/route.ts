import { NextResponse } from "next/server";
import { handleApiError, requireApiUser } from "@/server/http/auth";
import { previewOrderForUser } from "@/server/services/orders";

export async function POST(req: Request) {
  try {
    const user = await requireApiUser(req);
    const preview = await previewOrderForUser(user.userId);
    return NextResponse.json(preview);
  } catch (err) {
    return handleApiError(err);
  }
}
