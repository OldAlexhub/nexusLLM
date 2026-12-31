import type { Db } from "../db";
import { fromJson, toJson } from "../db";
import { AppError, newId, nowIso, type Logger } from "../shared";

export type JobStatus =
  "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface JobRecord {
  id: string;
  type: string;
  tenantId: string | null;
  status: JobStatus;
  title: string;
  payload: Record<string, unknown>;
  progress: Record<string, unknown>;
  result: unknown;
  error: string | null;
  attempts: number;
  createdBy: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface JobContext {
  job: JobRecord;
  signal: AbortSignal;
  /** Merged into the job's progress (persisted at most once per second). */
  progress(p: Record<string, unknown>): void;
  log: Logger;
}

interface Handler {
  run: (ctx: JobContext) => Promise<unknown>;
  concurrency: number;
  /** Safe to run again from the start after an interruption (idempotent or resumable). */
  resumable: boolean;
}

interface Row {
  id: string;
  type: string;
  tenant_id: string | null;
  status: JobStatus;
  title: string;
  payload: string;
  progress: string;
  result: string | null;
  error: string | null;
  attempts: number;
  cancel_requested: number;
  created_by: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  heartbeat_at: string | null;
}

const toRecord = (r: Row): JobRecord => ({
  id: r.id,
  type: r.type,
  tenantId: r.tenant_id,
  status: r.status,
  title: r.title,
  payload: fromJson(r.payload, {}),
  progress: fromJson(r.progress, {}),
  result: fromJson(r.result, null),
  error: r.error,
  attempts: r.attempts,
  createdBy: r.created_by,
  createdAt: r.created_at,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
});

const LEASE_TTL_MS = 15_000;

/** Atomic PostgreSQL lease, including the first acquisition race. */
export async function tryLease(
  db: Db,
  name: string,
  owner: string,
  ttlMs = LEASE_TTL_MS,
  now = Date.now(),
): Promise<boolean> {
  const row = await db.get<{ owner: string }>(
    `INSERT INTO leases (name, owner, expires_at) VALUES (?,?,?)
    ON CONFLICT(name) DO UPDATE SET owner = EXCLUDED.owner, expires_at = EXCLUDED.expires_at
    WHERE leases.owner = EXCLUDED.owner OR leases.expires_at < ? RETURNING owner`,
    [name, owner, now + ttlMs, now],
  );
  return row?.owner === owner;
}

export async function releaseLease(
  db: Db,
  name: string,
  owner: string,
): Promise<void> {
  await db.run("DELETE FROM leases WHERE name = ? AND owner = ?", [
    name,
    owner,
  ]);
}

/**
 * Durable background jobs (model downloads, engine installs, document indexing...). Jobs survive restarts; the leader
 * instance resumes or fails interrupted work with a clear message.
 */
export class Jobs {
  private readonly handlers = new Map<string, Handler>();
  private readonly running = new Map<string, AbortController>();
  private readonly executions = new Set<Promise<void>>();
  private readonly activeTypes = new Map<string, string>();
  private readonly progressPending = new Map<string, Record<string, unknown>>();
  private stopping = false;
  private timer: NodeJS.Timeout | null = null;
  private leader = false;
  private recovered = false;
  private tickInFlight: Promise<void> | null = null;
  readonly instanceId = `${process.pid}-${newId()}`;

  constructor(
    private readonly db: Db,
    private readonly log: Logger,
  ) {}

  get isLeader(): boolean {
    return this.leader;
  }

  register(
    type: string,
    run: Handler["run"],
    opts: { concurrency?: number; resumable?: boolean } = {},
  ): void {
    this.handlers.set(type, {
      run,
      concurrency: opts.concurrency ?? 1,
      resumable: opts.resumable ?? false,
    });
  }

  async enqueue(
    type: string,
    title: string,
    payload: Record<string, unknown>,
    opts: { tenantId?: string | null; createdBy?: string | null } = {},
  ): Promise<JobRecord> {
    if (!this.handlers.has(type))
      throw new Error(`No handler for job type ${type}`);
    const id = newId("job");
    await this.db.run(
      "INSERT INTO jobs (id, type, tenant_id, status, title, payload, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)",
      [
        id,
        type,
        opts.tenantId ?? null,
        "queued",
        title,
        toJson(payload),
        opts.createdBy ?? null,
        nowIso(),
      ],
    );
    this.db.detached(() => setImmediate(() => void this.tick()));
    return await this.require(id);
  }

