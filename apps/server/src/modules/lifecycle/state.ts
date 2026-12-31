import type { AppContext } from "../../context";
import { AppError, newId } from "../shared";
import {
  policy,
  allocation,
  campaign,
  local,
  type Policy,
  type Campaign,
  type Area,
  stopAreas,
} from "./plan";
export type Context = Pick<
  AppContext,
  | "db"
  | "jobs"
  | "config"
  | "evolution"
  | "assignments"
  | "learning"
  | "academy"
  | "continuous"
  | "training"
  | "models"
  | "engine"
  | "memory"
  | "knowledge"
  | "automation"
  | "log"
>;
export type Owner = {
  tenant_id: string;
  user_id: string;
  revision: number;
  settings: Policy;
  updated: number;
};
export type Goal = {
  id: string;
  scope: string;
  spec: Campaign;
  state: string;
  study: string | null;
  program: string | null;
  due: number;
  at: number;
  cycles: number;
  spent: number;
  failures: number;
  note: string;
};
export type Switch = {
  revision: number;
  stops: string[];
  until_training: number;
  changed: number;
};
export const json = JSON.stringify;
export class State {
  constructor(readonly ctx: Context) {}
  get db() {
    return this.ctx.db;
  }
  owner(t: string, u: string, lock = false) {
    return this.ctx.evolution.owner(t, u, lock);
  }
  async current(t: string, u: string, lock = false): Promise<Owner> {
    return (
      (await this.db.get<Owner>(
        "SELECT * FROM lifecycle_policy WHERE tenant_id=? AND user_id=?" +
          (lock ? " FOR UPDATE" : ""),
        [t, u],
      )) ?? {
        tenant_id: t,
        user_id: u,
        revision: 0,
        updated: 0,
        settings: policy.parse({}),
      }
    );
  }
  async controls(lock = false) {
    return (await this.db.get<Switch>(
      "SELECT * FROM lifecycle_switch WHERE singleton" +
        (lock ? " FOR UPDATE" : ""),
    ))!;
  }
  async log(
    o: Owner,
    activity: string,
    status: string,
    detail: unknown,
    correlation = newId("cycle"),
    scope = "",
    event?: number,
  ) {
    await this.db.run(
      "INSERT INTO lifecycle_log(tenant_id,user_id,scope,at,revision,activity,correlation,status,detail,event) VALUES(?,?,?,?,?,?,?,?,?::jsonb,?) ON CONFLICT(event) DO NOTHING",
      [
        o.tenant_id,
        o.user_id,
        scope,
        Date.now(),
        o.revision,
        activity,
        correlation,
        status,
        json(detail),
        event ?? null,
      ],
    );
  }
  async configure(
    t: string,
    u: string,
    value: unknown,
    revision: number,
    consent = false,
  ) {
    const p = policy.parse(value);
    if (p.mode === "auto" && (!consent || !p.manage.length))
      throw AppError.invalid(
        "Choose activities and explicitly authorize Autopilot.",
      );
    if (p.panel && (!p.manage.includes("evaluation") || !p.programs.length))
      throw AppError.invalid(
        "Select a training program and authorize evaluation before linking a final panel.",
      );
    return this.db.transaction(async () => {
      await this.owner(t, u, true);
      await this.ctx.evolution.lock("lifecycle:" + t + ":" + u);
      const old = await this.current(t, u, true);
      if (old.revision !== revision)
        throw AppError.conflict("Settings changed. Refresh first.");
      for (const program of p.programs)
        if (
          !(await this.db.get(
            "SELECT id FROM training_programs WHERE id=? AND tenant_id=? AND user_id=?",
            [program, t, u],
          ))
        )
          throw AppError.forbidden("Training program unavailable.");
      await this.db.run(
        "INSERT INTO lifecycle_policy(tenant_id,user_id,revision,settings,updated) VALUES(?,?,?,?::jsonb,?) ON CONFLICT(tenant_id,user_id) DO UPDATE SET revision=excluded.revision,settings=excluded.settings,updated=excluded.updated,admitted='{}',grants_until=0,next_tick=0",
        [t, u, revision + 1, json(p), Date.now()],
      );
      // Campaign-owned schedules must not turn into unmanaged schedules on revocation.
      if (
        old.settings.mode === "auto" &&
        (p.mode !== "auto" || !p.manage.includes("learning"))
      ) {
        await this.db.run(
          "UPDATE academy_studies a SET status='paused',updated=? FROM lifecycle_campaigns c WHERE c.tenant_id=? AND c.user_id=? AND c.study=a.id AND a.status='active'",
          [Date.now(), t, u],
        );
        await this.db.run(
          "UPDATE lifecycle_campaigns SET state='paused',note='Review before resuming' WHERE tenant_id=? AND user_id=? AND state='active'",
          [t, u],
        );
      }
      if (
        old.settings.mode === "auto" &&
        (p.mode !== "auto" || !p.manage.includes("training"))
      )
        await this.db.run(
          "UPDATE training_programs p SET enabled=false,note='Lifecycle authorization withdrawn' FROM lifecycle_campaigns c WHERE c.tenant_id=? AND c.user_id=? AND c.program=p.id AND p.enabled",
          [t, u],
        );
      const o = await this.current(t, u);
      await this.log(o, "policy", p.mode, {
        previous: revision,
        mode: p.mode,
        manage: p.manage,
        consent,
        events: p.events,
        zone: p.zone,
        windows: p.windows,
      });
      if (!p.events)
        await this.db.run(
          "DELETE FROM lifecycle_events WHERE tenant_id=? AND user_id=? AND state<>'done' AND NOT EXISTS(SELECT FROM lifecycle_log WHERE event=lifecycle_events.id)",
          [t, u],
        );
      return { revision: o.revision };
    });
  }
  async stop(
    t: string,
    u: string,
    area: (typeof stopAreas)[number],
    resume = false,
    until = 0,
  ) {
    const ids = await this.db.transaction(async () => {
      await this.owner(t, u, true);
      const o = await this.current(t, u),
        s = await this.controls(true);
      const stops = new Set(s.stops);
      if (resume || until) stops.delete(area);
      else stops.add(area);
      const timed = area === "training" ? until : s.until_training;
      await this.db.run(
        "UPDATE lifecycle_switch SET revision=revision+1,stops=?::text[],until_training=?,changed=? WHERE singleton",
        ["{" + [...stops].join(",") + "}", timed, Date.now()],
      );
      const affected =
        area === "research"
          ? ["assignments", "learning"]
          : area === "learning"
            ? ["learning", "experience"]
            : [area];
      const jobs = resume
        ? []
        : await this.db.all<{ id: string; type: string }>(
            "SELECT id,type FROM jobs WHERE status IN ('queued','running') AND (?='all' OR lifecycle_area(type)=ANY(?::text[])) FOR UPDATE",
            [area, "{" + affected.join(",") + "}"],
          );
      for (const job of jobs) {
        await this.db.run(
          "UPDATE jobs SET cancel_requested=1,finished_at=CASE WHEN status='queued' THEN ? ELSE finished_at END,status=CASE WHEN status='queued' THEN 'cancelled' ELSE status END WHERE id=?",
          [new Date().toISOString(), job.id],
        );
        if (job.type === "training.run")
          await this.db.run(
            "UPDATE training_runs SET status='cancelled',updated_at=? WHERE job_id=? AND status='queued'",
            [new Date().toISOString(), job.id],
          );
      }
      if (!resume) {
        if (area === "all" || area === "backup")
          await this.db.run(
            "UPDATE lifecycle_backups SET state='cancelled' WHERE state='queued'",
          );
        await this.db.run(
          "UPDATE lifecycle_policy SET grants_until=0,admitted='{}',next_tick=0",
        );
        if (area === "all" || area === "learning" || area === "research")
          await this.db.run(
            "UPDATE lifecycle_campaigns SET state='paused',note='Stopped by installation owner' WHERE state='active'",
          );
        if (area === "all" || area === "learning" || area === "research")
          await this.db.run(
            "UPDATE academy_studies SET status='paused',updated=? WHERE status='active'",
            [Date.now()],
          );
        if (area === "all" || (area === "training" && !until))
          await this.db.run(
            "UPDATE training_programs SET enabled=false,note='Stopped by installation owner',updated=? WHERE enabled",
            [Date.now()],
          );
        if (area === "all" || area === "assignments" || area === "research")
          await this.db.run(
            "UPDATE assignment_series SET state='paused' WHERE state='active'",
          );
      }
      await this.log(o, "control", resume ? "released" : "stopped", {
        area,
        installation: true,
        until,
        revision: s.revision + 1,
        signalled: jobs.length,
      });
      return jobs.map((j) => j.id);
    });
    for (const id of ids) await this.ctx.jobs.cancel(id).catch(() => {});
    return { controls: await this.controls(), signalled: ids.length };
  }
  async tomorrow(t: string, u: string) {
    const now = Date.now(),
      zone = (await this.current(t, u)).settings.zone,
      today = local(now, zone).day;
    let end = Math.floor(now / 60000) * 60000;
    while (local(end, zone).day === today) end += 60000;
    return this.stop(t, u, "training", false, end);
  }
  async create(t: string, u: string, input: unknown, consent: boolean) {
    const spec = campaign.parse(input);
    return this.db.transaction(async () => {
      await this.owner(t, u, true);
      const o = await this.current(t, u, true);
      if (!o.revision || !consent)
        throw AppError.invalid(
          "Save settings first and authorize the campaign.",
        );
      if (
        spec.scope &&
        !(await this.db.get(
          "SELECT id FROM projects WHERE tenant_id=? AND user_id=? AND id=?",
          [t, u, spec.scope],
        ))
      )
        throw AppError.forbidden();
      if (spec.baseline) await this.ctx.evolution.get(t, u, spec.baseline);
      if (
        spec.training &&
        (!o.settings.manage.includes("training") ||
          spec.training.maxSeconds > o.settings.trainingMinutes * 60)
      )
        throw AppError.invalid("Training requires an authorized budget.");
      const existing = await this.db.get<{ allocated: number }>(
        "SELECT coalesce(sum((spec->>'minimum')::int),0)::int allocated FROM lifecycle_campaigns WHERE tenant_id=? AND user_id=? AND state IN ('active','paused')",
        [t, u],
      );
      if (existing!.allocated + spec.minimum > 100)
        throw AppError.invalid("Minimum allocations exceed 100%.");
      const id = newId("campaign"),
        now = Date.now();
      await this.db.run(
        "INSERT INTO lifecycle_campaigns(id,tenant_id,user_id,scope,spec,state,due,at) VALUES(?,?,?,?,?::jsonb,'active',?,?)",
        [id, t, u, spec.scope, json(spec), now, now],
      );
      await this.db.run(
        "UPDATE lifecycle_policy SET next_tick=0 WHERE tenant_id=? AND user_id=?",
        [t, u],
      );
      await this.log(
        o,
        "campaign",
        "authorized",
        {
          target: spec.target,
          priority: spec.priority,
          training: !!spec.training,
          poolApproved: spec.poolApproved,
        },
        id,
        spec.scope,
      );
      return { id };
    });
  }
  async allocate(
    t: string,
    u: string,
    id: string,
    version: number,
    input: unknown,
  ) {
    const { boostDays, ...shares } = allocation.parse(input);
    await this.db.transaction(async () => {
      await this.owner(t, u, true);
      const o = await this.current(t, u, true);
      const g = await this.db.get<Goal>(
        "SELECT * FROM lifecycle_campaigns WHERE id=? AND tenant_id=? AND user_id=? AND state IN ('active','paused') FOR UPDATE",
        [id, t, u],
      );
      if (!g || (g.spec.allocationVersion ?? 0) !== version)
        throw AppError.conflict("Campaign changed. Refresh before editing.");
      const existing = await this.db.get<{ allocated: number }>(
        "SELECT coalesce(sum((spec->>'minimum')::int),0)::int allocated FROM lifecycle_campaigns WHERE tenant_id=? AND user_id=? AND id<>? AND state IN ('active','paused')",
        [t, u, id],
      );
      if (existing!.allocated + shares.minimum > 100)
        throw AppError.invalid("Minimum allocations exceed 100%.");
      const boostUntil =
        boostDays === -1
          ? g.spec.boostUntil
          : boostDays
            ? Date.now() + boostDays * 86400000
            : undefined;
      const changes = { ...shares, boostUntil, allocationVersion: version + 1 };
      const next = campaign.parse({ ...g.spec, ...changes });
      await this.db.run(
        "UPDATE lifecycle_campaigns SET spec=?::jsonb WHERE id=?",
        [json(next), id],
      );
      await this.db.run(
        "UPDATE lifecycle_policy SET next_tick=0 WHERE tenant_id=? AND user_id=?",
        [t, u],
      );
      await this.log(o, "campaign", "allocation", changes, id, g.scope);
    });
  }
  async change(
    t: string,
    u: string,
    id: string,
    state: "active" | "paused" | "archived" | "terminated",
  ) {
    await this.db.transaction(async () => {
      await this.owner(t, u, true);
      const policy = await this.current(t, u, true);
      if (
        state === "active" &&
        (!policy.settings.manage.includes("learning") ||
          policy.settings.mode !== "auto" ||
          !(await this.db.get("SELECT 1 WHERE lifecycle_open('learning')")))
      )
        throw AppError.conflict(
          "Authorize and release learning before resuming.",
        );
      const x = await this.db.get<Goal>(
        "UPDATE lifecycle_campaigns SET state=? WHERE id=? AND tenant_id=? AND user_id=? AND state IN ('paused','active') RETURNING *",
        [state, id, t, u],
      );
      if (!x) throw AppError.conflict("Campaign unavailable");
      await this.log(
        await this.current(t, u),
        "campaign",
        state,
        {},
        id,
        x.scope,
      );
      if (x.study) {
        const s = await this.ctx.academy.get([t, u, x.scope], x.study);
        if (
          (s.status === "active" && state !== "active") ||
          (s.status === "paused" && state === "active")
        )
          await this.ctx.academy.control(
            [t, u, x.scope],
            x.study,
            state === "active" ? "resume" : "pause",
          );
      }
      if (x.program && state !== "active")
        await this.ctx.continuous.stop(t, u, x.program);
    });
  }
  async consume(o: Owner, now: number) {
    const { tenant_id: t, user_id: u } = o;
    if (!o.settings.events) return;
    await this.db.transaction(async () => {
      await this.owner(t, u, true);
      if ((await this.current(t, u, true)).revision !== o.revision) return;
      const rows = await this.db.all<{
        id: number;
        ref: string;
        origin: string;
        kind: string;
        scope: string;
        version: number;
        correlation: string;
        tries: number;
      }>(
        "SELECT * FROM lifecycle_events WHERE tenant_id=? AND user_id=? AND state='pending' AND due<=? ORDER BY id LIMIT 64 FOR UPDATE SKIP LOCKED",
        [t, u, now],
      );
      for (const r of rows) {
        try {
          await this.db.transaction(async () => {
            if (r.version !== 1) throw Error("Unknown event version");
            await this.log(
              o,
              r.kind,
              "observed",
              { origin: r.origin, reference: r.ref, attempt: r.tries + 1 },
              r.correlation,
              r.scope,
              r.id,
            );
            await this.db.run(
              "UPDATE lifecycle_events SET acknowledged=?,state='done',error=NULL WHERE id=?",
              [now, r.id],
            );
          });
        } catch {
          await this.db.run(
            "UPDATE lifecycle_events SET tries=tries+1,error='Event validation or persistence failed',state=?,due=? WHERE id=?",
            [
              r.tries >= 2 ? "failed" : "pending",
              now + 30000 * 2 ** r.tries,
              r.id,
            ],
          );
        }
      }
    });
  }
  async replay(t: string, u: string, id: number) {
    await this.owner(t, u);
    if (
      !(
        await this.db.run(
          "UPDATE lifecycle_events SET state='pending',tries=0,due=0 WHERE id=? AND tenant_id=? AND user_id=? AND state='failed'",
          [id, t, u],
        )
      ).changes
    )
      throw AppError.conflict("Select an unprocessed failed event.");
    await this.log(await this.current(t, u), "event", "replayed", { id });
  }
}
