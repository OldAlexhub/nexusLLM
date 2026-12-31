// Executed inside the existing disposable Phase 8 cycle, before the withdrawal drill.
import { Competition } from "../../apps/server/src/modules/evolution/competition.ts";
import { setTimeout as wait } from "node:timers/promises";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
export async function compete(f, row, report) {
  const { ctx, t, u, base } = f;
  const engine = new Competition(ctx);
  await f.unload();
  const path = "benchmarks/results/phase9-competition.json";
  const state = { syntheticInputs: true, actualInference: true, cycle: report };
  const save = () => writeFileSync(path, JSON.stringify(state, null, 2) + "\n");
  save();
  const run = await engine.start(t, u, {
    category: "math",
    mode: "specialist",
    objective:
      "Test independently graded mathematics and retained capability after Academy SFT",
    foundation: base.id,
    challengers: [{ modelId: base.id, adapterId: row.id }],
    cases: 24,
    context: 2048,
    maxTokens: 64,
  });
  const start = Date.now();
  let prev = -1;
  while (Date.now() - start < 900000) {
    const r = await engine.get(t, u, run.id);
    const rows = await engine.samples(run.id);
    if (prev !== rows.length) {
      console.log(r.state, rows.length, r.plan.count);
      prev = rows.length;
    }
    if (r.state === "running" && !state.pause && rows.length >= 3) {
      await engine.control(t, u, r.id, "pause");
      state.pause = rows.length;
      while ((await ctx.jobs.get(r.job)).status === "running") await wait(100);
      await engine.control(t, u, r.id, "resume");
    }
    if (!["queued", "running", "paused"].includes(r.state)) {
      const cases = await engine.cases(t, u, r.plan.spec);
      state.competition = {
        id: r.id,
        hash: r.hash,
        spec: r.plan.spec,
        policy: r.plan.rules,
        environment: r.plan.environment,
        arms: r.plan.arms.map((x) => ({
          id: x.id,
          artifact: x.artifact,
          lineage: x.lineage,
        })),
        state: r.state,
        error: r.error,
        report: r.report,
        elapsed: Date.now() - start,
        cases: cases.map((c) => ({
          id: c.item.id,
          category: c.item.category,
          family: c.family,
          role: c.role,
          prompt: c.item.prompt,
          expected: c.item.expected,
        })),
        rows,
      };
      state.feedback = await ctx.db.all(
        "SELECT kind,details FROM evolution_events WHERE run=? ORDER BY id",
        [r.id],
      );
      save();
      assert(r.report, r.error ?? r.state);
      assert.equal(rows.length, r.plan.count);
      assert.equal(r.report.recommendation, null);
      assert.equal((await ctx.models.defaultModel("chat")).id, base.id);
      console.log(r.state, r.report.candidates[0].against[0].main);
      return;
    }
    await wait(200);
  }
  throw Error("Competition wait expired");
}
