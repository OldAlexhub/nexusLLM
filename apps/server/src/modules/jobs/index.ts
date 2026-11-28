import type { Db } from "../db";
import { fromJson, toJson } from "../db";
import { AppError, newId, nowIso, type Logger } from "../shared";

export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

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

/** SQLite lease: only one instance holds a name at a time; expires if the holder dies (Nexus force-kills on stop). */
export function tryLease(db: Db, name: string, owner: string, ttlMs = LEASE_TTL_MS, now = Date.now()): boolean {
  return db.transaction(() => {
    const cur = db.get<{ owner: string; expires_at: number }>("SELECT owner, expires_at FROM leases WHERE name = ?", [name]);
    if (!cur) {
      db.run("INSERT INTO leases (name, owner, expires_at) VALUES (?,?,?)", [name, owner, now + ttlMs]);
      return true;
    }
    if (cur.owner === owner || cur.expires_at < now) {
      db.run("UPDATE leases SET owner = ?, expires_at = ? WHERE name = ?", [owner, now + ttlMs, name]);
      return true;
    }
    return false;
  });
}

export function releaseLease(db: Db, name: string, owner: string): void {
  db.run("DELETE FROM leases WHERE name = ? AND owner = ?", [name, owner]);
}

/**
 * Durable background jobs (model downloads, engine installs, document indexing...). Jobs survive restarts; the leader
 * instance resumes or fails interrupted work with a clear message.
 */
export class Jobs {
  private readonly handlers = new Map<string, Handler>();
  private readonly running = new Map<string, AbortController>();
  private timer: NodeJS.Timeout | null = null;
  private leader = false;
  private recovered = false;
  private ticking = false;
  readonly instanceId = `${process.pid}-${newId()}`;

  constructor(
    private readonly db: Db,
    private readonly log: Logger,
  ) {}

  get isLeader(): boolean {
    return this.leader;
  }

  register(type: string, run: Handler["run"], opts: { concurrency?: number; resumable?: boolean } = {}): void {
    this.handlers.set(type, { run, concurrency: opts.concurrency ?? 1, resumable: opts.resumable ?? false });
  }

  enqueue(type: string, title: string, payload: Record<string, unknown>, opts: { tenantId?: string | null; createdBy?: string | null } = {}): JobRecord {
    if (!this.handlers.has(type)) throw new Error(`No handler for job type ${type}`);
    const id = newId("job");
    this.db.run("INSERT INTO jobs (id, type, tenant_id, status, title, payload, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)", [
      id,
      type,
      opts.tenantId ?? null,
      "queued",
      title,
      toJson(payload),
      opts.createdBy ?? null,
      nowIso(),
    ]);
    setImmediate(() => void this.tick());
    return this.require(id);
  }

  get(id: string): JobRecord | undefined {
    const r = this.db.get<Row>("SELECT * FROM jobs WHERE id = ?", [id]);
    return r ? toRecord(r) : undefined;
  }

  require(id: string, tenantId?: string | null): JobRecord {
    const j = this.get(id);
    if (!j || (tenantId !== undefined && j.tenantId !== null && j.tenantId !== tenantId)) throw AppError.notFound("Task");
    return j;
  }

