import { writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "../db";
import { AppError, newId, nowIso } from "../shared";
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  passwordProblem,
  randomToken,
  safeEqual,
  sha256,
  verifyPassword,
  type SecretBox,
} from "./crypto";
import type { PlatformRole, TenantRole } from "./rbac";
import { newTotpSecret, otpauthUri, verifyTotp } from "./totp";
import type { VerificationClock } from "./verification-clock";

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  platform_role: PlatformRole | null;
  totp_secret: string | null;
  totp_enabled: number;
  status: string;
  created_at: string;
  last_login_at: string | null;
}

export interface UserPrincipal {
  kind: "user";
  userId: string;
  username: string;
  displayName: string;
  platformRole: PlatformRole | null;
  tenantId: string;
  tenantRole: TenantRole | null;
  mfa: boolean;
  totpEnabled: boolean;
  sessionId: string;
}

const SESSION_ABSOLUTE_MS = 7 * 24 * 3600_000;
const SESSION_IDLE_MS = 24 * 3600_000;
const SETUP_CODE_TTL_MS = 24 * 3600_000;

export class Identity {
  constructor(
    private readonly db: Db,
    private readonly box: SecretBox,
    private readonly dataDir: string,
    private readonly clock: VerificationClock,
  ) {}

  // ------------------------------------------------------------------ first run

  async needsSetup(): Promise<boolean> {
    return !(await this.db.get("SELECT 1 AS x FROM users LIMIT 1"));
  }

