import { complete } from "../chat/inference";
import type { SkillScope, SkillResult } from "./index";
import { AppError } from "../shared";

// Internal symbol cannot be supplied in JSON tool arguments. Request copies share the meter.
export const inferenceMeter = Symbol("skill inference budget");
export type InferenceMeter = {
  remaining: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};
export function meter(s: SkillScope): InferenceMeter {
  return (s[inferenceMeter] ??= {
    remaining: Math.max(0, s.tokenBudget ?? 8192),
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 0,
  });
}
export function skillUsage(s: SkillScope): NonNullable<SkillResult["usage"]> {
  const m = meter(s);
  return {
    prompt_tokens: m.prompt_tokens,
    completion_tokens: m.completion_tokens,
    total_tokens: m.total_tokens,
  };
}
export async function completeSkill(
  s: SkillScope,
  lease: Parameters<typeof complete>[0],
  params: Parameters<typeof complete>[1],
) {
  const m = meter(s),
    maxTokens = Math.min(params.maxTokens, m.remaining);
  if (maxTokens < 32)
    throw AppError.invalid("The task has exhausted its inference budget.");
  m.remaining -= maxTokens;
  try {
    const result = await complete(lease, { ...params, maxTokens }, s.signal);
    const used = result.usage?.completion_tokens ?? maxTokens,
      prompt = result.usage?.prompt_tokens ?? 0;
    m.remaining += Math.max(0, maxTokens - used);
    m.completion_tokens += used;
    m.prompt_tokens += prompt;
    m.total_tokens += used + prompt;
    return result;
  } catch (error) {
    // Failed generation has no trustworthy usage receipt: retain the reservation.
    m.completion_tokens += maxTokens;
    m.total_tokens += maxTokens;
    throw error;
  }
}
