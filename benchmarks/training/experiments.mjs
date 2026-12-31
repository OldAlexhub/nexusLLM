import { lab } from "./lab.mjs";
import {
  domain,
  validation,
  replay,
  heldOut,
  controls,
} from "../reasoning/retention-cases.mjs";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { cpus, totalmem } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
const f = await lab(),
  { training, t, u, base, db, ready, run, answer } = f;
const report = {
  date: new Date().toISOString(),
  base: { name: base.name, sha256: base.sha256 },
  cpu: cpus()[0].model,
  ram: totalmem(),
  cases: {},
  trials: {},
};
const save = () =>
  writeFileSync(
    "benchmarks/results/phase8-experiments.json",
    JSON.stringify(report, null, 2) + "\n",
  );
const mix = domain.flatMap((r, i) => (i % 3 === 0 ? [r, replay[i / 3]] : [r]));
const math = Array.from({ length: 36 }, (_, i) => {
  const x = 20 * (i + 2),
    p = [10, 20, 25, 50][i % 4],
    v = (x * p) / 100;
  assert.equal(v, x / (100 / p));
  return {
    prompt: `What is ${p}% of ${x}? Reply with only the number.`,
    response: String(v),
    split: i < 32 ? "train" : "validation",
    rejected: String(v + 1),
  };
});
const numeric = math.map(({ rejected, ...r }) => r);
const tests = Array.from({ length: 8 }, (_, i) => ({
  prompt: `Calculate ${[25, 50][i % 2]} percent of ${84 + 40 * i}. Reply with only the number.`,
  expected: String((84 + 40 * i) / (i % 2 ? 2 : 4)),
  rule: "number",
}));
report.cases = { domain: heldOut, controls, math: tests };
const schedule = [
  [
    "A",
    numeric,
    { steps: 8, checkpointEvery: 2, validateEvery: 4, dropout: 0.05 },
  ],
  [
    "repeat",
    numeric,
    { steps: 8, checkpointEvery: 2, validateEvery: 4, dropout: 0.05 },
  ],
  [
    "early",
    numeric,
    { steps: 12, validateEvery: 2, patience: 2, minDelta: 100 },
  ],
  ["B", [...domain, ...validation], {}],
  ["C", [...mix, ...validation], {}],
  ["D", [...mix, ...validation], { retentionWeight: 1 }],
  ["E", numeric, { steps: 16 }],
  ["F", [...domain, ...validation, ...numeric], { steps: 48 }],
  ["G", numeric, { steps: 16 }],
  ["H", math, { method: "dpo", steps: 16, batchSize: 1 }],
  ["I", [...domain, ...validation], { method: "int4" }],
];
async function measure(id, full = true) {
  const results = {};
  for (const [family, cases] of Object.entries(report.cases)) {
    const answers = [];
    for (const c of full ? cases : cases.slice(0, 2))
      answers.push(await answer(c, id));
    const lost = [],
      gains = [];
    answers.forEach((a, i) => {
      const b = report.baseline?.[family].answers[i];
      if (b && b.passed !== a.passed) (a.passed ? gains : lost).push(i);
    });
    results[family] = {
      passed: answers.filter((a) => a.passed).length,
      lost,
      gains,
      answers: answers.map(({ answer, passed, ms }) => ({
        answer,
        passed,
        ms,
      })),
    };
  }
  await f.unload();
  console.log(
    id || "base",
    Object.values(results).map((x) => x.passed),
  );
  return results;
}
try {
  await ready();
  report.baseline = await measure();
  save();
  for (const [name, rows, config] of schedule) {
    console.log("Starting", name);
    const data = await training.addDataset(
      t,
      u,
      name + " synthetic approved",
      rows.map((r) => JSON.stringify(r)).join("\n"),
      true,
    );
    const configuration = {
      device: "cuda",
      method: "sft",
      learningRate: 0.001,
      steps: 32,
      validateEvery: 8,
      batchSize: 2,
      checkpointEvery: 8,
      ramBudgetMb: 2560,
      ...config,
    };
    if (name === "E") configuration.parentId = report.trials.B.id;
    await ready();
    const { id } = await training.create(t, u, {
      baseModelId: base.id,
      datasetId: data.id,
      name: "Controlled " + name,
      configuration,
    });
    const result = await run(
      id,
      name === "A"
        ? async (r, cp) => {
            await training.cancel(t, id, u);
            for (
              let i = 0;
              i < 300 && (await f.ctx.jobs.get(r.job_id)).status === "running";
              i++
            )
              await wait(100);
            report.interruption = {
              step: cp.step,
              job: r.job_id,
              signature: cp.signature,
            };
            await ready();
            await training.retry(t, id, u);
          }
        : name === "B"
          ? async () => {
              try {
                report.interactive = await answer(controls[0]);
              } catch (e) {
                report.interactive = { error: e.message };
              }
            }
          : undefined,
    );
    report.trials[name] = { ...result, manifest: rows };
    save();
    const m = result.metrics;
    console.log(name, m.steps, m.deltaNorm, m.resumedAt, m.validationDelta);
    if (name === "A") {
      assert(m.resumedAt > 0);
      await assert.rejects(training.approve(t, id, u, true), /isolated/);
      await assert.rejects(training.evaluationModel(t, id, base.id, "other"));
    }
    if (name === "early") assert.equal(m.steps, 6);
    if (name === "E")
      assert.equal(
        m.initialFingerprint,
        report.trials.B.metrics.finalFingerprint,
      );
    await f.unload();
    report.trials[name].results = await measure(
      id,
      !["A", "repeat", "early"].includes(name),
    );
    save();
  }
} finally {
  await f.env.cleanup();
}
