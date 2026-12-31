import { lab, evidence } from "./lab.mjs";
import { spec } from "../../apps/server/src/modules/academy/plan.ts";
import { programSchema } from "../../apps/server/src/modules/training/plan.ts";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const f = await lab(),
  { ctx, db, t, u, s, l, pair, base, training } = f,
  a = ctx.academy,
  c = ctx.continuous;
const report = {
  at: new Date().toISOString(),
  base: base.sha256,
  studies: [],
  log: [],
};
try {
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
  const status = () =>
    db.get("SELECT * FROM training_programs WHERE id=?", [id]);
  async function poll(predicate, limit = 600000) {
    let prev = "";
    for (const stop = Date.now() + limit; Date.now() < stop;) {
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
    const study = await a.draft(
      s,
      spec.parse({
        request: reactive
          ? "Study a verified weakness"
          : "Study mathematics " + topic,
        kind: reactive ? "reactive" : "owner",
        allowed: ["mathematics"],
        factory: true,
        max: reactive ? 5 : 3,
        tools: true,
      }),
    );
    await a.control(s, study, "start");
    let x;
    for (let i = 0; i < 1500; i++) {
      await a.due();
      await wait(120);
      x = await a.get(s, study);
      if (x.status !== "active") break;
    }
    const attempts = await a.attempts(x);
    let n = 0;
    for (const r of attempts.filter((r) => r.decision === "pending")) {
      await a.control(s, study, "approve", r.ordinal);
      n++;
    }
    console.log(topic, x.data.stage, n);
    report.studies.push({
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
  if(process.argv.includes("--competition")){
    const {compete}=await import("../evolution/live.mjs");
    await compete(f,row,report);
  }
  const source = trial.manifest.membership.find((r) => r.gap);
  await a.control(s, source.study, "invalid", source.ordinal);
  await assert.rejects(
    training.evaluationModel(t, row.id, base.id, u),
    /quarantined/,
  );
  await assert.rejects(training.inspect(t, u, row.dataset_id), /quarantined/);
  report.withdrawal = (await c.board(t, u)).trials[0].blocked;
  report.approved = await training.approved(t);
  report.defaultUnchanged = true;
  if(!process.argv.includes("--competition"))writeFileSync(
    process.argv.includes("--repeat")
      ? "benchmarks/results/phase8-cycle-repeat.json"
      : "benchmarks/results/phase8-cycle.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log("Verified", trial.evidence.groups, report.withdrawal);
} finally {
  await f.env.cleanup();
}
