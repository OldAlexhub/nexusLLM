import { z } from "zod";
import { randomBytes } from "node:crypto";
import { AppError, newId, nowIso } from "../shared";
import { boundaryRefusal } from "../agents/boundaries";
import { policy } from "../orchestration";
import { calculate } from "../reasoning/calculator";
import {
  digest,
  effective,
  graph,
  rules,
  spec,
  terminal,
  transition,
  type Spec,
  type State,
  type Task,
  type Rules,
  type Node,
} from "./plan";
import { versions, type Services } from "./operations";
import { schedule, hints, nextSlot, local, type Schedule } from "./schedule";
import { integrity } from "./deliver";
import { Resources, limits } from "./resources";
const json = JSON.stringify;
type Series = {
  id: string;
  tenant_id: string;
  user_id: string;
  state: string;
  next_at: number;
  config: Schedule;
  spec: Spec;
};
const id = z.string().min(1).max(160);
export const action = z
  .object({
    op: z.enum([
      "start",
      "pause",
      "resume",
      "cancel",
      "archive",
      "retry",
      "duplicate",
      "amend",
      "approve",
      "reject",
      "revoke",
      "pair",
      "link",
      "unlink",
      "feedback",
      "candidate",
    ]),
    revision: z.number().int().positive().optional(),
    hash: id.optional(),
    node: id.optional(),
    instruction: z.string().trim().min(1).max(2000).optional(),
    changes: spec
      .pick({
        objective: true,
        files: true,
        formats: true,
        query: true,
        level: true,
        model: true,
        expression: true,
        limits: true,
        priority: true,
        deadline: true,
        quotaMB: true,
        entries: true,
        repository: true,
        memory: true,
        client: true,
        outbox: true,
        overnight: true,
      })
      .partial()
      .optional(),
    clearDeadline: z.boolean().optional(),
    memoryId: id.optional(),
    synthetic: z.literal(true).optional(),
    wrong: z.number().finite().optional(),
  })
  .strict();
