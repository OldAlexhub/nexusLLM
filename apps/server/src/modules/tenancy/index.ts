import type { Db } from "../db";
import { fromJson, toJson } from "../db";
import { TENANT_ROLES, type TenantRole } from "../security";
import { AppError, newId, nowIso, slugify } from "../shared";

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  kind: "owner" | "client";
  status: "active" | "suspended";
  limits: TenantLimits;
  createdAt: string;
}

/** Practical resource limits that protect the server (never licensing limits). */
export interface TenantLimits {
  maxConcurrentRequests?: number;
  maxStorageMb?: number;
}

interface Row {
  id: string;
  slug: string;
  name: string;
  kind: "owner" | "client";
  status: "active" | "suspended";
  limits: string;
  created_at: string;
}

const toTenant = (r: Row): Tenant => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  kind: r.kind,
  status: r.status,
  limits: fromJson(r.limits, {}),
  createdAt: r.created_at,
});

export class Tenants {
  constructor(private readonly db: Db) {}

  async create(
    name: string,
    kind: "owner" | "client" = "client",
  ): Promise<Tenant> {
    const clean = name.trim();
    if (!clean || clean.length > 100)
      throw AppError.invalid(
        "Give the workspace a name of up to 100 characters.",
      );
    let slug = slugify(clean, 40);
    for (
      let i = 2;
      await this.db.get("SELECT 1 AS x FROM tenants WHERE slug = ?", [slug]);
      i++
    )
      slug = `${slugify(clean, 36)}-${i}`;
    const id = newId("ten");
    await this.db.run(
      "INSERT INTO tenants (id, slug, name, kind, created_at) VALUES (?,?,?,?,?)",
      [id, slug, clean, kind, nowIso()],
    );
    return await this.require(id);
  }

  async get(id: string): Promise<Tenant | undefined> {
    const r = await this.db.get<Row>("SELECT * FROM tenants WHERE id = ?", [
      id,
    ]);
    return r ? toTenant(r) : undefined;
  }

  async require(id: string): Promise<Tenant> {
    const t = await this.get(id);
    if (!t) throw AppError.notFound("Workspace");
    return t;
  }

  async list(): Promise<Tenant[]> {
    return (
      await this.db.all<Row>(
        "SELECT * FROM tenants ORDER BY kind = 'owner' DESC, name",
      )
    ).map(toTenant);
  }

  /** Tenants a non-platform user belongs to. */
  async forUser(userId: string): Promise<(Tenant & { role: TenantRole })[]> {
    return (
      await this.db.all<Row & { role: TenantRole }>(
        "SELECT t.*, m.role FROM tenants t JOIN memberships m ON m.tenant_id = t.id WHERE m.user_id = ? ORDER BY t.name",
        [userId],
      )
    ).map((r) => ({ ...toTenant(r), role: r.role }));
  }

  async update(
    id: string,
    patch: {
      name?: string;
      status?: "active" | "suspended";
      limits?: TenantLimits;
    },
  ): Promise<Tenant> {
    const t = await this.require(id);
    if (t.kind === "owner" && patch.status === "suspended")
      throw AppError.conflict("The owner workspace can't be suspended.");
    await this.db.run(
      "UPDATE tenants SET name = ?, status = ?, limits = ? WHERE id = ?",
      [
        patch.name?.trim() || t.name,
        patch.status ?? t.status,
        toJson(patch.limits ?? t.limits),
        id,
      ],
    );
    return await this.require(id);
  }

  async addMember(
    tenantId: string,
    userId: string,
    role: TenantRole,
  ): Promise<void> {
    if (!TENANT_ROLES.includes(role)) throw AppError.invalid("Unknown role.");
    await this.require(tenantId);
    await this.db.run(
      "INSERT INTO memberships (user_id, tenant_id, role, created_at) VALUES (?,?,?,?) ON CONFLICT(user_id, tenant_id) DO UPDATE SET role = excluded.role",
      [userId, tenantId, role, nowIso()],
    );
  }

  async removeMember(tenantId: string, userId: string): Promise<void> {
    await this.db.run(
      "DELETE FROM memberships WHERE tenant_id = ? AND user_id = ?",
      [tenantId, userId],
    );
  }

  async members(tenantId: string) {
    return await this.db.all<{
      user_id: string;
      username: string;
      display_name: string;
      role: TenantRole;
      created_at: string;
    }>(
      "SELECT m.user_id, u.username, u.display_name, m.role, m.created_at FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? ORDER BY u.username",
      [tenantId],
    );
  }

  async ownerTenant(): Promise<Tenant | undefined> {
    const r = await this.db.get<Row>(
      "SELECT * FROM tenants WHERE kind = 'owner' LIMIT 1",
    );
    return r ? toTenant(r) : undefined;
  }
}

/** Key/value settings stored in the database (editable in Studio). */
export class Settings {
  constructor(private readonly db: Db) {}

  async get<T>(key: string, fallback: T): Promise<T> {
    const r = await this.db.get<{ value: string }>(
      "SELECT value FROM settings WHERE key = ?",
      [key],
    );
    return r ? fromJson<T>(r.value, fallback) : fallback;
  }

  async set(key: string, value: unknown): Promise<void> {
    await this.db.run(
      "INSERT INTO settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      [key, toJson(value), nowIso()],
    );
  }
}
