import assert from "node:assert/strict";
import { writeFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { setup } from "../learning/fixture.mjs";
import { spec } from "../../apps/server/src/modules/academy/plan.ts";
import { reload } from "../../apps/server/src/modules/academy/factory.ts";
import { StudioRuntimes } from "../../apps/server/src/modules/skills/studio-runtime.ts";
import { generate } from "../../apps/server/src/modules/academy/labs.ts";
import { grade } from "../../apps/server/src/modules/academy/grade.ts";
process.env.NXLLM_LLAMA_SERVER = resolve(
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const f = await setup(),
  { ctx, t, u, s, db, l, p, pair } = f,
  a = ctx.academy;
const name =
    process.env.NEXUS_LEARNING_MODEL ?? "qwen2.5-0.5b-instruct-q4_k_m.gguf",
  path = resolve(".nxllm-dev/models", name),
  before = statSync(path);
const runtime = new StudioRuntimes(".nxllm-dev/runtime", ".nxllm-dev/models");
ctx.assignments.ctx.studioRuntimes = runtime;
const out = {
  name,
  sessions: [],
  runtime: [],
  started: new Date().toISOString(),
};
try {
  const model = await ctx.models.importLocal(path, "reference", name);
  await ctx.models.setDefault("chat", model.id);
  await ctx.settings.set("resources", {
    maxContext: 2048,
    chatSlots: 1,
    threads: 4,
  });
  const minute = (delta) =>
    new Date(Date.now() + delta * 60000).toISOString().slice(11, 16);
  out.window = { start: minute(-1), end: minute(6), cpu: 100 };
  await ctx.assignments.configure(t, u, "", {
    zone: "UTC",
    cpu: 100,
    night: out.window,
  });
  for (let i = 0; i < 9; i++)
    await pair(
      13 + i + "% of 500",
      String((13 + i) * 5 + 1),
      "That is incorrect. The correct answer is " + (13 + i) * 5,
    );
  await l.drain(200);
  await l.analyze(s, "manual");
  const run = async (input) => {
    const id = await a.draft(
      s,
      spec.parse({ max: 3, factory: true, ...input }),
    );
    await a.control(s, id, "start");
    let x,
      prev = "",
      end = Date.now() + 180000;
    do {
      await a.due();
      await wait(100);
      x = await a.get(s, id);
      if (prev !== x.data.stage) {
        console.log(input.request, x.data.stage);
        prev = x.data.stage;
      }
    } while (x.status === "active" && Date.now() < end);
    let rows = await a.attempts(x);
    console.log(
      rows.map((r) => [
        r.data.answer,
        r.data.grade.outcome,
        r.decision,
        r.data.exercise.key,
      ]),
    );
    assert.ok(
      rows.length >= 3,
      JSON.stringify([
        x.status,
        x.data.stage,
        await db.all(
          "select status,error from jobs where type='academy.step' order by created_at desc limit 3",
        ),
      ]),
    );
    for (const r of rows.filter((r) => r.decision === "pending"))
      await a.control(s, id, "approve", r.ordinal);
    const board = await a.dashboard(s, id);
    out.sessions.push({
      plan: x.data.plan,
      report: board.report,
      resources: x.data.resources,
      study: x.data.reading,
      attempts: board.attempts,
    });
    return id;
  };
  const id = await run({
    kind: "reactive",
    allowed: ["mathematics"],
    request: "Study a verified weakness",
    max: 5,
    tools: true,
    night: true,
  });
  const data = await a.export(s, id, 4);
  assert.ok(reload(data.jsonl, data.manifest.digest).length);
  out.dataset = data;
  await run({ request: "Study advanced Python programming" });
  await run({
    request: "Study document definitions",
    sources: [
      {
        name: "Transit primers",
        rights: "original",
        kind: "local",
        value:
          "Chapter 1 Vehicles\nShuttle means a short route vehicle.\nExample: a station bus.\nChapter 2 Duties\nStandby means available reserve duty.\nException: closed days.",
      },
    ],
  });
  for (const [lab, lang] of [
    ["programming", "python"],
    ["statistics", "python"],
    ["statistics", "r"],
    ["programming", "javascript"],
    ["sql", "sql"],
  ]) {
    const e = generate(lab, 247, 3, "closed", lang),
      env = { runtime, signal: AbortSignal.timeout(75000) };
    const start = Date.now();
    const good = await grade(e, e.key, env),
      bad = await grade(
        e,
        lab === "programming"
          ? "3 * x + 1"
          : lab === "sql"
            ? "SELECT count(*) FROM t JOIN teams ON t.team=teams.code"
            : "-99",
        env,
      );
    console.log(lab, lang, good.outcome, bad.outcome);
    assert.equal(good.score, 1);
    assert.equal(bad.score, 0);
    out.runtime.push({ e, good, bad, ms: Date.now() - start });
  }
  out.briefing = await a.briefing(t, u);
  assert.ok(out.briefing.length >= 3);
  const after = statSync(path);
  assert.equal(before.mtimeMs, after.mtimeMs);
  assert.equal(before.size, after.size);
  out.unchanged = {
    size: after.size,
    mtime: after.mtimeMs,
    trainingRuns: (await db.get("select count(*) n from training_runs")).n,
  };
  assert.equal(out.unchanged.trainingRuns, 0);
  writeFileSync(
    "benchmarks/results/academy-checked-" +
      (name.startsWith("Qwen3") ? "4b" : "live") +
      ".json",
    JSON.stringify(out, null, 2) + "\n",
  );
} finally {
  await f.env.cleanup();
}
