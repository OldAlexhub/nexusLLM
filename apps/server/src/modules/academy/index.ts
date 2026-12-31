import type { Assignments } from "../automation/assignments";
import { spec as task, type Tool } from "../automation/plan";
import { policy } from "../orchestration";
import type { Learning } from "../learning";
import { hash, restricted } from "../learning/diagnosis";
import { where, profiles, type Scope } from "../learning/report";
import { partitions, eligible } from "../learning/isolation";
import type { JobContext } from "../jobs";
import type { Event } from "../learning/sources";
import { AppError, newId } from "../shared";
import { version, type Lab } from "./labs";
import { advance, solve, report, type Study } from "./session";
import { acquire, screen } from "./reading";
import { plan, permitted, day, type Spec } from "./plan";
import { pack, type Attempt } from "./factory";
const json = JSON.stringify;
const scope = (x: Study): Scope => [x.tenant_id, x.user_id, x.scope];
const active = "status='active'";
export class Academy {
  get ctx() {
    return this.runner.ctx;
  }
  get db() {
    return this.ctx.db;
  }
  private cleanup = 0;
  constructor(
    readonly runner: Assignments,
    readonly learning: Learning,
  ) {
    this.ctx.jobs.register("academy.step", (j) => this.step(j), {
      concurrency: 1,
      resumable: true,
    });
  }
  async auth(s: Scope) {
    for (const permission of [
      "chat.use",
      "agents.write",
      "memory.write",
    ] as const)
      await this.ctx.automation.authorize(s[0], s[1], permission);
    if (
      s[2] &&
      !(await this.db.get(
        "SELECT 1 FROM projects WHERE tenant_id=? AND user_id=? AND id=?",
        s,
      ))
    )
      throw AppError.notFound("Project");
    return this.learning.policy(s);
  }
  async get(s: Scope, id: string, lock = false) {
    const x = await this.db.get<Study>(
      "SELECT * FROM academy_studies WHERE " +
        where +
        " AND id=?" +
        (lock ? " FOR UPDATE" : ""),
      [...s, id],
    );
    if (!x) throw AppError.notFound("Study");
    return x;
  }
  attempts(x: Study) {
    return this.db.all<Attempt>(
      "SELECT * FROM academy_attempts WHERE study=? ORDER BY ordinal",
      [x.id],
    );
  }
  private async projectAccess(x: Study) {
    const s = scope(x);
    await this.ctx.automation.authorize(s[0], s[1], "knowledge.read");
    for (const r of x.data.reading?.records ?? []) {
      if (r.kind !== "project") continue;
      const current = await this.db.get(
        "SELECT 1 FROM projects p JOIN documents d ON p.knowledge_base_id=d.kb_id AND p.tenant_id=d.tenant_id WHERE p.tenant_id=? AND p.user_id=? AND p.id=? AND d.id=? AND d.version::text=? AND d.status='indexed' AND (d.expires_at IS NULL OR d.expires_at>?)",
        [...s, r.location, r.edition, new Date().toISOString()],
      );
      if (!current)
        throw AppError.forbidden("Project source changed. Review this study.");
    }
  }
  async dashboard(s: Scope, id?: string) {
    const p = await this.auth(s);
    const studies = await this.db.all<{ id: string }>(
      "SELECT id,status,due,updated,data->>'stage' stage,data->'plan'->>'lab' lab,data->'spec'->>'request' request,data->>'attempts' attempts FROM academy_studies WHERE " +
        where +
        " ORDER BY updated DESC LIMIT 100",
      s,
    );
    const selected = id || studies[0]?.id;
    const x = selected ? await this.get(s, selected) : undefined;
    let attempts = x ? await this.attempts(x) : [];
    // Losing access to a linked document must also hide historical excerpts.
    // Keep the study shell available for deletion.
    if (x?.data.reading?.records.some((r) => r.kind === "project")) {
      try {
        await this.projectAccess(x);
      } catch {
        delete x.data.reading;
        x.data.stage =
          "Project evidence unavailable • check access or remove study";
        attempts = [];
      }
    }
    const models = (await this.ctx.models.list())
      .filter((m) => m.enabled && m.kind === "chat")
      .map((m) => ({ id: m.id, name: m.name }));
    const quarantine = await this.db.all(
      "SELECT at,reason,digest FROM academy_screenings WHERE " +
        where +
        " ORDER BY at DESC LIMIT 20",
      s,
    );
    return {
      quarantine,
      studies,
      x,
      attempts,
      report: x && report(x, attempts),
      models,
      enabled: p.enabled && p.synthetic && (!s[2] || p.project),
      excluded: p.exclude,
      budget: p.budget,
      rules: await this.runner.settings(...s),
      resources: this.runner.resources.sample(),
      exportable:
        !s[2] &&
        p.export &&
        eligible(
          p,
          (await this.ctx.memory.center.settings(s[0], s[1])).training,
          "",
          true,
        ),
    };
  }
  async draft(s: Scope, input: Spec, parent?: string) {
    const p = await this.auth(s);
    if (!p.enabled || !p.synthetic || (s[2] && !p.project))
      throw AppError.forbidden(
        "Enable synthetic learning and the applicable scope.",
      );
    if (
      input.sources.some(
        (x) => (x.kind === "project" && !s[2]) || (x.kind === "web" && s[2]),
      )
    )
      throw AppError.invalid(
        "Use project sources in their own project and web pages in personal study only.",
      );
    const gate = await partitions(this.db, s[0]);
    for (const text of [
      input.request,
      input.application,
      ...input.sources.flatMap((x) => [
        x.name,
        ...(x.kind === "local" ? [x.value] : []),
      ]),
    ]) {
      const issue = screen(text, gate);
      if (issue) {
        await this.db.run(
          "INSERT INTO academy_screenings VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING",
          [...s, Date.now(), hash(text), issue],
        );
        throw AppError.invalid(
          "Source quarantined by privacy or assessment checks.",
        );
      }
    }
    const model = input.model
      ? await this.ctx.models.get(input.model)
      : await this.ctx.models.defaultModel("chat");
    if (!model?.enabled || model.kind !== "chat")
      throw AppError.invalid("Select an installed chat model.");
    const previous = parent ? await this.get(s, parent) : undefined;
    const coverage = await this.db.all<{ lab: Lab; n: number }>(
      "SELECT data->'plan'->>'lab' lab,sum((data->>'attempts')::int)::int n FROM academy_studies WHERE " +
        where +
        " GROUP BY 1",
      s,
    );
    const weak =
      input.kind === "reactive"
        ? (await profiles(this.db, s, p)).weaknesses
        : [];
    const mastered = await this.db.all<{ lab: Lab }>(
      "SELECT a.data->'exercise'->>'lab' lab FROM academy_attempts a JOIN (SELECT id FROM academy_studies WHERE " +
        where +
        ") r ON a.study=r.id WHERE a.data->>'model'=? AND a.data->'exercise'->>'mode'='closed' AND a.decision<>'invalid' GROUP BY 1 HAVING count(*)>=? AND avg((a.data->'grade'->>'score')::float)>=?",
      [...s, model.id, input.minimum, input.accuracy],
    );
    const proposal = plan(
      input,
      p,
      weak,
      Object.fromEntries(coverage.map((c) => [c.lab, c.n])),
      mastered.map((x) => x.lab),
    );
    const now = Date.now(),
      id = newId("study");
    const data: Study["data"] = {
      spec: input,
      plan: proposal,
      model: model.id,
      sha: model.sha256,
      version,
      revision: (previous?.data.revision ?? 0) + 1,
      parent,
      created: now,
      stage: "Review curriculum",
      used: 0,
      inference: 0,
      attempts: 0,
      level: proposal.level,
      streak: 0,
      errors: 0,
      review: 0,
      calls: 0,
      research: 0,
    };
    await this.db.run(
      "INSERT INTO academy_studies VALUES(?,?,?,?,'draft',?,?,NULL,?::jsonb)",
      [id, ...s, Math.max(now, input.start), now, json(data)],
    );
    return id;
  }
  async persist(x: Study) {
    await this.db.run(
      "UPDATE academy_studies SET data=?::jsonb,status=?,due=?,updated=?,job=? WHERE id=?",
      [json(x.data), x.status, x.due, Date.now(), x.job, x.id],
    );
  }
  async control(
    s: Scope,
    id: string,
    op: string,
    ordinal?: number,
    note?: string,
  ) {
    const p = await this.auth(s);
    if (op === "stop") {
      const jobs = await this.db.all<{ job: string }>(
        "UPDATE academy_studies SET status='cancelled',updated=? WHERE tenant_id=? AND user_id=? AND status IN ('active','paused') RETURNING job",
        [Date.now(), s[0], s[1]],
      );
      for (const j of jobs) if (j.job) await this.ctx.jobs.cancel(j.job, s[0]);
      return;
    }
    const cancel = await this.db.transaction(async () => {
      const x = await this.get(s, id, true),
        d = x.data,
        old = x.job;
      if (op === "delete") {
        await this.db.run("DELETE FROM academy_studies WHERE id=?", [id]);
        return old;
      }
      if (op === "disable") {
        const settings = await this.db.get<{ policy: typeof p }>(
          "SELECT policy FROM learning_settings WHERE " + where + " FOR UPDATE",
          s,
        );
        if (!settings) throw AppError.notFound("Settings");
        if (settings.policy.exclude.length >= 60)
          throw AppError.invalid(
            "Review exclusions in Learning Center before adding another subject.",
          );
        await this.db.run(
          "UPDATE learning_settings SET policy=?::jsonb WHERE " + where,
          [
            json({
              ...settings.policy,
              exclude: [...new Set([...settings.policy.exclude, d.plan.lab])],
            }),
            ...s,
          ],
        );
        await this.db.run(
          "UPDATE academy_studies SET status='cancelled' WHERE " +
            where +
            " AND data->'plan'->>'lab'=? AND status IN ('active','paused')",
          [...s, d.plan.lab],
        );
        return old;
      }
      if (["approve", "reject", "invalid"].includes(op)) {
        if (!ordinal || (note && restricted(note)))
          throw AppError.invalid("Check review input.");
        const a = (await this.attempts(x)).find((a) => a.ordinal === ordinal);
        if (
          op === "approve" &&
          !eligible(
            p,
            (await this.ctx.memory.center.settings(s[0], s[1])).training,
            s[2],
            true,
          )
        )
          throw AppError.forbidden("Review permission or consent missing.");
        if (
          !a ||
          a.decision === "invalid" ||
          (op === "approve" && a.decision !== "pending")
        )
          throw AppError.invalid("Review a pending, eligible example.");
        if (op === "invalid") {
          if (note && (await partitions(this.db, s[0])).check(note))
            throw AppError.invalid("Correction quarantined.");
          await this.db.run(
            "DELETE FROM learning_events WHERE study_id=? AND ref=?",
            [id, id + "-" + ordinal],
          );
          if (note) a.data.correction = note;
          a.data.grade = {
            ...a.data.grade,
            outcome: "invalid exercise",
            verified: false,
            score: null,
            feedback: "Excluded by owner • correction unverified",
          };
        }
        await this.db.run(
          "UPDATE academy_attempts SET decision=?,data=?::jsonb WHERE study=? AND ordinal=?",
          [
            op === "approve"
              ? "approved"
              : op === "reject"
                ? "rejected"
                : "invalid",
            json(a.data),
            id,
            ordinal,
          ],
        );
        return;
      }
      if (
        (op === "start" && x.status === "draft") ||
        (op === "resume" && x.status === "paused")
      ) {
        if (
          !permitted(p, d.plan.lab, d.spec.request) ||
          d.used >= d.plan.seconds * 1000 ||
          d.calls >= d.spec.max + d.spec.intervals.length + d.spec.retries
        )
          throw AppError.invalid(
            "Revise this objective or its budget before restarting.",
          );
        x.status = "active";
        d.stage = "Scheduled";
        d.errors = 0;
      } else if (
        (op === "pause" && x.status === "active") ||
        (op === "cancel" && ["active", "draft", "paused"].includes(x.status))
      ) {
        x.status = op === "pause" ? "paused" : "cancelled";
        d.stage = "Stopped by owner";
      } else
        throw AppError.invalid(
          "This study changed. Refresh and review its status.",
        );
      if (d.started) {
        d.used += Math.min(120000, Math.max(0, Date.now() - d.started));
        delete d.started;
      }
      x.job = null;
      await this.persist(x);
      return old;
    });
    if (cancel) await this.ctx.jobs.cancel(cancel, s[0]);
  }
  async due(now = Date.now()) {
    if (!this.ctx.jobs.isLeader) return;
    if (this.cleanup < now) {
      await this.db.run(
        "DELETE FROM academy_studies a USING learning_settings p,learning_settings r WHERE (a.tenant_id,a.user_id,a.scope)=(p.tenant_id,p.user_id,p.scope) AND (a.tenant_id,a.user_id,'')=(r.tenant_id,r.user_id,r.scope) AND a.updated < ? - least((p.policy->>'retention')::bigint,(r.policy->>'retention')::bigint)*86400000",
        [now],
      );
      await this.db.run("DELETE FROM academy_screenings WHERE at<?", [
        now - 30 * day,
      ]);
      this.cleanup = now + 3600000;
    }
    await this.db.transaction(async () => {
      const x = await this.db.get<Study>(
        "SELECT * FROM academy_studies WHERE lifecycle_permit(tenant_id,user_id,'learning') AND " +
          active +
          " AND due<=? AND NOT EXISTS(SELECT 1 FROM jobs WHERE jobs.id=academy_studies.job AND jobs.status IN ('running','queued')) ORDER BY (data->'spec'->>'priority')::int,due,updated LIMIT 1 FOR UPDATE SKIP LOCKED",
        [now],
      );
      if (!x) return;
      const j = await this.ctx.jobs.enqueue(
        "academy.step",
        "Learning Academy",
        { study: x.id },
        { tenantId: x.tenant_id, createdBy: x.user_id },
      );
      x.job = j.id;
      await this.persist(x);
    });
  }
  async step(j: JobContext) {
    const id = String(j.job.payload.study);
    const x = await this.db.get<Study>(
      "SELECT * FROM academy_studies WHERE id=? AND job=? AND " + active,
      [id, j.job.id],
    );
    if (!x) return;
    const d = x.data,
      p = d.plan,
      s = scope(x),
      [t, u] = s,
      start = Date.now(),
      r = this.runner.resources;
    let held = false;
    const check = async () =>
      !!(await this.db.get(
        "SELECT id FROM academy_studies WHERE id=? AND job=? AND " +
          active +
          " FOR UPDATE",
        [id, j.job.id],
      ));
    const finish = async () => {
      x.job = null;
      if (held) d.used += Date.now() - start;
      delete d.started;
      await this.persist(x);
    };
    const stop = async (stage: string, retry = 0) =>
      this.db.transaction(async () => {
        if (!(await check())) return;
        d.stage = stage;
        if (retry) x.due = Date.now() + retry;
        else x.status = "paused";
        await finish();
      });
    try {
      const privacy = await this.auth(s);
      if (d.reading?.records.some((x) => x.kind === "project"))
        await this.projectAccess(x);
      if (d.reading?.records.some((x) => x.expires <= start))
        return await stop("Source review expired • approve a revision");
      if (d.reading?.records.some((x) => x.issue))
        return await stop("Source quarantined • revise approved sources");
      if (
        !permitted(privacy, p.lab, d.spec.request) ||
        (s[2] && !privacy.project) ||
        d.version !== version
      )
        return await stop("Policy or version changed • review required");
      if (d.started) {
        d.used += Math.min(120000, Math.max(0, start - d.started));
        delete d.started;
      }
      const remaining = Math.min(p.seconds, privacy.budget) * 1000 - d.used;
      if (
        remaining <= 0 ||
        d.calls >= d.spec.max + d.spec.intervals.length + d.spec.retries ||
        (d.spec.deadline && start >= d.spec.deadline)
      )
        return await stop("Budget or deadline reached");
      const settings = task.parse({
        objective: d.spec.request,
        projectId: s[2] || undefined,
        model: true,
        memory: false,
        overnight: p.night,
      });
      const rules = await this.runner.access(t, u, settings);
      const tools: Tool[] = ["model"];
      if (
        p.lab === "statistics" ||
        (p.lab === "programming" && ["r", "python"].includes(p.code))
      )
        tools.push("science");
      if (p.lab === "programming" && tools.length === 1) tools.push("tests");
      if (p.lab === "sql") tools.push("database");
      if (d.spec.tools || p.lab === "mathematics") tools.push("calculate");
      if (d.spec.sources.some((x) => x.kind === "project"))
        tools.push("knowledge");
      if (!d.reading && d.spec.sources.some((x) => x.kind === "web"))
        tools.push("research");
      const { settings: router } = await policy(
        this.ctx.orchestrator.ctx,
        t,
        u,
      );
      const nodes = tools.map((tool) => ({ tool }));
      for (const n of nodes)
        this.runner.allowed(settings, n, rules, router.blocked);
      const busy = r.reserve(
        {
          id,
          project_id: s[2] || null,
          priority: d.spec.priority,
          data: { spec: settings, modelMs: d.inference },
        },
        nodes,
        rules,
      );
      if (busy)
        return await stop(
          busy,
          busy.includes("exhausted")
            ? 0
            : busy.includes("window")
              ? 60000
              : 5000,
        );
      held = true;
      const cap = Math.min(
        remaining,
        d.spec.deadline ? d.spec.deadline - start : Infinity,
        p.night
          ? Math.min(...rules.map((x) => x.night.modelSeconds * 1000)) -
              d.inference
          : Infinity,
        120000,
      );
      if (cap <= 0) return await stop("Time budget reached");
      const signal = AbortSignal.any([
        j.signal,
        AbortSignal.timeout(Math.floor(cap)),
      ]);
      const gate = await partitions(this.db, t);
      d.resources = r.sample();
      const count = await this.db.get<{ n: number }>(
        "SELECT count(*) n FROM academy_attempts WHERE study IN (SELECT id FROM academy_studies WHERE " +
          where +
          ")",
        s,
      );
      if (Number(count?.n) >= privacy.quota)
        return await stop("Practice quota reached");
      if (!d.reading) {
        const web = d.spec.sources.filter((x) => x.kind === "web").length;
        if (d.research + web > d.spec.maxSources)
          return await stop("Research cap reached");
        d.research += web;
        d.stage = "Reading approved sources";
      } else {
        d.calls++;
        d.stage = "Solving and verifying exercise " + (d.attempts + 1);
      }
      d.started = start;
      if (
        !(await this.db.transaction(async () => {
          if (!(await check())) return false;
          await this.persist(x);
          return true;
        }))
      )
        return;
      const history = await this.attempts(x);
      let result: Awaited<ReturnType<typeof solve>> | undefined;
      if (!d.reading) {
        d.reading = await acquire(this.ctx, s, d.spec.sources, p, gate, signal);
        if (d.reading.records.some((x) => x.issue))
          return await stop("Source quarantined • revise approved sources");
        d.stage = "Sources inspected • preparing practice";
        x.due = Date.now();
      } else {
        result = await solve(this.ctx, s, x, history, gate, signal);
        advance(x, history, result.a);
      }
      signal.throwIfAborted();
      const latest = await this.auth(s);
      if (!permitted(latest, p.lab, d.spec.request))
        return await stop("Permission changed");
      if ((await partitions(this.db, t)).stamp !== gate.stamp)
        return await stop("Evaluation partitions changed • screen again");
      await this.db.transaction(async () => {
        if (!(await check())) return;
        signal.throwIfAborted();
        if (result) {
          const { a, evidence } = result;
          if (
            !eligible(
              latest,
              (await this.ctx.memory.center.settings(t, u)).training,
              s[2],
              true,
            )
          )
            a.decision = "ineligible";
          await this.db.run(
            "INSERT INTO academy_attempts VALUES(?,?,?,?,?,?::jsonb)",
            [id, a.ordinal, a.fingerprint, a.at, a.decision, json(a.data)],
          );
          if (latest.telemetry && a.data.grade.verified) {
            const ev = await this.db.get<Event>(
              "INSERT INTO learning_events(tenant_id,user_id,scope,kind,ref,study_id,at,state,next_at) VALUES(?,?,?,'academy',?,?,?,'processed',NULL) RETURNING *",
              [...s, id + "-" + a.ordinal, id, a.at],
            );
            if (ev)
              await this.learning.save(
                ev,
                { key: a.fingerprint, data: evidence },
                latest,
                false,
              );
          }
        }
        await finish();
      });
    } catch (err) {
      if (j.signal.aborted) return;
      const message =
        err instanceof AppError
          ? err.message
          : err instanceof Error && err.name === "TimeoutError"
            ? "Study step timed out"
            : "Runtime unavailable or verification interrupted";
      const fresh = await this.get(s, id).catch(() => undefined);
      if (fresh) {
        Object.assign(d, fresh.data);
        d.errors++;
        await stop(
          message,
          d.errors > d.spec.retries || err instanceof AppError ? 0 : 5000,
        );
      }
    } finally {
      if (held) r.holds.delete(id);
    }
  }
  async export(s: Scope, id: string, cap: number) {
    const privacy = await this.auth(s);
    await this.ctx.automation.authorize(s[0], s[1], "training.manage");
    if (
      s[2] ||
      !privacy.export ||
      !eligible(
        privacy,
        (await this.ctx.memory.center.settings(s[0], s[1])).training,
        s[2],
        true,
      )
    )
      throw AppError.forbidden(
        "Only permitted personal synthetic examples can be exported.",
      );
    const x = await this.get(s, id);
    if (
      !x.data.spec.factory ||
      !permitted(privacy, x.data.plan.lab, x.data.spec.request)
    )
      throw AppError.forbidden("Dataset preparation disabled.");
    const examples = await this.attempts(x),
      gate = await partitions(this.db, s[0]);
    const result = await pack(
      id,
      x.data.spec,
      x.data.plan,
      examples,
      gate,
      { runtime: this.ctx.studioRuntimes, signal: AbortSignal.timeout(90000) },
      cap,
    );
    return this.db.transaction(async () => {
      await this.get(s, id, true);
      const latest = await this.auth(s);
      await this.ctx.automation.authorize(s[0], s[1], "training.manage");
      if (
        hash(json(await this.attempts(x))) !== hash(json(examples)) ||
        !latest.export ||
        !latest.review ||
        !latest.corrections ||
        !permitted(latest, x.data.plan.lab, x.data.spec.request) ||
        !(await this.ctx.memory.center.settings(s[0], s[1])).training ||
        (await partitions(this.db, s[0])).stamp !== gate.stamp
      )
        throw AppError.invalid("Scope or review changed. Refresh first.");
      await this.db.run(
        "INSERT INTO academy_manifests VALUES(?,?,?,?::jsonb) ON CONFLICT DO NOTHING",
        [id, result.manifest.digest, Date.now(), json(result.manifest)],
      );
      return result;
    });
  }
  async briefing(t: string, u: string) {
    return this.db.all(
      "SELECT s.data->'plan'->>'lab' lab,s.status,s.data->>'stage' stage,count(*) attempted,count(*) FILTER(WHERE a.data->'grade'->>'score'='1') correct,count(*) FILTER(WHERE decision='approved') approved,sum((a.data->>'inference')::int) ms FROM academy_studies s JOIN academy_attempts a ON s.id=a.study WHERE tenant_id=? AND user_id=? AND a.at>=? GROUP BY s.id ORDER BY s.updated DESC LIMIT 20",
      [t, u, Date.now() - day],
    );
  }
}
