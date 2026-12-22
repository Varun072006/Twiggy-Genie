"use client";

import { useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart } from "ai";
import { Send, Sparkles, Loader2, ShieldAlert } from "lucide-react";
import { ToolTraceCard } from "@/components/trace/tool-trace-card";

const SUGGESTED_PROMPTS = [
  "Order something spicy under 300 in 30 min",
  "Suggest a light dinner",
  "Chinese food please",
  "Order from Spice House 7",
];

export function GenieChat({
  onTurnComplete,
}: {
  onTurnComplete: () => Promise<void>;
}) {
  const [input, setInput] = useState("");

  const { messages, sendMessage, status, error } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    onFinish: async () => {
      await onTurnComplete();
    },
  });

  const isBusy = status === "submitted" || status === "streaming";

  async function submitText(text: string) {
    const trimmed = text.trim();
    if (!trimmed || isBusy) return;
    setInput("");
    await sendMessage({ text: trimmed });
  }

  return (
    <section className="flex h-[calc(100vh-7rem)] flex-col rounded-2xl border border-slate-800 bg-slate-900/40">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <h1 className="text-sm font-semibold text-white">Genie Assistant</h1>
        </div>
        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-300">
          MCP tools · place_order locked in code
        </span>
      </div>

      <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="mx-auto mt-10 max-w-md text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
              <Sparkles className="h-6 w-6" />
            </div>
            <h2 className="text-base font-semibold text-white">
              What are you craving today?
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Genie searches live open restaurants, enforces your diet and
              allergens in code, shows every MCP tool call, and never places an
              order without your confirmation.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => submitText(prompt)}
                  className="rounded-full border border-slate-700 bg-slate-800/60 px-3 py-1.5 text-xs text-slate-200 hover:border-amber-500/50 hover:text-amber-200"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${
                m.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                  m.role === "user"
                    ? "bg-amber-500 text-slate-950 font-medium"
                    : "border border-slate-800 bg-slate-900 text-slate-100"
                }`}
              >
                {m.parts.map((part, idx) => {
                  if (part.type === "text") {
                    return (
                      <div key={idx} className="whitespace-pre-wrap">
                        {part.text}
                      </div>
                    );
                  }
                  if (isToolUIPart(part)) {
                    return (
                      <ToolTraceCard
                        key={idx}
                        toolName={getToolName(part)}
                        state={part.state}
                        input={"input" in part ? part.input : undefined}
                        output={"output" in part ? part.output : undefined}
                        errorText={
                          "errorText" in part ? part.errorText : undefined
                        }
                      />
                    );
                  }
                  return null;
                })}
              </div>
            </div>
          ))
        )}

        {isBusy && (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
            Genie is thinking…
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error.message || "Chat request failed."}</span>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitText(input);
        }}
        className="flex gap-2 border-t border-slate-800 p-3"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Genie to search, edit cart, preview, or reply 'yes' to confirm…"
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          disabled={isBusy}
        />
        <button
          type="submit"
          disabled={isBusy || !input.trim()}
          className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          Send
        </button>
      </form>
    </section>
  );
}
