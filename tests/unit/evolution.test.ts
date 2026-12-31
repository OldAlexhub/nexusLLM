import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  auto,
  alarm,
  analyze,
  bucket,
  categories,
  decide,
  fingerprint,
  rules,
  spec,
  templates,
  type Case,
} from "../../apps/server/src/modules/evolution/policy";
import {
  frontier,
  mcnemar,
  paired,
  planSize,
  proportion,
  type Pair,
} from "../../apps/server/src/modules/evolution/stats";
import {
  nextStage,
  shadowResult,
} from "../../apps/server/src/modules/evolution/rollout";
import {
  slotKey,
  compatible,
  type Slot,
  type Run,
} from "../../apps/server/src/modules/evolution/registry";
import {
  interests,
  nextDue,
  schedule,
} from "../../apps/server/src/modules/evolution";
import type { Measurement } from "../../apps/server/src/modules/evaluation/protocol";
const seq = (n: number) => Array.from({ length: n }, (_, i) => i);
const sample = (n: number, w: number, l = 0, ratio = 1): Pair[] =>
  seq(n).map((i) => ({
    family: "unit" + i,
    group: "control",
    before: +(i >= w),
    after: +(i < w || i >= w + l),
    msA: 100,
    msB: 100 * ratio,
    ramA: 4000,
    ramB: 4000,
  }));
const p = rules.parse({ minimum: 50, retention: 50, margin: 0.12 });
const c = {
  objective: "Compare",
  foundation: "A",
  challengers: [{ modelId: "B" }],
};
const proof = {
  frozenUnchanged: true,
  deltaNorm: 0.5,
  initialFingerprint: "initial",
  finalFingerprint: "final",
  validationExamples: 5,
  adapterValidationLoss: 0.5,
  baseRevision: "base",
  deploymentSha256: "release",
  datasetSha256: "rows",
};
it.each([
  {},
  ...Object.keys(proof).map((k) => ({ [k]: undefined })),
  { initialFingerprint: "final" },
  { finalFingerprint: "initial" },
  { frozenUnchanged: false },
  { frozenUnchanged: 1 },
  { deltaNorm: 0 },
  { deltaNorm: -1 },
  { deltaNorm: Infinity },
  { deltaNorm: "1" },
  { validationExamples: 1 },
  { validationExamples: 0 },
  { validationExamples: 2.1 },
  { validationExamples: "2" },
  { adapterValidationLoss: -1 },
  { adapterValidationLoss: NaN },
  { adapterValidationLoss: Infinity },
  { adapterValidationLoss: null },
  { baseRevision: "foreign" },
  { deploymentSha256: "modified" },
  { datasetSha256: "other" },
  { initialFingerprint: "" },
  { finalFingerprint: "" },
])("eligibility proof %j", (x) => {
  expect(compatible({ ...proof, ...x }, "base", "release", "rows")).toBe(
    !Object.keys(x).length,
  );
});
it.each([
  { objective: "" },
  { category: "?" },
  { foundation: ".." },
  { challengers: [] },
  { challengers: [{}, {}] },
  { mode: "unknown" },
  { mode: "specialist" },
  { mode: "historical" },
  { mode: "multiple" },
  { mode: "efficiency" },
  { category: "efficiency" },
  { mode: "system" },
  { mode: "cross", challengers: [{ modelId: "A" }] },
  { mode: "multiple", challengers: [{ modelId: "B" }, { modelId: "B" }] },
  { seed: 0 },
  { trials: 0 },
  { trials: 6 },
  { temperature: -0.01 },
  { temperature: 1.1 },
  { maxTokens: 15 },
  { maxTokens: 2048 },
  { cases: 3 },
  { cases: 201 },
  { context: 512 },
  { context: 65536 },
  { ramMB: 100 },
  { seconds: 30 },
  { seconds: 86401 },
  { override: true },
  { challengers: [{ modelId: "B", score: 1 }] },
])("configuration rejects %j", (x) =>
  expect(spec.safeParse({ ...c, ...x }).success).toBe(false),
);
const checks = JSON.parse(
  readFileSync("benchmarks/results/phase9-reference.json", "utf8"),
) as { k: number; n: number; p: number; l: number; h: number }[];
it.each(checks)("R exact probability and interval $k / $n", (x) => {
  const [l, h] = proportion(x.k, x.n);
  expect(l).toBeCloseTo(x.l, 11);
  expect(h).toBeCloseTo(x.h, 11);
  expect(mcnemar(x.k, x.n - x.k)).toBeCloseTo(x.p, 11);
});
it("small uncertain gain needs new independent evidence", () =>
  expect(decide(p, "math", sample(8, 1), sample(8, 0), 1, 42).result).toBe(
    "insufficient",
  ));
