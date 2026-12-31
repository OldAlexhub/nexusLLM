// Offline reproduction. Use --artifacts on the local machine that produced the adapters.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, globSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import {
  development,
  analyze,
  fingerprint,
  rules,
} from "../../apps/server/src/modules/evolution/policy.ts";
import { verifyLayout } from "../../apps/server/src/modules/training/integrity.ts";
import { readGguf } from "../../apps/server/src/modules/engine/gguf.ts";
import { trainingBases } from "../../apps/server/src/modules/training/index.ts";
const read = (name) =>
  JSON.parse(
    readFileSync("benchmarks/results/phase10-" + name + ".json", "utf8"),
  );
const pins = new Map(
  readFileSync("workers/worker-constraints.txt", "utf8")
    .split(/\r?\n/)
    .filter((x) => x && !x.startsWith("#"))
    .map((x) => x.split("==")),
);
for (const [path, packages] of [
  ["studio/media-manifest", ["piper-tts", "onnxruntime"]],
  ["studio/runtime-manifest", ["waitress"]],
  ...["training/packages-win32", "training/packages-win32-cuda"].map((path) => [
    path,
    ["torch", "psutil", "safetensors", "gguf", "transformers"],
  ]),
]) {
  const manifest = readFileSync("workers/" + path + ".json", "utf8");
  for (const pkg of packages) {
    const expected = "/" + pkg.replaceAll("-", "_") + "-" + pins.get(pkg);
    assert(
      manifest.includes(expected + "-") || manifest.includes(expected + "%2B"),
      path + " requires a constraint review for " + pkg,
    );
  }
}
const g = read("golden"),
  r = read("recovery"),
  z = g.training,
  m = z.metrics,
  c = g.comparison;
assert(g.syntheticInputs && g.realInference);
assert(g.verification.execution.tools.includes("calculate"));
assert.match(g.verification.answer, /20%/);
assert(
  g.verification.execution.reasoning.failures.includes("incorrect premise"),
);
assert(
  g.memory.length &&
    g.assignment.files.length &&
    g.assignment.status === "completed",
);
assert(
  g.weakness.ids.length &&
    g.studies.some((x) => g.weakness.ids.includes(x.gap)),
);
assert(g.log.some((x) => x.note === "Insufficient verified examples"));
assert(g.trial.manifest.membership.some((x) => g.weakness.ids.includes(x.gap)));
assert(
  g.trial.manifest.membership.every((x) =>
    g.studies.some(
      (y) =>
        y.study === x.study && y.attempts.some((a) => a.ordinal === x.ordinal),
    ),
  ),
);
assert.equal(g.examples.length, m.trainExamples + m.validationExamples);
assert.equal(m.steps, g.checkpoint.step);
assert(
  m.history.length === m.steps &&
    m.history.every(
      (x) =>
        x.updateNorm > 0 &&
        Number.isFinite(x.loss) &&
        Number.isFinite(x.gradientNorm),
    ),
);
assert(
  m.deltaNorm > 0 &&
    m.frozenUnchanged &&
    m.initialFingerprint !== m.finalFingerprint,
);
assert.equal(z.sha, g.trial.evidence.adapter);
assert.equal(z.id, g.link.source);
assert.equal(z.id, c.spec.challengers[0].adapterId);
assert.equal(g.link.competition, g.summary.summary.competitions[0].id);
const cases = development(c.spec);
assert.equal(c.rows.length, cases.length * 2 * c.spec.trials);
assert.equal(
  new Set(c.rows.map((x) => [x.target, x.index, x.trial].join())).size,
  c.rows.length,
);
assert(
  c.rows.every(
    (x) =>
      x.trace.runtime && x.trace.requestHash && typeof x.answer === "string",
  ),
);
const report = analyze(
  cases,
  c.rows,
  1,
  1,
  c.policy ?? rules.parse({}),
  c.spec,
);
assert.equal(fingerprint(report), fingerprint(c.report));
assert.equal(report.recommendation, null);
assert.equal(c.state, "rejected");
assert(
  g.feedback.length &&
    g.stages.some((x) => x.activity === "competition rejected"),
);
assert.equal(g.summary.summary.training.updates, 1);
assert(r.syntheticScores && r.realInferenceProbes);
assert.equal(r.source.run, g.run);
assert.equal(r.source.sha, z.sha);
assert.equal(r.source.competition, g.link.competition);
assert.deepEqual(r.recoveryProcess, { exitAtChecking: 75, freshProcess: true });
assert.deepEqual(
  r.events
    .filter((x) => x.kind === "rollback")
    .map((x) => x.details.reason)
    .sort(),
  ["critical", "verified regression"],
);
assert.equal(r.history.length, 2);
if (process.argv.includes("--artifacts")) {
  assert.match(z.id, /^train_[a-z0-9]+$/);
  const dirs = globSync(".nxllm-dev/phase8-lab/training/*/runs/" + z.id).filter(
    (p) => existsSync(join(p, "checkpoint.json")),
  );
  assert.equal(dirs.length, 1);
  const dir = dirs[0],
    gguf = join(dir, "adapter.gguf");
  const sha = (path) =>
    createHash("sha256").update(readFileSync(path)).digest("hex");
  verifyLayout(readGguf(gguf), statSync(gguf).size, trainingBases[0], z.config);
  assert.equal(sha(gguf), z.sha);
  assert.equal(sha(join(dir, "adapter_model.safetensors")), m.tensorSha256);
  assert.equal(
    sha(join(dirname(dirname(dir)), "datasets", z.dataset + ".jsonl")),
    m.datasetSha256,
  );
  assert.equal(sha(join(dir, "checkpoint.json")), m.checkpointSha256);
  for (const name of ["weights", "optimizer"]) {
    assert.match(
      g.checkpoint[name],
      /^(checkpoint-\d+\.safetensors|optimizer-\d+\.pt)$/,
    );
    assert.equal(
      sha(join(dir, g.checkpoint[name])),
      g.checkpoint[name + "Sha"],
    );
  }
  console.log("Verified dataset, optimizer, checkpoint, tensors and GGUF");
}
const operations = read("operations"),
  drill = read("crash"),
  tasks = read("acceptance");
