import { z } from "zod";
import type { AppContext } from "../../context";
import { fromJson, toJson } from "../db";
import { can, type PlatformRole, type TenantRole } from "../security";
import { AppError, newId, nowIso } from "../shared";
import {
  connectionOptions,
  databaseLookup,
  lookupSchema,
  type Connection,
  type Lookup,
} from "./transport";

export const databaseToolSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().min(1).max(300),
    connectionUrl: z.string().min(1).max(5000),
    transport: z.enum(["tls", "loopback"]).default("tls"),
    lookup: lookupSchema,
    approved: z.literal(true),
  })
  .strict();
type Row = {
  id: string;
  tenant_id: string;
  created_by: string;
  name: string;
  description: string;
  definition: string;
  credential: string | null;
  schema_hash: string;
  created_at: string;
};
type Dependencies = Pick<
  AppContext,
  "db" | "box" | "audit" | "rateLimiter" | "config"
>;
export class DatabaseTools {
  private active = new Map<string, AbortController>();
  constructor(private ctx: Dependencies) {}
  async authorize(tenantId: string, by: string) {
    const row = await this.ctx.db.get<{
      platform_role: PlatformRole | null;
      role: TenantRole | null;
    }>(
      "SELECT u.platform_role,m.role FROM users u JOIN tenants t ON t.id=? AND t.status='active' LEFT JOIN memberships m ON m.user_id=u.id AND m.tenant_id=t.id WHERE u.id=? AND u.status='active'",
      [tenantId, by],
    );
    if (!row || !can(row.platform_role, row.role, "models.manage"))
      throw AppError.forbidden(
        "Database connections require a platform administrator in this workspace.",
      );
  }
  async owned(tenantId: string, by: string, id: string) {
    await this.authorize(tenantId, by);
    const row = await this.ctx.db.get<Row>(
      "SELECT * FROM database_tools WHERE id=? AND tenant_id=? AND created_by=? AND enabled=1",
      [id, tenantId, by],
    );
    if (!row || !row.credential)
      throw AppError.notFound("Active database lookup");
    return row;
  }
  async list(tenantId: string, by: string) {
    await this.authorize(tenantId, by);
    const rows = await this.ctx.db.all<Omit<Row, "credential">>(
      "SELECT id,tenant_id,created_by,name,description,definition,schema_hash,created_at FROM database_tools WHERE tenant_id=? AND created_by=? AND enabled=1 ORDER BY created_at",
      [tenantId, by],
    );
    return rows.map(({ definition, ...row }) => ({
      ...row,
      lookup: fromJson<Lookup>(definition, {} as Lookup),
    }));
  }
  private async bounded<T>(
    tenantId: string,
    by: string,
    signal: AbortSignal,
    run: (signal: AbortSignal) => Promise<T>,
  ) {
    await this.authorize(tenantId, by);
    if (this.active.has(by) || this.active.size >= 2)
      throw AppError.conflict(
        "A database operation is already active. Wait for it to finish.",
      );
    const retry = this.ctx.rateLimiter.take(`database:${tenantId}:${by}`, 12);
    if (retry)
      throw new AppError(
        "rate_limited",
        "Wait before another database operation.",
        { retryAfterSeconds: retry },
      );
    const controller = new AbortController();
    this.active.set(by, controller);
    try {
      return await run(
        AbortSignal.any([
          signal,
          controller.signal,
          AbortSignal.timeout(10000),
        ]),
      );
    } finally {
      this.active.delete(by);
    }
  }
  async create(
    tenantId: string,
    by: string,
    input: unknown,
    signal: AbortSignal,
  ) {
    await this.authorize(tenantId, by);
    const body = databaseToolSchema.parse(input);
    const connection: Connection = {
      url: body.connectionUrl,
      transport: body.transport,
    };
    connectionOptions(connection, this.ctx.config.databaseUrl);
    return this.bounded(tenantId, by, signal, async (combined) => {
      const verified = await databaseLookup(
        connection,
        this.ctx.config.databaseUrl,
        body.lookup,
        combined,
      );
      combined.throwIfAborted();
      await this.authorize(tenantId, by);
      return this.ctx.db.transaction(async () => {
        await this.ctx.db.get(
          "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
          [`database-tools:${tenantId}:${by}`],
        );
        const count = await this.ctx.db.get<{ n: number }>(
          "SELECT COUNT(*) AS n FROM database_tools WHERE tenant_id=? AND created_by=? AND enabled=1",
          [tenantId, by],
        );
        if (count!.n >= 10)
          throw AppError.invalid(
            "Revoke an unused lookup before adding more than ten.",
          );
        const id = newId("dbtool");
        await this.ctx.db.run(
          "INSERT INTO database_tools (id,tenant_id,created_by,name,description,definition,credential,schema_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
          [
            id,
            tenantId,
            by,
            body.name,
            body.description,
            toJson(body.lookup),
            this.ctx.box.seal(toJson(connection)),
            verified.schemaHash,
            nowIso(),
          ],
        );
        await this.ctx.audit.record({
          tenantId,
          actor: { type: "user", id: by },
          action: "database-tool.approve",
          target: { type: "database-tool", id },
          details: {
            schemaHash: verified.schemaHash,
            maxRows: body.lookup.maxRows,
          },
        });
        return { id };
      });
    });
  }
  async revoke(tenantId: string, by: string, id: string) {
    await this.owned(tenantId, by, id);
    await this.ctx.db.transaction(async () => {
      await this.ctx.db.run(
        "UPDATE database_tools SET enabled=0,credential=NULL,revoked_at=? WHERE id=? AND tenant_id=? AND created_by=?",
        [nowIso(), id, tenantId, by],
      );
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "user", id: by },
        action: "database-tool.revoke",
        target: { type: "database-tool", id },
      });
    });
    this.active.get(by)?.abort();
  }
  async describe(tenantId: string, by: string, ids: string[]) {
    return Promise.all(
      ids.map(async (id) => {
        const row = await this.owned(tenantId, by, id),
          lookup = lookupSchema.parse(fromJson(row.definition, {}));
        return {
          id,
          name: row.name,
          description: row.description,
          queryKeys: lookup.filterColumns,
        };
      }),
    );
  }
  async invoke(
    tenantId: string,
    by: string,
    id: string,
    input: unknown,
    signal: AbortSignal,
  ) {
    const row = await this.owned(tenantId, by, id);
    return this.bounded(tenantId, by, signal, async (combined) => {
      const guard = new AbortController();
      let checking = false;
      const watch = setInterval(() => {
        if (checking) return;
        checking = true;
        void this.owned(tenantId, by, id)
          .catch(() => guard.abort())
          .finally(() => (checking = false));
      }, 250);
      try {
        await this.owned(tenantId, by, id);
        const result = await databaseLookup(
          JSON.parse(this.ctx.box.open(row.credential!)),
          this.ctx.config.databaseUrl,
          lookupSchema.parse(fromJson(row.definition, {})),
          AbortSignal.any([combined, guard.signal]),
          { input, schemaHash: row.schema_hash },
        );
        combined.throwIfAborted();
        guard.signal.throwIfAborted();
        await this.owned(tenantId, by, id);
        await this.ctx.audit.record({
          tenantId,
          actor: { type: "user", id: by },
          action: "database-tool.read",
          target: { type: "database-tool", id },
          details: {
            rows: result.rows.length,
            truncated: result.truncated,
            schemaHash: result.schemaHash,
          },
        });
        return {
          rows: result.rows,
          truncated: result.truncated,
          observedAt: nowIso(),
        };
      } finally {
        clearInterval(watch);
      }
    });
  }
  close() {
    for (const controller of this.active.values()) controller.abort();
  }
}