export class TaskStore {
  readonly resources: Resources;
  constructor(readonly ctx: Services) {
    this.resources = new Resources(ctx);
  }
  get db() {
    return this.ctx.db;
  }
  async require(t: string, u: string, id: string, lock = false) {
    const row = await this.db.get<Task>(
      "SELECT * FROM assignments WHERE tenant_id=? AND user_id=? AND id=?" +
        (lock ? " FOR UPDATE" : ""),
      [t, u, id],
    );
    if (!row) throw AppError.notFound("Assignment");
    return row;
  }
  async project(t: string, u: string, p?: string) {
    if (
      p &&
      !(await this.db.get(
        "SELECT id FROM projects WHERE tenant_id=? AND user_id=? AND id=?",
        [t, u, p],
      ))
    )
      throw AppError.notFound("Project");
  }
  async settings(t: string, u: string, p?: string) {
    const values = await this.db.all<{ scope: string; policy: Rules }>(
      "SELECT scope,policy FROM assignment_settings WHERE tenant_id=? AND user_id=? AND scope IN ('',?)",
      [t, u, p ?? ""],
    );
    return [
      rules.parse(values.find((x) => !x.scope)?.policy ?? {}),
      ...values.filter((x) => x.scope).map((x) => rules.parse(x.policy)),
    ];
  }
  async configure(t: string, u: string, p: string, value: unknown) {
    await this.ctx.automation.authorize(t, u);
    await this.project(t, u, p);
    const r = rules.parse(value);
    await this.db.run(
      "INSERT INTO assignment_settings VALUES(?,?,?,?::jsonb) ON CONFLICT(tenant_id,user_id,scope) DO UPDATE SET policy=excluded.policy",
      [t, u, p, json(r)],
    );
    return r;
  }
  async access(t: string, u: string, s: Spec) {
    await this.ctx.automation.authorize(t, u);
    await this.ctx.automation.authorize(t, u, "chat.use");
    await this.project(t, u, s.projectId);
    if (
      s.conversationId &&
      !(await this.db.get(
        "SELECT id FROM conversations WHERE id=? AND tenant_id=? AND user_id=? AND project_id IS NOT DISTINCT FROM ? AND agent_id IS NULL AND source='studio' AND NOT temporary",
        [s.conversationId, t, u, s.projectId ?? null],
      ))
    )
      throw AppError.forbidden(
        "Use your personal Studio conversation in the same project.",
      );
    if ((s.files.length || s.arrival) && !s.conversationId)
      throw AppError.invalid("Choose a conversation for these files.");
    if (s.memory) await this.ctx.automation.authorize(t, u, "memory.read");
    if (s.knowledgeBaseIds.length)
      await this.ctx.automation.authorize(t, u, "knowledge.read");
    const rs = await this.settings(t, u, s.projectId);
    if (s.projectId) {
      const row = await this.db.get<{ agent_id: string | null }>(
        "SELECT agent_id FROM projects WHERE id=? AND tenant_id=? AND user_id=?",
        [s.projectId, t, u],
      );
      if (row?.agent_id) {
        const config = (await this.ctx.agents.require(t, row.agent_id)).draft;
        if (
          boundaryRefusal(config.boundaries, s.objective) ||
          config.boundaries?.semanticValidation ||
          config.boundaries?.mode === "strict" ||
          s.model ||
          (s.memory && config.memory === "none") ||
          (s.query && config.boundaries?.allowExternalResearch === false) ||
          (s.specialist && !config.specialistIds.includes(s.specialist)) ||
          (s.database && !config.databaseToolIds.includes(s.database)) ||
          s.knowledgeBaseIds.some((id) => !config.knowledgeBaseIds.includes(id))
        )
          throw AppError.forbidden(
            "The specialist restricts this operation. Use its interactive workspace.",
          );
        const map = {
          analysis: "data",
          contracts: "data",
          repository: "coding",
          baseline: "coding",
          repair: "coding",
          tests: "coding",
          client: "vscode",
          memory: "memory",
          database: "database",
          knowledge: "knowledge",
          research: "research",
          export: "export",
          calculate: "calculate",
          science: "science",
          ocr: "ocr",
          outbox: "communication",
        };
        const disabled = Object.fromEntries(
          Object.entries(map)
            .filter(([, tool]) => !config.tools.includes(tool))
            .map(([k]) => [k, 0]),
        );
        rs.push(rules.parse({ level: config.autonomyLevel, limits: disabled }));
      }
    }
    if (
      !effective(rs, s) ||
      (s.level === 4 && effective(rs, s) < 4) ||
      (s.overnight &&
        rs.some(
          (r) =>
            r.night.projects && !r.night.projects.includes(s.projectId ?? ""),
        ))
    )
      throw AppError.forbidden(
        "The active autonomy or overnight policy excludes this assignment.",
      );
    return rs;
  }
  async plan(t: string, u: string, s: Spec, old?: State) {
    const rs = await this.access(t, u, s);
    const v = await versions(this.ctx, t, u, s);
    const { settings } = await policy(this.ctx.orchestrator.ctx, t, u);
    const built = graph(s, settings, v, old ? structuredClone(old.nodes) : []);
    for (const n of built.nodes) this.allowed(s, n, rs, settings.blocked);
    return { ...built, versions: v };
  }
  allowed(s: Spec, n: Pick<Node, "tool">, rs: Rules[], blocked: string[]) {
    const alias = (
      {
        analysis: "data",
        contracts: "data",
        repository: "coding",
        baseline: "coding",
        repair: "coding",
        tests: "coding",
        client: "vscode",
      } as Record<string, string>
    )[n.tool];
    if (
      (s.model &&
        n.tool === "repair" &&
        (!effective(rs, s, "model") ||
          blocked.includes("model") ||
          (s.overnight && rs.some((r) => !r.night.tools.includes("model"))))) ||
      !effective(rs, s, n.tool) ||
      blocked.includes(n.tool) ||
      (alias && blocked.includes(alias)) ||
      (s.overnight && rs.some((r) => !r.night.tools.includes(n.tool)))
    )
      throw AppError.forbidden("Disabled tool • " + n.tool);
  }
  async event(t: Task, event: string, detail: object = {}) {
    await this.db.run(
      "INSERT INTO assignment_events(task_id,at,revision,status,event,detail) VALUES(?,?,?,?,?,?::jsonb)",
      [t.id, Date.now(), t.data.revision, t.status, event, json(detail)],
    );
  }
  async save(t: Task, event: string, detail: object = {}) {
    t.updated_at = Date.now();
    await this.db.run(
      "UPDATE assignments SET data=?::jsonb,status=?,priority=?,deadline=?,next_at=?,job_id=?,updated_at=? WHERE id=?",
      [
        json(t.data),
        t.status,
        t.priority,
        t.deadline,
        t.next_at,
        t.job_id,
        t.updated_at,
        t.id,
      ],
    );
    await this.event(t, event, detail);
  }
  async create(t: string, u: string, value: unknown) {
    const s = spec.parse(value),
      rs = await this.access(t, u, s);
    const suggested = hints(s.objective, rs[0]!.zone);
    s.deadline ??= suggested.deadline;
    if (suggested.recurring && !s.schedule)
      throw AppError.invalid(
        "Confirm recurrence, time and timezone in Task Center.",
      );
    if (suggested.start && !s.schedule)
      throw AppError.invalid(
        "Confirm the proposed future start in Task Center.",
      );
    if (s.draft && s.schedule)
      throw AppError.invalid("Start the draft or create an active schedule.");
    if ((s.overnight || s.schedule) && s.level !== 4)
      throw AppError.invalid("Choose scheduled autonomy explicitly.");
    return this.db.transaction(async () => {
      if (!s.schedule) return this.insert(t, u, s);
      await this.plan(t, u, s);
      const now = Date.now(),
        next = nextSlot(s.schedule, now);
      if (!next || (s.deadline && s.deadline <= next))
        throw AppError.invalid("Schedule a future run before its deadline.");
      const series = newId("series");
      await this.db.run(
        "INSERT INTO assignment_series VALUES(?,?,?,?,?,?,?::jsonb,?::jsonb)",
        [
          series,
          t,
          u,
          s.projectId ?? null,
          "active",
          next,
          json(s.schedule),
          json(s),
        ],
      );
      if (s.conversationId) await this.card(t, s, series, true);
      return { id: series, status: "scheduled", next };
    });
  }
  private async card(t: string, s: Spec, id: string, series = false) {
    for (const role of ["user", "assistant"])
      await this.db.run(
        "INSERT INTO messages(id,tenant_id,conversation_id,role,content,created_at,meta) VALUES(?,?,?,?,?,?,?)",
        [
          newId("msg"),
          t,
          s.conversationId!,
          role,
          role === "user"
            ? s.objective
            : series
              ? "Scheduled in Task Center."
              : "Assignment saved in Task Center.",
          nowIso(),
          json(
            role === "user" ? {} : series ? { seriesId: id } : { taskId: id },
          ),
        ],
      );
    await this.db.run(
      "UPDATE conversations SET updated_at=?,title=CASE WHEN title IN ('New chat','New conversation') THEN ? ELSE title END WHERE id=?",
      [nowIso(), s.objective.slice(0, 70), s.conversationId!],
    );
  }
  async insert(t: string, u: string, s: Spec, series?: Series, slot?: number) {
    const now = Date.now(),
      id = newId("task");
    for (const dep of [...s.depends, ...(s.parent ? [s.parent] : [])]) {
      const p = await this.require(t, u, dep);
      if (
        p.project_id !== (s.projectId ?? null) ||
        (p.data.spec.parent && s.parent === dep)
      )
        throw AppError.invalid(
          "Keep child assignments one level deep in the same project.",
        );
    }
    const d: State = {
      spec: s,
      original: s.objective,
      revision: 1,
      used: 0,
      attempts: 0,
      modelMs: 0,
      stage: "Plan prepared",
      approvals: {},
      ...(await this.plan(t, u, s)),
    };
    const recent = await this.db.get<{ ms: number; count: number }>(
      "SELECT avg((data->>'used')::numeric) ms,count(*) count FROM assignments WHERE tenant_id=? AND user_id=? AND status='completed' AND data->>'category'=?",
      [t, u, d.category],
    );
    const estimate = recent?.count ? Math.ceil(recent.ms / 1000) : null;
    d.estimate =
      estimate !== null
        ? "Historical mean " +
          estimate +
          " s across " +
          recent!.count +
          " similar runs. Queue and model loading may add time."
        : "No comparable runs yet.";
    if (
      s.deadline &&
      s.deadline - now < Math.max(60000, (estimate ?? 0) * 1000)
    )
      d.risk = "At risk. Limited time remains for execution and verification.";
    const row: Task = {
      id,
      tenant_id: t,
      user_id: u,
      project_id: s.projectId ?? null,
      conversation_id: s.conversationId ?? null,
      series_id: series?.id ?? null,
      slot: slot ?? null,
      status: s.draft ? "draft" : "queued",
      priority: s.priority,
      next_at: s.draft ? null : now,
      deadline: s.deadline ?? null,
      job_id: null,
      created_at: now,
      updated_at: now,
      data: d,
    };
    await this.db.run(
      "INSERT INTO assignments(id,tenant_id,user_id,project_id,conversation_id,series_id,slot,status,priority,next_at,deadline,created_at,updated_at,data) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?::jsonb)",
      [
        id,
        t,
        u,
        row.project_id,
        row.conversation_id,
        row.series_id,
        row.slot,
        row.status,
        s.priority,
        row.next_at,
        row.deadline,
        now,
        now,
        json(d),
      ],
    );
    await this.event(row, "Plan created", {
      nodes: d.nodes,
      criteria: d.criteria,
    });
    if (s.conversationId && !series) await this.card(t, s, id);
    return row;
  }
  async finish(t: Task, status: string, reason: string) {
    transition(t, status);
    const d = t.data;
    delete d.inflightSince;
    d.outcome = reason;
    d.ended = Date.now();
    d.stage = status;
    d.remaining = d.nodes
      .filter((x) => x.state !== "verified")
      .map((x) => x.objective);
    delete d.pair;
    delete d.remote;
    t.job_id = null;
    t.next_at = null;
    const evidence = {
      category: d.category,
      revision: d.revision,
      outcome: status,
      used: d.used,
      attempts: d.attempts,
      peakMB: d.peakMB,
      steps: d.nodes.map((x) => ({
        role: x.role,
        tool: x.tool,
        model: x.result?.model,
        verification: x.result?.check,
        error: x.error,
        tries: x.tries,
        ms: x.ms,
      })),
      eligible: false,
    };
    await this.db.run(
      "INSERT INTO assignment_experiences(task_id,evidence) VALUES(?,?::jsonb) ON CONFLICT(task_id) DO UPDATE SET evidence=excluded.evidence",
      [t.id, json(evidence)],
    );
    await this.save(t, reason, evidence);
  }
  async interrupt(t: Task) {
    if (t.data.inflightSince) {
      t.data.used += Math.max(0, Date.now() - t.data.inflightSince);
      delete t.data.inflightSince;
    }
    if (t.job_id) await this.ctx.jobs.cancel(t.job_id, t.tenant_id);
    t.job_id = null;
    for (const n of t.data.nodes)
      if (n.state === "running") n.state = "pending";
  }
  async control(t: string, u: string, id: string, input: unknown) {
    const b = action.parse(input);
    return this.db.transaction(async () => {
      const row = await this.require(t, u, id, true),
        d = row.data,
        s = d.spec;
      if (b.revision !== undefined && b.revision !== d.revision)
        throw AppError.conflict("Plan changed. Refresh before acting.");
      await this.ctx.automation.authorize(t, u);
      if (b.op === "duplicate")
        return this.insert(
          t,
          u,
          spec.parse({
            ...s,
            schedule: undefined,
            draft: true,
            deadline: undefined,
          }),
        );
      if (b.op === "feedback") {
        await this.db.run(
          "UPDATE assignment_experiences SET feedback=? WHERE task_id=?",
          [b.instruction ?? null, id],
        );
        d.feedback = b.instruction;
        await this.save(row, "Feedback recorded");
        return row;
      }
      if (b.op === "candidate") {
        if (!b.synthetic)
          throw AppError.invalid(
            "Confirm synthetic data before submitting a learning example.",
          );
        return this.candidate(row, b.memoryId, b.wrong);
      }
      if (b.op === "archive") {
        transition(row, "archived");
        await this.save(row, "Archived");
        return row;
      }
      if (b.op === "cancel") {
        await this.interrupt(row);
        await this.finish(row, "cancelled", "Cancelled by owner");
        return row;
      }
      if (b.op === "pause") {
        transition(row, "paused");
        await this.interrupt(row);
        row.next_at = null;
        delete d.pair;
        await this.save(row, "Paused by owner");
        return row;
      }
      if (b.op === "link" || b.op === "unlink") {
        if (terminal.includes(row.status))
          throw AppError.invalid("Link an active assignment.");
        const token = randomBytes(32).toString("hex");
        d.remote =
          b.op === "link"
            ? { hash: digest(token), expires: Date.now() + 600000 }
            : undefined;
        await this.save(
          row,
          b.op === "link"
            ? "Client controls linked"
            : "Client controls revoked",
        );
        return { id, token: b.op === "link" ? token : undefined };
      }
      if (b.op === "pair") {
        if (
          !s.client ||
          terminal.includes(row.status) ||
          row.status === "paused"
        )
          throw AppError.invalid("No client requested.");
        const token = randomBytes(32).toString("hex");
        d.pair = { hash: digest(token), expires: Date.now() + 600000 };
        await this.save(row, "Pairing issued");
        return { id, token };
      }
      if (terminal.includes(row.status) && !["retry", "amend"].includes(b.op))
        throw AppError.conflict("This assignment ended.");
      if (["approve", "reject", "revoke"].includes(b.op)) {
        const a = d.approvals[b.node ?? ""];
        if (
          !a ||
          !b.hash ||
          a.hash !== b.hash ||
          a.expires <= Date.now() ||
          !(b.op === "revoke" ? ["approved", "pending"] : ["pending"]).includes(
            a.status,
          )
        )
          throw AppError.conflict("Review the current approval request.");
        a.status =
          b.op === "approve"
            ? "approved"
            : b.op === "reject"
              ? "rejected"
              : "revoked";
        a.by = u;
      } else if (b.op === "amend") {
        if (!b.changes && !b.instruction && !b.clearDeadline)
          throw AppError.invalid("Specify the change.");
        const changes = Object.fromEntries(
          Object.entries(b.changes ?? {}).filter(([k]) =>
            Object.hasOwn((input as { changes: object }).changes, k),
          ),
        );
        const updated = spec.parse({
          ...s,
          ...changes,
          ...(b.clearDeadline ? { deadline: undefined } : {}),
          ...(b.instruction
            ? { objective: s.objective + "\n" + b.instruction }
            : {}),
        });
        if ((updated.schedule || updated.overnight) && updated.level !== 4)
          throw AppError.invalid("A scheduled run requires level 4.");
        const built = await this.plan(t, u, updated, d);
        Object.assign(d, built, {
          spec: updated,
          revision: d.revision + 1,
          approvals: {},
          pair: undefined,
          remote: undefined,
        });
        row.deadline = updated.deadline ?? null;
        row.priority = updated.priority;
        await this.event(row, "Amended", {
          changes,
          instruction: b.instruction,
          nodes: d.nodes.map(({ result, ...n }) => n),
        });
      } else if (b.op === "retry") {
        if (!["failed", "expired", "partially completed"].includes(row.status))
          throw AppError.conflict("No failure to retry.");
        for (const n of d.nodes)
          if (n.state === "failed") {
            n.state = "pending";
            n.tries = 0;
          }
      } else if (
        b.op === "start"
          ? row.status !== "draft"
          : row.status !== "paused" && !row.status.startsWith("waiting")
      )
        throw AppError.conflict(
          "This operation is not available in the current state.",
        );
      await this.interrupt(row);
      for (const n of d.nodes)
        if (n.state === "failed" && b.op === "amend") {
          n.state = "pending";
          n.tries = 0;
        }
      transition(row, "queued");
      row.next_at = Date.now();
      delete d.ended;
      delete d.outcome;
      delete d.failure;
      delete d.issue;
      delete d.remaining;
      delete d.risk;
      await this.save(row, b.op, { node: b.node, by: u });
      return row;
    });
  }
  private async candidate(t: Task, memoryId?: string, wrong?: number) {
    const d = t.data,
      n = d.nodes.find((x) => x.tool === "calculate"),
      tenant = t.tenant_id,
      user = t.user_id;
    await this.ctx.automation.authorize(tenant, user, "memory.write");
    if (
      !memoryId ||
      wrong === undefined ||
      t.status !== "completed" ||
      n?.state !== "verified" ||
      !/^[\d+*/(). -]{3,100}$/.test(n.input) ||
      !(await this.ctx.memory.center.settings(tenant, user)).training
    )
      throw AppError.forbidden(
        "Requires opt-in, a verified synthetic expression, and a reviewed correction.",
      );
    const m = await this.db.get<{ revision: number }>(
      "SELECT revision FROM memories WHERE id=? AND tenant_id=? AND user_id=? AND project_id IS NOT DISTINCT FROM ? AND scope IN ('user','project') AND status='active' AND category IN ('reflective','procedural') AND coalesce(details->>'sensitive','false')='false' FOR UPDATE",
      [memoryId, tenant, user, t.project_id],
    );
    const answer = calculate(n.input);
    if (
      !m ||
      !Number.isFinite(answer) ||
      answer === wrong ||
      n.result?.rows?.[1]?.[1] !== answer
    )
      throw AppError.invalid(
        "Review the procedure, privacy and correction evidence.",
      );
    const id = newId("candidate");
    await this.db.run(
      "INSERT INTO memory_examples(id,memory_id,task,original,correction,preferred,evidence,privacy,authorized,review,created) VALUES(?,?,'calculation',?,?,?,?::jsonb,'synthetic arithmetic',true,'eligible',?)",
      [
        id,
        memoryId,
        String(wrong),
        String(answer),
        String(answer),
        json({
          expression: n.input,
          verified: answer,
          verifier: "local calculator",
          revision: m.revision,
        }),
        nowIso(),
      ],
    );
    await this.event(t, "Reviewed learning candidate", { id });
    return { id };
  }

