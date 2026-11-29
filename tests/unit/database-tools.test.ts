import { afterEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import { databaseToolFixture } from "../database-tool-fixture";
import { buildServer } from "../../apps/server/src/http/server";
import {
  connectionOptions,
  lookupQuery,
  lookupSchema,
} from "../../apps/server/src/modules/database-tools/transport";
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function fixture() {
  const external = await databaseToolFixture();
  cleanup.push(external.cleanup);
  const env = await testContext();
  cleanup.push(env.cleanup);
  const user = await env.ctx.identity.createUser({
    username: "database-owner",
    displayName: "Database owner",
    password: "correct horse database tests",
    platformRole: "owner",
  });
  const tenant = await env.ctx.tenants.create("Company A");
  return { ...env, external, user, tenant };
}
it("constructs only bounded parameterized SELECTs and refuses expanded scope and unsafe connections", () => {
  const def = lookupSchema.parse({
    table: "inventory",
    columns: ["sku"],
    filterColumns: ["sku"],
    fixedFilters: { company: "A" },
  });
  const query = lookupQuery(def, { sku: "'; DROP TABLE inventory;--" });
  expect(query.text).not.toContain("DROP");
  expect(query.values).toEqual(["A", "'; DROP TABLE inventory;--"]);
  expect(() => lookupQuery(def, { company: "B" })).toThrow(/unapproved/);
  expect(() => lookupSchema.parse({ ...def, table: "x;DELETE" })).toThrow();
  expect(() =>
    lookupSchema.parse({ ...def, filterColumns: ["company"] }),
  ).toThrow();
  const own = "postgres://user:password@localhost/nexus";
  expect(() =>
    connectionOptions(
      { url: "postgres://user:secret@host/db", transport: "loopback" },
      own,
    ),
  ).toThrow(/loopback/);
  expect(() =>
    connectionOptions(
      { url: "postgres://user:secret@host/nexus", transport: "tls" },
      own,
    ),
  ).toThrow(/own database/);
  expect(() =>
    connectionOptions(
      {
        url: "postgres://user:secret@host/db?sslmode=disable",
        transport: "tls",
      },
      own,
    ),
  ).toThrow(/query options/);
});
it("reads real PostgreSQL with fixed tenant scope, encrypted credentials, least privilege and no arbitrary SQL", async () => {
  const f = await fixture(),
    { ctx, tenant, user, external } = f;
  const created = await ctx.databaseTools.create(
    tenant.id,
    user.id,
    external.input,
    AbortSignal.timeout(10000),
  );
  const stored = await ctx.db.get<{ credential: string }>(
    "SELECT credential FROM database_tools WHERE id=?",
    [created.id],
  );
  expect(stored!.credential).not.toContain(external.password);
  expect(
    JSON.stringify(await ctx.databaseTools.list(tenant.id, user.id)),
  ).not.toContain(external.password);
  const read = await ctx.databaseTools.invoke(
    tenant.id,
    user.id,
    created.id,
    { sku: "bolts" },
    AbortSignal.timeout(10000),
  );
  expect(read.rows).toEqual([{ sku: "bolts", stock: "17" }]);
  expect(read.truncated).toBe(false);
  expect(
    (
      await ctx.databaseTools.invoke(
        tenant.id,
        user.id,
        created.id,
        { sku: "'; DELETE FROM inventory;--" },
        AbortSignal.timeout(10000),
      )
    ).rows,
  ).toEqual([]);
  expect(
    (await external.source.query("SELECT COUNT(*) FROM inventory")).rows[0]
      .count,
  ).toBe("3");
  await expect(
    ctx.databaseTools.invoke(
      tenant.id,
      user.id,
      created.id,
      { company: "B" },
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow(/unapproved/);
  await expect(
    ctx.databaseTools.create(
      tenant.id,
      user.id,
      {
        ...external.input,
        lookup: { ...external.input.lookup, columns: ["secret"] },
      },
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow(/permissions/);
  await external.source.query(`GRANT INSERT ON inventory TO ${external.role}`);
  await expect(
    ctx.databaseTools.invoke(
      tenant.id,
      user.id,
      created.id,
      {},
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow(/write privileges/);
});
it("enforces owner, role, tenant, CSRF, revocation and schema identity", async () => {
  const { ctx, tenant, user, external } = await fixture();
  const created = await ctx.databaseTools.create(
    tenant.id,
    user.id,
    external.input,
    AbortSignal.timeout(10000),
  );
  const other = await ctx.identity.createUser({
    username: "other-db-owner",
    displayName: "Other",
    password: "correct horse other db user",
    platformRole: "owner",
  });
  await expect(
    ctx.databaseTools.invoke(
      tenant.id,
      other.id,
      created.id,
      {},
      AbortSignal.timeout(1000),
    ),
  ).rejects.toThrow(/not found/);
  const otherTenant = await ctx.tenants.create("Other");
  await expect(
    ctx.databaseTools.invoke(
      otherTenant.id,
      user.id,
      created.id,
      {},
      AbortSignal.timeout(1000),
    ),
  ).rejects.toThrow(/not found/);
  await ctx.db.run("UPDATE users SET platform_role=NULL WHERE id=?", [
    other.id,
  ]);
  await expect(ctx.databaseTools.list(tenant.id, other.id)).rejects.toThrow(
    /administrator/,
  );
  const app = await buildServer(ctx);
  cleanup.push(() => app.close());
  const session = await ctx.identity.createSession(user.id, tenant.id, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  expect(
    (await app.inject({ url: "/api/studio/database-tools" })).statusCode,
  ).toBe(401);
  expect(
    (
      await app.inject({
        url: `/api/studio/database-tools/${created.id}/test`,
        method: "POST",
        cookies: { nxllm_session: session.token },
        payload: {},
      })
    ).statusCode,
  ).toBe(403);
  await external.source.query(
    "ALTER TABLE inventory ALTER COLUMN stock TYPE bigint",
  );
  await expect(
    ctx.databaseTools.invoke(
      tenant.id,
      user.id,
      created.id,
      {},
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow(/schema changed/);
  await ctx.databaseTools.revoke(tenant.id, user.id, created.id);
  await expect(
    ctx.databaseTools.invoke(
      tenant.id,
      user.id,
      created.id,
      {},
      AbortSignal.timeout(1000),
    ),
  ).rejects.toThrow(/not found/);
  expect(
    (
      await ctx.db.get<{ credential: string | null }>(
        "SELECT credential FROM database_tools WHERE id=?",
        [created.id],
      )
    )?.credential,
  ).toBeNull();
});
it("cancels an active database read and refuses simultaneous operations", async () => {
  const { ctx, tenant, user, external } = await fixture();
  const created = await ctx.databaseTools.create(
    tenant.id,
    user.id,
    external.input,
    AbortSignal.timeout(10000),
  );
  await external.source.query("BEGIN");
  await external.source.query("LOCK TABLE inventory IN ACCESS EXCLUSIVE MODE");
  const controller = new AbortController();
  const pending = ctx.databaseTools.invoke(
    tenant.id,
    user.id,
    created.id,
    {},
    controller.signal,
  );
  const check = expect(pending).rejects.toThrow();
  await new Promise((resolve) => setTimeout(resolve, 50));
  await expect(
    ctx.databaseTools.invoke(
      tenant.id,
      user.id,
      created.id,
      {},
      AbortSignal.timeout(1000),
    ),
  ).rejects.toThrow(/already active/);
  controller.abort();
  await check;
  await external.source.query("ROLLBACK");
  expect(
    (
      await ctx.databaseTools.invoke(
        tenant.id,
        user.id,
        created.id,
        {},
        AbortSignal.timeout(10000),
      )
    ).rows,
  ).toHaveLength(2);
});
it("executes only task-selected lookups and reuses completed observations", async () => {
  const { ctx, tenant, user, external } = await fixture();
  const selected = await ctx.databaseTools.create(
    tenant.id,
    user.id,
    external.input,
    AbortSignal.timeout(10000),
  );
  const other = await ctx.databaseTools.create(
    tenant.id,
    user.id,
    { ...external.input, name: "Unselected" },
    AbortSignal.timeout(10000),
  );
  const invoke = vi.spyOn(ctx.databaseTools, "invoke");
  const action = (target: string) => ({
    tool: "database",
    target,
    input: '{"sku":"bolts"}',
    summary: "Read stock",
  });
  const actions = [
    action(other.id),
    action(selected.id),
    action(selected.id),
    { tool: "finish", target: "", input: "Stock is 17", summary: "Report" },
  ];
  vi.spyOn(ctx.automation as any, "generate").mockImplementation(async () => ({
    action: actions.shift(),
    tokens: 20,
  }));
  await expect(
    ctx.automation.create(tenant.id, user.id, {
      objective: "Read stock",
      tools: ["database"],
    }),
  ).rejects.toThrow(/Select an approved database/);
  const run = await ctx.automation.create(tenant.id, user.id, {
    objective: "Read stock",
    tools: ["database"],
    databaseToolIds: [selected.id],
    maxSteps: 5,
  });
  for (let i = 0; i < 200; i++) {
    await ctx.jobs.tick();
    const current = await ctx.automation.require(tenant.id, run.id);
    if (current.status === "succeeded") break;
    if (current.status === "failed") throw new Error(current.error!);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const result = await ctx.automation.require(tenant.id, run.id);
  expect(result.status).toBe("succeeded");
  expect(result.steps.map((s) => s.status)).toEqual([
    "failed",
    "complete",
    "duplicate",
    "complete",
  ]);
  expect(invoke).toHaveBeenCalledTimes(1);
});
