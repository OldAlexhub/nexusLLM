import { testContext } from "../../tests/helpers.ts";
import { writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw Error("Isolated database required");
const env = await testContext(),
  { ctx } = env;
try {
  const t = (await ctx.tenants.create("Synthetic task baseline")).id;
  const u = (
    await ctx.identity.createUser({
      username: "fixture",
      displayName: "Synthetic",
      password: "isolated baseline performance test",
      platformRole: "owner",
    })
  ).id;
  ctx.jobs.start(50);
  const rows = [];
  for (let i = 1; i <= 15; i++) {
    const start = performance.now();
    const run = await ctx.automation.create(t, u, {
      objective: "Compute the product",
      tools: ["calculate"],
      directSkill: { id: "calculate", input: { expression: i + " * 37" } },
    });
    let result;
    do {
      await wait(10);
      result = await ctx.db.get(
        "select r.status,r.output,j.started_at,j.created_at,j.finished_at from agent_runs r join jobs j on j.id=r.job_id where r.id=?",
        [run.id],
      );
    } while (!result.finished_at && performance.now() - start < 10000);
    rows.push({
      elapsed: performance.now() - start,
      queue: Date.parse(result.started_at) - Date.parse(result.created_at),
      status: result.status,
      verified: result.output.includes(String(i * 37)),
    });
  }
  const name = ctx.assignments ? "compatibility" : "baseline";
  writeFileSync(
    "benchmarks/results/tasks-" + name + ".json",
    JSON.stringify(rows, null, 2),
  );
  console.log(name, rows[0], rows.filter((x) => x.verified).length);
} finally {
  await env.cleanup();
}
