import { AppError, newId } from "../shared";
import type { JobContext } from "../jobs";
import type { Measurement } from "../evaluation/protocol";
import { auto, fingerprint as hash, type Case } from "./policy";
import { Recovery } from "./recovery";
import { json, type Context, type Run, type Slot } from "./registry";

export function shadowResult(
  cases: Case[],
  rows: Measurement[],
  arm: number,
  minimum: number,
  floor: number,
) {
  const indices = cases.flatMap((x, i) => (x.role === "shadow" ? [i] : []));
  const scores = (a: number) =>
    indices.map(
      (i) =>
        rows.find((x) => x.target === a && x.index === i && x.trial === 0)
          ?.score,
    );
  const baseline = scores(0),
    candidate = scores(arm);
  const complete =
    new Set(indices.map((i) => cases[i]!.family)).size >= minimum &&
    [...baseline, ...candidate].every(
      (x) => typeof x === "number" && Number.isFinite(x),
    );
  const lost = baseline.filter((x, i) => x === 1 && candidate[i] !== 1).length;
  const correct = candidate.filter((x) => x === 1).length;
  return {
    total: indices.length,
    lost,
    correct,
    complete,
    passed: complete && lost === 0 && correct >= floor * indices.length,
  };
}
export function nextStage(s: Slot, r: Run, n: number, now: number) {
  const p = r.plan.rules;
  if (
    s.state !== "canary" ||
    s.rollback_at ||
    n < p.events ||
    now - s.since < p.minutes * 60000
  )
    return;
  return p.stages.find((x) => x > s.stage);
}
export class Rollout extends Recovery {
  constructor(ctx: Context) {
    super(ctx);
    ctx.jobs.register("evolution.shadow", (j) => this.replay(j), {
      concurrency: 1,
      resumable: true,
    });
  }
  async valid(r: Run, automatic: boolean) {
    const { tenant_id: t, user_id: u, plan: p } = r;
    await this.authorize(t, u, p.rules);
    if (
      r.revision !== (await this.current(t, u)).revision ||
      Date.now() - r.at > 86400000 * p.rules.maxAgeDays
    )
      throw AppError.conflict("Policy changed or evidence expired. Reassess.");
    if (!await this.db.get("SELECT 1 WHERE lifecycle_open('promotion') AND (?='manual' OR lifecycle_permit(?,?,'promotion'))",[automatic?"automatic":"manual",t,u]))throw AppError.conflict("Promotions are frozen by the installation owner.");
    if (automatic && !auto(p.rules, p.spec.category))
      throw AppError.forbidden("Automatic promotion is disabled.");
  }
  async review(
    t: string,
    u: string,
    id: string,
    action:
      | "approve"
      | "reject"
      | "more"
      | "specialize"
      | "defer"
      | "quarantine"
      | "shadow",
    reason: string,
    automatic = false,
  ) {
    await this.db.transaction(async () => {
      await this.lock(t + ":" + u);
      await this.owner(t, u, true);
      const r = await this.get(t, u, id, true);
      if (
        ![
          "qualified",
          "ready",
          "approved",
          "deferred",
          "development",
          "insufficient",
          "rejected",
          "shadow_interrupted",
        ].includes(r.state)
      )
        throw AppError.conflict("Decision unavailable.");
      let state: string = {
        approve: "approved",
        reject: "rejected",
        more: "reassess",
        specialize: "specialist_review",
        defer: "deferred",
        quarantine: "quarantined",
        shadow: "shadow",
      }[action];
      if (r.state === "rejected" && action === "defer")
        throw AppError.conflict("Rejections cannot be deferred.");
      if (action === "shadow" || action === "approve") {
        await this.valid(r, automatic);
        if (
          !r.report ||
          r.report.recommendation === null ||
          !["qualified", "ready", "shadow_interrupted", "deferred"].includes(
            r.state,
          )
        )
          throw AppError.conflict(
            "A qualified independent competition is required.",
          );
        if (action === "approve") await this.checkShadow(r);
        else {
          const job = await this.ctx.jobs.enqueue(
            "evolution.shadow",
            "Isolated shadow replay",
            { id },
            { tenantId: t, createdBy: u },
          );
          await this.db.run("UPDATE evolution_runs SET job=? WHERE id=?", [
            job.id,
            id,
          ]);
        }
      }
      await this.db.run(
        "UPDATE evolution_runs SET state=?,updated=?,error=NULL WHERE id=?",
        [state, Date.now(), id],
      );
      await this.audit(
        t,
        u,
        "review",
        { action, reason, automatic, from: r.state, state },
        id,
      );
    });
  }
  async checkShadow(r: Run) {
    const cases = await this.verifyEvidence(r),
      p = r.plan.rules;
    if (
      !shadowResult(
        cases,
        await this.samples(r.id),
        r.report!.recommendation!,
        p.shadowMin,
        p.floor,
      ).passed
    )
      throw AppError.invalid("Complete a successful shadow replay first.");
    return cases;
  }
  private async replay(j: JobContext) {
    const t = j.job.tenantId!,
      u = j.job.createdBy!,
      id = String(j.job.payload.id);
    const r = await this.get(t, u, id);
    if (r.state !== "shadow" || r.job !== j.job.id) return { skipped: true };
    try {
      await this.valid(r, false);
      const cases = await this.verifyEvidence(r),
        arm = r.report!.recommendation!,
        p = r.plan.rules;
      const rows = await this.samples(id);
      const signal = AbortSignal.any([
        j.signal,
        AbortSignal.timeout(r.plan.spec.seconds * 1000),
      ]);
      for (const a of [0, arm]) {
        await this.recheck(r, a, cases);
        for (const [i, c] of cases.entries()) {
          if (
            c.role !== "shadow" ||
            rows.some((x) => x.index === i && x.target === a)
          )
            continue;
          signal.throwIfAborted();
          await this.owner(t, u);
          const m = await this.observe(r, a, c, i, 0, signal);
          await this.db.run(
            "INSERT INTO evolution_samples VALUES(?,?,?,0,?::jsonb) ON CONFLICT DO NOTHING",
            [id, a, i, json(m)],
          );
          rows.push(m);
        }
      }
      const result = shadowResult(
        cases,
        await this.samples(id),
        arm,
        p.shadowMin,
        p.floor,
      );
      const state = result.passed ? "ready" : "rejected";
      await this.db.transaction(async () => {
        if (
          !(
            await this.db.run(
              "UPDATE evolution_runs SET state=?,updated=? WHERE id=? AND state='shadow' AND job=?",
              [state, Date.now(), id, j.job.id],
            )
          ).changes
        )
          return;
        await this.audit(t, u, "shadow replay", result, id);
        if (!result.passed) await this.feedback(r, state);
      });
      return result;
    } catch (e) {
      if (!j.signal.aborted)
        await this.db.run(
          "UPDATE evolution_runs SET state='shadow_interrupted',updated=?,error=? WHERE id=? AND state='shadow' AND job=?",
          [Date.now(), (e as Error).message.slice(0, 240), id, j.job.id],
        );
      throw e;
    }
  }
  override async checkPrepared(r: Run, index: number) {
    const cases = await this.checkShadow(r);
    if (index !== r.report?.recommendation)
      throw AppError.conflict("Invalid activation target.");
    await this.recheck(r, index, cases);
  }
  async prepare(t: string, u: string, id: string, automatic = false) {
    const r = await this.get(t, u, id);
    await this.valid(r, automatic);
    if (r.state !== (automatic ? "ready" : "approved"))
      throw AppError.conflict("Rollout requires current approval.");
    const cases = await this.checkShadow(r),
      arm = r.report!.recommendation!,
      p = r.plan.rules;
    for (let i = 0; i < r.plan.arms.length; i++)
      await this.recheck(r, i, cases);
    if (
      (await this.ctx.models.defaultModel("chat"))?.id !==
      r.plan.spec.foundation
    )
      throw AppError.conflict("Recovery foundation changed");
    await this.probe(r, 0);
    await this.probe(r, arm);
    const a = r.plan.arms[arm]!;
    return this.db.transaction(async () => {
      await this.lock(t + ":" + u);
      await this.lock(r.slot);
      await this.owner(t, u, true);
      const latest = await this.get(t, u, id, true);
      await this.valid(latest, automatic);
      const s = await this.slot(r.slot, true);
      if (
        latest.state !== r.state ||
        (s?.version ?? 0) !== r.version ||
        (s &&
          (!["baseline", "stable"].includes(s.state) ||
            s.cooldown > Date.now() ||
            s.rollback_at ||
            s.user_id !== u ||
            s.tenant_id !== t))
      )
        throw AppError.conflict("Stale rollout or recovery cooldown.");
      if (
        await this.db.get(
          "SELECT 1 FROM evolution_generations g JOIN evolution_runs r ON r.id=g.run WHERE g.slot=? AND g.artifact=? AND r.state='quarantined'",
          [r.slot, a.artifact],
        )
      )
        throw AppError.conflict("This artifact failed deployment.");
      const gen = newId("gen"),
        now = Date.now();
      await this.db.run(
        "INSERT INTO evolution_generations VALUES(?,?,?,?,?,?,?,?)",
        [
          gen,
          r.slot,
          id,
          arm,
          s?.generation ?? null,
          a.artifact,
          now,
          automatic ? "automatic" : "owner",
        ],
      );
      if (s?.generation)
        await this.db.run(
          "UPDATE evolution_runs SET state='historical',updated=? WHERE id=(SELECT run FROM evolution_generations WHERE id=?)",
          [now, s.generation],
        );
      await this.db.run(
        "INSERT INTO evolution_slots VALUES(?,?,?,?,?,?,?,?,'checking',?,NULL,0) ON CONFLICT(slot) DO UPDATE SET generation=excluded.generation,version=excluded.version,state='checking',stage=excluded.stage,since=excluded.since",
        [
          r.slot,
          t,
          u,
          p.scope,
          r.plan.spec.category,
          r.version + 1,
          gen,
          p.stages[0]!,
          now,
        ],
      );
      await this.db.run(
        "UPDATE evolution_runs SET state='checking',updated=? WHERE id=?",
        [now, id],
      );
      await this.audit(
        t,
        u,
        "prepared",
        {
          automatic,
          previous: s?.generation,
          scope: p.scope,
          stage: p.stages[0],
          revision: r.revision,
        },
        id,
        gen,
      );
      return (await this.slot(r.slot))!;
    });
  }
  async activate(t: string, u: string, id: string, automatic = false) {
    return this.recoverPrepared(await this.prepare(t, u, id, automatic));
  }
  async advance(
    t: string,
    u: string,
    key: string,
    version: number,
    automatic = false,
  ) {
    const pending = await this.db.transaction(async () => {
      await this.lock(t + ":" + u);
      await this.owner(t, u, true);
      const s = await this.slot(key, true);
      if (
        !s?.generation ||
        s.version !== version ||
        s.tenant_id !== t ||
        s.user_id !== u
      )
        throw AppError.conflict("Stale rollout.");
      const { r } = await this.generation(s.generation);
      await this.valid(r, automatic);
      const n = await this.db.get<{ n: number }>(
        "SELECT count(*)::int n FROM evolution_health WHERE generation=? AND stage=? AND kind='complete' AND at>=?",
        [s.generation, s.stage, s.since],
      );
      const stage = nextStage(s, r, n!.n, Date.now());
      if (!stage)
        throw AppError.conflict("More observations or review time required.");
      await this.db.run(
        "UPDATE evolution_slots SET version=version+1,state='checking',stage=?,since=? WHERE slot=?",
        [stage, Date.now(), key],
      );
      await this.audit(
        t,
        u,
        "advance",
        { automatic, stage, completed: n!.n },
        r.id,
        s.generation,
      );
      return (await this.slot(key))!;
    });
    return this.recoverPrepared(pending);
  }
}
