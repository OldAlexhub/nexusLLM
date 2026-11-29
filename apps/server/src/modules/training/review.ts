import { createHash } from "node:crypto";
import { z } from "zod";
import { agentConfigSchema } from "../agents";
import { evaluationCaseSchema, scoreAnswer } from "../evaluation/scoring";

export const answerReviewSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  acceptRegression: z.boolean().default(false),
  acceptUnevaluated: z.boolean().default(false),
});
export type AnswerReview = z.infer<typeof answerReviewSchema>;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const identity = z.object({ sha256: z.string(), fileSize: z.number() });
const targetSchema = z.object({
  agentId: z.null(),
  config: agentConfigSchema,
  modelIdentity: identity,
  adapterSha256: z.string().optional(),
});
const resultSchema = z.object({
  target: z.number().int().min(0).max(1),
  case: z.number().int().min(0),
  answer: z.string().max(100000),
  modelId: z.string(),
  adapterId: z.string().nullable(),
});

/** Re-score complete paired answers; stored pass flags alone are never evidence. */
export function adapterComparisons(
  row: {
    id: string;
    name: string;
    targets: string;
    results: string;
    cases: string;
    sha256: string;
  },
  expected: {
    adapterId: string;
    adapterSha256: string | null;
    baseId: string;
    baseSha256: string | null;
    fileSize: number;
  },
) {
  try {
    if (
      !expected.baseSha256 ||
      !expected.adapterSha256 ||
      hash(row.cases) !== row.sha256
    )
      return [];
    const targets = z
      .array(targetSchema)
      .length(2)
      .parse(JSON.parse(row.targets));
    const tests = z
      .array(evaluationCaseSchema)
      .min(4)
      .max(20)
      .parse(JSON.parse(row.cases));
    const results = z
      .array(resultSchema)
      .length(tests.length * 2)
      .parse(JSON.parse(row.results));
    const candidate = targets.findIndex(
      (t) => t.config.adapterId === expected.adapterId,
    );
    if (candidate < 0) return [];
    const baseline = 1 - candidate;
    const base = targets[baseline]!,
      adapter = targets[candidate]!;
    if (
      base.config.adapterId ||
      adapter.adapterSha256 !== expected.adapterSha256
    )
      return [];
    if (
      targets.some(
        (t) =>
          t.config.modelId !== expected.baseId ||
          t.modelIdentity.sha256 !== expected.baseSha256 ||
          t.modelIdentity.fileSize !== expected.fileSize ||
          t.config.knowledgeBaseIds.length ||
          t.config.memory !== "none",
      )
    )
      return [];
    if (
      JSON.stringify(base.config) !==
      JSON.stringify({ ...adapter.config, adapterId: null })
    )
      return [];
    const keys = new Set(results.map((r) => `${r.target}:${r.case}`));
    if (
      keys.size !== results.length ||
      results.some(
        (r) =>
          r.case >= tests.length ||
          r.modelId !== expected.baseId ||
          r.adapterId !== (r.target === candidate ? expected.adapterId : null),
      )
    )
      return [];
    const cases = tests.map((test, index) => {
      const before = results.find(
        (r) => r.target === baseline && r.case === index,
      )!;
      const after = results.find(
        (r) => r.target === candidate && r.case === index,
      )!;
      return {
        ...test,
        baseAnswer: before.answer,
        adapterAnswer: after.answer,
        basePassed: scoreAnswer(test, before.answer).passed,
        adapterPassed: scoreAnswer(test, after.answer).passed,
      };
    });
    return [
      {
        id: row.id,
        name: row.name,
        suiteSha256: row.sha256,
        total: cases.length,
        basePassed: cases.filter((c) => c.basePassed).length,
        adapterPassed: cases.filter((c) => c.adapterPassed).length,
        improved: cases.filter((c) => !c.basePassed && c.adapterPassed).length,
        regressed: cases.filter((c) => c.basePassed && !c.adapterPassed).length,
        cases,
      },
    ];
  } catch {
    // Legacy, incomplete or incompatible evaluations remain visible in Evaluation,
    // but cannot support approval of these particular weights.
    return [];
  }
}
export type AdapterComparison = ReturnType<typeof adapterComparisons>[number];
