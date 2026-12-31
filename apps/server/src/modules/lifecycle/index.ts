import { AppError, newId } from "../shared";
import { queue, register } from "./backup";
import { Reports, day } from "./reports";
import { type Goal, type Owner, type Context, json } from "./state";
import { rank, local, intent, type Work, type Area } from "./plan";
import { type Spec } from "../academy/plan";
export class Lifecycle extends Reports {
  private next = 0;
  private ticking = false;
  constructor(ctx: Context) {
    super(ctx);
    register(this);
  }
  requestBackup(t: string, u: string, include: boolean, scheduled = false) {
    return queue(this, t, u, include, scheduled);
  }
  async due(now: number) {
    if (now < this.next || this.ticking || !this.ctx.jobs.isLeader) return;
    this.ticking = true;
    this.next = now + 5000;
    try {
      const owners = await this.db.all<Owner>(
        "SELECT p.* FROM lifecycle_policy p JOIN users u ON u.id=p.user_id AND u.status='active' AND u.platform_role='owner' WHERE next_tick<=? ORDER BY next_tick LIMIT 4",
        [now],
      );
      if (!owners.length) return;
      const sample = await this.sample(now);
      await this.db.run(
        "INSERT INTO lifecycle_health VALUES(?,?::jsonb) ON CONFLICT DO NOTHING",
        [Math.floor(now / 60000) * 60000, json(sample)],
      );
      await this.db.run("DELETE FROM lifecycle_health WHERE at<?", [
        now - 90 * day,
      ]);
      for (const o of owners)
        try {
          await this.step(o.tenant_id, o.user_id, now);
        } catch {
          await this.log(o, "manager", "failed", {
            reason:
              "Lifecycle dispatch blocked. Inspect permissions, database and resource state.",
          });
        }
    } finally {
      this.ticking = false;
    }
  }
  async step(t: string, u: string, now = Date.now()) {
    const o = await this.current(t, u);
    await this.owner(t, u);
    if (!o.revision) return;
    const p = o.settings,
      clock = local(now, p.zone);
    const switchState = await this.controls();
    if (switchState.stops.includes("all")) return;
    await this.consume(o, now);
    await this.db.run(
      "UPDATE lifecycle_backups b SET state='failed' FROM jobs j WHERE b.tenant_id=? AND b.user_id=? AND b.state='queued' AND b.receipt->>'job'=j.id AND j.status IN ('cancelled','failed')",
      [t, u],
    );
    if (p.mode !== "auto") {
      await this.db.run(
        "UPDATE lifecycle_policy SET next_tick=? WHERE tenant_id=? AND user_id=? AND revision=?",
        [now + 30000, t, u, o.revision],
      );
      return;
    }
    const sample = await this.sample(now);
    const q = [t, u],
      work: Work[] = [];
    const add = (
      area: Area,
      reason: string,
      since: number,
      priority?: number,
    ) => {
      work.push({ area, reason, since, priority });
    };
    const assignment = await this.db.get<{
      priority: number;
      deadline: number;
      next_at: number;
    }>(
      "SELECT priority,deadline,coalesce(next_at,updated_at) next_at FROM assignments a WHERE tenant_id=? AND user_id=? AND ((job_id IS NULL AND next_at<=?) OR (deadline<=? AND status NOT IN ('completed','partially completed','failed','expired','cancelled','archived')) OR EXISTS(SELECT FROM jobs j WHERE j.id=a.job_id AND j.status IN ('failed','cancelled','succeeded'))) ORDER BY priority,next_at LIMIT 1",
      [...q, now, now],
    );
    if (assignment)
      add(
        "assignments",
        "Due assignment",
        assignment.next_at,
        assignment.priority <= 1
          ? 2
          : assignment.deadline && assignment.deadline - now < 3600000
            ? 3
            : 4,
      );
    if (
      await this.db.get(
        "SELECT 1 FROM assignment_series WHERE tenant_id=? AND user_id=? AND state='active' AND next_at<=? UNION ALL SELECT 1 FROM workflows WHERE tenant_id=? AND created_by=? AND enabled=1 AND next_run_at<=? LIMIT 1",
        [...q, now, ...q, now],
      )
    )
      add("assignments", "Scheduled work", now, 3);
    if (
      await this.db.get(
        "SELECT 1 FROM learning_events WHERE tenant_id=? AND user_id=? AND next_at<=? UNION ALL SELECT 1 FROM learning_settings WHERE tenant_id=? AND user_id=? AND due<=? AND policy->>'enabled'='true' LIMIT 1",
        [...q, now, ...q, now],
      )
    )
      add("experience", "Pending evidence", o.updated);
    const campaigns = await this.db.all<Goal>(
      "SELECT * FROM lifecycle_campaigns WHERE tenant_id=? AND user_id=? AND state='active' AND due<=? ORDER BY due LIMIT 100",
      [...q, now],
    );
    const spent = (await this.db.get<{ total: number }>(
      "SELECT coalesce(sum(spent),0)::bigint total FROM lifecycle_campaigns WHERE tenant_id=? AND user_id=? AND state='active'",
      q,
    ))!.total;
    const recent = await this.db.get<{ ms: number }>(
      "SELECT coalesce(sum((data->>'used')::bigint),0)::bigint ms FROM academy_studies WHERE tenant_id=? AND user_id=? AND updated>?",
      [...q, now - day],
    );
    const focus = (await this.ctx.learning.briefing(t, u)) as
      { priority?: string } | undefined;
    const priority = (x: Goal) =>
      (x.study ? 30 : 0) +
      x.spec.priority +
      (x.spec.boostUntil && x.spec.boostUntil > now ? 3 : 0) +
      (spent && (100 * x.spent) / spent < x.spec.minimum ? 4 : 0) +
      (x.spec.study.kind === "reactive" && focus?.priority ? 2 : 0) +
      Math.min(10, (now - x.due) / day);
    const goal = campaigns
      .filter(
        (x) =>
          x.study ||
          !spent ||
          x.spec.maximum === 100 ||
          (100 * x.spent) / spent < x.spec.maximum,
      )
      .sort((a, b) => priority(b) - priority(a))[0];
    if (
      goal ||
      (await this.db.get(
        "SELECT 1 FROM academy_studies WHERE tenant_id=? AND user_id=? AND status='active' AND due<=?",
        [...q, now],
      ))
    )
      add("learning", "Approved study", goal?.due ?? now);
    const training = await this.db.get<{ due: number }>(
      "SELECT due FROM training_programs WHERE tenant_id=? AND user_id=? AND enabled AND due<=? ORDER BY due LIMIT 1",
      [...q, now],
    );
    if (training)
      add("training", "Training readiness or validation", training.due);
    const target = await this.candidate(o, now);
    if (
      target ||
      (await this.db.get(
        "SELECT 1 FROM evolution_schedules WHERE tenant_id=? AND user_id=? AND enabled AND due<=?",
        [...q, now],
      ))
    )
      add("evaluation", "Independent comparison", target?.at ?? now);
    if (
      await this.db.get(
        "SELECT 1 FROM evolution_runs WHERE tenant_id=? AND user_id=? AND state IN ('qualified','ready','canary') AND plan->'rules'->>'mode' IN ('automatic','specialists')",
        [t, u],
      )
    )
      add("promotion", "Recheck independent authorization", now);
    const memory = await this.db.get<{ nightly: boolean; weekly: boolean }>(
      `SELECT
      settings->>'nightly'='true' AND (nightly IS NULL OR nightly::timestamptz<now()-interval '23 hours') nightly,
      settings->>'weekly'='true' AND (weekly IS NULL OR weekly::timestamptz<now()-interval '7 days') weekly
      FROM memory_preferences WHERE tenant_id=? AND user_id=? AND settings->>'mode'<>'disabled' AND (settings->>'hour')::int<=?`,
      [...q, Number(clock.time.slice(0, 2))],
    );
    const reviewDue =
      clock.time >= p.briefing &&
      !(await this.db.get(
        "SELECT 1 FROM lifecycle_reports WHERE tenant_id=? AND user_id=? AND period='daily' AND label=?",
        [...q, clock.day],
      ));
    if (reviewDue || memory?.nightly || memory?.weekly)
      add(
        "maintenance",
        reviewDue ? "Review measured activity" : "Scheduled memory maintenance",
        o.updated,
      );
    if (
      !(await this.db.get(
        "SELECT 1 FROM lifecycle_backups WHERE tenant_id=? AND user_id=? AND at>?",
        [...q, now - 3600000 * p.backupHours],
      ))
    )
      add("backup", "Scheduled backup", o.updated);
    const options = rank(p, work, sample, now);
    const full =
      p.quotaMB &&
      options.some(
        (x) =>
          !x.blocked && ["training", "learning", "evaluation"].includes(x.area),
      )
        ? (await this.inventory(t, u)).over
        : false;
    const trainingUsed = await this.db.get<{ seconds: number }>(
      "SELECT coalesce(sum((nullif(metrics,'')::jsonb->>'elapsedSeconds')::float),0) seconds FROM training_runs WHERE tenant_id=? AND created_by=? AND updated_at>=?",
      [...q, new Date(now - day).toISOString()],
    );
    for (const x of options) {
      if (!(await this.db.get("SELECT 1 WHERE lifecycle_open(?)", [x.area])))
        x.blocked = "Owner stop";
      if (full && ["training", "learning", "evaluation"].includes(x.area))
        x.blocked = "Local storage quota or incomplete inventory";
      if (
        x.area === "backup" &&
        (!process.env.NXLLM_BACKUP_DIR || !process.env.NXLLM_BACKUP_KEY)
      )
        x.blocked = "Backup location or key missing";
      if (
        x.area === "learning" &&
        !goal?.study &&
        recent!.ms >= p.studyMinutes * 60000
      )
        x.blocked = "Study budget exhausted";
      if (
        x.area === "training" &&
        trainingUsed!.seconds >= p.trainingMinutes * 60
      )
        x.blocked = "Training budget exhausted";
      if (
        x.area === "evaluation" &&
        (await this.db.get(
          "SELECT 1 FROM evolution_runs WHERE tenant_id=? AND user_id=? AND (at>? OR state IN ('queued','running')) GROUP BY tenant_id HAVING count(*)>=? OR bool_or(state IN ('queued','running'))",
          [...q, now - day, p.comparisons],
        ))
      )
        x.blocked = "Comparison budget or active comparison";
    }
    const selected = options.find((x) => !x.blocked);
    const token = newId("decision");
    await this.db.transaction(async () => {
      await this.owner(t, u, true);
      const current = await this.current(t, u, true);
      if (
        current.revision !== o.revision ||
        !(await this.db.get(
          "SELECT 1 FROM lifecycle_switch WHERE singleton AND revision=? AND lifecycle_open('all') FOR SHARE",
          [switchState.revision],
        ))
      )
        throw AppError.conflict("Lifecycle policy changed");
      const area = selected?.area,
        grants = area ? [area] : [];
      await this.db.run(
        "UPDATE lifecycle_policy SET admitted=?::text[],grants_until=?,next_tick=? WHERE tenant_id=? AND user_id=?",
        [
          "{" + grants.join(",") + "}",
          Math.min(now + 60000, Math.floor(now / 60000) * 60000 + 59999),
          now + (area ? 10000 : 30000),
          t,
          u,
        ],
      );
      if (p.mode !== "auto") return;
      const last = await this.db.get<{
        activity: string;
        at: number;
        detail: { reason: string };
      }>(
        "SELECT activity,at,detail FROM lifecycle_log WHERE tenant_id=? AND user_id=? AND status IN ('admitted','idle') ORDER BY id DESC LIMIT 1",
        [t, u],
      );
      const reason =
        selected?.reason ?? options[0]?.blocked ?? "No eligible work";
      if (
        !last ||
        last.activity !== (area ?? "idle") ||
        last.detail.reason !== reason ||
        last.at < now - 300000 ||
        (area && ["maintenance", "backup"].includes(area))
      )
        await this.log(
          o,
          area ?? "idle",
          area ? "admitted" : "idle",
          {
            reason,
            options,
            sample,
            expected: area
              ? "Service will recheck execution scope"
              : "Wait and reassess",
            next: "Check durable outcomes on next cycle",
          },
          token,
          area === "learning" ? goal?.scope : "",
        );
    });
    if (!selected) return { options, token };
    const area = selected.area;
    try {
      if (area === "learning" && goal)
        await this.study(o, goal, now, recent!.ms);
      if (area === "evaluation" && target) await this.submit(o, target, now);
      if (area === "maintenance") {
        if (
          !(await this.db.get(
            "SELECT 1 WHERE lifecycle_permit(?,?,'maintenance')",
            q,
          ))
        )
          return;
        for (const weekly of [false, true]) {
          if (!(weekly ? memory?.weekly : memory?.nightly)) continue;
          const result = await this.ctx.memory.center.maintain(
            t,
            u,
            weekly,
            false,
            () =>
              this.ctx.engine.pool.status().some((w) => w.inflight > 0) ||
              this.ctx.assignments.resources.holds.size > 0,
          );
          if (result)
            await this.log(o, "memory", "completed", { weekly }, token);
        }
        if (reviewDue) {
          if (p.cleanup) await this.cleanup(o, now, true);
          for (const period of [
            "daily",
            "weekly",
            "monthly",
            "quarterly",
            "annual",
          ] as const)
            await this.report(o, period, now);
          await this.log(o, area, "completed", { day: clock.day }, token);
        }
      }
      if (area === "backup") {
        const receipt = await this.requestBackup(
          t,
          u,
          p.includeArtifacts,
          true,
        );
        await this.log(o, "backup", "queued", receipt, token);
      }
    } catch (e) {
      await this.log(
        o,
        area,
        "blocked",
        {
          reason:
            e instanceof AppError
              ? e.message.slice(0, 180)
              : "Service unavailable. Check the owner controls.",
        },
        token,
      );
      if (area === "learning" && goal)
        await this.db.run(
          "UPDATE lifecycle_campaigns SET failures=failures+1,due=?,state=CASE WHEN failures+1>=? THEN 'paused' ELSE state END,note='Review study eligibility before retry' WHERE id=?",
          [now + p.cooldown * 60000, p.maxAttempts, goal.id],
        );
    }
    return { area, options, token };
  }
  async study(o: Owner, g: Goal, now: number, used = 0) {
    const { tenant_id: t, user_id: u } = o;
    await this.db.transaction(async () => {
      const fresh = await this.current(t, u, true);
      if (
        fresh.revision !== o.revision ||
        !(await this.db.get(
          "SELECT 1 FROM lifecycle_campaigns WHERE id=? AND tenant_id=? AND user_id=? AND due<=? AND cycles=? AND coalesce((spec->>'allocationVersion')::int,0)=? AND study IS NOT DISTINCT FROM ?::text AND state='active' AND lifecycle_permit(tenant_id,user_id,'learning') FOR UPDATE",
          [g.id, t, u, now, g.cycles, g.spec.allocationVersion ?? 0, g.study],
        ))
      )
        return;
      const s: [string, string, string] = [t, u, g.scope];
      if (g.study) {
        const x = await this.ctx.academy.get(s, g.study);
        if (x.status === "paused") {
          await this.db.run(
            "UPDATE lifecycle_campaigns SET state='paused',note='Study paused in Learning Center' WHERE id=?",
            [g.id],
          );
          await this.log(
            o,
            "campaign",
            "paused",
            { study: g.study },
            g.id,
            g.scope,
          );
          return;
        }
        if (!["completed", "cancelled", "failed"].includes(x.status)) return;
        const spent = g.spent + x.data.used;
        const finished =
          g.cycles >= g.spec.reviews || spent >= g.spec.minutes * 60000;
        let program: string | null = null;
        if (
          finished &&
          x.status === "completed" &&
          g.spec.training &&
          o.settings.manage.includes("training") &&
          g.spec.training.maxSeconds <= o.settings.trainingMinutes * 60
        ) {
          // A single export is capped. Never expand to other studies without explicit consent.
          const previous = await this.db.all<{ id: string }>(
            "SELECT detail->>'id' id FROM lifecycle_log WHERE tenant_id=? AND user_id=? AND correlation=? AND activity='study' AND status='completed' ORDER BY at DESC LIMIT 31",
            [t, u, g.id],
          );
          const train = {
            ...g.spec.training,
            studies: g.spec.poolApproved
              ? []
              : [g.study, ...previous.map((x) => x.id)],
          };
          program = (await this.ctx.continuous.enable(t, u, train, true)).id;
        }
        await this.db.run(
          "UPDATE lifecycle_campaigns SET state=?,due=?,spent=?,note=?,study=NULL,program=? WHERE id=?",
          [
            x.status !== "completed"
              ? "paused"
              : finished
                ? "completed"
                : "active",
            now + g.spec.hours * 3600000,
            spent,
            x.data.stage,
            program,
            g.id,
          ],
        );
        await this.log(
          o,
          "study",
          x.status,
          {
            id: g.study,
            spent,
            program,
            next: program ? "Check approved dataset" : "Review grading",
          },
          g.id,
          g.scope,
        );
        return;
      }
      const seconds = Math.min(
        g.spec.study.seconds ?? Infinity,
        Math.floor(o.settings.studyMinutes * 60 - used / 1000),
        Math.floor((g.spec.minutes * 60000 - g.spent) / 1000),
      );
      if (seconds < 5) throw AppError.invalid("Campaign study budget reached.");
      const id = await this.ctx.academy.draft(s, {
        ...g.spec.study,
        seconds,
      } as Spec);
      await this.ctx.academy.control(s, id, "start");
      await this.db.run(
        "UPDATE lifecycle_campaigns SET study=?,cycles=cycles+1,note='Study launched',failures=0 WHERE id=?",
        [id, g.id],
      );
      await this.log(o, "study", "started", { id, seconds }, g.id, g.scope);
    });
  }
  async candidate(o: Owner, now: number) {
    if (o.settings.mode !== "auto" || !o.settings.manage.includes("evaluation"))
      return;
    return this.db.get<{
      run: string;
      program: string;
      base: string;
      at: number;
    }>(
      `SELECT r.id run,x.program,r.base_model_id base,(extract(epoch FROM r.updated_at::timestamptz)*1000)::bigint at FROM training_trials x JOIN training_runs r ON r.id=x.run JOIN training_snapshots s ON s.dataset=r.dataset_id LEFT JOIN lifecycle_links l ON l.source=r.id
 WHERE r.tenant_id=? AND r.created_by=? AND r.status='trained' AND NOT r.research_archived AND s.blocked IS NULL
 AND x.evidence IS NOT NULL AND x.stage<>'failed' AND (l.source IS NULL OR l.state='retry' AND l.due<=?)
 AND (x.program=ANY(?::text[]) OR EXISTS(SELECT FROM lifecycle_campaigns c WHERE c.program=x.program AND c.state='completed'))
 AND NOT EXISTS(SELECT FROM evolution_runs e WHERE e.tenant_id=r.tenant_id AND e.user_id=r.created_by AND e.plan->'spec'->'challengers' @> jsonb_build_array(jsonb_build_object('adapterId',r.id)))
 ORDER BY r.updated_at LIMIT 1`,
      [o.tenant_id, o.user_id, now, "{" + o.settings.programs.join(",") + "}"],
    );
  }
  async submit(
    o: Owner,
    target: { run: string; program: string; base: string },
    now: number,
  ) {
    const { tenant_id: t, user_id: u, settings: p } = o;
    try {
      await this.db.transaction(async () => {
        await this.ctx.evolution.lock(t + ":" + u);
        if (
          (await this.current(t, u, true)).revision !== o.revision ||
          !(await this.db.get(
            "SELECT 1 WHERE lifecycle_permit(?,?,'evaluation')",
            [t, u],
          ))
        )
          return;
        if ((await this.candidate(o, now))?.run !== target.run) return;
        const { id } = await this.ctx.evolution.start(t, u, {
          objective: "Independent assessment after training",
          category: p.category,
          mode:
            p.category === "efficiency"
              ? "efficiency"
              : p.category === "general"
                ? "direct"
                : "specialist",
          foundation: target.base,
          challengers: [{ modelId: target.base, adapterId: target.run }],
          cases: p.cases,
          panel: p.programs.includes(target.program) ? p.panel : undefined,
        });
        await this.db.run(
          "INSERT INTO lifecycle_links(tenant_id,user_id,source,competition,at,state) VALUES(?,?,?,?,?,'submitted') ON CONFLICT(source) DO UPDATE SET competition=excluded.competition,state='submitted',note=''",
          [t, u, target.run, id, now],
        );
        await this.log(
          o,
          "candidate",
          "submitted",
          { ...target, competition: id },
          target.program,
        );
      });
    } catch (e) {
      await this.db.run(
        "INSERT INTO lifecycle_links(tenant_id,user_id,source,at,attempts,due,state,note) VALUES(?,?,?,?,1,?,?,?) ON CONFLICT(source) DO UPDATE SET attempts=lifecycle_links.attempts+1,due=excluded.due,state=CASE WHEN lifecycle_links.attempts+1>=? THEN 'blocked' ELSE 'retry' END,note=excluded.note",
        [
          t,
          u,
          target.run,
          now,
          now + p.cooldown * 60000,
          p.maxAttempts === 1 ? "blocked" : "retry",
          "Eligibility or runtime check failed",
          p.maxAttempts,
        ],
      );
      throw e;
    }
  }
  async ask(t: string, u: string, text: string) {
    const kind = intent(text);
    const since = /since installation/i.test(text)
      ? 0
      : /this month|الشهر ده/i.test(text)
        ? Date.now() - 30 * day
        : /last night|امبارح/i.test(text)
          ? Date.now() - day
          : undefined;
    const d = await this.board(t, u, since);
    switch (kind) {
      case "tomorrow":
      case "all":
      case "restore":
      case "resources":
      case "campaign":
        return { kind, confirmation: true };
      case "activity":
        return {
          kind,
          message: d.sample.busy
            ? "A local model is processing a request."
            : d.jobs.some((x) => x.status === "running")
              ? "Background jobs are running."
              : "No running jobs in this workspace.",
          data: {
            workers: d.workers,
            jobs: d.jobs,
            campaigns: d.campaigns,
            tasks: d.tasks,
          },
        };
      case "training":
        return {
          kind,
          message:
            "See the selected period, most recent failure records and current programs below.",
          data: {
            programs: d.programs,
            parameters: d.summary.training,
            failures: await this.db.all(
              "SELECT id,updated_at,left(error,240) reason FROM training_runs WHERE tenant_id=? AND created_by=? AND status='failed' ORDER BY updated_at DESC LIMIT 5",
              [t, u],
            ),
          },
        };
      case "review":
        return {
          kind,
          message:
            d.summary.studies.length +
            " study records changed in the requested interval. Practice alone does not establish improvement.",
          data: {
            summary: d.summary,
            campaigns: d.campaigns,
            studies: d.summary.studies,
            learning: d.learning,
          },
        };
      case "rejected":
        return {
          kind,
          data: await this.db.all(
            "SELECT id,report FROM evolution_runs WHERE tenant_id=? AND user_id=? AND state='rejected' ORDER BY updated DESC LIMIT 5",
            [t, u],
          ),
        };
      case "weakness":
        return {
          kind,
          message: d.summary.causes.length
            ? "Review the leading issue in " +
              d.summary.causes[0]?.capability +
              ". " +
              d.summary.causes[0]?.recommendation
            : "No supported diagnosis is available for this period.",
          data: d.summary.causes,
        };
      case "evolution":
        return {
          kind,
          message:
            d.summary.competitions.length +
            " recent comparisons in this interval. Verify the reference, uncertainty and retention for each run before drawing conclusions.",
          data: {
            generations: d.generations,
            decisions: await this.db.all(
              "SELECT kind,run,at,generation FROM evolution_events WHERE tenant_id=? AND user_id=? AND generation IS NOT NULL ORDER BY at DESC LIMIT 10",
              [t, u],
            ),
            comparisons: d.summary.competitions,
            limitations: d.summary.interpretation,
          },
        };
      default:
        return {
          kind,
          data: "Ask about current activity, training, weaknesses, recent learning or model generations.",
        };
    }
  }
}
