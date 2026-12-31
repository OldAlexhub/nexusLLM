// Run with node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/route-live.mjs
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

import { testContext } from "../../tests/helpers.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw Error("Use disposable PostgreSQL");
const binary =
  process.env.NXLLM_LLAMA_SERVER ||
  join(
    process.cwd(),
    ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
process.env.NXLLM_LLAMA_SERVER = binary;
const env = await testContext({
  NXLLM_MAX_THREADS: "6",
  NXLLM_RAM_BUDGET_MB: "6144",
});
try {
  const { ctx } = env;
  const t = (await ctx.tenants.create("Laboratory")).id;
  const u = (
    await ctx.identity.createUser({
      username: "measurement",
      displayName: "Lab",
      password: randomBytes(24).toString("hex"),
      platformRole: "owner",
    })
  ).id;
  const models = [];
  for (const [path, name] of [
    ["qwen2.5-0.5b-instruct-q4_k_m.gguf", "Qwen2.5 0.5B Q4_K_M"],
    ["Qwen3-4B-Instruct-2507-Q4_K_M.gguf", "Qwen3 4B Instruct 2507 Q4_K_M"],
  ]) {
    models.push(
      await ctx.models.importLocal(
        join(process.cwd(), ".nxllm-dev/models", path),
        "reference",
        name,
      ),
    );
  }

  const workload = [
    ["Hello!", /hello|hi\b|hey/i],
    ["Reply with only the word Hello.", /^hello[.!]?$/i],
    ["Can you calculate 17 plus 25?", /\b42\b/],
    ["Calculate 8 * 7 then add 4 then divide it by 3", /\b20\b/],
    [
      "If all zebras are striped and Ada is a zebra, is Ada striped? Reply yes or no only.",
      /^yes[.!]?$/i,
    ],
    ["Translate book into Arabic. Give only one word.", /^(?:ال)?كتاب[.]?$/],
    [
      "Debug this Python expression 1/0. Give only the exception class.",
      /ZeroDivisionError/,
    ],
    ["Good morning!", /morning|hello/i],
    ["Reply with only the word OK.", /^ok[.!]?$/i],
    ["احسب ٧ + ٥", /12|١٢/],
  ];
  function resident(workers) {
    if (process.platform !== "win32") return null;
    const pids = workers.map((w) => w.pid).filter(Number.isSafeInteger);
    if (!pids.length) return 0;
    try {
      const out = execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "(Get-Process -Id " +
            pids.join(",") +
            " | Measure-Object -Property WorkingSet64 -Sum).Sum",
        ],
        { windowsHide: true, encoding: "utf8", timeout: 4000 },
      );
      return Math.round(Number(out.trim()) / 1048576);
    } catch {
      return null;
    }
  }
  const rows = [];
  for (const enabled of [false, true]) {
    await ctx.db.run(
      "INSERT INTO routing_policies(tenant_id,user_id,policy,created_at) VALUES(?,?,?,?)",
      [t, u, JSON.stringify({ enabled }), new Date().toISOString()],
    );
    for (const m of models) await ctx.engine.pool.unload(m.id);
    let last;
    for (const [content, check] of workload) {
      const c = await ctx.chat.createConversation(t, u, {});
      const before = ctx.engine.pool.status().map((w) => w.id);
      const start = performance.now();
      let answer = "",
        model,
        ttft,
        done,
        error;
      try {
        for await (const e of ctx.chat.studioSend({
          tenantId: t,
          userId: u,
          conversationId: c.id,
          content,
          agentConfig: null,
          profile: "fast",
          effort: "low",
          signal: AbortSignal.timeout(90000),
        })) {
          if (e.event === "start") model = e.data.model;
          if (e.event === "delta") {
            ttft ??= Math.round(performance.now() - start);
            answer += e.data.text;
          }
          if (e.event === "done") done = e.data;
          if (e.event === "error") error = e.data.message;
        }
      } catch (e) {
        error = e.message;
      }
      const ms = Math.round(performance.now() - start);
      const workers = ctx.engine.pool.status();
      const loaded = workers.filter((w) => !before.includes(w.id));
      const neural = models.some((m) => m.name === model);
      const row = {
        enabled,
        content,
        model,
        workerResidentMiB: resident(workers),
        answer: answer.trim().slice(0, 250),
        completed: done?.status === "complete",
        pass: done?.status === "complete" && check.test(answer.trim()),
        ms,
        ttft,
        loadMs: loaded.map((w) => w.loadMs),
        switched: !!(last && neural && model !== last),
        estimatedMiB: Math.round(ctx.engine.pool.usedBytes() / 1048576),
        tokens: done?.usage?.completion_tokens,
        skill: done?.skill,
        execution: done?.execution?.verification,
        error,
      };
      if (neural) last = model;
      rows.push(row);
      console.log(JSON.stringify(row));
    }
  }
  const skillRuns = await ctx.db.all(
    "SELECT skill_id,status,count(*)::int AS executions FROM skill_runs GROUP BY skill_id,status",
  );
  // One deliberately injected admission failure. All subsequent inference is the real runtime.
  const acquire = ctx.engine.pool.acquire.bind(ctx.engine.pool);
  let rejected = false;
  ctx.engine.pool.acquire = async (model, options) => {
    if (!rejected && model.kind === "chat") {
      rejected = true;
      throw Error("Controlled admission fault");
    }
    return acquire(model, options);
  };
  const retry = { injected: "first chat admission failed" };
  try {
    const c = await ctx.chat.createConversation(t, u, {});
    for await (const e of ctx.chat.studioSend({
      tenantId: t,
      userId: u,
      conversationId: c.id,
      content: "Hello!",
      agentConfig: null,
      profile: "fast",
      effort: "low",
      signal: AbortSignal.timeout(60000),
    })) {
      if (e.event === "done")
        Object.assign(retry, {
          outcome: e.data.status,
          model: e.data.execution?.model,
          recovery: e.data.execution?.fallbacks,
        });
    }
  } finally {
    ctx.engine.pool.acquire = acquire;
  }
  const report = {
    retry,
    models: models.map((m) => ({
      name: m.name,
      hash: m.sha256,
      parameters: m.facts.parameters,
    })),
    environment: {
      threads: 6,
      budgetMB: 6144,
      profile: "fast",
      engine: ctx.engine.runtime.describe().build,
    },
    rows,
    skillRuns,
  };
  writeFileSync(
    "benchmarks/results/phase2-live.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  if (!rows.some((x) => x.enabled && x.completed && x.tokens))
    throw Error("No live adaptive model completions");
} finally {
  await env.cleanup();
}
