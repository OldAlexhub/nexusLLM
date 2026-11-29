import type { Db } from "../db";
import { fromJson, toJson } from "../db";
import { nowIso } from "../shared";
import { sha256 } from "./crypto";

export interface AuditActor {
  type: "user" | "api_key" | "system";
  id?: string | null;
  name?: string | null;
}

export interface AuditEntry {
  actor: AuditActor;
  action: string;
  tenantId?: string | null;
  target?: { type: string; id: string } | null;
  details?: Record<string, unknown>;
  ip?: string | null;
}

interface Row {
  seq: number;
  at: string;
  actor_type: string;
  actor_id: string | null;
  actor_name: string | null;
  tenant_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: string;
  ip: string | null;
  prev_hash: string;
  hash: string;
}

const GENESIS = "0".repeat(64);

function digest(r: Omit<Row, "seq" | "hash">): string {
  return sha256(
    [
      r.prev_hash,
      r.at,
      r.actor_type,
      r.actor_id ?? "",
      r.actor_name ?? "",
      r.tenant_id ?? "",
      r.action,
      r.target_type ?? "",
      r.target_id ?? "",
      r.details,
      r.ip ?? "",
    ].join("␟"),
  );
}

/** Append-only audit log. Each row hashes the previous one, so edits or deletions are detectable. */
export class AuditLog {
  constructor(private readonly db: Db) {}

  async record(e: AuditEntry): Promise<void> {
    await this.db.transaction(async () => {
      await this.db.get("SELECT pg_advisory_xact_lock(781634092)");
      const prev =
        (
          await this.db.get<{ hash: string }>(
            "SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1",
          )
        )?.hash ?? GENESIS;
      const row = {
        at: nowIso(),
        actor_type: e.actor.type,
        actor_id: e.actor.id ?? null,
        actor_name: e.actor.name ?? null,
        tenant_id: e.tenantId ?? null,
        action: e.action,
        target_type: e.target?.type ?? null,
        target_id: e.target?.id ?? null,
        details: toJson(e.details ?? {}),
        ip: e.ip ?? null,
        prev_hash: prev,
      };
      await this.db.run(
        `INSERT INTO audit_log (at, actor_type, actor_id, actor_name, tenant_id, action, target_type, target_id, details, ip, prev_hash, hash)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          row.at,
          row.actor_type,
          row.actor_id,
          row.actor_name,
          row.tenant_id,
          row.action,
          row.target_type,
          row.target_id,
          row.details,
          row.ip,
          row.prev_hash,
          digest(row),
        ],
      );
    });
  }

  async list(
    opts: { tenantId?: string | null; limit?: number; before?: number } = {},
  ) {
    const limit = Math.min(500, opts.limit ?? 100);
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts.tenantId)
      (where.push("tenant_id = ?"), params.push(opts.tenantId));
    if (opts.before) (where.push("seq < ?"), params.push(opts.before));
    const rows = await this.db.all<Row>(
      `SELECT * FROM audit_log ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY seq DESC LIMIT ${limit}`,
      params,
    );
    return rows.map((r) => ({
      seq: r.seq,
      at: r.at,
      actor: { type: r.actor_type, id: r.actor_id, name: r.actor_name },
      tenantId: r.tenant_id,
      action: r.action,
      target: r.target_type ? { type: r.target_type, id: r.target_id } : null,
      details: fromJson<Record<string, unknown>>(r.details, {}),
      ip: r.ip,
    }));
  }

  /** Recomputes the chain. Returns the first broken sequence number, or null when intact. */
  async verify(): Promise<{
    ok: boolean;
    brokenAt: number | null;
    count: number;
  }> {
    let prev = GENESIS;
    let count = 0;
    for (const r of await this.db.all<Row>(
      "SELECT * FROM audit_log ORDER BY seq ASC",
    )) {
      count++;
      if (r.prev_hash !== prev || digest(r) !== r.hash)
        return { ok: false, brokenAt: r.seq, count };
      prev = r.hash;
    }
    return { ok: true, brokenAt: null, count };
  }
}
