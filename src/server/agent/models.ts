import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";

export interface ModelCandidate {
  id: string;
  provider: "google" | "groq";
  model: LanguageModel;
}

/**
 * Builds the prioritized model chain:
 * - Gemini Flash first (when GEMINI_API_KEY / GOOGLE_GENERATIVE_AI_API_KEY is set)
 * - Groq open-weights primary (`openai/gpt-oss-120b`, overridable via GROQ_MODEL)
 * - Groq fast fallback (`openai/gpt-oss-20b`, overridable via GROQ_FALLBACK_MODEL)
 */
export function getModelCandidates(): ModelCandidate[] {
  const candidates: ModelCandidate[] = [];

  const geminiKey =
    process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (geminiKey) {
    const google = createGoogleGenerativeAI({ apiKey: geminiKey });
    const modelId = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    candidates.push({
      id: modelId,
      provider: "google",
      model: google(modelId),
    });
  }

  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    const groq = createGroq({ apiKey: groqKey });
    const primaryGroq = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
    const fallbackGroq = process.env.GROQ_FALLBACK_MODEL || "openai/gpt-oss-20b";
    candidates.push({
      id: primaryGroq,
      provider: "groq",
      model: groq(primaryGroq),
    });
    if (fallbackGroq && fallbackGroq !== primaryGroq) {
      candidates.push({
        id: fallbackGroq,
        provider: "groq",
        model: groq(fallbackGroq),
      });
    }
  }

  return candidates;
}
