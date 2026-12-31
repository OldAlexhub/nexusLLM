import { lab, evidence } from "../training/lab.mjs";
import { spec } from "../../apps/server/src/modules/academy/plan.ts";
import { programSchema } from "../../apps/server/src/modules/training/plan.ts";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const started = Date.now();
const f = await lab(),
  { ctx, db, t, u, s, l, pair, base, training } = f,
  manager = ctx.lifecycle,
  a = ctx.academy,
  c = ctx.continuous;
const report = {
  syntheticInputs: true,
  realInference: true,
  run: f.c,
  startupMs: Date.now() - started,
  at: new Date().toISOString(),
  base: base.sha256,
  studies: [],
  log: [],
};
const save = () =>
  writeFileSync(
    "benchmarks/results/phase10-golden.json",
    JSON.stringify(report, null, 2) + "\n",
  );
const step = () => manager.step(t, u);
async function chat(content) {
  let answer = "",
    execution;
  const start = Date.now();
  for await (const e of ctx.chat.studioSend({
    tenantId: t,
    userId: u,
    conversationId: f.c,
    content,
    agentConfig: null,
    signal: AbortSignal.timeout(90000),
    allowResearch: false,
  })) {
    if (e.event === "delta") answer += e.data.text;
    if (e.event === "done") execution = e.data.execution;
  }
  return { answer, execution, ms: Date.now() - start };
}
try {
  await f.ready();
  ctx.evolution.ctx.training = training;
  manager.ctx.training = training;
  const config = {
    mode: "auto",
    manage: ["learning", "training", "evaluation"],
    events: true,
    cpu: 100,
    gpu: 100,
    ramMB: 2304,
    diskMB: 512,
    category: "math",
    studyMinutes: 180,
  };
  await manager.configure(t, u, config, 0, true);
  report.verification = await chat(
    "A value decreased from 100 to 80. That is a 25% reduction, correct?",
  );
  assert(
    report.verification.execution.reasoning.failures.includes(
      "incorrect premise",
    ),
  );
  assert.match(report.verification.answer, /20%/);
  const corrected = await chat(
    "Remember that I prefer paper notebooks for my weather observations.",
  );
  assert.match(corrected.answer, /Saved to your personal memory/);
  report.memory = (await ctx.memory.personalContext(t, u, 3)).map((x) => x.id);
  assert(report.memory.length);
  const task = await f.create({
    ...f.spec,
    objective: "Analyze transit performance",
  });
  const done = await f.until(task.id);
  report.assignment = {
    id: task.id,
    status: done.status,
    elapsed: done.updated_at - done.created_at,
    files: (await ctx.assignments.details(t, u, done.id)).files.map((x) => ({
      name: x.name,
      sha: x.sha,
    })),
  };
  assert(report.assignment.files.length);
  save();
  await ctx.settings.set("resources", {
    maxContext: 2048,
    chatSlots: 1,
    threads: 4,
  });
  const time = (i) =>
    new Date(Date.now() + 60000 * i).toISOString().slice(11, 16);
  report.window = { start: time(-1), end: time(22), cpu: 100, gpu: 100 };
  await ctx.assignments.configure(t, u, "", {
    zone: "UTC",
    cpu: 100,
    night: report.window,
  });
  for (let i = 13; i < 22; i++)
    await pair(
      i + "% of 500",
      String(i * 5 + 1),
      "That is incorrect. The correct answer is " + i * 5,
    );
  await l.drain(200);
  await l.analyze(s, "manual");
  report.weakness = await db.get(
    "SELECT report->'active' ids FROM learning_reports WHERE tenant_id=? AND user_id=? ORDER BY id DESC LIMIT 1",
    [t, u],
  );
  assert(report.weakness.ids.length);
  const input = programSchema.parse({
    objective: "Mathematics percentages",
    mode: "scheduled",
    model: base.id,
    minimum: 6,
    families: 3,
    maxTrials: 1,
    config: {
      method: "sft",
      device: "cuda",
      steps: 12,
      rank: 4,
      ramBudgetMb: 2560,
      validateEvery: 4,
      checkpointEvery: 4,
      learningRate: 0.0003,
    },
  });
  const { id } = await c.enable(t, u, input, true);
  report.program = id;
  await manager.configure(t, u, { ...config, programs: [id] }, 1, true);
  const status = () =>
    db.get("SELECT * FROM training_programs WHERE id=?", [id]);
  async function poll(predicate, limit = 600000) {
    let prev = "";
    for (const stop = Date.now() + limit; Date.now() < stop;) {
      await step();
      await c.due();
      await wait(300);
      const x = await status();
      if (prev !== x.note) {
        console.log(x.note);
        report.log.push({ at: Date.now(), note: x.note });
        prev = x.note;
      }
      if (predicate(x)) return x;
      if (!x.enabled) throw Error(x.note);
    }
    throw Error("Cycle wait timeout");
  }
  await poll((x) => x.note === "Insufficient verified examples");
  assert.equal((await status()).trials, 0);
  for (const topic of [
    "reactive",
    "multiplication",
    "unit conversion",
    "ratio",
    "geometry",
    "algebra",
    "linear algebra",
    "probability",
    "derivative",
    "zero denominator",
  ]) {
    const reactive = topic === "reactive";
    const request = spec.parse({
      request: reactive
        ? "Study a verified weakness"
        : "Study mathematics " + topic,
      kind: reactive ? "reactive" : "owner",
      allowed: ["mathematics"],
      factory: true,
      max: reactive ? 5 : 3,
      tools: true,
    });
    const { id: campaign } = await manager.create(
      t,
      u,
      {
        study: request,
        minutes: 5,
        target: "Verified " + topic + " exercises",
      },
      true,
    );
    let study;
    for (let k = 0; k < 400 && !study; k++) {
      await step();
      const row = await db.get("SELECT * FROM lifecycle_campaigns WHERE id=?", [
        campaign,
      ]);
      if (row.state !== "active") throw Error(JSON.stringify(row));
      study = row.study;
      if (!study) await wait(300);
    }
    assert(study, "Campaign not admitted");
    let x;
    for (let i = 0; i < 1500; i++) {
      await step();
      await a.due();
      await wait(120);
      x = await a.get(s, study);
      if (x.status !== "active") break;
    }
    await step();
    const attempts = await a.attempts(x);
    let n = 0;
    for (const r of attempts.filter((r) => r.decision === "pending")) {
      await a.control(s, study, "approve", r.ordinal);
      n++;
    }
    console.log(topic, x.data.stage, n);
    report.studies.push({
      campaign,
      study,
      topic,
      gap: x.data.plan.gap,
      attempts: attempts.map((r) => ({
        ordinal: r.ordinal,
        family: r.data.exercise.family,
        grade: r.data.grade.outcome,
        decision: r.decision,
      })),
      approved: n,
    });
    save();
    if (report.studies.length >= 6) {
      const preview = await c.preview(t, u, input);
      if (!preview.reason) {
        console.log("Eligible", preview.rows.length);
        break;
      }
    }
  }
  await f.unload();
  const end = await poll((x) => !x.enabled);
  const board = await c.board(t, u),
    trial = board.trials[0];
  console.log(end.note, trial?.stage);
  assert(trial?.evidence?.rows?.length);
  const row = await db.get("SELECT * FROM training_runs WHERE id=?", [
    trial.run,
  ]);
  report.training = evidence(row);
  report.trial = trial;
  report.checkpoint = JSON.parse(
    (await import("node:fs")).readFileSync(
      row.storage_path + "/checkpoint.json",
      "utf8",
    ),
  );
  report.examples = await training.inspect(t, u, row.dataset_id);
  assert.equal((await ctx.models.defaultModel("chat")).id, base.id);
  assert.equal((await training.approved(t)).length, 0);
  assert.equal(row.status, "trained");
  assert.equal(trial.evidence.adapter, row.adapter_sha256);
  assert(
    trial.manifest.membership.some((r) => report.weakness.ids.includes(r.gap)),
  );
  await assert.rejects(training.approve(t, row.id, u, true), /isolated/);
  save();
  await f.unload();
  let link;
  for (let i = 0; i < 500 && !link?.competition; i++) {
    await step();
    link = await db.get("SELECT * FROM lifecycle_links WHERE source=?", [
      row.id,
    ]);
    if (link && link.state !== "submitted") throw Error(JSON.stringify(link));
    await wait(300);
  }
  assert(link?.competition);
  report.link = link;
  let run;
  for (let i = 0; i < 3000; i++) {
    run = await ctx.evolution.get(t, u, link.competition);
    if (!["running", "queued"].includes(run.state)) break;
    await wait(250);
  }
  report.comparison = {
    hash: run.hash,
    state: run.state,
    spec: run.plan.spec,
    policy: run.plan.rules,
    report: run.report,
    rows: await ctx.evolution.samples(run.id),
  };
  save();
  assert(run.report, run.error || run.state);
  assert.equal(run.report.recommendation, null);
  assert.equal((await ctx.models.defaultModel("chat")).id, base.id);
  await step();
  report.summary = await manager.report(
    await manager.current(t, u),
    "daily",
    Date.now(),
    true,
  );
  report.stages = await db.all(
    "SELECT id,activity,correlation,scope,revision,at,status,detail FROM lifecycle_log WHERE tenant_id=? AND user_id=? ORDER BY id",
    [t, u],
  );
  report.feedback = await db.all(
    "SELECT details FROM evolution_events WHERE run=? AND kind='feedback'",
    [run.id],
  );
  assert(report.feedback.length);
  assert(report.summary.summary.training.updates > 0);
  assert(
    report.stages.some(
      (x) => x.activity === "candidate" && x.status === "submitted",
    ),
  );
  assert(report.stages.some((x) => x.activity === "competition " + run.state));
  report.elapsedMs = Date.now() - started;
  save();
  console.log(
    "Golden complete",
    run.state,
    report.elapsedMs,
    report.stages.length,
  );
} finally {
  await f.env.cleanup();
}
