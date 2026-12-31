// Local timings with a real CPU model. A new database, server context and worker pool per run.
import { fixture } from "../tasks/fixture.mjs";
import { setTimeout as wait } from "node:timers/promises";
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import { streamCompletion } from "../../apps/server/src/modules/chat/inference.ts";
import assert from "node:assert/strict";
const now = () => performance.now(),
  start = now();
process.env.NXLLM_LLAMA_SERVER = resolve(
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const f = await fixture({
  NXLLM_MAX_THREADS: "4",
  NXLLM_RAM_BUDGET_MB: "8192",
});
const { ctx, t, u, env } = f;
const proof = {
  startupMs: now() - start,
  synthetic: true,
  model: "qwen2.5-0.5b-instruct-q4_k_m.gguf",
  turns: [],
  search: [],
  board: [],
};
try {
  await ctx.automation.stop();
  await ctx.settings.set("resources", {
    chatSlots: 1,
    threads: 4,
    maxContext: 4096,
  });
  const model = await ctx.models.importLocal(
    resolve(".nxllm-dev/models", proof.model),
    "reference",
    proof.model,
  );
  proof.sha = model.sha256;
  await ctx.models.setDefault("chat", model.id);
  const k = ctx.knowledge,
    begin = now(),
    kb = await k.create(t, "Transit planning");
  const record = await k.addDocument(
    t,
    kb.id,
    {
      filename: "schedule.txt",
      mime: "text/plain",
      data: Buffer.from(
        "The Meridian transit pass expires after 17 calendar days. Weekend service is included. بطاقات النقل صالحة لمدة ١٧ يومًا.",
      ),
    },
    { createdBy: u },
  );
  for (let i = 0; i < 300; i++) {
    const status = await ctx.jobs.require(record.jobId);
    if (status.status === "succeeded") break;
    assert.notEqual(status.status, "failed");
    await wait(100);
  }
  const doc = (await k.documents(t, kb.id))[0];
  assert.equal(doc.status, "indexed");
  proof.indexMs = now() - begin;
  proof.embedded = doc.embedded;
  for (const query of [
    "Meridian transit pass",
    "بطاقات النقل",
    "Meridian Weekend",
    "بطاقات Meridian",
    "Meridian transit pass",
  ]) {
    const tick = now();
    const hits = await k.search(t, [kb.id], query);
    proof.search.push({ query, ms: now() - tick, hits: hits.length });
    assert.match(JSON.stringify(hits), /17 calendar days/);
  }
  await assert.rejects(
    k.search((await ctx.tenants.create("Other")).id, [kb.id], "Meridian"),
    /another workspace/,
  );
  const query = "Give a concise tip for a commuter.";
  for (let i = 0; i < 7; i++) {
    const signal = AbortSignal.timeout(60000),
      tick = now();
    const p = await ctx.chat.prepare({
      tenantId: t,
      userId: u,
      config: null,
      query,
      history: [{ role: "user", content: query }],
      memoryAccess: null,
      signal,
      maxTokens: 48,
      temperature: 0,
    });
    const turn = {
      kind: i === 0 ? "cold" : i % 2 ? "warm" : "concurrent",
      acquireMs: now() - tick,
      worker: ctx.engine.pool.status().find((w) => w.modelId === model.id).id,
    };
    const operation = async () => {
      const begin = now();
      const task = await f.create({
        ...f.spec,
        objective: "Analyze transit performance",
      });
      await ctx.assignments.due();
      const done = await f.until(task.id);
      return { id: done.id, status: done.status, ms: now() - begin };
    };
    let job;
    try {
      for await (const event of streamCompletion(p.lease, p.params, signal)) {
        if (event.type === "delta" && turn.firstTokenMs === undefined) {
          turn.firstTokenMs = now() - tick;
          if (turn.kind === "concurrent") job = operation();
        }
        if (event.type === "done") {
          turn.totalMs = now() - tick;
          turn.usage = event.usage;
          turn.timings = event.timings;
          turn.finish = event.finishReason;
        }
      }
    } finally {
      p.lease.release();
    }
    if (job) turn.job = await job;
    assert(turn.firstTokenMs > 0 && turn.usage.completion_tokens > 0);
    proof.turns.push(turn);
    const when = now();
    await ctx.lifecycle.board(t, u);
    proof.board.push(now() - when);
  }
  proof.workers = new Set(proof.turns.map((x) => x.worker)).size;
  proof.sample = await ctx.lifecycle.sample();
  proof.elapsed = now() - start;
  writeFileSync(
    "benchmarks/results/phase10-performance.json",
    JSON.stringify(proof, null, 2) + "\n",
  );
  console.log(
    proof.workers,
    "workers",
    proof.turns.map((x) => [
      x.kind,
      Math.round(x.firstTokenMs),
      Math.round(x.totalMs),
    ]),
  );
} finally {
  await env.cleanup();
}
