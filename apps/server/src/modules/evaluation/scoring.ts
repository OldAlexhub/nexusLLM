import { z } from "zod";
export const evaluationCaseSchema = z
  .object({
    prompt: z.string().trim().min(1).max(4000),
    expected: z.string().trim().min(1).max(2000),
    rule: z.enum(["contains", "exact", "number", "json"]).default("contains"),
  })
  .strict();
type Case = z.infer<typeof evaluationCaseSchema>;
const normalize = (value: string) =>
  value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
      .join(",")}}`;
  return JSON.stringify(value);
}
export function scoreAnswer(
  test: Case,
  answer: string,
): { passed: boolean; reason: string } {
  let passed = false;
  if (test.rule === "contains")
    passed = normalize(answer).includes(normalize(test.expected));
  else if (test.rule === "exact")
    passed = normalize(answer) === normalize(test.expected);
  else if (test.rule === "number") {
    const actual = answer
      .trim()
      .replace(/^```(?:\w+)?\s*|\s*```$/g, "")
      .trim();
    passed =
      /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(actual) &&
      Number.isFinite(Number(actual)) &&
      Math.abs(Number(actual) - Number(test.expected)) <=
        Math.max(1e-9, Math.abs(Number(test.expected)) * 1e-9);
  } else {
    try {
      passed =
        canonical(
          JSON.parse(answer.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")),
        ) === canonical(JSON.parse(test.expected));
    } catch {
      passed = false;
    }
  }
  return {
    passed,
    reason: passed
      ? `${test.rule} check passed`
      : `${test.rule} check failed; review the recorded answer`,
  };
}
