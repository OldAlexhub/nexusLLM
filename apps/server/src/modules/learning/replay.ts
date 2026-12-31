import { diagnose, hash, type Evidence } from "./diagnosis";
import { verify } from "../evaluation/verify";
import type { Item } from "../evaluation/definition";
// A frozen development record only. Never dispatch tools or execute arbitrary source.
export async function replay(
  c: Item,
  answer: string,
  selected: string,
  available: readonly string[],
  raw: boolean,
) {
  if (c.partition !== "development" || !["exact", "number"].includes(c.method))
    throw Error("Unsupported diagnostic replay");
  const reference = hash(c.context),
    context = hash(selected) === reference;
  const verdict = await verify(c, answer);
  const expectedAvailable = available.some((v) => hash(v) === reference);
  const evidence: Evidence = {
    domain: c.category,
    capability: c.subcategory,
    method: c.method,
    population: raw ? "raw" : "assisted",
    context,
    outcome:
      verdict.outcome === "correct"
        ? "verified"
        : verdict.outcome === "incorrect"
          ? "failure"
          : "unknown",
    references: {
      reference,
      selected: hash(selected),
      expectedAvailable,
      verdict: verdict.outcome,
    },
    fault:
      verdict.outcome !== "incorrect"
        ? undefined
        : !expectedAvailable
          ? "missing knowledge"
          : !context
            ? "wrong document"
            : c.category === "reasoning"
              ? "reasoning"
              : undefined,
  };
  return { evidence, diagnosis: diagnose(evidence) };
}