  /**
   * Issues a one-time setup code (only while no user exists). The code is printed in the app log (visible to Nexus
   * administrators) and written to the data folder, so only someone with access to the server can create the owner.
   */
  async issueSetupCode(): Promise<string | null> {
    if (!(await this.needsSetup())) return null;
    const raw = randomToken(9)
      .replace(/[^A-Za-z0-9]/g, "")
      .slice(0, 10)
      .toUpperCase()
      .padEnd(10, "X");
    const code = `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
    await this.db.run(
      "INSERT INTO settings (key, value, updated_at) VALUES ('setup_code', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      [
        JSON.stringify({
          digest: sha256(code),
          expiresAt: Date.now() + SETUP_CODE_TTL_MS,
        }),
        nowIso(),
      ],
    );
    try {
      writeFileSync(join(this.dataDir, "setup-code.txt"), `${code}\n`, {
        mode: 0o600,
      });
    } catch {
      /* the log line is enough */
    }
    return code;
  }

  async checkSetupCode(code: string): Promise<boolean> {
    const row = await this.db.get<{ value: string }>(
      "SELECT value FROM settings WHERE key = 'setup_code'",
    );
    if (!row) return false;
    const { digest, expiresAt } = JSON.parse(row.value) as {
      digest: string;
      expiresAt: number;
    };
    return (
      Date.now() < expiresAt &&
      safeEqual(digest, sha256(code.trim().toUpperCase()))
    );
  }

  async consumeSetupCode(): Promise<void> {
    await this.db.run("DELETE FROM settings WHERE key = 'setup_code'");
    try {
      rmSync(join(this.dataDir, "setup-code.txt"), { force: true });
    } catch {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------ users

  async createUser(input: {
    username: string;
    displayName: string;
    password: string;
    platformRole: PlatformRole | null;
  }): Promise<UserRow> {
    const username = input.username.trim();
    if (!/^[A-Za-z0-9._-]{3,64}$/.test(username))
      throw AppError.invalid(
        "Usernames use 3–64 letters, digits, dots, dashes or underscores.",
      );
    const problem = passwordProblem(input.password);
    if (problem) throw AppError.invalid(problem);
    if (
      await this.db.get(
        "SELECT 1 AS x FROM users WHERE lower(username) = lower(?)",
        [username],
      )
    )
      throw AppError.conflict("That username is already taken.");
    const id = newId("usr");
    await this.db.run(
      "INSERT INTO users (id, username, display_name, password_hash, platform_role, created_at) VALUES (?,?,?,?,?,?)",
      [
        id,
        username,
        input.displayName.trim() || username,
        await hashPassword(input.password),
        input.platformRole,
        nowIso(),
      ],
    );
    return await this.requireUser(id);
  }

  async getUser(id: string): Promise<UserRow | undefined> {
    return await this.db.get<UserRow>("SELECT * FROM users WHERE id = ?", [id]);
  }

  async requireUser(id: string): Promise<UserRow> {
    const u = await this.getUser(id);
    if (!u) throw AppError.notFound("User");
    return u;
  }

  async findByUsername(username: string): Promise<UserRow | undefined> {
    return await this.db.get<UserRow>(
      "SELECT * FROM users WHERE lower(username) = lower(?)",
      [username.trim()],
    );
  }

  /** Constant-ish time credential check. */
  async verifyCredentials(
    username: string,
    password: string,
  ): Promise<UserRow | null> {
    const u = await this.findByUsername(username);
    const ok = await verifyPassword(
      password,
      u?.password_hash ?? DUMMY_PASSWORD_HASH,
    );
    return u && ok && u.status === "active" ? u : null;
  }

  async changePassword(
    userId: string,
    current: string,
    next: string,
  ): Promise<void> {
    const u = await this.requireUser(userId);
    if (!(await verifyPassword(current, u.password_hash)))
      throw AppError.invalid("Your current password is not correct.");
    const problem = passwordProblem(next);
    if (problem) throw AppError.invalid(problem);
    await this.db.run("UPDATE users SET password_hash = ? WHERE id = ?", [
      await hashPassword(next),
      userId,
    ]);
    // Sign out every other session.
    await this.db.run("DELETE FROM sessions WHERE user_id = ?", [userId]);
  }

  // ------------------------------------------------------------------ TOTP

  async beginTotp(userId: string): Promise<{ secret: string; uri: string }> {
    const u = await this.requireUser(userId);
    const secret = newTotpSecret();
    await this.db.run(
      "UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?",
      [this.box.seal(secret), userId],
    );
    return { secret, uri: otpauthUri(secret, u.username) };
  }

  async confirmTotp(userId: string, code: string): Promise<void> {
    const u = await this.requireUser(userId);
    if (!u.totp_secret)
      throw AppError.conflict("Start two-step verification setup first.");
    if (!verifyTotp(this.box.open(u.totp_secret), code, await this.clock.now()))
      throw AppError.invalid(
        "That code didn't match. Check your phone's clock and try the newest code.",
      );
    await this.db.run("UPDATE users SET totp_enabled = 1 WHERE id = ?", [
      userId,
    ]);
  }

  async disableTotp(userId: string): Promise<void> {
    await this.db.run(
      "UPDATE users SET totp_secret = NULL, totp_enabled = 0 WHERE id = ?",
      [userId],
    );
  }

  async checkTotp(u: UserRow, code: string | undefined): Promise<boolean> {
    if (!u.totp_enabled) return true;
    if (!u.totp_secret || !code || !/^\d{6}$/.test(code.replace(/\s+/g, "")))
      return false;
    const now = await this.clock.now();
    return verifyTotp(this.box.open(u.totp_secret), code, now);
  }

  // ------------------------------------------------------------------ sessions

  async createSession(
    userId: string,
    tenantId: string,
    meta: { mfa: boolean; ip: string | null; userAgent: string | null },
  ): Promise<{ token: string; expiresAt: string }> {
    const token = randomToken(32);
    const now = Date.now();
    const expiresAt = new Date(now + SESSION_ABSOLUTE_MS).toISOString();
    await this.db.run(
      "INSERT INTO sessions (id, user_id, tenant_id, mfa, created_at, expires_at, last_seen_at, ip, user_agent) VALUES (?,?,?,?,?,?,?,?,?)",
      [
        sha256(token),
        userId,
        tenantId,
        meta.mfa ? 1 : 0,
        nowIso(),
        expiresAt,
        nowIso(),
        meta.ip,
        meta.userAgent?.slice(0, 300) ?? null,
      ],
    );
    await this.db.run("UPDATE users SET last_login_at = ? WHERE id = ?", [
      nowIso(),
      userId,
    ]);
    return { token, expiresAt };
  }

  /** Resolves a session cookie to a principal (membership re-checked on every request). */
  async resolveSession(
    token: string | undefined,
  ): Promise<UserPrincipal | null> {
    if (!token || token.length > 100) return null;
    const id = sha256(token);
    const s = await this.db.get<{
      id: string;
      user_id: string;
      tenant_id: string | null;
      mfa: number;
      expires_at: string;
      last_seen_at: string;
    }>(
      "SELECT id, user_id, tenant_id, mfa, expires_at, last_seen_at FROM sessions WHERE id = ?",
      [id],
    );
    if (!s) return null;
    const now = Date.now();
    if (
      now > Date.parse(s.expires_at) ||
      now - Date.parse(s.last_seen_at) > SESSION_IDLE_MS
    ) {
      await this.db.run("DELETE FROM sessions WHERE id = ?", [id]);
      return null;
    }
    const u = await this.getUser(s.user_id);
    if (!u || u.status !== "active") return null;
    const tenant = await this.resolveTenantAccess(u, s.tenant_id);
    if (!tenant) return null;
    if (now - Date.parse(s.last_seen_at) > 60_000)
      await this.db.run("UPDATE sessions SET last_seen_at = ? WHERE id = ?", [
        nowIso(),
        id,
      ]);
    return {
      kind: "user",
      userId: u.id,
      username: u.username,
      displayName: u.display_name,
      platformRole: u.platform_role,
      tenantId: tenant.tenantId,
      tenantRole: tenant.role,
      mfa: !!s.mfa,
      totpEnabled: !!u.totp_enabled,
      sessionId: id,
    };
  }

  async switchTenant(
    sessionId: string,
    user: UserRow,
    tenantId: string,
  ): Promise<void> {
    if (!(await this.resolveTenantAccess(user, tenantId, true)))
      throw AppError.forbidden("You don't have access to that workspace.");
    await this.db.run("UPDATE sessions SET tenant_id = ? WHERE id = ?", [
      tenantId,
      sessionId,
    ]);
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.db.run("DELETE FROM sessions WHERE id = ?", [sessionId]);
  }

  /**
   * Which tenant this user may act in. Platform owners/admins may enter any active tenant; others need a membership.
   * Falls back to the user's first tenant when the requested one is no longer accessible (unless strict).
   */
  async resolveTenantAccess(
    u: UserRow,
    tenantId: string | null,
    strict = false,
  ): Promise<{ tenantId: string; role: TenantRole | null } | null> {
    if (tenantId) {
      if (u.platform_role) {
        const t = await this.db.get<{ id: string }>(
          "SELECT id FROM tenants WHERE id = ? AND status = 'active'",
          [tenantId],
        );
        if (t) return { tenantId, role: null };
      } else {
        const m = await this.db.get<{ role: TenantRole }>(
          "SELECT m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = ? AND m.tenant_id = ? AND t.status = 'active'",
          [u.id, tenantId],
        );
        if (m) return { tenantId, role: m.role };
      }
      if (strict) return null;
    }
    if (u.platform_role) {
      const t = await this.db.get<{ id: string }>(
        "SELECT id FROM tenants WHERE status = 'active' ORDER BY kind = 'owner' DESC, created_at LIMIT 1",
      );
      return t ? { tenantId: t.id, role: null } : null;
    }
    const m = await this.db.get<{ tenant_id: string; role: TenantRole }>(
      "SELECT m.tenant_id, m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = ? AND t.status = 'active' ORDER BY m.created_at LIMIT 1",
      [u.id],
    );
    return m ? { tenantId: m.tenant_id, role: m.role } : null;
  }
}
