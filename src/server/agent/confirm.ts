import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { getDb, schema } from "@/server/db";
import { getNow } from "@/server/domain/lifecycle";
import { placeOrderForUser } from "@/server/services/orders";

export type ConfirmIntent = "affirmative" | "negative" | "other";

const AFFIRMATIVE_RE =
  /^(?:(?:yes+|yep|yeah|yup|sure|ok(?:ay)?|looks good)[, ]+)?(?:yes+|yep|yeah|yup|sure|ok(?:ay)?|confirm(?: it| the order| my order| order| please)?|go ahead|place(?: the| my)? order|order it|approve[d]?|proceed|do it)(?: please| thanks| thank you)?[.!]*$/i;

const NEGATIVE_OR_EDIT_RE =
  /\b(no|nope|nah|wait|stop|cancel|don't|dont|change|edit|remove|replace|instead|different|actually|maybe|hold on|not yet)\b/i;

/**
 * Classifies whether a user chat message is an unambiguous approval for the
 * pending order preview. Questions, edits, and negations never confirm.
 */
export function classifyConfirmationMessage(text: string): ConfirmIntent {
  const cleaned = text.trim();
  if (!cleaned || cleaned.includes("?")) return "other";
  if (NEGATIVE_OR_EDIT_RE.test(cleaned)) return "negative";
  if (AFFIRMATIVE_RE.test(cleaned)) return "affirmative";
  return "other";
}

export async function getLatestPendingConfirmation(userId: string) {
  const db = getDb();
  const now = getNow();
  const rows = await db
    .select()
    .from(schema.confirmations)
    .where(
      and(
        eq(schema.confirmations.userId, userId),
        isNull(schema.confirmations.usedAt),
        gt(schema.confirmations.expiresAt, now),
      ),
    )
    .orderBy(desc(schema.confirmations.createdAt))
    .limit(1);

  return rows[0] ?? null;
}

/**
 * Checks whether the previous assistant message already asked the user for the
 * second high-value confirmation (> ₹2,000).
 */
export function assistantAlreadyAskedHighValueConfirm(
  messages: Array<{ role: string; text: string }>,
): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role === "assistant") {
      return /confirm a second time|above ₹2,000.*confirm|second confirmation/i.test(
        m.text,
      );
    }
  }
  return false;
}

export async function executeDeterministicConfirm(params: {
  userId: string;
  confirmationId: string;
  highValueAck?: boolean;
}) {
  return placeOrderForUser(params.userId, {
    confirmationId: params.confirmationId,
    highValueAck: params.highValueAck,
  });
}
