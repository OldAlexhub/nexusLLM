/**
 * Nexus Reasoning (Phase 1 scope): inference profiles and reasoning effort map to measurable budgets — output tokens,
 * thinking tokens, retrieved items, context share and wall-clock limits — never to prompt wording alone.
 * Multi-step decomposition, verification passes and tool-based checking arrive in Phase 5.
 */
export type ProfileId = "fast" | "balanced" | "deep" | "maximum" | "experimental";
export type ReasoningEffort = "automatic" | "low" | "medium" | "high" | "maximum";

export interface InferenceProfile {
  id: ProfileId;
  label: string;
  description: string;
  maxOutputTokens: number;
  /** Whether thinking-capable models may think, and the effort used when automatic. */
  defaultEffort: Exclude<ReasoningEffort, "automatic">;
  knowledgeChunks: number;
  memoryItems: number;
  /** Share of the slot context that history + retrieved context may fill. */
  contextShare: number;
  timeLimitMs: number;
  temperature: number;
}

export const PROFILES: Record<ProfileId, InferenceProfile> = {
  fast: { id: "fast", label: "Fast", description: "Quick, short answers. No extended thinking.", maxOutputTokens: 512, defaultEffort: "low", knowledgeChunks: 4, memoryItems: 3, contextShare: 0.5, timeLimitMs: 60_000, temperature: 0.4 },
  balanced: { id: "balanced", label: "Balanced", description: "Good answers at reasonable speed.", maxOutputTokens: 1024, defaultEffort: "medium", knowledgeChunks: 6, memoryItems: 5, contextShare: 0.7, timeLimitMs: 180_000, temperature: 0.5 },
  deep: { id: "deep", label: "Deep", description: "More context and room to reason. Slower.", maxOutputTokens: 2048, defaultEffort: "high", knowledgeChunks: 8, memoryItems: 8, contextShare: 0.8, timeLimitMs: 600_000, temperature: 0.4 },
  maximum: { id: "maximum", label: "Maximum", description: "Highest quality within the server's budget.", maxOutputTokens: 4096, defaultEffort: "maximum", knowledgeChunks: 10, memoryItems: 10, contextShare: 0.85, timeLimitMs: 1_200_000, temperature: 0.3 },
  experimental: { id: "experimental", label: "Experimental", description: "Like Deep, and may use models larger than the memory budget (if enabled).", maxOutputTokens: 2048, defaultEffort: "high", knowledgeChunks: 8, memoryItems: 8, contextShare: 0.8, timeLimitMs: 1_200_000, temperature: 0.4 },
};

export function profile(id: string | undefined | null): InferenceProfile {
  return PROFILES[(id ?? "balanced") as ProfileId] ?? PROFILES.balanced;
}

/** Thinking-token allowance per effort (enforced through max_tokens; thinking is disabled at "low"). */
export const EFFORT_THINKING_TOKENS: Record<Exclude<ReasoningEffort, "automatic">, number> = { low: 0, medium: 768, high: 2048, maximum: 6144 };

/**
 * Heuristic complexity estimate for "automatic" effort. Deliberately simple and transparent; its benefit is measured
 * in Nexus Evaluation before it is trusted (Phase 5).
 */
export function estimateEffort(text: string): Exclude<ReasoningEffort, "automatic"> {
  const t = text.toLowerCase();
  let score = 0;
  if (text.length > 600) score++;
  if (text.length > 2000) score++;
  if (/```|function |class |def |select .* from|stack trace|traceback|error:/.test(t)) score++;
  const signals = t.match(/\b(prove|derive|step[- ]by[- ]step|why does|optimi[sz]e|compare|trade-?offs?|design|architecture|calculate|probability|equation|integral|algorithm)\b/g) ?? [];
  score += Math.min(3, new Set(signals).size + (signals.length ? 1 : 0));
  if (/\d+\s*[-+*/^]\s*\d+/.test(t)) score++;
  if (/^(hi|hello|thanks|thank you|ok|yes|no)\b/.test(t.trim()) && text.length < 40) return "low";
  return score >= 4 ? "high" : score >= 2 ? "medium" : "low";
}

export function resolveEffort(requested: ReasoningEffort | undefined, prof: InferenceProfile, text: string): Exclude<ReasoningEffort, "automatic"> {
  if (requested && requested !== "automatic") return requested;
  const est = estimateEffort(text);
  const order = ["low", "medium", "high", "maximum"] as const;
  // Automatic never exceeds the profile's default effort.
  return order[Math.min(order.indexOf(est), order.indexOf(prof.defaultEffort))]!;
}

/** Rough token estimate (≈3.5 chars/token for prose; conservative for budgeting, never for billing). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5) + 4;
}
