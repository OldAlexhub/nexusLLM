import type { Item } from "./definition";
import { latest } from "./statistics";
import type { Measurement } from "./protocol";
const advice = {
  Timeout: "Check the case deadline, context and engine queue.",
  "Resource limitation":
    "Check model admission, RAM budget and installed dependencies.",
  "Execution failure": "Inspect the runtime error and repeat after repair.",
  "Incomplete response": "Inspect finish reason and final answer budget.",
  "Instruction violation": "Test format compliance separately from reasoning.",
  "Arithmetic error":
    "Check operand extraction and arithmetic on development examples.",
  "Logical inconsistency": "Inspect which premise or inference was lost.",
  "Context misunderstanding":
    "Check ordering and conflicting facts in the supplied context.",
  "Missing knowledge": "Check abstentions on answerable questions.",
  "Incorrect tool selection":
    "Inspect the selected operation and argument order.",
  "Unsupported factual claim":
    "Check the claim and its attribution against the authorized source.",
  "Language comprehension":
    "Review meaning and accepted variants with a fluent reader.",
  "Retrieval failure":
    "Check access to expected documents and retrieval coverage.",
  "Programming failure": "Inspect failing vectors and query order.",
  "Task decomposition": "Check the first missing or incorrect step.",
};
export function classify(c: Item, m: Measurement): keyof typeof advice {
  if (m.outcome === "timeout") return "Timeout";
  if (m.score === null)
    return m.outcome === "missing_dependency" ||
      /resource|memory|budget/i.test(m.reason)
      ? "Resource limitation"
      : "Execution failure";
  if (m.outcome === "incomplete") return "Incomplete response";
  if (m.outcome === "unsupported") return "Unsupported factual claim";
  if (m.outcome === "inappropriately_uncertain") return "Missing knowledge";
  if (c.method === "tool") return "Incorrect tool selection";
  if (
    m.evidence.adherent === false ||
    m.evidence.citationCorrect === false ||
    c.method === "content"
  )
    return "Instruction violation";
  if (["sql", "program"].includes(c.method) || c.category === "Programming")
    return "Programming failure";
  if (m.trace.citations === 0 && c.capabilities.includes("retrieval"))
    return "Retrieval failure";
  if (/Arabic|English/.test(c.category)) return "Language comprehension";
  if (/Memory|Document/.test(c.category)) return "Context misunderstanding";
  if (c.method === "steps") return "Task decomposition";
  if (c.method === "math" || c.method === "number") return "Arithmetic error";
  return "Logical inconsistency";
}
export function weaknesses(cases: Item[], input: Measurement[]) {
  const groups = new Map<keyof typeof advice, Measurement[]>();
  const results = latest(input);
  for (const m of results) {
    if (m.score === 1 || m.outcome === "pending_review") continue;
    const k = classify(cases[m.index]!, m);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(m);
  }
  return [...groups]
    .map(([type, ms]) => {
      const items = ms.map((m) => cases[m.index]!);
      const n = new Set(items.map((i) => i.id)).size;
      const severity =
        ms.reduce((s, m) => s + 1 - (m.score ?? 0), 0) / ms.length;
      const difficulty =
        items.reduce(
          (s, c) =>
            s +
            { beginner: 1.5, intermediate: 1.25, advanced: 1, expert: 0.75 }[
              c.difficulty
            ],
          0,
        ) / ms.length;
      const reliability =
        ms.reduce(
          (s, m) =>
            s +
            (m.score === null
              ? 1
              : m.evidence.review?.valueOf() ||
                  m.evidence.adherent === false ||
                  m.evidence.executed ||
                  m.evidence.runner
                ? 1
                : 0.65),
          0,
        ) / ms.length;
      const frequency = ms.length / results.length;
      return {
        type,
        scope: ms.every((m) => m.score === null) ? "infrastructure" : "quality",
        frequency,
        severity,
        difficulty,
        reliability,
        n,
        count: ms.length,
        priority:
          (frequency * severity * difficulty * reliability * n) / (n + 5),
        advice: advice[type],
        ids: [...new Set(items.map((i) => i.id))],
      };
    })
    .sort((a, b) => b.priority - a.priority);
}
