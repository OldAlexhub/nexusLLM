import { AppError, newId } from "../shared";
import type { JobContext } from "../jobs";
import { policy } from "../orchestration";
import { TaskStore } from "./task-store";
import {
  digest,
  effective,
  terminal,
  transition,
  type Node,
  type Task,
  type Rules,
  type Approval,
} from "./plan";
import { operate, versions, type Services, type Result } from "./operations";
import { isModel, limits, pressure } from "./resources";
const json = JSON.stringify;
export function classifyFailure(e: unknown, n: Node) {
  const message = e instanceof Error ? e.message : "";
  if (e instanceof AppError && e.status === 403)
    return [
      "Permission denial",
      "Check the current role and tool permissions.",
      false,
    ] as const;
  if (/quota|memory|disk|ENOSPC/i.test(message))
    return [
      "Insufficient resources",
      "Check available memory, disk space and quotas.",
      true,
    ] as const;
  if (/verification/i.test(message))
    return [
      "Verification failure",
      "Inspect the input and output format before retrying.",
      false,
    ] as const;
  if (e instanceof AppError && e.status === 503 && n.tool === "export")
    return [
      "Export worker unavailable",
      "Retry with available worker capacity.",
      true,
    ] as const;
  if (/ECONN|network|database|timeout|abort/i.test(message))
    return [
      "Temporary infrastructure failure",
      "Check local services and connections.",
      true,
    ] as const;
  if (n.tool === "model")
    return [
      /output|json|schema/i.test(message)
        ? "Model output failure"
        : "Model unavailable",
      "Check model availability and structured output support.",
      true,
    ] as const;
  if (n.tool === "research")
    return [
      "Unavailable external source",
      "Check the provider and approved query.",
      true,
    ] as const;
  if (e instanceof AppError && e.status === 404)
    return [
      "Missing dependency",
      "Restore or replace the missing source.",
      false,
    ] as const;
  if (e instanceof AppError && e.status === 400)
    return ["Invalid input", message.slice(0, 280), false] as const;
  if (
    ["analysis", "contracts", "read"].includes(n.tool) &&
    /schema|row|range|column|format|record/i.test(message)
  )
    return [
      "Incompatible file format",
      "Check required columns, units, unique keys and numeric ranges.",
      false,
    ] as const;
  return [
    "Tool execution failure",
    "Review the failed operation and its input.",
    true,
  ] as const;
}
export function fingerprint(t: Task, n: Node, assisted: boolean): Approval {
  const body = t.data.nodes.find((x) => x.tool === "report")?.result?.text;
  const input = assisted
    ? t.data.spec.objective
    : n.tool === "outbox"
      ? (body ?? "")
      : n.input;
  const target = assisted
    ? "Reviewed assignment plan"
    : n.tool === "research"
      ? "Configured web provider"
      : "Private local outbox";
  return {
    action: assisted ? "Run reviewed plan" : n.objective,
    target,
    reason: assisted ? "Assisted mode" : "Explicit action permission",
    input,
    effect: assisted
      ? "Allow scoped operations"
      : "research" === n.tool
        ? "Send this exact public query"
        : "Save one private copy on this server",
    hash: digest(
      json([t.id, t.data.revision, n.id, input, target, t.data.versions]),
    ),
    expires: Date.now() + 3600000,
    status: "pending",
  };
}
export class Assignments extends TaskStore {
  private maintained = 0;
  constructor(ctx: Services) {
    super(ctx);
    ctx.jobs.register("assignments.run", (job) => this.execute(job), {
      resumable: true,
      concurrency: 3,
    });
  }
  async due(now = Date.now()) {
    if (!this.ctx.jobs.isLeader) return;
    await this.scheduled(now);
    if (now - this.maintained >= 60000) {
      this.maintained = now;
      await this.maintain(now);
    }
    await this.db.transaction(async () => {
      const rows = await this.db.all<Task>(
        "SELECT * FROM assignments a WHERE lifecycle_permit(a.tenant_id,a.user_id,'assignments') AND ((deadline<=? AND status NOT IN ('completed','partially completed','failed','expired','cancelled','archived')) OR (job_id IS NULL AND next_at<=?) OR (job_id IS NOT NULL AND EXISTS(SELECT 1 FROM jobs j WHERE j.id=a.job_id AND j.status IN ('failed','cancelled','succeeded')))) ORDER BY priority-floor((?-coalesce(next_at,updated_at))::numeric/60000),deadline NULLS LAST,created_at LIMIT 20 FOR UPDATE SKIP LOCKED",
        [now, now, now],
      );
      let slots =
        3 -
        (await this.db.get<{ n: number }>(
          "SELECT count(*) n FROM jobs WHERE type='assignments.run' AND status IN ('running','queued')",
        ))!.n;
      for (const t of rows) {
        if (t.deadline && t.deadline <= now) {
          await this.interrupt(t);
          await this.finish(
            t,
            "expired",
            "Deadline reached before verification. Completed outputs retained.",
          );
          continue;
        }
        if (t.job_id) {
          const failed = await this.ctx.jobs.get(t.job_id);
          if (failed?.status === "cancelled") {
            await this.finish(t, "cancelled", "Worker cancelled");
            continue;
          }
          if (failed && failed.attempts >= 5) {
            await this.finish(
              t,
              "failed",
              "Worker recovery limit reached. Check database and worker availability.",
            );
            continue;
          }
          t.job_id = null;
          transition(t, "recovering");
        }
        if (slots <= 0) continue;
        // Defer admission without generating a job for every closed-window poll.
        if (t.data.spec.overnight || t.status === "waiting for resources") {
          const rs = await this.settings(
            t.tenant_id,
            t.user_id,
            t.project_id ?? undefined,
          );
          const next = t.data.nodes.find(
            (n) =>
              n.state === "pending" &&
              n.depends.every((id) =>
                t.data.nodes.some((x) => x.id === id && x.state === "verified"),
              ),
          );
          const sample = this.resources.sample();
          const cause = rs
            .map((r) =>
              limits(r, t, now).waiting
                ? "Outside the permitted window"
                : next
                  ? pressure(sample, r, t, [next], now)
                  : undefined,
            )
            .find(Boolean);
          if (cause) {
            await this.wait(
              t,
              "waiting for resources",
              cause,
              now + (cause.startsWith("Outside") ? 15000 : 3000),
            );
            continue;
          }
        }
        if (
          t.priority >= 3 &&
          (await this.db.get(
            "SELECT id FROM jobs WHERE status='running' AND type IN ('evaluation.run','training.run') LIMIT 1",
          ))
        ) {
          await this.wait(
            t,
            "waiting for resources",
            "Evaluation or training is using the worker pool",
            now + 5000,
          );
          continue;
        }
        if (t.data.spec.arrival && !t.data.spec.files.length) {
          const f = await this.db.get<{ id: string }>(
            "SELECT id FROM conversation_attachments WHERE conversation_id=? AND user_id=? AND tenant_id=? AND filename=? ORDER BY created_at DESC LIMIT 1",
            [t.conversation_id, t.user_id, t.tenant_id, t.data.spec.arrival],
          );
          if (!f) {
            await this.wait(
              t,
              "waiting for information",
              "Waiting for the named attachment",
              now + 5000,
            );
            continue;
          }
          t.data.spec.files = [f.id];
        }
        const dependencies = t.data.spec.depends;
        if (dependencies.length) {
          const present = await this.db.all<{ status: string }>(
            "SELECT status FROM assignments WHERE tenant_id=? AND user_id=? AND id IN (SELECT jsonb_array_elements_text(?::jsonb))",
            [t.tenant_id, t.user_id, json(dependencies)],
          );
          if (present.length !== new Set(dependencies).size) {
            await this.wait(
              t,
              "waiting for dependencies",
              "Missing prerequisite",
            );
            continue;
          }
          const unmet = present.find((row) => row.status !== "completed");
          if (unmet) {
            await this.wait(
              t,
              "waiting for dependencies",
              "Prerequisite " + unmet.status,
              terminal.includes(unmet.status) ? null : now + 2000,
            );
            continue;
          }
        }
        const job = await this.ctx.jobs.enqueue(
          "assignments.run",
          "Assignment",
          { id: t.id },
          { tenantId: t.tenant_id, createdBy: t.user_id },
        );
        slots--;
        t.job_id = job.id;
        t.next_at = null;
        await this.save(t, "Worker assigned");
      }
    });
  }
  private async wait(
    t: Task,
    status: string,
    reason: string,
    next: number | null = null,
  ) {
    const changed = t.status !== status || t.data.issue !== reason;
    transition(t, status);
    t.job_id = null;
    t.next_at = next;
    t.data.issue = reason;
    t.data.stage = reason;
    if (changed) await this.save(t, status, { reason });
    else
      await this.db.run(
        "UPDATE assignments SET next_at=?,job_id=NULL WHERE id=?",
        [next, t.id],
      );
  }
  private async owned(j: JobContext) {
    j.signal.throwIfAborted();
    const t = await this.db.get<Task>(
      "SELECT * FROM assignments WHERE id=? AND job_id=? AND tenant_id=? AND user_id=? FOR UPDATE",
      [String(j.job.payload.id), j.job.id, j.job.tenantId, j.job.createdBy],
    );
    if (
      !t ||
      !this.ctx.jobs.isLeader ||
      !(await this.db.get(
        "SELECT name FROM leases WHERE name='jobs' AND owner=? AND expires_at>?",
        [this.ctx.jobs.instanceId, Date.now()],
      )) ||
      !(await this.db.get(
        "SELECT id FROM jobs WHERE id=? AND status='running' AND cancel_requested=0 AND run_owner=? AND attempts=? FOR UPDATE",
        [j.job.id, this.ctx.jobs.instanceId, j.job.attempts],
      ))
    )
      return;
    return t;
  }
  private async validate(t: Task) {
    const s = t.data.spec,
      rs = await this.access(t.tenant_id, t.user_id, s);
    const p = (await policy(this.ctx.orchestrator.ctx, t.tenant_id, t.user_id))
      .settings;
    for (const n of t.data.nodes) this.allowed(s, n, rs, p.blocked);
    const current = await versions(this.ctx, t.tenant_id, t.user_id, s);
    if (
      digest(json(Object.entries(current).sort())) !==
      digest(json(Object.entries(t.data.versions).sort()))
    ) {
      const built = await this.plan(t.tenant_id, t.user_id, s, t.data);
      Object.assign(t.data, built, {
        approvals: {},
        revision: t.data.revision + 1,
      });
      await this.event(t, "Replanned after input revision", {
        nodes: built.nodes.map(({ result, ...n }) => n),
      });
    }
    return rs;
  }
  private async next(j: JobContext, first: boolean) {
    const t = await this.owned(j);
    if (!t) return;
    const d = t.data,
      s = d.spec,
      now = Date.now();
    if (t.deadline && now >= t.deadline) {
      await this.finish(
        t,
        "expired",
        "Deadline reached. Review remaining requirements.",
      );
      return;
    }
    if (first) {
      if (d.started) {
        if (d.inflightSince) {
          const interruptedMs = Math.max(
            0,
            Math.min(s.timeout * 1000, t.updated_at - d.inflightSince),
          );
          d.used += interruptedMs;
          if (d.nodes.some((n) => n.state === "running" && isModel(n)))
            d.modelMs += interruptedMs;
          delete d.inflightSince;
        }
        const interrupted =
          d.nodes.some((n) => n.state === "running") || j.job.attempts > 1;
        for (const n of d.nodes) if (n.state === "running") n.state = "pending";
        transition(t, interrupted ? "recovering" : "ready");
        await this.event(t, interrupted ? "Recovered" : "Resumed");
      } else {
        d.started = now;
        transition(t, "planning");
        await this.event(t, "Plan validated");
      }
    }
    const rs = await this.validate(t);
    const cap = limits(rs[0]!, t, now);
    if (cap.waiting) {
      await this.wait(
        t,
        "waiting for resources",
        "Outside the permitted window",
        now + 15000,
      );
      return;
    }
    if (cap.open && s.overnight) d.lastWindow = cap.day;
    if (t.deadline && t.deadline - now <= 60000)
      d.risk = "At risk. Less than a minute remains.";
    const pending = d.nodes.filter((n) => n.state !== "verified");
    if (!pending.length) {
      const missing = d.nodes.flatMap((n) => n.result?.limitations ?? []);
      await this.finish(
        t,
        missing.length ? "partially completed" : "completed",
        missing.join(" ") ||
          "All planned operations and artifact checks passed.",
      );
      return;
    }
    if (d.used >= s.runtime * 1000 || d.attempts >= s.operations) {
      await this.finish(
        t,
        "failed",
        "Execution budget exhausted. Review checkpoints and limits.",
      );
      return;
    }
    const ready = pending.filter(
      (n) =>
        n.state === "pending" &&
        n.depends.every(
          (k) => d.nodes.find((a) => a.id === k)?.state === "verified",
        ),
    );
    const eligible: Node[] = [];
    let approval = false,
      client = false,
      question = "";
    for (const n of ready) {
      if (n.tool === "information") {
        question = n.objective;
        continue;
      }
      const assisted = effective(rs, s, n.tool) === 1;
      for (const key of [
        ...(assisted ? ["plan"] : []),
        ...(["research", "outbox"].includes(n.tool) ? [n.id] : []),
      ]) {
        const proposal = fingerprint(
          t,
          key === "plan" ? d.nodes[0]! : n,
          key === "plan",
        );
        let a = d.approvals[key];
        if (
          !a ||
          a.hash !== proposal.hash ||
          (a.expires <= now && ["approved", "pending"].includes(a.status))
        )
          a = d.approvals[key] = proposal;
        if (a.status !== "approved" || a.expires <= now) {
          approval = true;
          break;
        }
      }
      if (
        (assisted && d.approvals.plan?.status !== "approved") ||
        (["research", "outbox"].includes(n.tool) &&
          d.approvals[n.id]?.status !== "approved")
      )
        continue;
      if (n.tool === "client") {
        client = true;
        continue;
      }
      eligible.push(n);
    }
    if (!eligible.length) {
      const failed = pending.find((n) => n.state === "failed");
      if (
        Object.values(d.approvals).some((a) =>
          ["rejected", "revoked"].includes(a.status),
        )
      ) {
        await this.wait(
          t,
          "waiting for information",
          "An action was declined. Amend the plan to remove or replace it.",
        );
        return;
      }
      if (approval) {
        await this.wait(
          t,
          "waiting for approval",
          "Review the exact action in Task Center",
        );
        return;
      }
      if (client) {
        await this.wait(
          t,
          "waiting for client",
          "Connect " + s.client + " and share the selected folder inventory",
        );
        return;
      }
      if (question) {
        await this.wait(t, "waiting for information", question);
        return;
      }
      await this.finish(
        t,
        d.nodes.some((n) => n.artifacts?.length)
          ? "partially completed"
          : "failed",
        failed?.error ?? "No eligible remaining operation.",
      );
      return;
    }
    const n = eligible[0]!;
    const group =
      n.tool === "read"
        ? eligible
            .filter((x) => x.tool === "read")
            .slice(
              0,
              Math.min(s.operations - d.attempts, ...rs.map((r) => r.parallel)),
            )
        : [n];
    const busy = this.resources.reserve(t, group, rs);
    if (busy) {
      await this.wait(t, "waiting for resources", busy, now + 2000);
      return;
    }
    transition(t, "ready");
    d.inflightSince = now;
    delete d.issue;
    for (const op of group) {
      op.state = "running";
      op.tries++;
      d.attempts++;
    }
    d.stage = group.map((x) => x.objective).join(" · ");
    transition(t, ["tests", "qa"].includes(n.tool) ? "verifying" : "running");
    await this.save(t, "Started", {
      nodes: group.map((x) => x.id),
      reservations: this.resources.sample().reservedMB,
    });
    j.progress({
      verified: d.nodes.length - pending.length,
      total: d.nodes.length,
    });
    return { t, group, rs };
  }
  // Destination transaction is independent of acknowledgement. Reconcile before retry.
  private async receipt(j: JobContext, n: Node): Promise<Result> {
    return this.db.transaction(async () => {
      const t = await this.owned(j);
      if (!t) throw Error("Stopped");
      await this.validate(t);
      const a = t.data.approvals[n.id];
      if (
        !a ||
        a.status !== "approved" ||
        a.hash !== fingerprint(t, n, false).hash ||
        a.expires <= Date.now() ||
        (t.deadline && t.deadline <= Date.now())
      )
        throw AppError.forbidden("Review the exact destination again.");
      await this.db.run(
        "INSERT INTO assignment_receipts VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",
        [t.id, a.hash, Date.now(), a.target, a.input],
      );
      if (
        !(await this.db.get(
          "SELECT at FROM assignment_receipts WHERE task_id=? AND fingerprint=? AND body=?",
          [t.id, a.hash, a.input],
        ))
      )
        throw Error("verification");
      return {
        text: "Recorded locally. No external message sent.",
        check: "Durable destination receipt matched",
        source: a.hash,
      };
    });
  }
  async perform(j: JobContext, t: Task, n: Node, signal: AbortSignal) {
    signal.throwIfAborted();
    return n.tool === "outbox"
      ? this.receipt(j, n)
      : operate(this.ctx, t, n, signal);
  }

