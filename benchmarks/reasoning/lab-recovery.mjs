// Exercise the real scheduler on a disposable cluster. No model inference is expected under this deliberately tiny budget.
import { testContext } from "../../tests/helpers.ts";
import { loadConfig } from "../../apps/server/src/config.ts";
import { createContext } from "../../apps/server/src/context.ts";
import { silentLogger } from "../../apps/server/src/modules/shared/index.ts";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import assert from "node:assert/strict";
if (process.env.NODE_ENV !== "test" || !process.env.NXLLM_TEST_DATABASE_URL)
  throw Error("Requires test-postgres");
if (process.argv[2] === "interrupt") {
  assert.match(process.env.NXLLM_TEST_SCHEMA, /^test_[0-9a-f]+$/);
  const ctx = await createContext(
    loadConfig({
      ...process.env,
      DATABASE_URL: process.env.NXLLM_TEST_DATABASE_URL,
    }),
    silentLogger,
  );
  ctx.jobs.start(100);
  for (let i = 0; i < 5000; i++) {
    const row = await ctx.db.get(
      "SELECT count(*) AS n FROM evaluation_observations",
    );
    if (+row.n >= 2) process.exit(23);
    await wait(5);
  }
  process.exit(2);
}
const env = await testContext();
const { ctx } = env,
  lab = ctx.evaluation.lab,
  cfg = ctx.config;
try {
  await ctx.jobs.stop();
  const t = (await ctx.tenants.create("Recovery")).id;
  const u = (
    await ctx.identity.createUser({
      username: "recovery",
      displayName: "Test",
      password: randomBytes(24).toString("hex"),
      platformRole: "owner",
    })
  ).id;
  const model = await ctx.models.importLocal(
    join(process.cwd(), ".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf"),
    "reference",
    "Qwen recovery",
  );
  const input = {
    profile: "quick",
    targets: [{ label: model.name, modelId: model.id, mode: "raw" }],
    ramLimitMB: 1,
    trials: 2,
    seed: 200,
  };
  const { id } = await lab.start(t, u, input);
  const code = await new Promise((res, rej) =>
    spawn(
      process.execPath,
      ["--import", "tsx", fileURLToPath(import.meta.url), "interrupt"],
      {
        windowsHide: true,
        stdio: "inherit",
        env: {
          ...process.env,
          NXLLM_TEST_SCHEMA: cfg.databaseSchema,
          NXLLM_DATA_PATH: cfg.dataDir,
          NXLLM_MODELS_PATH: cfg.modelsDir,
          NXLLM_RUNTIME_PATH: cfg.runtimeDir,
          NEXUS_STORAGE_DIR: "",
          NEXUS_APP_ID: "",
        },
      },
    )
      .once("exit", res)
      .once("error", rej),
  );
  assert.equal(code, 23);
  const before = await lab.detail(t, u, id);
  assert.equal(before.status, "running");
  assert.ok(before.results.length >= 2 && before.results.length < 40);
  ctx.jobs.start(100);
  async function finish() {
    for (let i = 0; i < 400; i++) {
      const run = await lab.detail(t, u, id);
      if (run.status === "succeeded") return run;
      assert.notEqual(run.status, "failed", run.error ?? "Failure");
      await wait(100);
    }
    throw Error("Recovery timed out");
  }
  const resumed = await finish();
  assert.equal(resumed.results.length, 40);
  assert.deepEqual(
    resumed.results.slice(0, before.results.length),
    before.results,
  );
  assert.ok(
    resumed.results.every(
      (m) =>
        m.score === null &&
        m.reason.startsWith("Resource limit") &&
        m.seed === 200 + m.trial,
    ),
  );
  assert.equal(resumed.lab_summary[0].accuracy, null);
  assert.equal(ctx.engine.pool.status().length, 0);
  await lab.change(t, u, id, "retry");
  const retried = await finish();
  assert.equal(retried.results.length, 80);
  assert.deepEqual(
    retried.results.filter((m) => m.attempt === 1),
    resumed.results,
  );
  assert.equal(retried.hash, before.hash);
  const next = await lab.start(t, u, input);
  await lab.change(t, u, next.id, "cancel");
  assert.equal((await lab.detail(t, u, next.id)).status, "cancelled");
  const report = {
    at: new Date().toISOString(),
    processExit: code,
    before: before.results.length,
    after: resumed.results.length,
    unchangedPriorResults: true,
    afterRetry: retried.results.length,
    ramLimitMB: 1,
    scored: resumed.lab_summary[0].n,
    workers: ctx.engine.pool.status().length,
    cancellation: true,
    hash: before.hash,
  };
  writeFileSync(
    "benchmarks/results/phase1-recovery.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(report);
} finally {
  await env.cleanup();
}
