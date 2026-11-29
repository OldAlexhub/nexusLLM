import { testDatabase } from "../database";
import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { Db, schemaMigrations } from "../../apps/server/src/modules/db";
import {
  ApiKeys,
  AuditLog,
  base32Encode,
  can,
  hashPassword,
  keyAllowsAgent,
  LoginGuard,
  RateLimiter,
  SecretBox,
  totpCode,
  verifyPassword,
  verifyTotp,
} from "../../apps/server/src/modules/security";
import { Tenants } from "../../apps/server/src/modules/tenancy";

const dbs: Db[] = [];
async function memDb() {
  const { db } = await testDatabase(false);
  await db.migrate(schemaMigrations);
  dbs.push(db);
  return db;
}
afterEach(
  async () =>
    await Promise.all(dbs.splice(0).map(async (d) => await d.close())),
);

describe("passwords", () => {
  it("hashes with scrypt and verifies", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h.startsWith("scrypt$32768$8$1$")).toBe(true);
    expect(await verifyPassword("correct horse battery", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
    expect(await hashPassword("correct horse battery")).not.toBe(h); // salted
  });
});

describe("TOTP (RFC 6238)", () => {
  // RFC 6238 Appendix B SHA-1 test vector: secret "12345678901234567890", T = 59 s → 94287082 (last 6 digits 287082).
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  it("matches the RFC test vector", () => {
    expect(totpCode(secret, 59_000)).toBe("287082");
    expect(totpCode(secret, 1111111109_000)).toBe("081804");
  });
  it("accepts ±1 step and rejects others", () => {
    const now = 1_700_000_000_000;
    expect(verifyTotp(secret, totpCode(secret, now - 30_000), now)).toBe(true);
    expect(verifyTotp(secret, totpCode(secret, now - 90_000), now)).toBe(false);
    expect(verifyTotp(secret, "abc", now)).toBe(false);
  });
});

describe("secret box", () => {
  it("round-trips and detects tampering", () => {
    const box = new SecretBox(randomBytes(32));
    const sealed = box.seal("top secret");
    expect(box.open(sealed)).toBe("top secret");
    const parts = sealed.split(".");
    parts[3] = Buffer.from(
      "x" + Buffer.from(parts[3]!, "base64url").toString("latin1"),
    ).toString("base64url");
    expect(() => box.open(parts.join("."))).toThrow();
    expect(() => new SecretBox(randomBytes(32)).open(sealed)).toThrow();
  });
});

describe("API keys", () => {
  it("stores only a digest, scopes keys to tenant and agents, revokes and expires", async () => {
    const db = await memDb();
    const tenants = new Tenants(db);
    const a = await tenants.create("ABC Company");
    const b = await tenants.create("XYZ Ltd");
    await db.run(
      "INSERT INTO agents (id, tenant_id, slug, name, draft, created_at, updated_at) VALUES ('agt_a','" +
        a.id +
        "','abc','ABC','{}','t','t')",
    );
    await db.run(
      "INSERT INTO agents (id, tenant_id, slug, name, draft, created_at, updated_at) VALUES ('agt_b','" +
        b.id +
        "','xyz','XYZ','{}','t','t')",
    );
    const keys = new ApiKeys(db);
    const { key, record } = await keys.create({
      tenantId: a.id,
      name: "support",
      scopes: ["agents.invoke"],
      agentIds: ["agt_a"],
    });
    expect(key).toMatch(/^nx_live_[A-Za-z0-9_-]{43}$/);
    const raw = (await db.get<{ digest: string; prefix: string }>(
      "SELECT digest, prefix FROM api_keys WHERE id = ?",
      [record.id],
    ))!;
    expect(raw.digest).not.toContain(key.slice(8));
    expect(raw.prefix.length).toBeLessThan(20);

    const p = (await keys.verify(key))!;
    expect(p.tenantId).toBe(a.id);
    expect(keyAllowsAgent(p, { id: "agt_a", tenantId: a.id })).toBe(true);
    expect(keyAllowsAgent(p, { id: "agt_b", tenantId: b.id })).toBe(false);
    await expect(
      async () =>
        await keys.create({
          tenantId: a.id,
          name: "x",
          scopes: ["agents.invoke"],
          agentIds: ["agt_b"],
        }),
    ).rejects.toThrow(/same workspace/);

    await keys.revoke(a.id, record.id);
    expect(await keys.verify(key)).toBeNull();

    const exp = await keys.create({
      tenantId: a.id,
      name: "old",
      scopes: ["agents.invoke"],
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(await keys.verify(exp.key)).toBeNull();
    expect(await keys.verify("nx_live_" + "A".repeat(43))).toBeNull();
    expect(await keys.verify("not a key")).toBeNull();
  });

  it("stops working when the tenant is suspended; rotation revokes the old key", async () => {
    const db = await memDb();
    const tenants = new Tenants(db);
    const t = await tenants.create("Client");
    const keys = new ApiKeys(db);
    const { key, record } = await keys.create({
      tenantId: t.id,
      name: "k",
      scopes: ["agents.invoke"],
    });
    const rotated = await keys.rotate(t.id, record.id, null);
    expect(await keys.verify(key)).toBeNull();
    expect(await keys.verify(rotated.key)).not.toBeNull();
    await tenants.update(t.id, { status: "suspended" });
    expect(await keys.verify(rotated.key)).toBeNull();
  });
});

describe("audit log", () => {
  it("chains entries and detects edits", async () => {
    const db = await memDb();
    const audit = new AuditLog(db);
    for (let i = 0; i < 5; i++)
      await audit.record({
        actor: { type: "system" },
        action: `test.${i}`,
        details: { i },
      });
    expect(await audit.verify()).toEqual({
      ok: true,
      brokenAt: null,
      count: 5,
    });
    await db.run("UPDATE audit_log SET details = '{\"i\":99}' WHERE seq = 3");
    expect(await audit.verify()).toMatchObject({ ok: false, brokenAt: 3 });
  });
});

describe("rbac, rate limits, login guard", () => {
  it("applies roles", () => {
    expect(can("owner", null, "platform.manage")).toBe(true);
    expect(can("admin", null, "platform.manage")).toBe(false);
    expect(can("admin", null, "models.manage")).toBe(true);
    expect(can(null, "client_admin", "models.manage")).toBe(false);
    expect(can(null, "client_admin", "keys.manage")).toBe(true);
    expect(can(null, "member", "agents.write")).toBe(false);
    expect(can(null, "api_consumer", "chat.use")).toBe(false);
    expect(can(null, null, "chat.use")).toBe(false);
  });
  it("limits requests per minute", () => {
    const r = new RateLimiter();
    const t = 1_000_000;
    for (let i = 0; i < 3; i++) expect(r.take("k", 3, 1, t)).toBe(0);
    expect(r.take("k", 3, 1, t)).toBeGreaterThan(0);
    expect(r.take("k", 3, 1, t + 20_001)).toBe(0);
  });
  it("throttles repeated failed sign-ins", () => {
    const g = new LoginGuard();
    for (let i = 0; i < 5; i++) g.fail("owner", "1.2.3.4", 1000);
    expect(g.check("owner", "1.2.3.4", 2000).allowed).toBe(false);
    expect(g.check("owner", "5.6.7.8", 2000).allowed).toBe(true);
    expect(g.check("owner", "1.2.3.4", 1000 + 15 * 60_000 + 1).allowed).toBe(
      true,
    );
  });
});
