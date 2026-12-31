import { lab } from "./lab.mjs";
import {
  programSchema,
  variant,
} from "../../apps/server/src/modules/training/plan.ts";
import { domain, validation, controls } from "../reasoning/retention-cases.mjs";
import { writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { freemem } from "node:os";
const f = await lab(),
  { training, ctx, t, u, base, db } = f;
try {
  const p = programSchema.parse({
    mode: "optimize",
    objective: "Synthetic policy",
    strategy: "grid",
    maxTrials: 2,
    model: base.id,
    config: {
      method: "sft",
      device: "cuda",
      steps: 12,
      validateEvery: 6,
      checkpointEvery: 3,
      learningRate: 0.0006,
      batchSize: 2,
      ramBudgetMb: 3072,
    },
  });
  const report = {
    p,
    trials: [],
    interactive: [],
    selection: "Lowest held-out cross entropy only",
    base: base.sha256,
  };
  const dataset = await training.addDataset(
    t,
    u,
    "Policy search",
    [...domain, ...validation].map((x) => JSON.stringify(x)).join("\n"),
    true,
  );
  for (let i = 0; i < p.maxTrials; i++) {
    await f.ready();
    for (let n = 0; freemem() < 6400 * 1048576 && n < 360; n++)
      await wait(1000);
    report.warm = await f.answer(controls[1]);
    const configuration = variant(p, i);
    const { id } = await training.create(t, u, {
      name: "Hyperparameter comparison",
      baseModelId: base.id,
      datasetId: dataset.id,
      configuration,
    });
    const result = await f.run(id, async (r, cp) => {
      const at = Date.now();
      let response;
      try {
        response = await f.answer(controls[1]);
      } catch (e) {
        response = { error: e.message };
      }
      report.interactive.push({
        step: cp.step,
        response,
        elapsed: Date.now() - at,
        after: (
          await db.get("SELECT status FROM training_runs WHERE id=?", [id])
        ).status,
      });
    });
    console.log(
      i,
      result.metrics.adapterValidationLoss,
      report.interactive.at(-1),
    );
    report.trials.push(result);
  }
  report.winner = [...report.trials].sort(
    (a, b) => a.metrics.adapterValidationLoss - b.metrics.adapterValidationLoss,
  )[0].id;
  writeFileSync(
    "benchmarks/results/phase8-search.json",
    JSON.stringify(report, null, 2) + "\n",
  );
} finally {
  await f.env.cleanup();
}
