import { z } from "zod";
import type { AppContext } from "../../context";
import { fromJson, toJson } from "../db";
import { can, type PlatformRole, type TenantRole } from "../security";
import { AppError, newId, nowIso } from "../shared";
import { endpoint, getPublicText } from "./transport";

export const integrationSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().min(1).max(300),
    endpoint: z.string().trim().min(1).max(2000),
    queryKeys: z
      .array(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/))
      .max(8)
      .default([]),
    bearerToken: z
      .string()
      .min(8)
      .max(4096)
      .regex(/^[A-Za-z0-9._~+\/-]+=*$/)
      .optional(),
    approved: z.literal(true),
  })
  .strict();
type Row = {
  id: string;
  tenant_id: string;
  created_by: string;
  name: string;
  description: string;
  endpoint: string;
  query_keys: string;
  credential: string | null;
  enabled: number;
  created_at: string;
};
type Dependencies = Pick<AppContext, "db" | "box" | "audit" | "rateLimiter">;
export class Integrations {
  private readonly active = new Set<string>();
  constructor(private readonly ctx: Dependencies) {}
  async authorize(tenantId: string, userId: string) {
    const row = await this.ctx.db.get<{
      platform_role: PlatformRole | null;
      role: TenantRole | null;
    }>(
      "SELECT u.platform_role,m.role FROM users u JOIN tenants t ON t.id=? AND t.status='active' LEFT JOIN memberships m ON m.user_id=u.id AND m.tenant_id=t.id WHERE u.id=? AND u.status='active'",
      [tenantId, userId],
    );
    if (!row || !can(row.platform_role, row.role, "agents.write"))
      throw AppError.forbidden(
        "The tool owner no longer has permission in this workspace.",
      );
  }
  async owned(tenantId: string, userId: string, id: string) {
    await this.authorize(tenantId, userId);
    const row = await this.ctx.db.get<Row>(
      "SELECT * FROM http_integrations WHERE id=? AND tenant_id=? AND created_by=? AND enabled=1",
      [id, tenantId, userId],
    );
    if (!row) throw AppError.notFound("Active API integration");
    return row;
  }
  async list(tenantId: string, userId: string) {
    await this.authorize(tenantId, userId);
    const rows = await this.ctx.db.all<Row>(
      "SELECT id,name,description,endpoint,query_keys,enabled,created_at,(credential IS NOT NULL) AS authenticated FROM http_integrations WHERE tenant_id=? AND created_by=? AND enabled=1 ORDER BY created_at",
      [tenantId, userId],
    );
    return rows.map(({ query_keys, ...row }) => ({
      ...row,
      queryKeys: fromJson<string[]>(query_keys, []),
    }));
  }
  async create(tenantId: string, userId: string, input: unknown) {
    await this.authorize(tenantId, userId);
    const body = integrationSchema.parse(input);
    const url = endpoint(body.endpoint);
    const queryKeys = [...new Set(body.queryKeys)];
    if (queryKeys.some((key) => url.searchParams.has(key)))
      throw AppError.invalid(
        "A variable query key cannot replace a fixed endpoint parameter.",
      );
    return this.ctx.db.transaction(async () => {
      await this.ctx.db.run(
        "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
        [`api-integrations:${tenantId}:${userId}`],
      );
      const count = await this.ctx.db.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM http_integrations WHERE tenant_id=? AND created_by=? AND enabled=1",
        [tenantId, userId],
      );
      if (count!.n >= 20)
        throw AppError.invalid(
          "Revoke an unused integration before creating more than 20.",
        );
      const id = newId("http");
      await this.ctx.db.run(
        "INSERT INTO http_integrations (id,tenant_id,created_by,name,description,endpoint,query_keys,credential,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
        [
          id,
          tenantId,
          userId,
          body.name,
          body.description,
          url.href,
          toJson(queryKeys),
          body.bearerToken ? this.ctx.box.seal(body.bearerToken) : null,
          nowIso(),
        ],
      );
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "user", id: userId },
        action: "integration.create",
        target: { type: "integration", id },
        details: { authenticated: !!body.bearerToken },
      });
      return { id };
    });
  }
  async revoke(tenantId: string, userId: string, id: string) {
    await this.owned(tenantId, userId, id);
    await this.ctx.db.transaction(async () => {
      await this.ctx.db.run(
        "UPDATE http_integrations SET enabled=0,credential=NULL,revoked_at=? WHERE id=? AND tenant_id=? AND created_by=?",
        [nowIso(), id, tenantId, userId],
      );
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "user", id: userId },
        action: "integration.revoke",
        target: { type: "integration", id },
      });
    });
  }
  async describe(tenantId: string, userId: string, ids: string[]) {
    return Promise.all(
      ids.map(async (id) => {
        const row = await this.owned(tenantId, userId, id);
        return {
          id,
          name: row.name,
          description: row.description,
          queryKeys: fromJson<string[]>(row.query_keys, []),
        };
      }),
    );
  }
  async invoke(
    tenantId: string,
    userId: string,
    id: string,
    query: unknown,
    signal: AbortSignal,
  ) {
    const row = await this.owned(tenantId, userId, id);
    const values = z
      .record(z.string().max(40), z.string().max(1000))
      .parse(query);
    const allowed = fromJson<string[]>(row.query_keys, []);
    if (Object.keys(values).some((key) => !allowed.includes(key)))
      throw AppError.invalid(
        "The API request contains an unapproved query parameter.",
      );
    if (this.active.has(userId) || this.active.size >= 2)
      throw AppError.conflict(
        "An API request is already in progress. Wait for it to finish.",
      );
    const retry = this.ctx.rateLimiter.take(
      `integration:${tenantId}:${userId}`,
      12,
    );
    if (retry)
      throw new AppError(
        "rate_limited",
        "Wait before making another API request.",
        { retryAfterSeconds: retry },
      );
    const url = endpoint(row.endpoint);
    for (const [key, value] of Object.entries(values))
      url.searchParams.set(key, value);
    const controller = new AbortController();
    const combined = AbortSignal.any([
      signal,
      controller.signal,
      AbortSignal.timeout(10000),
    ]);
    let checking = false;
    const watch = setInterval(() => {
      if (checking) return;
      checking = true;
      void this.owned(tenantId, userId, id)
        .catch(() => controller.abort())
        .finally(() => (checking = false));
    }, 500);
    this.active.add(userId);
    try {
      combined.throwIfAborted();
      const result = await getPublicText(
        url,
        row.credential ? this.ctx.box.open(row.credential) : null,
        combined,
      );
      combined.throwIfAborted();
      await this.owned(tenantId, userId, id);
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "user", id: userId },
        action: "integration.invoke",
        target: { type: "integration", id },
        details: {
          status: result.status,
          responseBytes: result.bytes,
          truncated: result.truncated,
        },
      });
      return { integrationId: id, name: row.name, ...result };
    } catch (error) {
      if (combined.aborted)
        throw AppError.conflict(
          "The API request was cancelled, revoked or reached its ten-second limit.",
        );
      if (error instanceof AppError) throw error;
      throw AppError.unavailable(
        "The API request failed. Check the endpoint and credential with its provider.",
      );
    } finally {
      clearInterval(watch);
      this.active.delete(userId);
    }
  }
}
