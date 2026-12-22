import crypto from "node:crypto";
import { getDb, schema } from "@/server/db";

const SENSITIVE_KEYS = /token|authorization|secret|password|cookie|key/i;

function sanitizeArgs(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object") return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.test(key)) {
      out[key] = "[REDACTED]";
    } else if (typeof value === "string" && value.length > 300) {
      out[key] = `${value.slice(0, 300)}...`;
    } else {
      out[key] = value;
    }
  }
  return out;
}

export async function logToolCall(params: {
  userId: string | null;
  toolName: string;
  args: unknown;
  ok: boolean;
  errorCode?: string | null;
  durationMs: number;
  source?: "mcp" | "rest" | "agent";
}): Promise<void> {
  try {
    const db = getDb();
    await db.insert(schema.toolLogs).values({
      id: `log_${crypto.randomUUID()}`,
      userId: params.userId,
      toolName: params.toolName,
      argsSanitized: sanitizeArgs(params.args),
      ok: params.ok,
      errorCode: params.errorCode ?? null,
      durationMs: Math.max(0, Math.round(params.durationMs)),
      source: params.source ?? "mcp",
    });
  } catch {
    // Logging must never break tool execution.
  }
}