  list(opts: { tenantId?: string | null; includePlatform?: boolean; active?: boolean; limit?: number; type?: string } = {}): JobRecord[] {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts.tenantId !== undefined) {
      where.push(opts.includePlatform ? "(tenant_id = ? OR tenant_id IS NULL)" : "tenant_id = ?");
      params.push(opts.tenantId ?? "");
    }
    if (opts.active) where.push("status IN ('queued','running')");
    if (opts.type) (where.push("type = ?"), params.push(opts.type));
    return this.db
      .all<Row>(`SELECT * FROM jobs ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC LIMIT ${Math.min(200, opts.limit ?? 50)}`, params)
      .map(toRecord);
  }

  cancel(id: string, tenantId?: string | null): JobRecord {
    const j = this.require(id, tenantId);
    if (j.status === "queued") {
      this.db.run("UPDATE jobs SET status = 'cancelled', finished_at = ? WHERE id = ? AND status = 'queued'", [nowIso(), id]);
    } else if (j.status === "running") {
      this.db.run("UPDATE jobs SET cancel_requested = 1 WHERE id = ?", [id]);
      this.running.get(id)?.abort();
    }
    return this.require(id);
  }

  start(intervalMs = 1500): void {
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
    void this.tick();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    for (const c of this.running.values()) c.abort();
    if (this.leader) releaseLease(this.db, "jobs", this.instanceId);
    this.leader = false;
  }

  /** One scheduling pass. Public for tests. */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      this.leader = tryLease(this.db, "jobs", this.instanceId);
      if (!this.leader) return;
      if (!this.recovered) this.recover();
      // Heartbeats + cancellation requests for jobs running here.
      for (const [id, ctl] of this.running) {
        const r = this.db.get<{ cancel_requested: number }>("SELECT cancel_requested FROM jobs WHERE id = ?", [id]);
        if (r?.cancel_requested) ctl.abort();
        this.db.run("UPDATE jobs SET heartbeat_at = ? WHERE id = ?", [nowIso(), id]);
      }
      for (const [type, h] of this.handlers) {
        const active = [...this.running.keys()].filter((id) => this.get(id)?.type === type).length;
        if (active >= h.concurrency) continue;
        const next = this.db.all<Row>("SELECT * FROM jobs WHERE type = ? AND status = 'queued' ORDER BY created_at LIMIT ?", [type, h.concurrency - active]);
        for (const row of next) void this.execute(toRecord(row), h);
      }
    } catch (e) {
      this.log.error("job scheduler error", { err: e as Error });
    } finally {
      this.ticking = false;
    }
  }

  private recover(): void {
    this.recovered = true;
    const stale = this.db.all<Row>("SELECT * FROM jobs WHERE status = 'running'");
    for (const r of stale) {
      if (this.running.has(r.id)) continue;
      const h = this.handlers.get(r.type);
      if (h?.resumable && r.attempts < 5 && !r.cancel_requested) {
        this.db.run("UPDATE jobs SET status = 'queued' WHERE id = ?", [r.id]);
        this.log.info("resuming interrupted task", { job: r.id, type: r.type });
      } else {
        this.db.run("UPDATE jobs SET status = ?, error = ?, finished_at = ? WHERE id = ?", [
          r.cancel_requested ? "cancelled" : "failed",
          r.cancel_requested ? null : "Interrupted by a restart. Start it again when ready.",
          nowIso(),
          r.id,
        ]);
      }
    }
  }

  private async execute(job: JobRecord, h: Handler): Promise<void> {
    const claimed = this.db.run("UPDATE jobs SET status = 'running', started_at = COALESCE(started_at, ?), heartbeat_at = ?, attempts = attempts + 1 WHERE id = ? AND status = 'queued'", [nowIso(), nowIso(), job.id]);
    if (!claimed.changes) return;
    const ctl = new AbortController();
    this.running.set(job.id, ctl);
    let progress = { ...job.progress };
    let lastWrite = 0;
    const log = this.log.child({ job: job.id, type: job.type });
    try {
      const result = await h.run({
        job: this.require(job.id),
        signal: ctl.signal,
        log,
        progress: (p) => {
          progress = { ...progress, ...p };
          const now = Date.now();
          if (now - lastWrite > 1000) {
            lastWrite = now;
            this.db.run("UPDATE jobs SET progress = ?, heartbeat_at = ? WHERE id = ?", [toJson(progress), nowIso(), job.id]);
          }
        },
      });
      this.db.run("UPDATE jobs SET status = 'succeeded', progress = ?, result = ?, finished_at = ? WHERE id = ?", [toJson(progress), toJson(result ?? null), nowIso(), job.id]);
    } catch (e) {
      const cancelled = ctl.signal.aborted;
      const message = cancelled ? null : e instanceof AppError ? e.message : `The task failed: ${(e as Error).message}`;
      if (!cancelled) log.warn("task failed", { err: e as Error });
      this.db.run("UPDATE jobs SET status = ?, progress = ?, error = ?, finished_at = ? WHERE id = ?", [cancelled ? "cancelled" : "failed", toJson(progress), message, nowIso(), job.id]);
    } finally {
      this.running.delete(job.id);
      setImmediate(() => void this.tick());
    }
  }
}
