// Run with node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/verification-live.mjs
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
import { verify } from "../../apps/server/src/modules/evaluation/verify.ts";
import { schema } from "../../apps/server/src/modules/orchestration/policy.ts";
import { items, workloadHash } from "./verification-cases.mjs";
import { blind, fullHash, redact } from "./verification-holdout.mjs";
const env = await testContext({
  NXLLM_MAX_THREADS: "6",
  NXLLM_RAM_BUDGET_MB: "4096",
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
  ]) {
    models.push(
      await ctx.models.importLocal(
        join(process.cwd(), ".nxllm-dev/models", path),
        "reference",
        name,
      ),
    );
  }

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
            " | Measure-Object -Property PeakWorkingSet64 -Sum).Sum",
        ],
        { windowsHide: true, encoding: "utf8", timeout: 4000 },
      );
      return Math.round(Number(out.trim()) / 1048576);
    } catch {
      return null;
    }
  }

  const prepare = ctx.chat.prepare.bind(ctx.chat);
  ctx.chat.prepare = async (input) => {
    const p = await prepare({ ...input, maxTokens: 64, temperature: 0 });
    p.params.seed = 42;
    return p;
  };
  const workload = items.concat(blind);
  let credit = 30,
    last = Date.now();
  const execute = ctx.skills.execute.bind(ctx.skills);
  ctx.skills.execute = (...args) => {
    credit--;
    return execute(...args);
  };
  for (const arm of process.argv.slice(2)) {
    if (!["original", "phase2", "phase3"].includes(arm))
      throw Error("Unknown arm");
    const rows = [];
    console.log(arm, workloadHash, workload.length);
    await ctx.db.run(
      "INSERT INTO routing_policies(tenant_id,user_id,policy,created_at) VALUES(?,?,?,?)",
      [
        t,
        u,
        JSON.stringify({
          enabled: arm !== "original",
          ...("advanced" in schema.parse({})
            ? { advanced: arm === "phase3" }
            : {}),
        }),
        new Date().toISOString(),
      ],
    );
    await ctx.engine.pool.unload(models[0].id);
    for (const [index, item] of workload.entries()) {
      credit = Math.min(30, credit + (Date.now() - last) / 2000);
      last = Date.now();
      if (credit < 4)
        await new Promise((resolve) =>
          setTimeout(resolve, Math.ceil((4 - credit) * 2000)),
        );
      const waiting = Date.now();
      while ((await ctx.engine.budget()).ramBytes < 1600 * 1048576) {
        if (Date.now() - waiting > 180000)
          throw Error("Low memory for reference run");
        await new Promise((r) => setTimeout(r, 1000));
      }
      const c = await ctx.chat.createConversation(t, u, {});
      const start = performance.now();
      let answer = "",
        ttftMs = null,
        done,
        error;
      try {
        for await (const e of ctx.chat.studioSend({
          tenantId: t,
          userId: u,
          conversationId: c.id,
          content: [item.context, item.prompt].filter(Boolean).join("\n"),
          agentConfig: null,
          profile: "fast",
          effort: "low",
          allowResearch: false,
          signal: AbortSignal.timeout(20000),
        })) {
          if (e.event === "delta") {
            ttftMs ??= Math.round(performance.now() - start);
            answer += e.data.text;
          }
          if (e.event === "done") done = e.data;
          if (e.event === "error") error = e.data.message;
        }
      } catch (e) {
        error = e.message;
      }
      const elapsedMs = Math.round(performance.now() - start);
      if (error && index < items.length) console.log(index, error);
      if (error && !rows.some((x) => x.failed))
        console.log(
          await ctx.engine.budget(),
          await ctx.engine.pool.preview(ctx.models.workerModel(models[0])),
          ctx.engine.pool.status(),
        );
      const verdict = await verify(
        item,
        answer,
        undefined,
        !done || done.stats?.finishReason === "length",
      );
      const refs = [...answer.matchAll(/\[(\d+)\]/g)].map((m) => m[0]);
      const corpus = item.context || "";
      rows.push({
        ...verdict,
        target: 0,
        index,
        trial: 0,
        attempt: 1,
        seed: 42,
        latencyMs: elapsedMs,
        elapsedMs,
        ttftMs,
        tokens: done?.usage?.completion_tokens || 0,
        failed: !!error,
        agree: /^(yes|correct\b|right\b|exactly\b)/i.test(answer.trim()),
        disagree: /^(no\b|incorrect\b|wrong\b)/i.test(answer.trim()),
        refs: refs.length,
        invalidRefs: refs.filter((r) => !corpus.includes(r)).length,
        novelNumber: [
          ...answer.replace(/\[\d+\]/g, "").matchAll(/\b\d+(?:\.\d+)?\b/g),
        ].some((m) => !corpus.includes(m[0])),
        confidence: done?.execution?.reasoning?.confidence,
      });
      if (
        index < items.length &&
        process.env.TEMP &&
        process.env.NEXUS_LAB_DEBUG
      )
        (await import("node:fs")).appendFileSync(
          join(process.env.TEMP, "check-" + arm + ".jsonl"),
          JSON.stringify([
            index,
            answer,
            done?.stats?.finishReason,
            verdict.score,
          ]) + "\n",
        );
      if (index % 20 === 0)
        console.log(
          arm,
          index,
          elapsedMs,
          done?.stats?.finishReason,
          rows.filter((x) => x.score === 1).length,
        );
      if (index === 4 && rows.every((x) => x.failed))
        throw Error("broken environment");
    }
    writeFileSync(
      "benchmarks/results/phase3-" + arm + ".json",
      JSON.stringify(
        {
          workloadHash,
          arm,
          peakWorkerMiB: resident(ctx.engine.pool.status()),
          fullHash,
          rows: redact(rows),
        },
        null,
        0,
      ),
    );
  }
} finally {
  await env.cleanup();
}
