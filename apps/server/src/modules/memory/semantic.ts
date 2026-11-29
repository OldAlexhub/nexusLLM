import { createHash } from "node:crypto";
import { normalizedMemory, statedFact } from "./facts";

export type ReviewMemory = {
  id: string;
  content: string;
  updatedAt: string;
  validUntil: string | null;
  importance: number;
  kind: string;
  status: string;
};
export const memoryRevision = (memories: ReviewMemory[]) =>
  createHash("sha256")
    .update(
      JSON.stringify(
        [...memories]
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((m) => [
            m.id,
            m.content,
            m.updatedAt,
            m.validUntil,
            m.importance,
            m.kind,
            m.status,
          ]),
      ),
    )
    .digest("hex");
export function cosine(a: Float32Array, b: Float32Array) {
  if (!a.length || a.length !== b.length) return null;
  let dot = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    aa += a[i]! ** 2;
    bb += b[i]! ** 2;
  }
  return aa &&
    bb &&
    Number.isFinite(dot) &&
    Number.isFinite(aa) &&
    Number.isFinite(bb)
    ? Math.max(-1, Math.min(1, dot / Math.sqrt(aa * bb)))
    : null;
}
/** Similarity ranks pairs for human review; it does not establish equivalence or contradiction. */
export function memoryPair(
  a: ReviewMemory,
  b: ReviewMemory,
  similarity: number,
) {
  const left = statedFact(a.content),
    right = statedFact(b.content);
  const reasons: string[] = [];
  if (normalizedMemory(a.content) === normalizedMemory(b.content))
    reasons.push("Same normalized text");
  if (
    left &&
    right &&
    left.key === right.key &&
    normalizedMemory(left.value) !== normalizedMemory(right.value)
  )
    reasons.push("Same stated property has different values");
  const numbers = (text: string) =>
    [...new Set(text.match(/[+-]?\d+(?:\.\d+)?/g) ?? [])].sort().join(",");
  if (
    numbers(a.content) &&
    numbers(b.content) &&
    numbers(a.content) !== numbers(b.content)
  )
    reasons.push("Different numbers: check their meaning and dates");
  const negative = (text: string) =>
    /\b(?:not|never|no longer|cannot|can't|don't|doesn't|isn't|aren't|won't)\b/i.test(
      text,
    );
  if (negative(a.content) !== negative(b.content))
    reasons.push("Different negation: check whether the statements disagree");
  const explicitConflict = reasons.includes(
    "Same stated property has different values",
  );
  if (
    similarity < 0.8 &&
    !explicitConflict &&
    !reasons.includes("Same normalized text")
  )
    return null;
  return {
    sources: [a, b],
    revision: memoryRevision([a, b]),
    similarity: Number(similarity.toFixed(5)),
    reasons: reasons.length
      ? reasons
      : ["Related meaning; review whether any information is redundant"],
    possibleConflict: reasons.some(
      (reason) =>
        reason.startsWith("Different") ||
        reason.startsWith("Same stated property"),
    ),
  };
}
