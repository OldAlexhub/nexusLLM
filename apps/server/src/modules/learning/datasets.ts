import type { Example, Guard } from "./isolation";
import { validateExample } from "./isolation";
import { AppError } from "../shared";
export const formats = [
  "verified correction",
  "instruction",
  "preference pair",
  "multi-turn",
  "tool selection",
  "structured output",
  "analytical",
  "recovery procedure",
  "programming",
] as const;
type Format = (typeof formats)[number];
// Only project the reviewed numerical example. An exporter cannot insert arbitrary text.
export function render(x: Example, format: Format, guard: Guard) {
  if (validateExample(x, guard) !== "pending review")
    throw AppError.invalid("Example failed isolation or independent checks.");
  const { prompt, response, rejected } = x;
  const n = Number(response);
  switch (format) {
    case "verified correction":
      return { prompt, response, rejected };
    case "instruction":
      return { instruction: prompt, response };
    case "preference pair":
      return { prompt, chosen: response, rejected };
    case "multi-turn":
      return {
        messages: [
          { role: "user", content: prompt },
          { role: "assistant", content: rejected },
          { role: "user", content: "Recheck the calculation." },
          { role: "assistant", content: response },
        ],
        lossMask: [0, 0, 0, 1],
      };
    case "tool selection":
      return {
        prompt,
        tool: "calculate",
        expression: prompt.replace("% of ", "*0.01*"),
        expected: n,
      };
    case "structured output":
      return { prompt, response: { value: n } };
    case "analytical":
      return {
        operation: "arithmetic",
        expression: prompt,
        expected: n,
        verification: "dual arithmetic",
      };
    case "recovery procedure":
      return {
        prompt,
        failed: rejected,
        procedure: [
          "Parse operands",
          "Recompute independently",
          "Compare the numeric labels",
        ],
        preferred: response,
      };
    case "programming":
      throw AppError.invalid(
        "A numerical correction does not verify a program. Preserve tested code in the assignment review archive.",
      );
  }
}
