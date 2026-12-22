"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  Loader2,
} from "lucide-react";

interface ToolTraceCardProps {
  toolName: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
}

export function ToolTraceCard({
  toolName,
  state,
  input,
  output,
  errorText,
}: ToolTraceCardProps) {
  const [open, setOpen] = useState(false);

  const isRunning = state === "input-streaming" || state === "input-available";
  const outputObj =
    output && typeof output === "object"
      ? (output as Record<string, unknown>)
      : null;
  const isError =
    state === "output-error" ||
    Boolean(errorText) ||
    outputObj?.ok === false ||
    Boolean(outputObj?.error);

  return (
    <div className="my-1.5 rounded-lg border border-slate-800 bg-slate-900/70 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-800/60 rounded-lg"
      >
        <span className="flex items-center gap-2 font-mono text-slate-200">
          <Wrench className="h-3.5 w-3.5 text-amber-400" />
          <span>{toolName}</span>
          {isRunning ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-sans text-sky-300">
              <Loader2 className="h-2.5 w-2.5 animate-spin" /> running
            </span>
          ) : isError ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-sans text-rose-300">
              <AlertTriangle className="h-2.5 w-2.5" /> blocked / error
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-sans text-emerald-300">
              <CheckCircle2 className="h-2.5 w-2.5" /> ok
            </span>
          )}
        </span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
        )}
      </button>

      {open && (
        <div className="space-y-2 border-t border-slate-800 px-3 py-2 font-mono text-[11px] text-slate-300">
          {input !== undefined && (
            <div>
              <div className="mb-1 text-[10px] uppercase tracking-wide text-slate-500">
                Arguments
              </div>
              <pre className="max-h-40 overflow-auto rounded bg-slate-950 p-2">
                {JSON.stringify(input, null, 2)}
              </pre>
            </div>
          )}
          {errorText && (
            <div className="text-rose-300">Error: {errorText}</div>
          )}
          {output !== undefined && (
            <div>
              <div className="mb-1 text-[10px] uppercase tracking-wide text-slate-500">
                Result
              </div>
              <pre className="max-h-60 overflow-auto rounded bg-slate-950 p-2">
                {JSON.stringify(output, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
