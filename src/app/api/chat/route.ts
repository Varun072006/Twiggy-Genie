import { NextResponse } from "next/server";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateId,
  stepCountIs,
  streamText,
  type UIMessage,
} from "ai";
import {
  assistantAlreadyAskedHighValueConfirm,
  classifyConfirmationMessage,
  executeDeterministicConfirm,
  getLatestPendingConfirmation,
} from "@/server/agent/confirm";
import { connectGenieMcpSession } from "@/server/agent/mcp-client";
import { getModelCandidates } from "@/server/agent/models";
import { buildGenieSystemPrompt } from "@/server/agent/prompt";
import { getProfileByUserId } from "@/server/db/queries";
import { isTwiggyError } from "@/server/domain/errors";
import { handleApiError, requireApiUser } from "@/server/http/auth";
import { getCartViewForUser } from "@/server/services/cart";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function extractTextFromUIMessage(msg: UIMessage): string {
  return msg.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n")
    .trim();
}

function streamStaticAssistantText(text: string): Response {
  const stream = createUIMessageStream({
    execute: ({ writer }) => {
      const partId = generateId();
      writer.write({ type: "text-start", id: partId });
      writer.write({ type: "text-delta", id: partId, delta: text });
      writer.write({ type: "text-end", id: partId });
    },
  });
  return createUIMessageStreamResponse({ stream });
}

export async function POST(req: Request) {
  let mcpClose: (() => Promise<void>) | null = null;
  try {
    const user = await requireApiUser(req);
    const body = (await req.json().catch(() => null)) as {
      messages?: UIMessage[];
    } | null;

    const uiMessages = Array.isArray(body?.messages) ? body.messages : [];
    if (uiMessages.length === 0) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "No chat messages provided.",
            hint: "Send `{ messages: [...] }` with at least one user message.",
          },
        },
        { status: 400 },
      );
    }

    const lastUserMessage = [...uiMessages]
      .reverse()
      .find((m) => m.role === "user");
    const lastUserText = lastUserMessage
      ? extractTextFromUIMessage(lastUserMessage)
      : "";

    const [profile, cart, pendingConf] = await Promise.all([
      getProfileByUserId(user.userId),
      getCartViewForUser(user.userId),
      getLatestPendingConfirmation(user.userId),
    ]);

    // Deterministic confirmation handler: code (NEVER the model) calls place_order.
    if (
      pendingConf &&
      cart.items.length > 0 &&
      classifyConfirmationMessage(lastUserText) === "affirmative"
    ) {
      if (pendingConf.requiresHighValueAck) {
        const priorMessages = uiMessages.slice(0, -1).map((m) => ({
          role: m.role,
          text: extractTextFromUIMessage(m),
        }));
        const alreadyAskedSecond =
          assistantAlreadyAskedHighValueConfirm(priorMessages);
        if (!alreadyAskedSecond) {
          return streamStaticAssistantText(
            `This order totals ₹${pendingConf.total}, which is above ₹2,000. Please confirm a second time by replying "yes" (or click the Confirm button in the cart panel) to place the order.`,
          );
        }
      }

      try {
        const order = await executeDeterministicConfirm({
          userId: user.userId,
          confirmationId: pendingConf.id,
          highValueAck: pendingConf.requiresHighValueAck ? true : undefined,
        });
        return streamStaticAssistantText(
          `Order placed! ID: **${order.orderId}**\n- Restaurant: ${order.restaurantName}\n- Total: ₹${order.total} (subtotal ₹${order.subtotal}, delivery ₹${order.deliveryFee})\n- Status: ${order.status}\n- ETA: ~${order.etaMinutes} min\n\n_${order.safetyReceipt.crossContaminationNote}_`,
        );
      } catch (err) {
        const msg = isTwiggyError(err)
          ? `${err.message} (${err.hint})`
          : "Could not place the order. Please preview your cart again.";
        return streamStaticAssistantText(`Unable to place order: ${msg}`);
      }
    }

    const candidates = getModelCandidates();
    if (candidates.length === 0) {
      return streamStaticAssistantText(
        "Genie has no LLM API key configured yet. Set `GROQ_API_KEY` (open-weights) or `GEMINI_API_KEY` in `.env` and restart the server. You can still use the MCP server at `/mcp` and REST endpoints directly.",
      );
    }

    const mcpSession = await connectGenieMcpSession({
      userId: user.userId,
      requestUrl: req.url,
      requestHeaders: req.headers,
      bearerToken: user.rawBearerToken,
    });
    mcpClose = mcpSession.close;

    const systemPrompt = buildGenieSystemPrompt({
      profile,
      hasCartItems: cart.items.length > 0,
      pendingConfirmation: pendingConf
        ? {
            id: pendingConf.id,
            total: pendingConf.total,
            requiresHighValueAck: pendingConf.requiresHighValueAck,
            expiresAt: pendingConf.expiresAt.toISOString(),
          }
        : null,
    });

    const modelMessages = await convertToModelMessages(uiMessages);

    // Real async fallback: iterate through candidates inside a single UI stream
    // so HTTP 429 / quota / timeout errors during generation fall back cleanly
    // before any text/tool output is emitted to the client.
    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        let lastError: unknown = null;
        try {
          for (const candidate of candidates) {
            let emittedOutput = false;
            try {
              const result = streamText({
                model: candidate.model,
                system: systemPrompt,
                messages: modelMessages,
                tools: mcpSession.tools,
                stopWhen: stepCountIs(8),
                abortSignal: req.signal,
              });

              const reader = result.toUIMessageStream().getReader();
              let streamErrorText: string | null = null;
              while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                if (value.type === "error" && !emittedOutput) {
                  streamErrorText = value.errorText || "Model stream error";
                  break;
                }
                if (
                  value.type === "text-delta" ||
                  value.type === "tool-input-start"
                ) {
                  emittedOutput = true;
                }
                writer.write(value);
              }
              if (streamErrorText !== null) {
                lastError = new Error(streamErrorText);
                console.warn(
                  `[Genie] Model ${candidate.provider}/${candidate.id} emitted error before output (${streamErrorText}); trying fallback...`,
                );
                continue;
              }
              return;
            } catch (err) {
              lastError = err;
              if (emittedOutput) {
                throw err;
              }
              console.warn(
                `[Genie] Model ${candidate.provider}/${candidate.id} failed before output; trying fallback...`,
                err,
              );
            }
          }
          throw lastError ?? new Error("All configured LLM providers failed.");
        } finally {
          await mcpSession.close();
        }
      },
    });

    return createUIMessageStreamResponse({ stream });
  } catch (err) {
    if (mcpClose) {
      await mcpClose().catch(() => {});
    }
    return handleApiError(err);
  }
}