assert.equal(operations.operations.length, 4);
assert(operations.operations.every((x) => x.answer.includes("= 72")));
assert.equal(drill.receipts, 1);
assert.equal(drill.attempts, 2);
assert(tasks.rows.length && tasks.rows.every((x) => x.ok));
console.log(
  "Verified",
  g.stages.length,
  "entries,",
  m.steps,
  "steps,",
  c.rows.length,
  "independent model outputs,",
  r.checks.length,
  "controlled governance checks,",
  tasks.rows.length,
  "task checks.",
  c.state,
);
if (process.argv.includes("--endurance")) {
  const e = read(
    "endurance-" +
      process.argv[process.argv.indexOf("--endurance") + 1] +
      (process.argv.includes("--mixed") ? "-mixed" : ""),
  );
  const profile = process.argv[process.argv.indexOf("--endurance") + 1];
  assert.equal(e.profile, profile);
  if (process.argv.includes("--mixed")) {
    assert(e.mixed && e.indexMs >= 0 && e.probes.length === e.iterations);
    assert(
      e.probes.every(
        (x, i) =>
          x.i === i &&
          x.generationMs > 0 &&
          x.answer.trim() &&
          x.exact === (x.answer.trim() === "17"),
      ),
    );
    console.log(
      "Exact answers on repeated retrieval probe",
      e.probes.filter((x) => x.exact).length,
      "of",
      e.iterations,
    );
  }
  assert.equal(
    e.target,
    1000 *
      {
        smoke: 120,
        hour: 3600,
        overnight: 28800,
        day: 86400,
        threeDays: 259200,
        week: 604800,
      }[profile],
  );
  assert(e.completed && e.elapsedMs >= e.target && e.restarts === 1);
  assert(
    e.iterations >= 2 && e.assignments.length === Math.ceil(e.iterations / 5),
  );
  assert(e.assignments.every((x) => x.status === "completed"));
  assert(e.samples.every((s, i) => i === 0 || s.at > e.samples[i - 1].at));
  assert.equal(e.errors.length, 0);
  assert.equal(e.answers, e.iterations);
  assert.equal(e.samples.length, e.iterations);
  assert.equal(
    e.assignments.length,
    new Set(e.assignments.map((x) => x.id)).size,
  );
  assert(e.samples.every((x) => !x.health.stalled && !x.health.failed));
  for (const key of [
    "chatMs",
    "memoryMs",
    "boardMs",
    "cpu",
    "rssMB",
    "freeMB",
    "diskMB",
    "dbBytes",
    "gpuUse",
    "gpuUsedMB",
    "queued",
    "gapMs",
    "taskMs",
  ]) {
    const values =
      key === "taskMs"
        ? e.assignments.map((x) => x.ms)
        : e.samples
            .map((x, i) =>
              key === "gapMs"
                ? i
                  ? x.at - e.samples[i - 1].at
                  : null
                : key === "queued"
                  ? x.health.queued
                  : key === "gpuUse"
                    ? x.gpu?.use
                    : key === "gpuUsedMB"
                      ? x.gpu?.used
                      : x[key],
            )
            .filter(Number.isFinite);
    if (!values.length) {
      console.log(key, "unavailable");
      continue;
    }
    const sorted = [...values].sort((a, b) => a - b);
    const q = (p) => sorted[Math.ceil(p * values.length) - 1];
    console.log(key, {
      first: values[0],
      last: values.at(-1),
      min: sorted[0],
      median: q(0.5),
      p95: q(0.95),
      max: sorted.at(-1),
    });
  }
  console.log(
    "Completed",
    e.elapsedMs,
    "ms",
    e.answers,
    "answers",
    e.assignments.length,
    "assignments",
  );
}
