import { lab } from "./lab.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { freemem } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
const f = await lab(),
  { training, t, u, base, db, ctx } = f;
const prior = JSON.parse(
  readFileSync("benchmarks/results/phase8-experiments.json", "utf8"),
);
const results = {};
try {
  for (const key of ["H", "A"]) {
    const source = prior.trials[key];
    const config =
      key === "H"
        ? { ...source.config, ramBudgetMb: 3072 }
        : {
            device: "cpu",
            steps: 4,
            method: "sft",
            checkpointEvery: 2,
            validateEvery: 2,
          };
    const dataset = await training.addDataset(
      t,
      u,
      "Verification " + key,
      source.manifest.map((r) => JSON.stringify(r)).join("\n"),
      true,
    );
    await f.ready();
    for (let i = 0; i < 300 && freemem() < 6300 * 1048576; i++)
      await wait(1000);
    const { id } = await training.create(t, u, {
      name: "Final validation " + key,
      baseModelId: base.id,
      datasetId: dataset.id,
      configuration: config,
    });
    const trial = await f.run(id);
    console.log(
      key,
      trial.metrics.deltaNorm,
      trial.metrics.preferenceBefore,
      trial.metrics.preferenceAfter,
    );
    const response = await f.answer(prior.cases.math[0], id);
    await f.unload();
    const pack = await training.pack(t, u, id);
    await assert.rejects(
      training.receive(t, u, base.id, { ...pack, sha: "0".repeat(64) }),
      /checksum/,
    );
    const transfer = await training.receive(t, u, base.id, pack);
    assert.equal(transfer.status, "quarantined");
    await assert.rejects(training.evaluationModel(t, transfer.id, base.id, u));
    await training.archive(t, u, id);
    await assert.rejects(
      training.evaluationModel(t, id, base.id, u),
      /archived/,
    );
    console.log("Transfer and archive verified", key, response.answer);
    results[key] = {
      trial,
      response,
      transfer,
      matchingOriginal: trial.sha === source.sha,
    };
    writeFileSync(
      "benchmarks/results/phase8-verification.json",
      JSON.stringify(results, null, 2) + "\n",
    );
  }
} finally {
  await f.env.cleanup();
}
