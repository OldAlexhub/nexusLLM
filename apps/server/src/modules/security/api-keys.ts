import type { Db } from "../db";
import { fromJson, toJson } from "../db";
import { AppError, newId, nowIso } from "../shared";
import { randomToken, sha256 } from "./crypto";

/**
 * Client API keys: `nx_live_` + 256 random bits. Only a SHA-256 digest is stored (a 256-bit secret needs no slow hash);
 * the full key is shown once at creation. Every key belongs to exactly one tenant and may be limited to agents.
 */
export type ApiScope =
  "agents.invoke" | "models.invoke" | "embeddings" | "tasks";
export const API_SCOPES: ApiScope[] = [
  "agents.invoke",
  "models.invoke",
  "embeddings",
  "tasks",
];

export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  name: string;
  prefix: string;
  scopes: ApiScope[];
  agentIds: string[];
  rateLimitPerMinute: number;
  expiresAt: string | null;
  createdBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface KeyPrincipal {
  kind: "api_key";
  keyId: string;
  tenantId: string;
  name: string;
  scopes: ApiScope[];
  agentIds: string[];
  rateLimitPerMinute: number;
}

interface Row {
  id: string;
  tenant_id: string;
  name: string;
  prefix: string;
  digest: string;
  scopes: string;
  agent_ids: string;
  rate_limit_per_minute: number;
  expires_at: string | null;
  created_by: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

const toRecord = (r: Row): ApiKeyRecord => ({
  id: r.id,
  tenantId: r.tenant_id,
  name: r.name,
  prefix: r.prefix,
  scopes: fromJson<ApiScope[]>(r.scopes, []),
  agentIds: fromJson<string[]>(r.agent_ids, []),
  rateLimitPerMinute: r.rate_limit_per_minute,
  expiresAt: r.expires_at,
  createdBy: r.created_by,
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
  revokedAt: r.revoked_at,
});

export const KEY_PATTERN = /^nx_live_[A-Za-z0-9_-]{43}$/;

export class ApiKeys {
  private readonly lastTouched = new Map<string, number>();

  constructor(private readonly db: Db) {}

  async create(input: {
    tenantId: string;
    name: string;
    scopes: ApiScope[];
    agentIds?: string[];
    rateLimitPerMinute?: number;
    expiresAt?: string | null;
    createdBy?: string | null;
  }): Promise<{ key: string; record: ApiKeyRecord }> {
    const name = input.name.trim();
    if (!name || name.length > 80)
      throw AppError.invalid("Give the key a name of up to 80 characters.");
    const scopes = [...new Set(input.scopes)].filter((s) =>
      API_SCOPES.includes(s),
    );
    if (!scopes.length)
      throw AppError.invalid("Choose at least one permission for the key.");
    const agentIds = [...new Set(input.agentIds ?? [])];
    for (const a of agentIds) {
      if (
        !(await this.db.get(
          "SELECT 1 AS x FROM agents WHERE id = ? AND tenant_id = ?",
          [a, input.tenantId],
        ))
      )
        throw AppError.invalid(
          "A key can only be limited to agents in the same workspace.",
        );
    }
    if (input.expiresAt && Number.isNaN(Date.parse(input.expiresAt)))
      throw AppError.invalid("The expiry date is not valid.");
    const key = `nx_live_${randomToken(32)}`;
    const id = newId("key");
    await this.db.run(
      `INSERT INTO api_keys (id, tenant_id, name, prefix, digest, scopes, agent_ids, rate_limit_per_minute, expires_at, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id,
        input.tenantId,
        name,
        `${key.slice(0, 12)}…`,
        sha256(key),
        toJson(scopes),
        toJson(agentIds),
        Math.max(1, Math.min(100_000, input.rateLimitPerMinute ?? 60)),
        input.expiresAt ?? null,
        input.createdBy ?? null,
        nowIso(),
      ],
    );
    return { key, record: await this.require(input.tenantId, id) };
  }

  /** Resolves a presented key. Revoked or expired keys stop working immediately. */
  async verify(presented: string | undefined): Promise<KeyPrincipal | null> {
    if (!presented || !KEY_PATTERN.test(presented)) return null;
    const r = await this.db.get<Row>(
      "SELECT * FROM api_keys WHERE digest = ?",
      [sha256(presented)],
    );
    if (!r || r.revoked_at) return null;
    if (r.expires_at && Date.now() > Date.parse(r.expires_at)) return null;
    const tenantActive = await this.db.get(
      "SELECT 1 AS x FROM tenants WHERE id = ? AND status = 'active'",
      [r.tenant_id],
    );
    if (!tenantActive) return null;
    const last = this.lastTouched.get(r.id) ?? 0;
    if (Date.now() - last > 30_000) {
      this.lastTouched.set(r.id, Date.now());
      await this.db.run("UPDATE api_keys SET last_used_at = ? WHERE id = ?", [
        nowIso(),
        r.id,
      ]);
    }
    return {
      kind: "api_key",
      keyId: r.id,
      tenantId: r.tenant_id,
      name: r.name,
      scopes: fromJson<ApiScope[]>(r.scopes, []),
      agentIds: fromJson<string[]>(r.agent_ids, []),
      rateLimitPerMinute: r.rate_limit_per_minute,
    };
  }

  async list(tenantId: string): Promise<ApiKeyRecord[]> {
    return (
      await this.db.all<Row>(
        "SELECT * FROM api_keys WHERE tenant_id = ? ORDER BY created_at DESC",
        [tenantId],
      )
    ).map(toRecord);
  }

  async require(tenantId: string, id: string): Promise<ApiKeyRecord> {
    const r = await this.db.get<Row>(
      "SELECT * FROM api_keys WHERE id = ? AND tenant_id = ?",
      [id, tenantId],
    );
    if (!r) throw AppError.notFound("API key");
    return toRecord(r);
  }

  async revoke(tenantId: string, id: string): Promise<void> {
    await this.require(tenantId, id);
    await this.db.run(
      "UPDATE api_keys SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND tenant_id = ?",
      [nowIso(), id, tenantId],
    );
  }

  /** Rotation = new key with the same settings, old one revoked. */
  async rotate(
    tenantId: string,
    id: string,
    by: string | null,
  ): Promise<{ key: string; record: ApiKeyRecord }> {
    const old = await this.require(tenantId, id);
    if (old.revokedAt) throw AppError.conflict("This key is already revoked.");
    return await this.db.transaction(async () => {
      const next = await this.create({
        tenantId,
        name: old.name,
        scopes: old.scopes,
        agentIds: old.agentIds,
        rateLimitPerMinute: old.rateLimitPerMinute,
        expiresAt: old.expiresAt,
        createdBy: by,
      });
      await this.revoke(tenantId, id);
      return next;
    });
  }
}

/** Whether a key may call a given agent. */
export function keyAllowsAgent(
  p: KeyPrincipal,
  agent: { id: string; tenantId: string },
): boolean {
  if (p.tenantId !== agent.tenantId) return false;
  if (!p.scopes.includes("agents.invoke")) return false;
  return p.agentIds.length === 0 || p.agentIds.includes(agent.id);
}