  async seriesAction(t: string, u: string, id: string, raw: unknown) {
    const b = z
      .object({
        op: z.enum(["pause", "resume", "cancel", "edit"]),
        schedule: schedule.optional(),
      })
      .parse(raw);
    return this.db.transaction(async () => {
      const s = await this.db.get<Series>(
        "SELECT * FROM assignment_series WHERE id=? AND tenant_id=? AND user_id=? FOR UPDATE",
        [id, t, u],
      );
      if (!s || s.state === "cancelled" || s.state === "finished")
        throw AppError.notFound("Schedule");
      if (b.op === "edit" && !b.schedule)
        throw AppError.invalid("Specify the new timing.");
      if (b.op === "edit" && b.schedule) {
        s.config = b.schedule;
        s.spec.schedule = b.schedule;
        const next = nextSlot(b.schedule, Date.now());
        if (!next) throw AppError.invalid("Choose a future time.");
        s.next_at = next;
      }
      if (b.op === "resume" && s.state === "review") s.config.missed = "once";
      s.state =
        b.op === "pause"
          ? "paused"
          : b.op === "cancel"
            ? "cancelled"
            : "active";
      await this.db.run(
        "UPDATE assignment_series SET state=?,config=?::jsonb,spec=?::jsonb,next_at=? WHERE id=?",
        [s.state, json(s.config), json(s.spec), s.next_at, id],
      );
      return s;
    });
  }
  async scheduled(now: number) {
    await this.db.transaction(async () => {
      for (const s of await this.db.all<Series>(
        "SELECT * FROM assignment_series WHERE state='active' AND lifecycle_permit(tenant_id,user_id,'assignments') AND next_at<=? ORDER BY next_at LIMIT 10 FOR UPDATE SKIP LOCKED",
        [now],
      )) {
        const cfg = s.config,
          missed = now - s.next_at >= 60000;
        const busy = await this.db.get(
          "SELECT id FROM assignments WHERE series_id=? AND status NOT IN ('completed','cancelled','expired','failed','partially completed','archived') LIMIT 1",
          [s.id],
        );
        if (busy && cfg.overlap === "queue") continue;
        if (missed && cfg.missed === "review") s.state = "review";
        else {
          let next: number | null = s.next_at;
          let previous: string | undefined;
          const skip =
            (busy && cfg.overlap === "skip") ||
            (missed && cfg.missed === "skip");
          try {
            await this.db.transaction(async () => {
              for (
                let i = 0;
                next &&
                next <= now &&
                i < (cfg.missed === "catch" ? cfg.limit : 1);
                i++
              ) {
                if (!skip && !(previous && cfg.overlap === "skip")) {
                  const occurrence =
                    previous && cfg.overlap === "queue"
                      ? { ...s.spec, depends: [...s.spec.depends, previous] }
                      : s.spec;
                  const created = await this.insert(
                    s.tenant_id,
                    s.user_id,
                    occurrence,
                    s,
                    next,
                  );
                  previous = created.id;
                }
                next = nextSlot(cfg, next);
              }
              if (next && next <= now)
                next = nextSlot(
                  cfg,
                  cfg.kind === "interval"
                    ? now - ((now - next) % (cfg.minutes * 60000))
                    : now,
                );
            });
            if (next) s.next_at = next;
            else s.state = "finished";
          } catch {
            s.state = "review";
          }
        }
        await this.db.run(
          "UPDATE assignment_series SET state=?,next_at=? WHERE id=?",
          [s.state, s.next_at, s.id],
        );
      }
    });
  }
  async briefing(
    t: string,
    u: string,
    now = Date.now(),
    since = now - 86400000,
  ) {
    const tasks = await this.db.all(
      "SELECT id,status,data->>'original' objective,data->>'issue' issue,data->>'outcome' outcome,data->>'stage' stage,data->'remaining' remaining, data->'nodes' nodes FROM assignments WHERE tenant_id=? AND user_id=? AND updated_at BETWEEN ? AND ? ORDER BY updated_at DESC LIMIT 100",
      [t, u, since, now],
    );
    const files = await this.db.all(
      "SELECT a.id,name,task_id FROM assignment_artifacts a JOIN assignments t ON a.task_id=t.id WHERE tenant_id=? AND user_id=? AND a.created_at BETWEEN ? AND ? LIMIT 200",
      [t, u, since, now],
    );
    const events = await this.db.all<{ event: string; task_id: string }>(
      "SELECT event,task_id FROM assignment_events e JOIN assignments t ON e.task_id=t.id WHERE tenant_id=? AND user_id=? AND at BETWEEN ? AND ? AND (event IN ('Retry scheduled','Recovered','Reviewed learning candidate','Operation failed') OR e.status='waiting for approval') ORDER BY seq DESC LIMIT 100",
      [t, u, since, now],
    );
    const upcoming = await this.db.all(
      "SELECT id,next_at,spec->>'objective' objective FROM assignment_series WHERE tenant_id=? AND user_id=? AND state='active' AND next_at BETWEEN ? AND ?",
      [t, u, now, now + 86400000],
    );
    return {
      at: now,
      since,
      tasks: tasks.map(({ nodes, ...x }) => ({
        ...x,
        findings: (nodes as Node[])
          .find((n) => n.tool === "report")
          ?.result?.text.slice(0, 500),
      })),
      files,
      events,
      upcoming,
      candidates: events.filter(
        (e) => e.event === "Reviewed learning candidate",
      ).length,
    };
  }
  async maintain(now: number) {
    const people = await this.db.all<{ tenant_id: string; user_id: string }>(
      "SELECT DISTINCT tenant_id,user_id FROM assignments WHERE (data->'spec'->>'overnight'='true' OR status='archived') UNION SELECT tenant_id,user_id FROM academy_studies WHERE data->'plan'->>'night'='true'",
    );
    for (const { tenant_id: t, user_id: u } of people) {
      const [r] = await this.settings(t, u);
      const { day, time } = local(now, r!.zone);
      if (
        r!.night.brief &&
        time >= r!.night.brief &&
        !(await this.db.get(
          "SELECT day FROM assignment_briefings WHERE tenant_id=? AND user_id=? AND day=?",
          [t, u, day],
        ))
      ) {
        const last = await this.db.get<{ at: number }>(
          "SELECT at FROM assignment_briefings WHERE tenant_id=? AND user_id=? ORDER BY at DESC LIMIT 1",
          [t, u],
        );
        await this.db.run(
          "INSERT INTO assignment_briefings VALUES(?,?,?,?,?::jsonb) ON CONFLICT DO NOTHING",
          [t, u, day, now, json(await this.briefing(t, u, now, last?.at))],
        );
      }
      await this.db.run(
        "DELETE FROM assignment_artifacts WHERE task_id IN (SELECT id FROM assignments WHERE tenant_id=? AND user_id=? AND status='archived' AND updated_at<?)",
        [t, u, now - r!.keepDays * 86400000],
      );
    }
  }
  async dashboard(t: string, u: string) {
    const tasks = await this.db.all(
      "SELECT id,status,priority,deadline,created_at,updated_at,project_id,series_id,slot, data->>'original' objective,data->>'stage' stage,data->>'issue' issue,data->>'risk' risk,data->'spec'->'overnight' overnight, jsonb_array_length(data->'nodes') total,(SELECT count(*) FROM jsonb_array_elements(data->'nodes') n WHERE n->>'state'='verified') done FROM assignments WHERE tenant_id=? AND user_id=? ORDER BY updated_at DESC LIMIT 200",
      [t, u],
    );
    const series = await this.db.all<Series>(
      "SELECT * FROM assignment_series WHERE tenant_id=? AND user_id=? ORDER BY next_at LIMIT 200",
      [t, u],
    );
    const artifacts = await this.db.all(
      "SELECT f.id,task_id,name,revision,sha,length(bytes) size FROM assignment_artifacts f JOIN assignments a ON task_id=a.id WHERE tenant_id=? AND user_id=? ORDER BY f.created_at DESC LIMIT 200",
      [t, u],
    );
    const briefing = await this.db.get<{ report: unknown }>(
      "SELECT report FROM assignment_briefings WHERE tenant_id=? AND user_id=? ORDER BY at DESC LIMIT 1",
      [t, u],
    );
    return {
      tasks,
      series,
      artifacts,
      resources: this.resources.sample(),
      settings: (await this.settings(t, u))[0],
      briefing: briefing
        ? {
            ...(briefing.report as object),
            learning: await this.ctx.automation.learning?.briefing(t, u),
            lifecycle: await this.ctx.automation.lifecycle?.briefing(t,u),
            evolution: await this.ctx.automation.evolution?.briefing(t,u),
            academy: await this.ctx.automation.academy?.briefing(t, u),
          }
        : undefined,
    };
  }
  async details(t: string, u: string, id: string) {
    const row = await this.require(t, u, id);
    delete row.data.pair;
    delete row.data.remote;
    const events = await this.db.all(
      "SELECT seq,at,revision,status,event,detail FROM assignment_events WHERE task_id=? ORDER BY seq DESC LIMIT 300",
      [id],
    );
    const files = await this.db.all(
      "SELECT id,node,revision,name,mime,sha,created_at,length(bytes) size,sources FROM assignment_artifacts WHERE task_id=? ORDER BY created_at",
      [id],
    );
    const children = await this.db.all(
      "SELECT id,status,data->>'original' objective FROM assignments WHERE tenant_id=? AND user_id=? AND data->'spec'->>'parent'=?",
      [t, u, id],
    );
    return { ...row, events, files, children };
  }
  async download(t: string, u: string, id: string, file: string) {
    const f = await this.db.get<{
      bytes: Buffer;
      name: string;
      mime: string;
      sha: string;
    }>(
      "SELECT bytes,name,mime,sha FROM assignment_artifacts f JOIN assignments a ON f.task_id=a.id WHERE tenant_id=? AND user_id=? AND task_id=? AND f.id=?",
      [t, u, id, file],
    );
    if (!f) throw AppError.notFound("Artifact");
    integrity(f.bytes, f.sha);
    return f;
  }
  async remote(
    id: string,
    token: string,
    op: "status" | "pause" | "resume" | "cancel",
  ) {
    return this.db.transaction(async () => {
      const row = await this.db.get<Task>(
        "SELECT * FROM assignments WHERE id=? FOR UPDATE",
        [id],
      );
      const key = row?.data.remote;
      if (
        !row ||
        !key ||
        key.hash !== digest(token) ||
        key.expires <= Date.now()
      )
        throw AppError.forbidden("Link the assignment again in Studio.");
      await this.access(row.tenant_id, row.user_id, row.data.spec);
      if (op !== "status")
        await this.control(row.tenant_id, row.user_id, id, {
          op,
          revision: row.data.revision,
        });
      const current = await this.require(row.tenant_id, row.user_id, id);
      const verified = current.data.nodes.filter(
        (x) => x.state === "verified",
      ).length;
      return {
        status: current.status,
        verified,
        total: current.data.nodes.length,
      };
    });
  }
  async client(id: string, token: string, value: unknown) {
    const manifest = z
      .object({
        client: z.enum(["desktop", "vscode"]),
        entries: z
          .array(
            z
              .string()
              .max(220)
              .regex(/^[^\\/\x00-\x1f]+$/),
          )
          .max(200),
      })
      .strict()
      .parse(value);
    return this.db.transaction(async () => {
      const row = await this.db.get<Task>(
        "SELECT * FROM assignments WHERE id=? FOR UPDATE",
        [id],
      );
      const pair = row?.data.pair;
      if (
        !row ||
        (row.deadline && row.deadline <= Date.now()) ||
        !pair ||
        pair.hash !== digest(token) ||
        pair.expires <= Date.now() ||
        row.status !== "waiting for client" ||
        row.data.spec.client !== manifest.client
      )
        throw AppError.forbidden("Pair this waiting assignment again.");
      const rs = await this.access(row.tenant_id, row.user_id, row.data.spec);
      const n = row.data.nodes.find((x) => x.tool === "client")!;
      this.allowed(
        row.data.spec,
        n,
        rs,
        (await policy(this.ctx.orchestrator.ctx, row.tenant_id, row.user_id))
          .settings.blocked,
      );
      delete row.data.pair;
      n.result = {
        text: manifest.entries.join("\n"),
        source: digest(json(manifest)),
        check:
          "Paired user-selected top-level inventory. Content is client-reported.",
      };
      n.state = "verified";
      transition(row, "queued");
      row.next_at = Date.now();
      await this.save(row, "Client inventory received");
      return { accepted: true };
    });
  }
}
