import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { agentConfigSchema } from "../../apps/server/src/modules/agents";
import { adapterComparisons } from "../../apps/server/src/modules/training/review";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
function fixture() {
  const expected = {
    adapterId: "candidate",
    adapterSha256: "b".repeat(64),
    baseId: "base",
    baseSha256: "a".repeat(64),
    fileSize: 100,
  };
  const config = agentConfigSchema.parse({
    modelId: "base",
    instructions: "Answer briefly",
  });
  const modelIdentity = { sha256: expected.baseSha256, fileSize: 100 };
  const targets = [
    {
      agentId: null,
      config,
      modelIdentity,
      adapterSha256: undefined as string | undefined,
    },
    {
      agentId: null,
      config: { ...config, adapterId: "candidate" },
      modelIdentity,
      adapterSha256: expected.adapterSha256,
    },
  ];
  const cases = Array.from({ length: 4 }, (_, i) => ({
    prompt: `Question ${i}`,
    expected: "yes",
    rule: "exact",
  }));
  // An overall gain still loses a previously passing answer.
  const results = [0, 1].flatMap((target) =>
    Array.from({ length: 4 }, (_, index) => ({
      target,
      case: index,
      modelId: "base",
      adapterId: target ? "candidate" : null,
      answer: (target ? index > 0 : index === 0) ? "yes" : "no",
      passed: true,
    })),
  );
  const row = () => ({
    id: "run",
    name: "Fixture",
    targets: JSON.stringify(targets),
    results: JSON.stringify(results),
    cases: JSON.stringify(cases),
    sha256: sha(JSON.stringify(cases)),
  });
  return { expected, targets, results, cases, row };
}
it("reports individual regressions even when the total score improves and re-scores stored answers", () => {
  const f = fixture();
  expect(adapterComparisons(f.row(), f.expected)[0]).toMatchObject({
    total: 4,
    basePassed: 1,
    adapterPassed: 3,
    improved: 3,
    regressed: 1,
  });
});
it("rejects duplicate or missing answers and mismatched reported model or adapter", () => {
  for (const mutate of [
    (f: ReturnType<typeof fixture>) => {
      f.results[1] = f.results[0]!;
    },
    (f: ReturnType<typeof fixture>) => {
      f.results.pop();
    },
    (f: ReturnType<typeof fixture>) => {
      f.results[0]!.modelId = "other";
    },
    (f: ReturnType<typeof fixture>) => {
      f.results[0]!.adapterId = "candidate";
    },
  ]) {
    const f = fixture();
    mutate(f);
    expect(adapterComparisons(f.row(), f.expected)).toEqual([]);
  }
});
it("excludes stale weights, legacy identity, changed suites, and mismatched instructions", () => {
  for (const mutate of [
    (f: ReturnType<typeof fixture>) => {
      f.expected.baseSha256 = "c".repeat(64);
    },
    (f: ReturnType<typeof fixture>) => {
      f.expected.adapterSha256 = "c".repeat(64);
    },
    (f: ReturnType<typeof fixture>) => {
      f.targets[1]!.adapterSha256 = undefined;
    },
    (f: ReturnType<typeof fixture>) => {
      f.targets[1]!.config.instructions = "Other instructions";
    },
    (f: ReturnType<typeof fixture>) => {
      f.targets[1]!.config.knowledgeBaseIds = ["changing-data"];
    },
    (f: ReturnType<typeof fixture>) => {
      f.cases.pop();
      f.results = f.results.filter((r) => r.case < 3);
    },
  ]) {
    const f = fixture();
    mutate(f);
    expect(adapterComparisons(f.row(), f.expected)).toEqual([]);
  }
  const f = fixture();
  expect(
    adapterComparisons({ ...f.row(), sha256: "wrong" }, f.expected),
  ).toEqual([]);
});
