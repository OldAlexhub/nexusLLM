import { agentConfigSchema } from "../agents";
import { complete } from "../chat/inference";
import { generate } from "../academy/labs";
import { grade } from "../academy/grade";
import type { Academy } from "../academy";
import { guardTraining } from "../evaluation/contamination";
import type { Training } from "./index";
import type { Program } from "./plan";

export type Observation = {
  group: string;
  prompt: string;
  expected: string;
  baseline: string;
  candidate: string;
  before: boolean;
  after: boolean;
  ms: number[];
};
export function compare(
  rows: Observation[],
  validationDelta: number,
  minimumGains = 2,
) {
  const groups = [...new Set(rows.map((r) => r.group))].map((group) => {
    const sub = rows.filter((r) => r.group === group);
    return {
      group,
      total: sub.length,
      before: sub.filter((r) => r.before).length,
      after: sub.filter((r) => r.after).length,
      lost: sub.filter((r) => r.before && !r.after).length,
      gained: sub.filter((r) => !r.before && r.after).length,
    };
  });
  const regressions = groups.reduce((a, g) => a + g.lost, 0),
    gains = groups
      .filter((g) => g.group !== "retention")
      .reduce((a, g) => a + g.gained, 0);
  const stage = regressions
    ? "rejected"
    : gains >= minimumGains && validationDelta < 0
      ? "candidate ready"
      : "preliminary evaluation complete";
  const advice = regressions
    ? "Inspect lost controls and consider broader replay or a separate specialist."
    : gains >= minimumGains && validationDelta < 0
      ? "Replicate with additional seeds and independent questions before competition."
      : "No convincing gain. Compare retrieval before investing in more training.";
  return {
    groups,
    regressions,
    gains,
    stage,
    advice,
    rows,
    validationDelta,
    preliminary: true,
  };
}
const controls = [
  ["What is 39 plus 32? Reply with the integer only.", "71"],
  ["What is the capital of Spain? Reply with the city only.", "Madrid"],
  ["Return exactly the word plum in uppercase.", "PLUM"],
  ["If every tor is blue and X is a tor, is X blue? Reply yes or no.", "yes"],
  ["ما عاصمة مصر؟ أجب باسم المدينة فقط.", "القاهرة"],
  ["Reply with just the result of Python len([5,9,8]).", "3"],
  ["Translate water into French. Return just one word.", "eau"],
  ["How many hours are in two days? Reply with digits only.", "48"],
] as const;
export async function assess(
  a: Academy,
  training: Training,
  t: string,
  u: string,
  p: Program,
  id: string,
  delta: number,
  signal: AbortSignal,
  seen: string[],
) {
  const { ctx } = a,
    artifact = await training.evaluationModel(t, id, p.model, u);
  const tests = Array.from({ length: 8 }, (_, i) =>
    generate(
      p.lab,
      83171 + i * 179,
      2 + (i % 3),
      i < 4 ? "closed" : "transfer",
      "python",
      undefined,
      p.objective,
    ),
  );
  const rows: Observation[] = [
    ...tests.map((e, i) => ({
      group: i < 4 ? "target" : "transfer",
      prompt: e.prompt,
      expected: e.key,
    })),
    ...controls.map(([prompt, expected]) => ({
      group: "retention",
      prompt,
      expected,
    })),
  ].map((r) => ({
    ...r,
    baseline: "",
    candidate: "",
    ms: [],
    before: false,
    after: false,
  }));
  if (
    rows.some((r) =>
      seen.some(
        (x) => x.trim().toLowerCase() === r.prompt.trim().toLowerCase(),
      ),
    ) ||
    new Set(rows.map((r) => r.prompt)).size !== rows.length
  )
    throw Error("Development questions overlap. Review the assessment.");
  await guardTraining(
    a.db,
    t,
    rows.map((r) => ({ prompt: r.prompt, response: r.expected })),
  );
  for (const side of ["baseline", "candidate"] as const) {
    const candidate = side === "candidate";
    for (const [i, r] of rows.entries()) {
      signal.throwIfAborted();
      const at = Date.now();
      const prepared = await ctx.chat.prepare({
        tenantId: t,
        config: agentConfigSchema.parse({
          modelId: p.model,
          adapterId: candidate ? id : undefined,
          instructions:
            "Answer concisely with just the requested value. No explanation.",
        }),
        history: [{ role: "user", content: r.prompt }],
        query: r.prompt,
        memoryAccess: null,
        maxTokens: 64,
        temperature: 0,
        signal,
        adapterEvaluation: candidate
          ? { userId: u, sha256: artifact.sha256 }
          : undefined,
      });
      try {
        r[side] = (
          await complete(
            prepared.lease,
            { ...prepared.params, seed: 42 },
            signal,
          )
        ).content.trim();
        if (!r[side]) throw Error("Empty evaluation response");
      } finally {
        prepared.lease.release();
      }
      r.ms.push(Date.now() - at);
      const e = tests[i];
      const score = e
        ? (await grade(e, r[side], { runtime: ctx.studioRuntimes, signal }))
            .score
        : Number(
            r.expected === "PLUM"
              ? r[side] === r.expected
              : r[side].replace(/[.!]$/, "").toLowerCase() ===
                  r.expected.toLowerCase(),
          );
      if (score === null)
        throw Error(
          "Independent scoring unavailable. Manual evaluation required.",
        );
      r[candidate ? "after" : "before"] = score === 1;
    }
  }
  return {
    ...compare(rows, delta, p.minimumGains),
    adapter: artifact.sha256,
    at: Date.now(),
  };
}
