import { AppError } from "../shared";
import { Competition } from "./competition";
import type { Run, Slot } from "./registry";
import { alarm, fingerprint as hash, type Ref } from "./policy";

export type SignalKind =
  | "complete"
  | "failure"
  | "load"
  | "timeout"
  | "wrong"
  | "pass"
  | "integrity"
  | "isolation";
export type Ticket = {
  slot: string;
  generation: string;
  version: number;
  stage: number;
  ref: Ref;
  sha?: string;
  category: string;
  owner: string;
};
export class Recovery extends Competition {
  async health(x: Ticket, request: string, kind: SignalKind, ms: number) {
    const trigger = await this.db.transaction(async () => {
      const s = await this.slot(x.slot, true);
      if (
        !s ||
        s.generation !== x.generation ||
        s.version !== x.version ||
        s.stage !== x.stage ||
        !["canary", "stable"].includes(s.state)
      )
        return;
      const { r } = await this.generation(s.generation);
      const added = await this.db.run(
        "INSERT INTO evolution_health VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
        [
          s.generation,
          request,
          Date.now(),
          s.stage,
          kind,
          Math.min(2147483647, Math.max(0, Math.round(ms))),
          s.category,
        ],
      );
      if (!added.changes) return;
      const rows = await this.db.all<{ kind: string }>(
        "SELECT kind FROM evolution_health WHERE generation=? AND stage=? AND at>=? AND request<>? AND (kind IN ('wrong','pass'))=(?::text IN ('wrong','pass')) ORDER BY at DESC,request DESC LIMIT 500",
        [s.generation, s.stage, s.since, request, kind],
      );
      const reason = alarm(r.plan.rules, [kind, ...rows.map((a) => a.kind)]);
      if (!reason) return;
      // Exclude a concurrent advance and stop admission before performing slow recovery probes.
      await this.db.run(
        "UPDATE evolution_slots SET state='recovering',version=version+1,since=?,rollback_at=NULL WHERE slot=?",
        [Date.now(), s.slot],
      );
      await this.audit(
        s.tenant_id,
        s.user_id,
        "recovery started",
        { reason, kind, scope: s.scope },
        r.id,
        s.generation,
      );
      return { reason, version: s.version + 1 };
    });
    if (trigger) await this.rollback(x.slot, trigger.version, trigger.reason);
  }
  async rollback(
    slot: string,
    version: number,
    reason: string,
    actor?: [string, string],
  ) {
    const old = await this.db.transaction(async () => {
      const s = await this.slot(slot, true);
      if (!s?.generation || s.version !== version) return;
      if (actor) {
        await this.owner(...actor, true);
        if (actor[0] !== s.tenant_id || actor[1] !== s.user_id)
          throw AppError.forbidden();
      }
      if (s.state !== "recovering") {
        await this.db.run(
          "UPDATE evolution_slots SET state='recovering',version=version+1,since=?,rollback_at=NULL WHERE slot=?",
          [Date.now(), slot],
        );
        await this.audit(
          s.tenant_id,
          s.user_id,
          "recovery started",
          { reason, scope: s.scope },
          undefined,
          s.generation,
        );
        s.version++;
      }
      return s;
    });
    if (!old) return { stale: true };
    const failed = await this.generation(old.generation!);
    let next = failed.g.parent,
      health: unknown = null,
      destination: string | null = null;
    const checked: string[] = [];
    while (next && !checked.includes(next)) {
      checked.push(next);
      const previous = await this.generation(next);
      try {
        if (previous.g.slot !== slot || previous.r.state !== "historical")
          throw Error("Recovery generation unavailable");
        await this.recheck(previous.r, previous.g.arm);
        health = await this.probe(previous.r, previous.g.arm);
        destination = next;
        break;
      } catch {
        next = previous.g.parent;
      }
    }
    if (!health) {
      // A broken or revoked adapter must never block verification of the original default.
      const index = failed.r.plan.arms.findIndex(
        (x) =>
          !x.ref.adapterId &&
          !x.ref.agentId &&
          x.ref.modelId === failed.r.plan.spec.foundation,
      );
      if (index >= 0)
        try {
          const base = failed.r.plan.arms[index]!;
          const model = await this.ctx.models.defaultModel("chat");
          if (
            !model?.licenseVerified ||
            model.id !== base.ref.modelId ||
            model.sha256 !== base.target.identity.sha256
          )
            throw Error("Default unavailable");
          health = await this.probe(failed.r, index);
        } catch {
          health = null;
        }
    }
    return this.db.transaction(async () => {
      const s = await this.slot(slot, true);
      if (s?.version !== old.version || s.state !== "recovering")
        return { stale: true };
      const now = Date.now(),
        state = destination ? "stable" : health ? "baseline" : "unavailable";
      await this.db.run(
        "UPDATE evolution_slots SET state=?,version=version+1,stage=100,generation=?,since=?,cooldown=? WHERE slot=?",
        [
          state,
          destination,
          now,
          now + failed.r.plan.rules.cooldownHours * 3600000,
          slot,
        ],
      );
      await this.db.run(
        "UPDATE evolution_runs SET state='quarantined',updated=? WHERE id=?",
        [now, failed.g.run],
      );
      if (destination)
        await this.db.run(
          "UPDATE evolution_runs SET state='active',updated=? WHERE id=(SELECT run FROM evolution_generations WHERE id=?)",
          [now, destination],
        );
      await this.db.run("DELETE FROM evolution_bindings WHERE slot=?", [slot]);
      await this.audit(
        s.tenant_id,
        s.user_id,
        "rollback",
        {
          state,
          destination,
          reason,
          health,
          checked,
          artifact: failed.g.artifact,
        },
        failed.g.run,
        failed.g.id,
      );
      await this.feedback(failed.r, "rollback");
      return { state, destination, health };
    });
  }
  async checkPrepared(r: Run, index: number) {
    await this.recheck(r, index);
  }
  async recoverPrepared(s: Slot) {
    if (!s.generation) return;
    if (s.state === "recovering")
      return this.rollback(s.slot, s.version, "Resume interrupted recovery");
    if (s.state !== "checking") return;
    const { r, g } = await this.generation(s.generation);
    try {
      await this.checkPrepared(r, g.arm);
      const health = await this.probe(r, g.arm);
      return await this.db.transaction(async () => {
        await this.lock(s.tenant_id + ":" + s.user_id);
        await this.owner(s.tenant_id, s.user_id, true);
        if (
          (await this.current(s.tenant_id, s.user_id)).revision !== r.revision
        )
          throw Error("Policy changed");
        if(!await this.db.get("SELECT 1 FROM lifecycle_switch WHERE singleton AND lifecycle_open('promotion') FOR SHARE"))throw Error("Promotion frozen");
        const state = s.stage === 100 ? "stable" : "canary";
        const ok = await this.db.run(
          "UPDATE evolution_slots SET state=?,version=version+1,since=? WHERE slot=? AND generation=? AND version=? AND state='checking'",
          [state, Date.now(), s.slot, s.generation, s.version],
        );
        if (!ok.changes) return { stale: true };
        await this.db.run(
          "UPDATE evolution_runs SET state=?,updated=? WHERE id=?",
          [state === "stable" ? "active" : "canary", Date.now(), r.id],
        );
        await this.audit(
          s.tenant_id,
          s.user_id,
          "health verified",
          { health, stage: s.stage },
          r.id,
          g.id,
        );
        return { state };
      });
    } catch {
      return this.rollback(s.slot, s.version, "Post-activation health failure");
    }
  }
  async tickRecovery() {
    const pending = await this.db.all<Slot>(
      "SELECT * FROM evolution_slots WHERE state IN ('checking','recovering') AND since<? OR rollback_at<=? ORDER BY since LIMIT 3",
      [Date.now() - 120000, Date.now()],
    );
    for (const s of pending) {
      if (s.rollback_at && s.rollback_at <= Date.now())
        await this.rollback(s.slot, s.version, "Scheduled recovery");
      else await this.recoverPrepared(s);
    }
  }
  async scheduleRollback(
    t: string,
    u: string,
    slot: string,
    version: number,
    at: number,
  ) {
    await this.owner(t, u);
    if (at <= Date.now())
      throw AppError.invalid("Select a future recovery time.");
    await this.db.transaction(async () => {
      const done = await this.db.run(
        "UPDATE evolution_slots SET rollback_at=?,version=version+1 WHERE slot=? AND tenant_id=? AND user_id=? AND version=? AND state IN ('canary','stable')",
        [at, slot, t, u, version],
      );
      if (!done.changes) throw AppError.conflict("Stale rollout");
      await this.audit(t, u, "rollback scheduled", { slot, at });
    });
  }
  async verifyEvidence(r: Run) {
    if (!r.plan.spec.panel || !r.report || r.report.recommendation === null)
      throw AppError.invalid("Insufficient independent confirmation.");
    const cases = await this.cases(r.tenant_id, r.user_id, r.plan.spec);
    if (hash(cases) !== r.plan.panelHash)
      throw AppError.invalid("Assessment changed");
    const rows = (await this.samples(r.id)).filter(
      (m) => cases[m.index]?.role !== "shadow",
    );
    if (rows.length !== r.plan.count)
      throw AppError.invalid("Incomplete evidence");
    const { analyze } = await import("./policy");
    if (
      hash(
        analyze(
          cases,
          rows,
          r.plan.first,
          r.plan.spec.challengers.length,
          r.plan.rules,
          r.plan.spec,
        ),
      ) !== hash(r.report)
    )
      throw AppError.invalid("Evidence no longer reproduces");
    return cases;
  }
}
