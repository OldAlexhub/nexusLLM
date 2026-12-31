import { resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { cpus, freemem } from "node:os";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fixture, transit } from "./fixture.mjs";
import { complete } from "../../apps/server/src/modules/chat/index.ts";
process.env.NXLLM_LLAMA_SERVER = resolve(
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const f = await fixture({
  NXLLM_MAX_THREADS: "4",
  NXLLM_RAM_BUDGET_MB: "8192",
});
const { ctx, t, u } = f;
try {
  const runOp = ctx.assignments.perform.bind(ctx.assignments);
  ctx.assignments.perform = async (...args) => {
    try {
      return await runOp(...args);
    } catch (e) {
      console.error(
        "Operation failed",
        args[2].id,
        e.name,
        e.message?.slice(0, 90),
        e.stack?.split("\n").find((line) => line.includes("operations.ts")),
      );
      throw e;
    }
  };
  const name =
    process.env.NEXUS_TASK_MODEL ?? "qwen2.5-0.5b-instruct-q4_k_m.gguf";
  const model = await ctx.models.importLocal(
    resolve(".nxllm-dev/models", name),
    "reference",
    name,
  );
  await ctx.models.setDefault("chat", model.id);
  await ctx.settings.set("resources", { maxContext: 4096, chatSlots: 1 });
  const interactive = async (hook) => {
    const query = "Give a concise tip for a commuter.";
    const start = performance.now(),
      signal = AbortSignal.timeout(90000);
    const p = await ctx.chat.prepare({
      tenantId: t,
      userId: u,
      config: null,
      history: [{ role: "user", content: query }],
      query,
      memoryAccess: null,
      signal,
      maxTokens: 48,
      temperature: 0,
    });
    try {
      const run = complete(p.lease, p.params, signal);
      const work = hook?.();
      const answer = await run;
      const latency = performance.now() - start;
      await work;
      assert.ok(answer.content.length);
      return latency;
    } finally {
      p.lease.release();
    }
  };
  const cpu = () =>
    cpus().reduce(
      (a, c) => [
        a[0] + c.times.idle,
        a[1] + Object.values(c.times).reduce((x, y) => x + y, 0),
      ],
      [0, 0],
    );
  const warm = await interactive();
  console.log("warm", warm);
  const base = await interactive(),
    start = Date.now(),
    before = cpu(),
    ram = freemem();
  let low = ram,
    peak = 0,
    r;
  const sampler = setInterval(() => {
    low = Math.min(low, freemem());
    peak = Math.max(peak, process.memoryUsage().rss);
  }, 100);
  let latency;
  try {
    r = await f.create({
      ...f.spec,
      model: true,
      formats: ["pdf", "json"],
      level: 3,
    });
    let yieldReason;
    latency = await interactive(async () => {
      const row = await f.until(r.id, "waiting for resources", 5000);
      yieldReason = row.data.issue;
      assert.match(yieldReason, /active model work/i);
      console.log("yield", yieldReason);
    });
    const x = await f.until(r.id, "completed", 180000);
    const details = await ctx.assignments.details(t, u, x.id),
      after = cpu();
    const recommendation = x.data.nodes.find((n) => n.tool === "model").result;
    const rows = x.data.nodes.find((n) => n.tool === "analysis").result.rows;
    assert.equal(rows[2][5], 75);
    assert.equal(rows[2][9], 80);
    assert.equal(rows[2][12], 33.333333);
    assert.ok(recommendation.model);
    const report = {
      name,
      warm,
      yieldReason,
      elapsed: Date.now() - start,
      base,
      latency,
      changePct: (latency / base - 1) * 100,
      cpuPct: 100 * (1 - (after[0] - before[0]) / (after[1] - before[1])),
      freeDeltaMB: (ram - low) / 1048576,
      peakNodeMB: peak / 1048576,
      modelEstimateMB: ctx.assignments.resources.sample().modelMB,
      queue: x.data.started - x.created_at,
      status: x.status,
      output: recommendation.text,
      steps: x.data.nodes.map((n) => [n.id, n.ms, n.tries, n.result.check]),
      files: details.files.map((f) => [f.name, f.size, f.sha]),
    };
    mkdirSync("benchmarks/results/tasks", { recursive: true });
    for (const item of details.files) {
      const file = await ctx.assignments.download(t, u, x.id, item.id);
      writeFileSync("benchmarks/results/tasks/" + item.name, file.bytes);
    }
    const source = transit
      .trim()
      .split("\n")
      .map((line) => line.split(","));
    writeFileSync(
      "benchmarks/results/tasks/input.json",
      JSON.stringify(source),
    );
    const replay = spawnSync(
      process.execPath,
      ["benchmarks/results/tasks/reproduce.cjs"],
      { input: JSON.stringify(source), encoding: "utf8", windowsHide: true },
    );
    assert.equal(replay.status, 0, replay.stderr);
    assert.deepEqual(JSON.parse(replay.stdout).rows, rows);
    report.scriptReplayed = true;
    writeFileSync(
      "benchmarks/results/tasks-live.json",
      JSON.stringify(report, null, 2),
    );
    console.log(report);
  } finally {
    clearInterval(sampler);
  }
} finally {
  await f.env.cleanup();
}
