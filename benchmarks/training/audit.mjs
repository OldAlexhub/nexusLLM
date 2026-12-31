// Verify the real private outputs against the shareable synthetic evidence, without loading weights into a model.
import { globSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import assert from "node:assert/strict";
import { verifyLayout } from "../../apps/server/src/modules/training/integrity.ts";
import { readGguf } from "../../apps/server/src/modules/engine/gguf.ts";
import { trainingBases } from "../../apps/server/src/modules/training/index.ts";
import { compare } from "../../apps/server/src/modules/training/assessment.ts";
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const report = (name) => read("benchmarks/results/phase8-" + name + ".json");
const { trials: t } = report("experiments"),
  search = report("search"),
  additional = report("verification");
const cycles = [report("cycle"), report("cycle-repeat")];
const checks = [
  ...Object.values(t),
  ...search.trials,
  ...Object.values(additional).map((x) => x.trial),
  ...cycles.map((x) => x.training),
];
let steps = 0;
for (const r of checks) {
  assert.match(r.id, /^train_[a-z0-9]+$/);
  const dirs = globSync(".nxllm-dev/phase8-lab/training/*/runs/" + r.id);
  assert.equal(dirs.length, 1, r.id);
  const dir = dirs[0],
    gguf = join(dir, "adapter.gguf"),
    m = r.metrics;
  const cp = read(join(dir, "checkpoint.json"));
  assert.equal(sha(gguf), r.sha);
  verifyLayout(readGguf(gguf), statSync(gguf).size, trainingBases[0], r.config);
  assert.equal(sha(join(dir, "adapter_model.safetensors")), m.tensorSha256);
  assert.equal(
    sha(join(dirname(dirname(dir)), "datasets", r.dataset + ".jsonl")),
    m.datasetSha256,
  );
  assert.equal(sha(join(dir, "checkpoint.json")), m.checkpointSha256);
  for (const k of ["weights", "optimizer"]) {
    assert.match(cp[k], /^(checkpoint-\d+\.safetensors|optimizer-\d+\.pt)$/);
    assert.equal(sha(join(dir, cp[k])), cp[k + "Sha"]);
  }
  assert.equal(cp.step, m.steps);
  assert.equal(m.history.length, m.steps);
  assert(
    m.frozenUnchanged &&
      m.initialFingerprint !== m.finalFingerprint &&
      m.deltaNorm > 0,
  );
  assert(
    m.history.every(
      (h, i) =>
        h.step === i + 1 &&
        h.updateNorm > 0 &&
        Number.isFinite(h.loss) &&
        Number.isFinite(h.gradientNorm),
    ),
  );
  steps += m.steps;
}
assert.equal(t.A.sha, t.repeat.sha);
assert.equal(t.A.metrics.finalFingerprint, t.repeat.metrics.finalFingerprint);
assert(t.A.metrics.resumedAt > 0);
assert.equal(t.B.metrics.finalFingerprint, t.E.metrics.initialFingerprint);
assert.equal(t.H.sha, additional.H.trial.sha);
assert.equal(t.I.metrics.packedLayers, 168);
assert.equal(t.early.metrics.steps, 6);
assert(t.B.results.controls.lost.length > 0);
const fault = report("instability");
assert.equal(fault.exported, false);
assert.equal(fault.preserved.step, fault.updatesAttempted - 1);
for (const c of cycles) {
  const x = c.trial.evidence;
  assert.equal(c.training.sha, x.adapter);
  assert(c.defaultUnchanged && !c.approved.length && c.withdrawal);
  assert.deepEqual(compare(x.rows, x.validationDelta).groups, x.groups);
  assert.equal(x.rows.length, 16);
  assert(
    c.trial.manifest.membership.some((r) => c.weakness.ids.includes(r.gap)),
  );
}
console.log(
  JSON.stringify({
    verified: checks.length,
    steps,
    cycles: cycles.length,
    checks:
      "owner-local datasets, checkpoints, optimizer, GGUF, safetensors, history, lineage and paired observations",
  }),
);
