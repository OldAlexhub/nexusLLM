import { newId, AppError } from "../shared";
import type { JobContext } from "../jobs";
import { protocol, type Measurement } from "../evaluation/protocol";
import {
  Registry,
  slotKey,
  json,
  type Context,
  type Run,
  type Plan,
} from "./registry";
import { diagnosis } from "./monitor";
import { shuffle } from "./stats";
import {
  analyze,
  reserve,
  fingerprint as hash,
  spec,
  type Ref,
} from "./policy";

export class Competition extends Registry {
  constructor(ctx: Context) {
    super(ctx);
    ctx.jobs.register("evolution.compare", (j) => this.execute(j), {
      concurrency: 1,
      resumable: true,
    });
  }
  async start(t: string, u: string, value: unknown) {
    await this.owner(t, u);
    const s = spec.parse(value);
    let { settings: p, revision } = await this.current(t, u);
    if (!revision) {
      await this.configure(t, u, p, 0, "Manual review default");
      revision = 1;
    }
    await this.authorize(t, u, p);
    const slot = slotKey(t, u, p.scope, s.category),
      active = await this.slot(slot);
    if (active && !["stable", "baseline"].includes(active.state))
      throw AppError.conflict("Finish recovery or rollout first.");
    const current = active?.generation
      ? await this.generation(active.generation)
      : null;
    if (current && current.r.plan.spec.foundation !== s.foundation)
      throw AppError.invalid("Keep the original reference foundation.");
    if (
      s.panel &&
      !current &&
      (await this.ctx.models.defaultModel("chat"))?.id !== s.foundation
    )
      throw AppError.invalid(
        "The first recovery foundation must be the current deployment default.",
      );
    if (s.mode === "three" && !current)
      throw AppError.invalid(
        "Three-way comparison requires a distinct champion.",
      );
    const cases = await this.cases(t, u, s);
    const baseline: Ref = { modelId: s.foundation };
    const refs: Ref[] = [current?.arm.ref ?? baseline];
    for (const x of [baseline, ...s.references])
      if (!refs.some((r) => hash(r) === hash(x))) refs.push(x);
    if (s.challengers.some((c) => refs.some((r) => hash(r) === hash(c))))
      throw AppError.invalid("The challenger is already a reference.");
    if (
      !cases.some((c) => c.role === "primary") ||
      !cases.some((c) => c.role === "retention")
    )
      throw AppError.invalid("No suitable comparison and retention cases.");
    if (s.panel) {
      const existing = await this.db.get(
        "SELECT 1 FROM evolution_exposures WHERE tenant_id=? AND fingerprint=ANY(?::text[]) LIMIT 1",
        [t, "{" + reserve(cases).join(",") + "}"],
      );
      if (existing)
        throw AppError.conflict(
          "A final case has already been exposed. Rotate the independent panel.",
        );
      if (cases.filter((x) => x.role === "shadow").length < p.shadowMin)
        throw AppError.invalid("Supply enough held-out shadow cases.");
    }
    const arms: Plan["arms"] = [];
    try {
      for (const [i, x] of [...refs, ...s.challengers].entries())
        arms.push(await this.snapshot(t, u, s, p, x, cases, "arm-" + i));
    } catch (e) {
      await this.audit(t, u, "eligibility blocked", {
        reason: (e as Error).message.slice(0, 240),
        challengers: s.challengers,
      });
      throw e;
    }
    if (new Set(arms.map((a) => a.id)).size !== arms.length)
      throw AppError.invalid("Duplicate configurations");
    const count =
      cases.filter((c) => c.role !== "shadow").length * arms.length * s.trials;
    if (count < 4 || count > 12000)
      throw AppError.invalid(
        "Assessment budget must contain 4 to 12000 responses.",
      );
    const plan: Plan = {
      spec: s,
      rules: p,
      environment: await this.environment(t, u),
      arms,
      first: refs.length,
      panelHash: hash(cases),
      count,
      objective: s.objective,
      protocol: protocol.parse({
        profile: "custom",
        targets: arms.map((x) => ({
          label: x.target.label,
          mode: x.ref.agentId ? "system" : "raw",
          modelId: x.ref.agentId ? undefined : x.ref.modelId,
          adapterId: x.ref.adapterId,
          agentId: x.ref.agentId,
        })),
        seed: s.seed,
        trials: s.trials,
        ramLimitMB: s.ramMB,
      }),
    };
    const id = newId("arena"),
      now = Date.now();
    return this.db.transaction(async () => {
      await this.lock(t + ":" + u);
      await this.owner(t, u, true);
      if ((await this.current(t, u)).revision !== revision)
        throw AppError.conflict("Policy changed");
      await this.db.run(
        "INSERT INTO evolution_runs(id,tenant_id,user_id,slot,version,revision,plan,hash,state,at,updated) VALUES(?,?,?,?,?,?,?::jsonb,?,'queued',?,?)",
        [
          id,
          t,
          u,
          slot,
          active?.version ?? 0,
          revision,
          json(plan),
          hash(plan),
          now,
          now,
        ],
      );
      if (s.panel)
        for (const fingerprint of reserve(cases))
          await this.db.run("INSERT INTO evolution_exposures VALUES(?,?,?,?)", [
            t,
            fingerprint,
            id,
            now,
          ]);
      await this.audit(
        t,
        u,
        "frozen",
        { panel: plan.panelHash, hash: hash(plan), count, revision },
        id,
      );
      await this.queue(t, u, id);
      return { id };
    });
  }
  private async queue(t: string, u: string, id: string) {
    const job = await this.ctx.jobs.enqueue(
      "evolution.compare",
      "Independent model comparison",
      { id },
      { tenantId: t, createdBy: u },
    );
    await this.db.run(
      "UPDATE evolution_runs SET job=?,state='queued',updated=?,error=NULL WHERE id=?",
      [job.id, Date.now(), id],
    );
  }
  async control(
    t: string,
    u: string,
    id: string,
    op: "pause" | "resume" | "cancel",
  ) {
    await this.owner(t, u);
    const cancel = await this.db.transaction(async () => {
      const r = await this.get(t, u, id, true);
      if (op === "resume") {
        if (!["paused", "interrupted"].includes(r.state))
          throw AppError.conflict("Only interrupted evaluations resume.");
        if ((await this.ctx.jobs.get(r.job))?.status === "running")
          throw AppError.conflict("Wait for the prior worker to stop.");
        await this.queue(t, u, id);
      } else {
        if (!["running", "queued", "paused", "interrupted"].includes(r.state))
          throw AppError.conflict("Evaluation already finished.");
        await this.db.run(
          "UPDATE evolution_runs SET state=?,updated=? WHERE id=?",
          [op === "pause" ? "paused" : "cancelled", Date.now(), id],
        );
      }
      await this.audit(t, u, op, {}, id);
      return op === "resume" ? undefined : r.job;
    });
    if (cancel) await this.ctx.jobs.cancel(cancel, t).catch(() => {});
  }
  async samples(id: string) {
    return (
      await this.db.all<{ measurement: Measurement }>(
        "SELECT measurement FROM evolution_samples WHERE run=? ORDER BY arm,position,trial",
        [id],
      )
    ).map((x) => x.measurement);
  }
  private async execute(j: JobContext) {
    const t = j.job.tenantId!,
      u = j.job.createdBy!,
      id = String(j.job.payload.id);
    const claim = await this.db.run(
      "UPDATE evolution_runs SET state='running',updated=? WHERE id=? AND job=? AND state IN ('running','queued')",
      [Date.now(), id, j.job.id],
    );
    if (!claim.changes) return { skipped: true };
    try {
      const r = await this.get(t, u, id),
        p = r.plan;
      await this.authorize(t, u, p.rules);
      const cases = await this.cases(t, u, p.spec);
      if (hash(cases) !== p.panelHash) throw Error("Panel version changed");
      const rows = await this.samples(id);
      const done = new Set(
        rows.map((m) => [m.target, m.index, m.trial].join()),
      );
      const budget =
        p.spec.seconds * 1000 - rows.reduce((s, m) => s + m.elapsedMs, 0);
      if (budget <= 0) throw Error("Competition budget exhausted");
      const signal = AbortSignal.any([j.signal, AbortSignal.timeout(budget)]);
      const order = shuffle(
        p.arms.map((_, i) => i),
        p.spec.seed,
      );
      await this.audit(
        t,
        u,
        "assessment access",
        { order, completed: rows.length, panel: p.panelHash },
        id,
      );
      for (let trial = 0; trial < p.spec.trials; trial++) {
        for (const arm of trial % 2 ? [...order].reverse() : order) {
          const indices = shuffle(
            cases.map((_, i) => i),
            p.spec.seed + trial,
          ).filter(
            (i) =>
              cases[i]!.role !== "shadow" && !done.has([arm, i, trial].join()),
          );
          if (!indices.length) continue;
          await this.recheck(r, arm, cases);
          await this.probe(r, arm);
          for (const index of indices) {
            signal.throwIfAborted();
            while (this.ctx.assignments.resources.sample().busy) {
              signal.throwIfAborted();
              await new Promise((resolve) => setTimeout(resolve, 300));
            }
            await this.owner(t, u);
            const m = await this.observe(
              r,
              arm,
              cases[index]!,
              index,
              trial,
              signal,
            );
            const wrote = await this.db.run(
              `INSERT INTO evolution_samples SELECT ?,?,?,?,?::jsonb WHERE EXISTS(SELECT FROM evolution_runs r JOIN jobs j ON r.job=j.id WHERE r.id=? AND r.state='running' AND j.id=? AND j.status='running' AND j.run_owner=?) ON CONFLICT DO NOTHING`,
              [
                id,
                arm,
                index,
                trial,
                json(m),
                id,
                j.job.id,
                this.ctx.jobs.instanceId,
              ],
            );
            if (!wrote.changes) return { skipped: true };
            rows.push(m);
            j.progress({
              phase: "Independent evaluation",
              complete: rows.length,
              total: p.count,
            });
            if (m.score === null)
              throw Error("Infrastructure or grading failure: " + m.outcome);
          }
        }
      }
      if (rows.length !== p.count) throw Error("Incomplete comparison");
      for (let i = 0; i < p.arms.length; i++) await this.recheck(r, i, cases);
      const report = analyze(
        cases,
        rows,
        p.first,
        p.spec.challengers.length,
        p.rules,
        p.spec,
      );
      const state =
        report.recommendation !== null
          ? "qualified"
          : report.candidates.some((c) => c.result === "insufficient")
            ? "insufficient"
            : report.candidates.every((c) => c.result === "rejected")
              ? "rejected"
              : "development";
      await this.db.transaction(async () => {
        const wrote = await this.db.run(
          "UPDATE evolution_runs SET state=?,report=?::jsonb,updated=? WHERE id=? AND state='running' AND job=? AND EXISTS(SELECT FROM jobs WHERE id=? AND status='running' AND run_owner=?)",
          [
            state,
            json(report),
            Date.now(),
            id,
            j.job.id,
            j.job.id,
            this.ctx.jobs.instanceId,
          ],
        );
        if (!wrote.changes) return;
        await this.audit(
          t,
          u,
          "decision",
          { state, report: hash(report), panel: p.panelHash },
          id,
        );
        await this.feedback(r, state);
      });
      return { state, count: p.count };
    } catch (e) {
      if (!j.signal.aborted) {
        const error = (e as Error).message.slice(0, 280);
        const state = /Infrastructure|Panel version|budget exhausted/.test(
          error,
        )
          ? "invalid"
          : "interrupted";
        await this.db.run(
          "UPDATE evolution_runs SET state=?,error=?,updated=? WHERE id=? AND job=? AND state='running'",
          [state, error, Date.now(), id, j.job.id],
        );
        await this.audit(t, u, "interruption", { state, error }, id);
      }
      throw e;
    }
  }
  async feedback(r: Run, state: string) {
    const t = r.tenant_id,
      u = r.user_id;
    const frozen = await this.get(t, u, r.id);
    const evidence = frozen.report?.candidates.map((c) => ({
      arm: c.arm,
      result: c.result,
      comparisons: c.against.map((a) => ({
        reference: a.ref,
        breaches: a.breaches,
        uncertain: a.uncertain,
        retention: a.retention.effect,
        gain: a.main.effect,
      })),
    }));
    const recommendation =
      state === "insufficient"
        ? "Collect independent families. Keep the current champion."
        : state === "rejected"
          ? "Examine retention, retrieval and deterministic verification before retraining."
          : state === "rollback"
            ? "Check runtime integrity, resource pressure and verified failures."
            : "Retain observations for independent review.";
    await this.audit(
      t,
      u,
      "feedback",
      {
        state,
        category: r.plan.spec.category,
        recommendation,
        evidence,
        diagnosis: diagnosis(frozen),
      },
      r.id,
    );
    await this.db.run(
      `INSERT INTO learning_events(tenant_id,user_id,scope,kind,ref) SELECT tenant_id,user_id,scope,'evolution',? FROM learning_settings WHERE tenant_id=? AND user_id=? AND scope='' AND policy->>'enabled'='true' AND policy->>'telemetry'='true' ON CONFLICT DO NOTHING`,
      [r.id + "-" + state, t, u],
    );
  }
}