  async get(id: string): Promise<JobRecord | undefined> {
    const r = await this.db.get<Row>("SELECT * FROM jobs WHERE id = ?", [id]);
    return r ? toRecord(r) : undefined;
  }

  async require(id: string, tenantId?: string | null): Promise<JobRecord> {
    const j = await this.get(id);
    if (
      !j ||
      (tenantId !== undefined && j.tenantId !== null && j.tenantId !== tenantId)
    )
      throw AppError.notFound("Task");
    return j;
  }

  async list(
    opts: {
      tenantId?: string | null;
      includePlatform?: boolean;
      active?: boolean;
      limit?: number;
      type?: string;
      privateUserId?: string;
    } = {},
  ): Promise<JobRecord[]> {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts.tenantId !== undefined) {
      where.push(
        opts.includePlatform
          ? "(tenant_id = ? OR tenant_id IS NULL)"
          : "tenant_id = ?",
      );
      params.push(opts.tenantId ?? "");
    }
    if (opts.active) where.push("status IN ('queued','running')");
    if (opts.type) (where.push("type = ?"), params.push(opts.type));
    if (opts.privateUserId) {
      where.push("type <> 'specialist.task'");
      where.push(
        "(type NOT IN ('academy.step','agents.run','training.run','evaluation.run','evaluation.lab','coding.propose','coding.test') OR created_by=?)",
      );
      params.push(opts.privateUserId);
    }
    return (
      await this.db.all<Row>(
        `SELECT * FROM jobs ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC LIMIT ${Math.min(200, opts.limit ?? 50)}`,
        params,
      )
    ).map(toRecord);
  }

  async cancel(id: string, tenantId?: string | null): Promise<JobRecord> {
    await this.require(id, tenantId);
    await this.db.run(
      `UPDATE jobs SET cancel_requested=1,
      finished_at=CASE WHEN status='queued' THEN ? ELSE finished_at END,
      status=CASE WHEN status='queued' THEN 'cancelled' ELSE status END
      WHERE id=? AND status IN ('queued','running')`,
      [nowIso(), id],
    );
    this.running.get(id)?.abort();
    return await this.require(id);
  }

  start(intervalMs = 1500): void {
    this.stopping = false;
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
    void this.tick();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.tickInFlight;
    for (const c of this.running.values()) c.abort();
    await Promise.allSettled([...this.executions]);
    if (this.leader) await releaseLease(this.db, "jobs", this.instanceId);
    this.leader = false;
  }

  /** One scheduling pass. Public for tests. */
  tick(): Promise<void> {
    if (this.stopping) return Promise.resolve();
    if (this.tickInFlight) return this.tickInFlight;
    this.tickInFlight = this.schedule().finally(() => {
      this.tickInFlight = null;
    });
    return this.tickInFlight;
  }

  private loseLeadership(): void {
    this.leader = false;
    this.recovered = false;
    for (const ctl of this.running.values()) ctl.abort();
  }

  private async schedule(): Promise<void> {
    try {
      this.leader = await tryLease(this.db, "jobs", this.instanceId);
      if (!this.leader) {
        this.loseLeadership();
        return;
      }
      if (this.stopping) return;
      if (!this.recovered) await this.recover();
      // Heartbeats + cancellation requests for jobs running here.
      for (const [id, ctl] of this.running) {
        const r = await this.db.get<{ cancel_requested: number }>(
          "SELECT cancel_requested FROM jobs WHERE id = ?",
          [id],
        );
        if (r?.cancel_requested) ctl.abort();
        const progress = this.progressPending.get(id);
        if (progress) {
          await this.db.run(
            "UPDATE jobs SET progress=?, heartbeat_at=? WHERE id=? AND run_owner=? AND status='running'",
            [toJson(progress), nowIso(), id, this.instanceId],
          );
          if (this.progressPending.get(id) === progress)
            this.progressPending.delete(id);
        } else
          await this.db.run(
            "UPDATE jobs SET heartbeat_at = ? WHERE id = ? AND run_owner=? AND status='running'",
            [nowIso(), id, this.instanceId],
          );
      }
      for (const [type, h] of this.handlers) {
        const active = [...this.activeTypes.values()].filter(
          (value) => value === type,
        ).length;
        if (active >= h.concurrency) continue;
        const next = await this.db.all<Row>(
          "SELECT * FROM jobs WHERE type = ? AND status = 'queued' AND lifecycle_open(lifecycle_area(type)) ORDER BY created_at LIMIT ?",
          [type, h.concurrency - active],
        );
        for (const row of next) {
          if (this.stopping) return;
          this.activeTypes.set(row.id, type);
          const execution = this.execute(toRecord(row), h);
          this.executions.add(execution);
          void execution
            .catch((error) =>
              this.log.error("job persistence failed", { err: error }),
            )
            .finally(() => {
              this.executions.delete(execution);
              this.activeTypes.delete(row.id);
            });
        }
      }
    } catch (e) {
      this.loseLeadership();
      this.log.error("job scheduler error", { err: e as Error });
    }
  }

  private async recover(): Promise<void> {
    const stale = await this.db.all<Row>(
      "SELECT * FROM jobs WHERE status = 'running'",
    );
    for (const r of stale) {
      if (this.running.has(r.id)) continue;
      const h = this.handlers.get(r.type);
      if (h?.resumable && r.attempts < 5 && !r.cancel_requested) {
        await this.db.run(
          "UPDATE jobs SET status = 'queued', run_owner=NULL WHERE id = ?",
          [r.id],
        );
        this.log.info("resuming interrupted task", { job: r.id, type: r.type });
      } else {
        await this.db.run(
          "UPDATE jobs SET status = ?, error = ?, finished_at = ? WHERE id = ?",
          [
            r.cancel_requested ? "cancelled" : "failed",
            r.cancel_requested
              ? null
              : "Interrupted by a restart. Start it again when ready.",
            nowIso(),
            r.id,
          ],
        );
      }
    }
    this.recovered = true;
  }

  private async execute(job: JobRecord, h: Handler): Promise<void> {
    const claimed = await this.db.run(
      "UPDATE jobs SET status = 'running', run_owner=?, started_at = COALESCE(started_at, ?), heartbeat_at = ?, finished_at=NULL, error=NULL, attempts = attempts + 1 WHERE id = ? AND status = 'queued' AND cancel_requested=0 AND lifecycle_open(lifecycle_area(type))",
      [this.instanceId, nowIso(), nowIso(), job.id],
    );
    if (!claimed.changes) return;
    const ctl = new AbortController();
    this.running.set(job.id, ctl);
    let progress = { ...job.progress };
    const log = this.log.child({ job: job.id, type: job.type });
    try {
      if (this.stopping || !this.leader) ctl.abort();
      ctl.signal.throwIfAborted();
      const result = await h.run({
        job: await this.require(job.id),
        signal: ctl.signal,
        log,
        progress: (p) => {
          progress = { ...progress, ...p };
          this.progressPending.set(job.id, progress);
        },
      });
      ctl.signal.throwIfAborted();
      await this.db.run(
        "UPDATE jobs SET status = CASE WHEN cancel_requested=1 THEN 'cancelled' ELSE 'succeeded' END, progress = ?, result = ?, finished_at = ? WHERE id = ? AND run_owner=? AND status='running'",
        [
          toJson(progress),
          toJson(result ?? null),
          nowIso(),
          job.id,
          this.instanceId,
        ],
      );
    } catch (e) {
      const cancelled = ctl.signal.aborted;
      const message = cancelled
        ? null
        : e instanceof AppError
          ? e.message
          : `The task failed: ${(e as Error).message}`;
      if (!cancelled) log.warn("task failed", { err: e as Error });
      await this.db.run(
        `UPDATE jobs SET status = CASE WHEN cancel_requested=1 THEN 'cancelled' ELSE ? END,
         progress = ?, error = ?, finished_at = ? WHERE id = ? AND run_owner=? AND status='running'`,
        [
          cancelled && h.resumable && (this.stopping || !this.leader)
            ? "queued"
            : cancelled
              ? "cancelled"
              : "failed",
          toJson(progress),
          message,
          nowIso(),
          job.id,
          this.instanceId,
        ],
      );
    } finally {
      this.running.delete(job.id);
      this.progressPending.delete(job.id);
      setImmediate(() => void this.tick());
    }
  }
}