it("significant quality gain on known software outcomes", () =>
  expect(decide(p, "math", sample(100, 60), sample(100, 0), 5, 42).result).toBe(
    "qualified",
  ));
it("no change can be inconclusive", () =>
  expect(paired(sample(8, 0)).nonInferior).toBe(false));
it("efficiency requires preserved quality and faster timing", () => {
  expect(
    decide(p, "efficiency", sample(100, 0, 0, 0.6), sample(100, 0), 5, 42)
      .result,
  ).toBe("qualified");
  expect(
    decide(p, "efficiency", sample(100, 0, 0, 0.96), sample(100, 0), 5, 42)
      .result,
  ).toBe("insufficient");
});
it("frontier preserves conflicting objectives", () => {
  const a = { quality: 0.96, ms: 500, memory: 2000 },
    b = { quality: 0.9, ms: 300, memory: 1600 };
  expect(frontier([a, b, { ...b, ms: 400 }])).toEqual([a, b]);
});
it("lower detectable differences require larger panels", () =>
  expect(planSize(0.05, 0.4)).toBeGreaterThan(planSize(0.1, 0.4)));
it.each(seq(30))("detect regression at loss level %i", (i) => {
  const rows = sample(100, 0, i + 1);
  if (i < 10) rows.forEach((x) => (x.ramB = 5300 + i * 100));
  if (i >= 10 && i < 20) rows.forEach((x) => (x.msB = 130 + i));
  const r = decide(p, "coding", sample(100, 65), rows, 5, 123);
  expect(r.result).toBe("rejected");
  expect(r.breaches.join()).toContain(
    i < 10 ? "Memory" : i < 20 ? "latency" : "Regression",
  );
});
it.each(seq(25))("retention cluster and repeated observations %i", (i) => {
  const n = 5 + i * 4,
    a = sample(n, 0),
    r = paired([...a, ...a], 44, 0.05, 5, 0.12);
  expect(r.n).toBe(n);
  expect(r.observations).toBe(2 * n);
  expect(r.nonInferior).toBe(1 - Math.pow(0.05 / 20, 1 / n) < 0.12);
});
it.each([
  { mode: "trainer" },
  { scope: "global" },
  { minimum: 1 },
  { retention: 5 },
  { alpha: 0.1 },
  { floor: 2 },
  { gain: 0 },
  { margin: 0 },
  { margin: 0.9 },
  { stages: [100] },
  { stages: [0, 100] },
  { stages: [5, 2, 100] },
  { stages: [10, 90] },
  { weights: [1, 1, 1] },
  { maxLatency: 0 },
  { maxMemory: 9 },
  { speedup: 0 },
  { events: 0 },
  { minutes: -1 },
  { failures: 1 },
  { qualityWindow: 0 },
  { badRate: 1 },
  { cooldownHours: 0 },
  { maxAgeDays: 200 },
  { shadowMin: 1 },
])("promotion policy rejects %j", (v) =>
  expect(rules.safeParse(v).success).toBe(false),
);
it.each(categories.filter((x) => !["general", "efficiency"].includes(x)))(
  "specialized authorization for %s",
  (category) => {
    const policy = rules.parse({
      mode: "specialists",
      automaticCategories: [category, "general", "efficiency"],
    });
    expect(auto(policy, category)).toBe(true);
    expect(auto(policy, "general")).toBe(false);
    expect(auto(policy, "efficiency")).toBe(false);
    expect(interests({ labels: [category], query: "", fast: false })[0]).toBe(
      category,
    );
    expect(spec.safeParse({ ...c, mode: "specialist", category }).success).toBe(
      true,
    );
  },
);
it.each(seq(20))("shadow evidence at index %i", (i) => {
  const cases = seq(20).map((j) => ({
    family: "f" + j,
    role: "shadow",
  })) as Case[];
  const rows = cases.flatMap((_, index) =>
    [0, 1].map((target) => ({
      index,
      target,
      trial: 0,
      score: index === i && target ? (i < 5 ? null : i < 10 ? 0 : 1) : 1,
    })),
  ) as Measurement[];
  if (i >= 10 && i < 15) rows.splice(i * 2, 1);
  const result = shadowResult(cases, rows, 1, 15, 0.8);
  expect(result.passed).toBe(i >= 15);
  expect(result.complete).toBe(i >= 5 && (i < 10 || i >= 15));
});
it.each(seq(20))("rollout stage and observation gate %i", (i) => {
  const stage = 1 + i,
    r = {
      plan: {
        rules: { ...p, stages: [stage, 50, 100], events: i + 1, minutes: i },
      },
    } as Run;
  const s = { state: "canary", stage, since: 1 } as Slot;
  expect(nextStage(s, r, i, 99999999)).toBeUndefined();
  expect(nextStage(s, r, i + 1, i * 60000 + 1)).toBe(50);
  expect(
    nextStage({ ...s, rollback_at: 500 }, r, i + 1, 99999999),
  ).toBeUndefined();
  expect(
    nextStage({ ...s, state: "recovering" }, r, i + 1, 99999999),
  ).toBeUndefined();
  const cohort = bucket("s", "session" + i);
  expect(cohort).toBe(bucket("s", "session" + i));
  expect(cohort).toBeLessThan(100);
});
it.each(seq(25))("rollback failure windows %i", (i) => {
  const n = i + 2,
    policy = { ...p, failures: n, qualityWindow: n + 5, badRate: 0.25 };
  const errors = seq(n).map((j) => (j % 2 ? "timeout" : "failure"));
  expect(alarm(policy, errors)).toBe("operational");
  expect(alarm(policy, ["complete", ...errors])).toBeNull();
  expect(alarm(policy, [["isolation", "integrity", "load"][i % 3]!])).toBe(
    "critical",
  );
  const quality = seq(n + 5).map((j) =>
    j <= Math.floor((n + 5) / 4) ? "wrong" : "pass",
  );
  expect(alarm(policy, quality)).toBe("verified regression");
  quality[0] = "pass";
  expect(alarm(policy, quality)).toBeNull();
});
it.each(
  ["manual", "recommend", "specialists", "automatic"].flatMap((mode) =>
    ["personal", "organization", "installation", "project:a", "project:b"].map(
      (scope) => ({ mode, scope }),
    ),
  ),
)("isolation and opt in $mode $scope", ({ mode, scope }) => {
  const set = rules.parse({ scope, mode, automaticCategories: ["math"] });
  expect(auto(set, "math")).toBe(["automatic", "specialists"].includes(mode));
  expect(auto(set, "coding")).toBe(false);
  const key = slotKey("t", "u", scope, "math");
  expect(key === slotKey("v", "u", scope, "math")).toBe(
    scope === "installation",
  );
  expect(key === slotKey("t", "v", scope, "math")).toBe(
    ["organization", "installation"].includes(scope),
  );
  expect(key).not.toBe(slotKey("t", "u", scope, "coding"));
});
it.each(Object.keys(proof).concat("parentId"))(
  "lineage changes with %s",
  (key) => {
    const before = { ...proof, parentId: "original" };
    expect(fingerprint(before)).not.toBe(
      fingerprint({ ...before, [key]: "changed" }),
    );
    expect(fingerprint(before)).toBe(
      fingerprint(Object.fromEntries(Object.entries(before).reverse())),
    );
  },
);
it.each(
  ["training", "daily", "weekly", "monthly", "custom"].flatMap((cadence) =>
    [2024, 2025].map((year) => ({ year, cadence })),
  ),
)("calendar schedule $cadence in $year", ({ year, cadence }) => {
  const now = Date.UTC(year, 0, 31),
    s = schedule.parse({ cadence, comparison: c, hours: 7 });
  expect((nextDue(s, now) - now) / 3600000).toBe(
    (
      {
        training: 1,
        weekly: 168,
        daily: 24,
        custom: 7,
        monthly: year === 2024 ? 696 : 672,
      } as Record<string, number>
    )[cadence],
  );
});
it("cumulative drift against original despite acceptable adjacent changes", () => {
  const cases = seq(600).map((i) => ({
    role: i < 300 ? "primary" : "retention",
    family: "f" + i,
    item: { category: "memory" },
  })) as Case[];
  const rows = cases.flatMap((_, index) =>
    [0, 1, 2].map((target) => ({
      target,
      index,
      trial: 0,
      score:
        index < 300
          ? +(target === 2 || index > 180)
          : +(index - 300 >= [30, 0, 42][target]!),
      latencyMs: 100,
      ramMB: 4000,
    })),
  ) as Measurement[];
  const result = analyze(
    cases,
    rows,
    2,
    1,
    p,
    spec.parse({ ...c, panel: "sealed" }),
  );
  const [recent, anchor] = result.candidates[0]!.against;
  expect(recent!.retention.effect).toBeCloseTo(-0.04);
  expect(anchor!.retention.effect).toBeCloseTo(-0.14);
  expect(anchor!.breaches.join()).toContain("Regression");
  expect(result.recommendation).toBeNull();
});
it("every priority template is convex", () => {
  for (const w of Object.values(templates))
    expect(w.reduce((a, b) => a + b)).toBeCloseTo(1);
});
