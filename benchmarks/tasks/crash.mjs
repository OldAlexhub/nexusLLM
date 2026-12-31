import { testContext } from "../../tests/helpers.ts";
import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { writeFileSync, readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { until } from "./fixture.mjs";
import { createContext } from "../../apps/server/src/context.ts";
import { loadConfig } from "../../apps/server/src/config.ts";
import { silentLogger } from "../../apps/server/src/modules/shared/index.ts";
import { schemaMigrations } from "../../apps/server/src/modules/db/schema.ts";
if (process.env.NODE_ENV !== "test" || !process.env.NXLLM_TEST_DATABASE_URL)
  throw Error("Disposable database required");
if (process.argv[2] === "worker") {
  const ctx = await createContext(loadConfig(process.env), silentLogger);
  const a = ctx.assignments,
    perform = a.perform.bind(a);
  a.perform = async (...args) => {
    const result = await perform(...args);
    if (args[2].tool === "outbox") process.exit(71);
    return result;
  };
  ctx.jobs.start(50);
} else {
  const env = await testContext(),
    { ctx } = env;
  let proc;
  try {
    const t = (await ctx.tenants.create("Shutdown test")).id;
    const u = (
      await ctx.identity.createUser({
        username: "crash",
        displayName: "Test",
        password: "temporary recovery test phrase",
        platformRole: "owner",
      })
    ).id;
    const row = await ctx.assignments.create(t, u, {
      objective: "Calculate 132 * 3",
      outbox: true,
    });
    ctx.jobs.start(50);
    const waiting = await until(ctx, t, u, row.id, "waiting for approval");
    await ctx.jobs.stop();
    await ctx.assignments.control(t, u, row.id, {
      op: "approve",
      node: "outbox",
      hash: waiting.data.approvals.outbox.hash,
    });
    proc = fork(fileURLToPath(import.meta.url), ["worker"], {
      execArgv: ["--import", "tsx"],
      windowsHide: true,
      env: {
        ...process.env,
        NXLLM_TEST_SCHEMA: ctx.config.databaseSchema,
        DATABASE_URL: ctx.config.databaseUrl,
        NXLLM_DATA_PATH: ctx.config.dataDir,
        NXLLM_MODELS_PATH: ctx.config.modelsDir,
        NXLLM_RUNTIME_PATH: ctx.config.runtimeDir,
        NEXUS_STORAGE_DIR: "",
        NEXUS_APP_ID: "",
      },
    });
    const [code] = await once(proc, "exit", {
      signal: AbortSignal.timeout(40000),
    });
    assert.equal(code, 71);
    const now = Date.now(),
      r = await ctx.assignments.require(t, u, row.id);
    assert.equal(r.status, "running");
    assert.equal((await ctx.jobs.get(r.job_id)).status, "running");
    await ctx.close();
    const recovered = await createContext(ctx.config, silentLogger);
    env.ctx.close = () => recovered.close();
    recovered.jobs.start(100);
    const x = await until(recovered, t, u, row.id, "completed", 40000);
    const effects = await recovered.db.all(
      "SELECT at FROM assignment_receipts WHERE task_id=?",
      [row.id],
    );
    const results = {
      exit: code,
      timeThroughLeaseExpiryMs: Date.now() - now,
      receipts: effects.length,
      attempts: (await recovered.jobs.get(r.job_id)).attempts,
      operationTries: Object.fromEntries(
        x.data.nodes.map((n) => [n.id, n.tries]),
      ),
    };
    assert.equal(results.receipts, 1);
    assert.equal(results.operationTries.calculate, 1);
    assert.equal(results.operationTries.outbox, 2);
    await recovered.automation.stop();
    await recovered.jobs.stop();
    await recovered.db.exec(readFileSync("scripts/rollback-phase10.sql", "utf8"));
    await recovered.db.exec(readFileSync("scripts/rollback-phase9.sql", "utf8"));
    await recovered.db.exec(readFileSync("scripts/rollback-phase8.sql", "utf8"));
    await recovered.db.exec(readFileSync("scripts/rollback-phase7.sql", "utf8"));
    await recovered.db.exec(
      readFileSync("scripts/rollback-phase6.sql", "utf8"),
    );
    await recovered.db.exec(
      readFileSync("scripts/rollback-phase5.sql", "utf8"),
    );
    assert.ok(await recovered.db.get("SELECT id FROM users WHERE id=?", [u]));
    const applied = await recovered.db.migrate(schemaMigrations);
    assert.deepEqual(applied, ["pg_023_assignments", "pg_024_learning", "pg_025_academy","pg_026_continuous","pg_027_evolution","pg_028_lifecycle"]);
    results.reapplied = applied;
    writeFileSync(
      process.argv.includes("--lifecycle")?"benchmarks/results/phase10-crash.json":"benchmarks/results/tasks-crash.json",
      JSON.stringify(results, null, 2),
    );
    console.log(results);
  } finally {
    if (proc && proc.exitCode === null) proc.kill();
    await env.cleanup();
  }
}
