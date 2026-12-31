import { z } from "zod";
import { AppError } from "../shared";
import { hash, restricted } from "../learning/diagnosis";
import { similar, type Guard } from "../learning/isolation";
import { grade, type Grade, type Runtime } from "./grade";
import { generate, version, fingerprint, type Exercise } from "./labs";
import type { Plan, Spec } from "./plan";
export type Attempt = {
  ordinal: number;
  at: number;
  decision: string;
  fingerprint: string;
  data: {
    exercise: Exercise;
    answer: string;
    grade: Grade;
    model: string;
    sha: string | null;
    ms: number;
    inference: number;
    tool: string;
    diagnosis: string;
    strategy: string;
    correction?: string;
  };
};
export function admission(e: Exercise, answer: string, g: Grade, gate: Guard) {
  if (
    !g.verified ||
    !answer ||
    !e.key ||
    e.source ||
    e.subjective ||
    ["transfer", "retention", "tool exam"].includes(e.mode)
  )
    return "ineligible";
  if (
    [e.prompt, e.key, answer].some(
      (x) => restricted(x) || gate.check(x, e.family),
    )
  )
    return "quarantine";
  if (e.lab === "arabic") return "linguistic review";
  return "pending";
}
export function select(attempts: Attempt[], cap: number) {
  const chosen: Attempt[] = [],
    counts = new Map<string, number>();
  let duplicates = 0,
    limited = 0;
  for (const a of attempts) {
    const e = a.data.exercise;
    if (
      chosen.some(
        (x) =>
          x.fingerprint === a.fingerprint ||
          similar(e.prompt, x.data.exercise.prompt),
      )
    ) {
      duplicates++;
      continue;
    }
    const n = counts.get(e.family) ?? 0;
    if (n >= cap || chosen.length >= 100) {
      limited++;
      continue;
    }
    counts.set(e.family, n + 1);
    chosen.push(a);
  }
  return { chosen, duplicates, limited };
}
const row = z
  .object({
    id: z.string(),
    exercise: z.string(),
    objective: z.string(),
    input: z.string(),
    preferred: z.string(),
    rejected: z.string().optional(),
    messages: z
      .array(
        z.object({ role: z.enum(["user", "assistant"]), content: z.string() }),
      )
      .length(2),
    fingerprint: z.string(),
    origin: z.string(),
    method: z.string(),
    family: z.string(),
    sources: z.array(z.string()).min(1),
    model: z.string(),
    verification: z.object({
      version: z.string(),
      method: z.string(),
      status: z.literal("verified"),
    }),
    difficulty: z.number(),
    language: z.string(),
    capability: z.string(),
    privacy: z.literal("personal synthetic"),
    partition: z.literal("train"),
    history: z.array(z.string()),
    eligibility: z.literal("owner approved"),
  })
  .strict();
export function reload(jsonl: string, digest: string) {
  if (hash(jsonl) !== digest)
    throw AppError.invalid("Dataset checksum mismatch");
  const ids = new Set<string>();
  return jsonl
    .trim()
    .split("\n")
    .map((line) => {
      const r = row.parse(JSON.parse(line));
      if (
        ids.has(r.id) ||
        r.messages[0]?.role !== "user" ||
        r.messages[1]?.role !== "assistant" ||
        r.messages[0]?.content !== r.input ||
        r.messages[1]?.content !== r.preferred ||
        hash(r.input + "\n" + r.preferred) !== r.fingerprint
      )
        throw AppError.invalid("Invalid example lineage");
      ids.add(r.id);
      return r;
    });
}
export async function pack(
  id: string,
  s: Spec,
  p: Plan,
  attempts: Attempt[],
  gate: Guard,
  env: Runtime,
  cap = 4,
) {
  const { chosen, duplicates, limited } = select(
    attempts.filter((x) => x.decision === "approved"),
    cap,
  );
  const lines = [];
  for (const a of chosen) {
    const d = a.data,
      e = d.exercise,
      expected = generate(
        p.lab,
        e.seed,
        e.level,
        e.mode,
        p.code,
        undefined,
        p.reason + " " + s.request,
      );
    if (
      e.source ||
      expected.key !== e.key ||
      fingerprint(expected) !== a.fingerprint ||
      admission(expected, d.answer, d.grade, gate) !== "pending" ||
      (await grade(expected, expected.key, env)).score !== 1
    )
      throw AppError.invalid(
        "Eligibility or verification changed. Review this exercise.",
      );
    const input = expected.prompt,
      preferred = expected.key,
      exercise = id + "-" + a.ordinal;
    lines.push(
      JSON.stringify(
        row.parse({
          id: hash(version + exercise),
          exercise,
          objective: p.skill,
          input,
          preferred,
          rejected:
            d.grade.score === 0 && d.grade.outcome !== "format mismatch"
              ? d.answer
              : undefined,
          messages: [
            { role: "user", content: input },
            { role: "assistant", content: preferred },
          ],
          fingerprint: hash(input + "\n" + preferred),
          origin: "deterministic synthetic",
          method: version,
          family: expected.family,
          sources: [hash(p.lesson)],
          model: d.model,
          verification: {
            version: d.grade.version,
            method: expected.method,
            status: "verified",
          },
          difficulty: e.level,
          language: e.language,
          capability: e.lab,
          privacy: "personal synthetic",
          partition: "train",
          history: [
            "generation",
            "attempt",
            "independent verification",
            "owner approval",
            "revalidation",
          ],
          eligibility: "owner approved",
        }),
      ),
    );
  }
  if (!lines.length)
    throw AppError.invalid("Approve an eligible synthetic example first.");
  const jsonl = lines.join("\n") + "\n",
    digest = hash(jsonl);
  reload(jsonl, digest);
  return {
    jsonl,
    manifest: {
      digest,
      version,
      guard: gate.stamp,
      study: id,
      count: lines.length,
      duplicates,
      limited,
      cap,
      synthetic: 1,
      partition: "train",
      schema: "academy.messages.v1",
    },
  };
}
