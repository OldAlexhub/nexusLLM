// Real elapsed time, isolated localhost PostgreSQL. Never accelerate the clock.
import { setup } from "../learning/fixture.mjs";
import { setTimeout as wait } from "node:timers/promises";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { complete } from "../../apps/server/src/modules/chat/inference.ts";
import { createContext } from "../../apps/server/src/context.ts";
import { silentLogger } from "../../apps/server/src/modules/shared/index.ts";
import { until } from "../tasks/fixture.mjs";
import assert from "node:assert/strict";
const profiles = {
  hour: 3600,
  overnight: 28800,
  day: 86400,
  threeDays: 259200,
  week: 604800,
  smoke: 120,
};
const profile = process.argv[2] || "hour";
assert(Object.hasOwn(profiles, profile));
const mixed = process.argv.includes("--mixed");
if (mixed)
  process.env.NXLLM_LLAMA_SERVER = resolve(
    ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
const target = profiles[profile] * 1000;
const start = performance.now(),
  wall = Date.now(),
  f = await setup(),
  { t, u, c, env } = f;
let ctx = f.ctx;
const report = {
  profile,
  target,
  wall,
  startupMs: Math.round(performance.now() - start),
  elapsedMs: 0,
  iterations: 0,
  completed: false,
  errors: [],
  samples: [],
  assignments: [],
  restarts: 0,
  answers: 0,
  mixed,
  probes: [],
};
const path =
  "benchmarks/results/phase10-endurance-" +
  profile +
  (mixed ? "-mixed" : "") +
  ".json";
const save = () => {
  report.elapsedMs = Math.round(performance.now() - start);
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n");
};
try {
  await ctx.lifecycle.configure(
    t,
    u,
    {
      mode: "auto",
      manage: ["experience", "maintenance"],
      events: true,
      briefing: "00:00",
    },
    0,
    true,
  );
  await ctx.memory.add({
    tenantId: t,
    userId: u,
    scope: "user",
    kind: "preference",
    content: "I prefer Tuesday for transit reviews.",
    source: "owner_entered",
  });
  let kb;
  if (mixed) {
    const model = "qwen2.5-0.5b-instruct-q4_k_m.gguf";
    const m = await ctx.models.importLocal(
      resolve(".nxllm-dev/models", model),
      "reference",
      model,
    );
    report.model = { name: model, sha: m.sha256 };
    await ctx.models.setDefault("chat", m.id);
    await ctx.settings.set("resources", {
      threads: 4,
      chatSlots: 1,
      maxContext: 2048,
    });
    kb = await ctx.knowledge.create(t, "Test schedules");
    const start = performance.now();
    const doc = await ctx.knowledge.addDocument(
      t,
      kb.id,
      {
        filename: "transit.txt",
        mime: "text/plain",
        data: Buffer.from(
          "The Meridian commuter ticket lasts 17 calendar days.",
        ),
      },
      { createdBy: u },
    );
    for (let i = 0; i < 300; i++) {
      const r = await ctx.jobs.require(doc.jobId);
      if (r.status === "succeeded") break;
      assert.notEqual(r.status, "failed");
      await wait(100);
    }
    assert.equal(
      (await ctx.knowledge.documents(t, kb.id))[0].status,
      "indexed",
    );
    report.indexMs = performance.now() - start;
  }
  const interval = profile === "smoke" ? 10000 : 60000;
  while (performance.now() - start < target) {
    const i = report.iterations++,
      cycle = performance.now();
    try {
      if (!report.restarts && cycle - start >= target / 2) {
        const config = ctx.config;
        await ctx.close();
        ctx = await createContext(config, silentLogger);
        env.ctx.close = () => ctx.close();
        await ctx.automation.stop();
        await ctx.jobs.tick();
        report.restarts++;
      }
      const tick = performance.now();
      const task =
        i % 5 === 0
          ? await ctx.assignments.create(
              t,
              u,
              i % 15 === 0
                ? { ...f.spec, objective: "Analyze transit performance" }
                : { objective: "Compute 504 / 7", memory: false },
            )
          : null;
      if (task) await ctx.assignments.due();
      let answer = "";
      for await (const e of ctx.chat.studioSend({
        tenantId: t,
        userId: u,
        conversationId: c,
        content:
          "A value decreased from 100 to 80. That is a 25% reduction, correct?",
        agentConfig: null,
        allowResearch: false,
        signal: AbortSignal.timeout(30000),
      }))
        if (e.event === "delta") answer += e.data.text;
      assert.match(answer, /20%/);
      report.answers++;
      const chatMs = performance.now() - tick;
      const then = performance.now();
      const personal = await ctx.memory.personalContext(t, u, 3);
      assert(
        personal.some((m) => m.content.includes("Tuesday")),
        "Expected saved transit preference",
      );
      const memoryMs = performance.now() - then;
      if (task) {
        const done = await until(ctx, t, u, task.id, "completed", 60000);
        assert(!report.assignments.some((x) => x.id === done.id));
        report.assignments.push({
          id: done.id,
          status: done.status,
          ms: done.updated_at - done.created_at,
        });
      }
      if (mixed) {
        const search = performance.now();
        const hits = await ctx.knowledge.search(
          t,
          [kb.id],
          "Meridian commuter ticket",
        );
        assert.match(hits[0].text, /17 calendar days/);
        const began = performance.now();
        const query = "Reply with just the number of days. " + hits[0].text;
        const signal = AbortSignal.timeout(60000);
        const req = await ctx.chat.prepare({
          tenantId: t,
          userId: u,
          config: null,
          query,
          history: [{ role: "user", content: query }],
          memoryAccess: null,
          signal,
          maxTokens: 24,
          temperature: 0,
        });
        try {
          const a = await complete(
            req.lease,
            { ...req.params, seed: 42 },
            signal,
          );
          assert(a.content.trim());
          report.probes.push({
            i,
            searchMs: began - search,
            generationMs: performance.now() - began,
            answer: a.content,
            exact: a.content.trim() === "17",
          });
        } finally {
          req.lease.release();
        }
      }
      await ctx.lifecycle.step(t, u);
      await ctx.learning.tick(Date.now());
      const now = performance.now();
      const data = await ctx.lifecycle.board(t, u);
      const dbMs = performance.now() - now;
      const health = await ctx.db.get(
        "SELECT count(*) FILTER(WHERE status='queued') queued,count(*) FILTER(WHERE status='running' AND heartbeat_at::timestamptz<now()-interval '2 minutes') stalled,count(*) FILTER(WHERE status='failed') failed FROM jobs",
      );
      report.samples.push({
        ...data.sample,
        chatMs,
        memoryMs,
        boardMs: dbMs,
        health,
      });
      assert.equal(health.stalled, 0);
    } catch (e) {
      report.errors.push({
        iteration: i,
        at: Date.now(),
        message: e.message.slice(0, 220),
      });
      console.log("Failed cycle", i, e.message.slice(0, 140));
    }
    save();
    if (i === 0 && report.errors.length) throw Error(report.errors[0].message);
    if (i % 5 === 0)
      console.log(
        "Real elapsed seconds",
        Math.floor(report.elapsedMs / 1000),
        report.iterations,
        report.errors.length,
      );
    await wait(
      Math.max(
        0,
        Math.min(
          target - (performance.now() - start),
          interval - (performance.now() - cycle),
        ),
      ),
    );
  }
  report.completed = performance.now() - start >= target;
  save();
  console.log(report.elapsedMs, report.answers, report.errors.length);
  assert.equal(report.errors.length, 0);
} finally {
  await env.cleanup();
}
