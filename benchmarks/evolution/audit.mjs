// Offline reproduction uses only the saved synthetic development questions and observed outputs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  analyze,
  development,
  fingerprint,
} from "../../apps/server/src/modules/evolution/policy.ts";
import { performance } from "../../apps/server/src/modules/evolution/monitor.ts";
const load = (name) =>
  JSON.parse(
    readFileSync("benchmarks/results/phase9-" + name + ".json", "utf8"),
  );
const {
  competition: c,
  cycle: z,
  pause,
  actualInference,
} = load("competition");
assert.equal(actualInference, true);
const cases = development(c.spec);
assert.equal(cases.length, c.cases.length);
for (const [i, x] of cases.entries()) {
  const saved = c.cases[i];
  assert.equal(saved.prompt, x.item.prompt);
  assert.equal(saved.expected, x.item.expected);
  assert.equal(saved.family, x.family);
}
assert(pause > 0 && pause < c.rows.length);
assert.equal(c.rows.length, 2 * cases.length * c.spec.trials);
assert.equal(
  new Set(c.rows.map((x) => [x.index, x.target, x.trial].join())).size,
  c.rows.length,
);
assert(
  c.rows.every(
    (x) =>
      x.trace.requestHash &&
      x.trace.runtime &&
      typeof x.score === "number" &&
      typeof x.answer === "string",
  ),
);
assert.equal(z.training.metrics.frozenUnchanged, true);
assert.equal(z.training.sha, c.arms[1].lineage[0].artifact);
assert.equal(z.training.metrics.datasetSha256, c.arms[1].lineage[0].digest);
const report = analyze(cases, c.rows, 1, 1, c.policy, c.spec);
assert.equal(fingerprint(report), fingerprint(c.report));
assert.equal(report.recommendation, null);
const validation = load("governance");
assert(validation.syntheticScores && validation.realInferenceProbes);
assert.equal(validation.history.length, 2);
assert.deepEqual(validation.recoveryProcess, {
  exitAtChecking: 75,
  freshProcess: true,
});
assert.equal(validation.offlineReplay.length, 4);
assert(validation.offlineReplay.every((r) => r.answer && r.latencyMs > 0));
assert(validation.windows.length >= 8);
assert.equal(validation.memo.score, 1);
assert.deepEqual(
  validation.events
    .filter((x) => x.kind === "rollback")
    .map((x) => x.details.reason)
    .sort(),
  ["critical", "verified regression"],
);
for (const i of [0, 1])
  console.log("Arm", i, performance(c.rows.filter((x) => x.target === i)));
console.log(
  c.state,
  c.rows.length,
  "responses in",
  c.elapsed,
  "ms.",
  validation.checks.length,
  "controlled checks.",
);
