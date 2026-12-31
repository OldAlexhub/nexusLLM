// Synthetic multi-language work on a real scheduler. No external models or keys.
import { fixture, until } from "../tasks/fixture.mjs";
import { setTimeout as wait } from "node:timers/promises";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const { ctx, t, u, c, env } = await fixture(),
  l = ctx.lifecycle,
  db = ctx.db;
const evidence = {
  started: Date.now(),
  conversation: c,
  synthetic: true,
  checks: [],
  operations: [],
};
const check = (name) => {
  console.log(name);
  evidence.checks.push(name);
};
try {
  await ctx.automation.stop();
  await l.configure(
    t,
    u,
    {
      mode: "auto",
      manage: ["maintenance", "assignments", "experience"],
      events: true,
      briefing: "00:00",
    },
    0,
    true,
  );
  const tasks = [];
  for (const [language, objective] of [
    ["English", "Calculate 504 / 7"],
    ["Arabic", "احسب ٥٠٤ / ٧ من فضلك"],
    ["Egyptian Arabic", "عايزك تحسبلي ٥٠٤ / ٧ كده"],
    ["Mixed", "احسب the total 504 / 7 please"],
  ]) {
    const { id } = await ctx.assignments.create(t, u, {
      objective,
      memory: false,
    });
    tasks.push({ id, language, objective });
  }
  await ctx.assignments.due();
  assert.equal(
    (await db.all("SELECT * FROM jobs WHERE type='assignments.run'")).length,
    0,
  );
  check("Managed queue held until admission");
  await ctx.automation.scheduleDue();
  ctx.automation.start();
  for (const item of tasks) {
    const x = await until(ctx, t, u, item.id, "completed", 90000);
    const calc = x.data.nodes.find((n) => n.tool === "calculate");
    assert.equal(calc.result.rows[1][1], 72);
    assert.equal(calc.tries, 1);
    evidence.operations.push({
      ...item,
      answer: calc.result.text,
      elapsed: x.updated_at - x.created_at,
      deliverables: (await ctx.assignments.details(t, u, item.id)).files.length,
    });
  }
  check("Four independent assignment results without a connected client");
  await ctx.automation.stop();
  const first = await l.step(t, u);
  if (first.area !== "maintenance") assert(await l.briefing(t, u));
  const report = await l.report(
    await l.current(t, u),
    "daily",
    Date.now(),
    true,
  );
  evidence.review = report;
  assert.equal(report.summary.tasks.find((x) => x.status === "completed").n, 4);
  assert.equal(report.summary.training.updates, 0);
  assert.equal(
    report.summary.deliveries.total,
    evidence.operations.reduce((sum, x) => sum + x.deliverables, 0),
  );
  check("Report reconciles against stored task states and artifact counts");
  let tries = 0;
  ctx.jobs.register("test.recover", async () => ({ count: ++tries }), {
    resumable: true,
  });
  // Controlled restart markers, no CPU work is performed in the simulated crashes.
  await ctx.jobs.stop();
  for (const attempt of [1, 5]) {
    const j = await ctx.jobs.enqueue(
      "test.recover",
      "Synthetic interrupted job",
      {},
      { tenantId: t, createdBy: u },
    );
    await db.run(
      "UPDATE jobs SET status='running',attempts=?,run_owner='interrupted' WHERE id=?",
      [attempt, j.id],
    );
  }
  const { createContext } = await import("../../apps/server/src/context.ts");
  const { silentLogger } =
    await import("../../apps/server/src/modules/shared/index.ts");
  const config = ctx.config;
  await ctx.close();
  const fresh = await createContext(config, silentLogger);
  env.ctx.close = () => fresh.close();
  fresh.jobs.register("test.recover", async () => ({ count: ++tries }), {
    resumable: true,
  });
  fresh.jobs.start(100);
  await fresh.jobs.tick();
  for (let i = 0; i < 100; i++) {
    const rows = await fresh.db.all(
      "SELECT status,attempts FROM jobs WHERE type='test.recover' ORDER BY attempts",
    );
    if (rows.every((x) => ["failed", "succeeded"].includes(x.status))) {
      evidence.recovery = rows;
      break;
    }
    await wait(50);
  }
  assert.equal(tries, 1);
  assert.deepEqual(evidence.recovery, [
    { status: "succeeded", attempts: 2 },
    { status: "failed", attempts: 5 },
  ]);
  evidence.alerts = (await fresh.lifecycle.board(t, u)).alerts;
  assert(evidence.alerts.some((x) => x.includes("failed jobs")));
  check(
    "Controlled worker restart recovered one eligible job and held the exhausted one for review",
  );
  evidence.elapsedMs = Date.now() - evidence.started;
  writeFileSync(
    "benchmarks/results/phase10-operations.json",
    JSON.stringify(evidence, null, 2) + "\n",
  );
} finally {
  await env.cleanup();
}