  private async commit(
    j: JobContext,
    initial: Task,
    group: Node[],
    out: PromiseSettledResult<Result>[],
    elapsed: number,
  ) {
    const t = await this.owned(j);
    if (!t) return false;
    const d = t.data,
      s = d.spec;
    const rs = await this.validate(t);
    if (initial.data.revision !== d.revision) {
      for (const n of d.nodes) if (n.state === "running") n.state = "pending";
      await this.save(t, "Inputs changed");
      return true;
    }
    const now = Date.now();
    delete d.inflightSince;
    d.used += elapsed;
    if (group.some(isModel)) d.modelMs += elapsed;
    d.peakMB = Math.max(d.peakMB ?? 0, this.resources.sample().rssMB);
    if (t.deadline && now >= t.deadline) {
      await this.finish(
        t,
        "expired",
        "Deadline reached during operation. Earlier verified work retained.",
      );
      return false;
    }
    let retry = 0;
    for (const [i, r] of out.entries()) {
      const n = d.nodes.find((x) => x.id === group[i]!.id)!;
      n.ms = (n.ms ?? 0) + elapsed;
      if (r.status === "rejected") {
        const [kind, advice, temporary] = classifyFailure(r.reason, n);
        d.failure = kind;
        n.error = kind + ". " + advice;
        n.state = temporary && n.tries <= n.retries ? "pending" : "failed";
        if (
          n.state === "failed" &&
          n.tool === "model" &&
          d.nodes.some(
            (x) =>
              x.result &&
              [
                "calculate",
                "analysis",
                "contracts",
                "tests",
                "research",
                "database",
                "knowledge",
              ].includes(x.tool),
          )
        ) {
          const report = d.nodes.find((x) => x.tool === "report");
          if (report && report.depends.length > 1) {
            report.depends = report.depends.filter((id) => id !== n.id);
            d.revision++;
            await this.event(t, "Continuing with verified data only", {
              remaining: n.objective,
            });
          }
        }
        if (n.state === "pending")
          retry = Math.max(retry, 1000 * 2 ** (n.tries - 1));
        await this.event(t, "Operation failed", {
          node: n.id,
          kind,
          advice,
          attempt: n.tries,
        });
        continue;
      }
      const { files = [], ...result } = r.value;
      if (files.length) {
        await this.db.get(
          "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
          ["artifact:" + t.user_id],
        );
        const used = await this.db.get<{ total: number; task: number }>(
          "SELECT coalesce(sum(length(bytes)),0) total,coalesce(sum(length(bytes)) FILTER (WHERE task_id=?),0) task FROM assignment_artifacts f JOIN assignments a ON a.id=f.task_id WHERE tenant_id=? AND user_id=?",
          [t.id, t.tenant_id, t.user_id],
        );
        const extra = files.reduce((a, f) => a + f.content.length, 0);
        if (
          used!.task + extra > s.quotaMB * 1048576 ||
          rs.some(
            (rule) =>
              used!.total + extra > limits(rule, t, now).diskMB * 1048576,
          )
        ) {
          n.state = "pending";
          await this.wait(
            t,
            "waiting for resources",
            "Artifact quota exceeded. Raise the quota or clear archived outputs.",
            now + 60000,
          );
          return false;
        }
        n.artifacts = [];
        for (const f of files) {
          const id = newId("artifact");
          await this.db.run(
            "INSERT INTO assignment_artifacts(id,task_id,node,revision,name,mime,bytes,sha,created_at,sources) VALUES(?,?,?,?,?,?,?,?,?,?::jsonb)",
            [
              id,
              t.id,
              n.id,
              d.revision,
              f.name,
              f.mime,
              f.content,
              digest(f.content),
              now,
              json({
                inputs: d.versions,
                steps: n.depends,
                method: n.tool,
                series: t.series_id,
                slot: t.slot,
              }),
            ],
          );
          n.artifacts.push(id);
        }
      }
      n.state = "verified";
      n.result = result;
      if (d.approvals[n.id]) d.approvals[n.id]!.status = "used";
      await this.event(t, "Verified", {
        node: n.id,
        elapsed,
        check: result.check,
        artifacts: n.artifacts,
      });
    }
    if (retry) {
      transition(t, "retrying");
      t.job_id = null;
      t.next_at = now + retry;
      d.issue = d.failure;
      await this.save(t, "Retry scheduled", { retry });
      return false;
    }
    await this.save(t, "Checkpoint", { elapsed });
    return true;
  }
  private async execute(j: JobContext) {
    const id = String(j.job.payload.id);
    try {
      for (let i = 0; i < 130; i++) {
        const work = await this.db.transaction(() => this.next(j, i === 0));
        if (!work) return;
        const { t, group, rs } = work,
          d = t.data,
          s = d.spec,
          start = Date.now();
        const timeout = Math.max(
          1,
          Math.min(
            s.timeout * 1000,
            s.runtime * 1000 - d.used,
            t.deadline ? t.deadline - start : Infinity,
            ...rs.map((r) =>
              s.overnight && limits(r, t, start).active && group.some(isModel)
                ? r.night.modelSeconds * 1000 - d.modelMs
                : Infinity,
            ),
          ),
        );
        const ctl = new AbortController(),
          signal = AbortSignal.any([
            j.signal,
            ctl.signal,
            AbortSignal.timeout(timeout),
          ]);
        const timer = setInterval(() => {
          if (
            rs.some(
              (r) =>
                s.overnight &&
                r.night.after === "checkpoint" &&
                limits(r, t, Date.now()).waiting,
            )
          )
            ctl.abort();
          void this.db
            .run(
              "UPDATE assignments SET updated_at=? WHERE id=? AND job_id=?",
              [Date.now(), id, j.job.id],
            )
            .catch(() => ctl.abort());
        }, s.checkpoint * 1000);
        try {
          const result = await Promise.allSettled(
            group.map(async (n) => {
              const value = await this.perform(j, t, n, signal);
              signal.throwIfAborted();
              return value;
            }),
          );
          j.signal.throwIfAborted();
          if (
            !(await this.db.transaction(() =>
              this.commit(j, t, group, result, Date.now() - start),
            ))
          )
            return;
        } finally {
          clearInterval(timer);
          this.resources.holds.delete(id);
        }
      }
    } catch (e) {
      if (j.signal.aborted) throw j.signal.reason;
      this.ctx.log.warn("Assignment worker interrupted", { task: id });
      await this.db.transaction(async () => {
        const t = await this.owned(j);
        if (!t) return;
        for (const n of t.data.nodes)
          if (n.state === "running") n.state = "pending";
        const denied = e instanceof AppError && e.status === 403;
        t.data.failure = denied ? "Permission denial" : "Permanent blocker";
        await this.finish(
          t,
          "failed",
          denied
            ? "Access changed. Review permissions before resuming."
            : "Worker stopped. Review source availability and permissions before retrying.",
        );
      });
    } finally {
      this.resources.holds.delete(id);
    }
  }
}
