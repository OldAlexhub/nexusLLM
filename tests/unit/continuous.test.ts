import { it, expect } from "vitest";
import {
  programSchema,
  variant,
  compatible,
  build,
  type Source,
} from "../../apps/server/src/modules/training/plan";
import { compare } from "../../apps/server/src/modules/training/assessment";
import { trainingBases } from "../../apps/server/src/modules/training";
const p = programSchema.parse({
  objective: "Develop mathematics",
  model: "small",
  mode: "optimize",
  config: {},
  maxTrials: 4,
  minimum: 6,
});
it("blocks unsupported hardware and inference-only formats with alternatives", () => {
  expect(compatible("other", p.config)).toMatch(/Inference only/);
  expect(compatible(trainingBases[2]!.ggufCatalogId, p.config)).toMatch(/CUDA/);
  expect(
    compatible(trainingBases[0]!.ggufCatalogId, {
      ...p.config,
      method: "int4",
    }),
  ).toMatch(/CUDA/);
  expect(
    compatible(trainingBases[0]!.ggufCatalogId, {
      ...p.config,
      device: "cuda",
      method: "int4",
    }),
  ).toBeUndefined();
});
it("bounds search and replays validation-selected settings at the full budget", () => {
  expect(variant(p, 1).learningRate).toBeLessThan(variant(p, 0).learningRate);
  const h = { ...p, strategy: "halving" as const };
  const best = variant(h, 1);
  expect(best.steps).toBe(p.config.steps / 2);
  expect(variant(h, 3, best)).toEqual({ ...best, steps: p.config.steps });
  expect(programSchema.safeParse({ ...p, maxTrials: 9 }).success).toBe(false);
});
it("detects losses even when an unrelated gain keeps the aggregate unchanged", () => {
  const observation = {
    prompt: "a",
    expected: "a",
    baseline: "a",
    candidate: "b",
    before: true,
    after: false,
    ms: [3, 3],
    group: "retention",
  };
  const r = compare(
    [
      observation,
      { ...observation, before: false, after: true, group: "target" },
    ],
    -1,
  );
  expect(r.regressions).toBe(1);
  expect(r.stage).toBe("rejected");
});
it("filters duplicates, preserves split boundaries and checks verified weakness and teacher requirements", () => {
  const rows = [
    "triangle",
    "square",
    "cube",
    "cone",
    "axis",
    "circle",
    "radius",
    "degree",
  ].map((word, i) => ({
    capability: p.lab,
    input: word,
    fingerprint: word,
    preferred: "a",
    family: word,
    gap: i ? "gap" : "other",
  })) as Source[];
  const x = build(p, [...rows, ...rows]);
  expect(
    x.manifest.excluded.duplicate ??
      x.manifest.excluded["duplicate or near duplicate"],
  ).toBe(8);
  expect(x.manifest.validation).toBe(2);
  expect(build({ ...p, mode: "weakness" }, rows, "inactive").reason).toMatch(
    /weakness/,
  );
  expect(build({ ...p, distill: true }, rows).rows).toHaveLength(0);
  expect(
    build({ ...p, config: { ...p.config, method: "dpo" } }, rows).rows,
  ).toHaveLength(0);
});
