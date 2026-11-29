import { afterEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import { mcpFixture } from "../mcp-fixture";
import {
  McpConnection,
  mcpFetch,
} from "../../apps/server/src/modules/mcp/transport";
import { schemaValidator } from "../../apps/server/src/modules/mcp/schema";
import { toolDefinition } from "../../apps/server/src/modules/mcp";
import { buildServer } from "../../apps/server/src/http/server";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.restoreAllMocks();
});
const signal = () => new AbortController().signal;
async function fixture(json = false) {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const remote = await mcpFixture(env.dir, json);
  cleanup.push(remote.close);
  const { ctx } = env;
  const user = await ctx.identity.createUser({
    username: "mcp-owner",
    displayName: "Owner",
    password: "correct horse MCP fixture",
    platformRole: "owner",
  });
  const other = await ctx.identity.createUser({
    username: "mcp-other",
    displayName: "Other",
    password: "correct horse other fixture",
    platformRole: "owner",
  });
  const tenant = await ctx.tenants.create("MCP"),
    foreign = await ctx.tenants.create("Foreign");
  const saved = await ctx.mcp.create(
    tenant.id,
    user.id,
    {
      name: "Fixture MCP",
      endpoint: remote.url,
      bearerToken: "fixture-secret-token",
      confirm: true,
    },
    signal(),
  );
  const server = (await ctx.mcp.list(tenant.id, user.id))[0]!;
  const tool = server.tools.find((t) => t.name === "support_window")!;
  const approve = () =>
    ctx.mcp.approve(tenant.id, user.id, saved.id, {
      tools: [{ id: tool.id, definitionHash: tool.definition_hash }],
      confirmReadOnly: true,
    });
  return {
    ...env,
    remote,
    user,
    other,
    tenant,
    foreign,
    server,
    tool,
    approve,
  };
}

it.each([false, true])(
  "uses real MCP SDK lifecycle, session headers and %s JSON responses over verified TLS",
  async (json) => {
    const f = await fixture(json);
    const { ctx, user, tenant, server, tool } = f;
    expect(f.remote.state.calls).toBe(0);
    expect(server.tools).toHaveLength(3);
    expect(
      server.tools.find((t) => t.name === "delete_records")?.supported,
    ).toBe(0);
    await expect(
      ctx.mcp.invoke(tenant.id, user.id, tool.id, {}, signal()),
    ).rejects.toThrow(/not found/);
    await f.approve();
    const result = await ctx.mcp.invoke(
      tenant.id,
      user.id,
      tool.id,
      {},
      signal(),
    );
    expect(result.text).toContain('"supportWindowDays":30');
    expect(f.remote.state.calls).toBe(1);
    expect(
      f.remote.state.headers
        .filter((h) => h.method === "POST")
        .every((h) => h.authorized),
    ).toBe(true);
    expect(f.remote.state.headers.some((h) => h.session && h.protocol)).toBe(
      true,
    );
    expect(
      f.remote.state.headers.filter((h) => h.method === "DELETE"),
    ).toHaveLength(2);
    const credential = await ctx.db.get<{ credential: string }>(
      "SELECT credential FROM mcp_servers WHERE id=?",
      [server.id],
    );
    expect(credential!.credential).not.toContain("fixture-secret-token");
    expect(ctx.box.open(credential!.credential)).toBe("fixture-secret-token");
    expect(
      JSON.stringify(await ctx.mcp.list(tenant.id, user.id)),
    ).not.toContain("fixture-secret-token");
  },
);

it("isolates discovery, approval and invocation, rejects stale reviews and clears revoked credentials", async () => {
  const f = await fixture();
  const { ctx, user, tenant, foreign, other, server, tool } = f;
  expect(await ctx.mcp.list(tenant.id, other.id)).toEqual([]);
  for (const [t, u] of [
    [tenant.id, other.id],
    [foreign.id, user.id],
  ]) {
    await expect(ctx.mcp.owned(t!, u!, tool.id, false)).rejects.toThrow(
      /not found/,
    );
    await expect(
      ctx.mcp.approve(t!, u!, server.id, { tools: [], confirmReadOnly: true }),
    ).rejects.toThrow(/not found/);
  }
  await expect(
    ctx.mcp.approve(tenant.id, user.id, server.id, {
      tools: [{ id: tool.id, definitionHash: "a".repeat(64) }],
      confirmReadOnly: true,
    }),
  ).rejects.toThrow(/changed or is unsupported/);
  const write = server.tools.find((t) => t.name === "delete_records")!;
  await expect(
    ctx.mcp.approve(tenant.id, user.id, server.id, {
      tools: [{ id: write.id, definitionHash: write.definition_hash }],
      confirmReadOnly: true,
    }),
  ).rejects.toThrow(/unsupported/);
  await f.approve();
  const app = await buildServer(ctx);
  cleanup.push(() => app.close());
  const session = await ctx.identity.createSession(user.id, tenant.id, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  expect((await app.inject({ url: "/api/studio/mcp" })).statusCode).toBe(401);
  expect(
    (
      await app.inject({
        method: "POST",
        url: `/api/studio/mcp/tools/${tool.id}/test`,
        cookies: { nxllm_session: session.token },
        payload: { arguments: {}, confirm: true },
      })
    ).statusCode,
  ).toBe(403);
  await ctx.mcp.revoke(tenant.id, user.id, server.id);
  expect(
    (await ctx.db.get<{ credential: string | null }>(
      "SELECT credential FROM mcp_servers WHERE id=?",
      [server.id],
    ))!.credential,
  ).toBeNull();
  await expect(
    ctx.mcp.invoke(tenant.id, user.id, tool.id, {}, signal()),
  ).rejects.toThrow(/not found/);
});

it("refuses changed definitions and invalid arguments before calling tools, and cancels revoked reads", async () => {
  const f = await fixture();
  const { ctx, user, tenant, tool } = f;
  await f.approve();
  await expect(
    ctx.mcp.invoke(tenant.id, user.id, tool.id, { unwanted: true }, signal()),
  ).rejects.toThrow(/input schema/);
  f.remote.state.descriptions = "Changed remote behavior";
  await expect(
    ctx.mcp.invoke(tenant.id, user.id, tool.id, {}, signal()),
  ).rejects.toThrow(/definition changed/);
  expect(f.remote.state.calls).toBe(0);
  f.remote.state.descriptions = tool.definition.description!;
  f.remote.state.mode = "slow";
  const pending = ctx.mcp.invoke(tenant.id, user.id, tool.id, {}, signal());
  const expectation = expect(pending).rejects.toThrow(/cancelled|not found/);
  await vi.waitFor(() => expect(f.remote.state.calls).toBe(1));
  await expect(
    ctx.mcp.invoke(tenant.id, user.id, tool.id, {}, signal()),
  ).rejects.toThrow(/already running/);
  await ctx.mcp.revoke(tenant.id, user.id, f.server.id);
  await expectation;
});

it("rejects redirects, oversized responses and private destinations without passing credentials elsewhere", async () => {
  const f = await fixture();
  for (const mode of ["redirect", "oversize"]) {
    f.remote.state.mode = mode;
    const client = new McpConnection(
      f.remote.url,
      "fixture-secret-token",
      signal(),
    );
    try {
      await expect(client.open()).rejects.toThrow(/unsupported|refused/);
    } finally {
      await client.close();
    }
  }
  const fetch = mcpFetch(
    new URL("https://public.example/mcp"),
    "private-credential",
    signal(),
  );
  await expect(
    fetch("https://elsewhere.example/mcp", { method: "POST", body: "{}" }),
  ).rejects.toThrow(/another endpoint/);
  await expect(
    fetch("https://public.example/mcp", {
      method: "POST",
      body: "x".repeat(16385),
    }),
  ).rejects.toThrow(/16 KiB/);
  const privateClient = new McpConnection(
    "https://private.example/mcp",
    null,
    signal(),
  );
  // Existing shared DNS protections are separately tested against mixed public/private answers.
  expect(
    () => new McpConnection("https://127.0.0.1/mcp", null, signal()),
  ).toThrow(/private/);
  await privateClient.close();
});

it("validates bounded schemas without compiling regexes, following references, or accepting deep inputs", () => {
  const validate = schemaValidator({
    type: "object",
    properties: {
      query: { type: "string", minLength: 1, maxLength: 5 },
      count: { type: "integer", minimum: 1, maximum: 3 },
    },
    required: ["query"],
    additionalProperties: false,
  });
  expect(validate({ query: "read", count: 2 })).toBe(true);
  for (const value of [
    {},
    { query: "too long" },
    { query: "ok", extra: true },
    { query: "ok", count: 1.2 },
    { query: "ok", count: 9 },
  ])
    expect(validate(value)).toBe(false);
  for (const schema of [
    { $ref: "https://untrusted/schema" },
    { pattern: "(a+)+$" },
    { type: "unknown" },
    { required: "oops" },
  ])
    expect(() => schemaValidator(schema)).toThrow(/unsupported/);
  let deep: any = {};
  for (let i = 0; i < 20; i++) deep = { nested: deep };
  expect(schemaValidator({})(deep)).toBe(false);
  expect(() => schemaValidator({ const: deep })).toThrow();
  expect(
    schemaValidator({ oneOf: [{ type: "number" }, { type: "integer" }] })(3),
  ).toBe(false);
  expect(
    toolDefinition({
      name: "write",
      inputSchema: { type: "object" },
      annotations: { readOnlyHint: false },
    }).supported,
  ).toBe(false);
});

it("enforces task-selected MCP tools and never repeats a completed read observation", async () => {
  const f = await fixture();
  const { ctx, user, tenant, tool } = f;
  await f.approve();
  const action = (target: string) => ({
    tool: "mcp",
    input: "{}",
    target,
    summary: "Read support window",
  });
  const actions = [
    action("unapproved"),
    action(tool.id),
    action(tool.id),
    {
      tool: "finish",
      input: "Support window: 30 days",
      target: "",
      summary: "Report",
    },
  ];
  vi.spyOn(ctx.automation as any, "generate").mockImplementation(async () => ({
    action: actions.shift(),
    tokens: 20,
  }));
  const task = await ctx.automation.create(tenant.id, user.id, {
    objective: "Read the support window",
    tools: ["mcp"],
    mcpToolIds: [tool.id],
    maxSteps: 5,
  });
  await vi.waitFor(
    async () => {
      await ctx.jobs.tick();
      expect((await ctx.automation.require(tenant.id, task.id)).status).toBe(
        "succeeded",
      );
    },
    { timeout: 10000 },
  );
  const run = await ctx.automation.require(tenant.id, task.id);
  expect(run.steps.map((s) => s.status)).toEqual([
    "failed",
    "complete",
    "duplicate",
    "complete",
  ]);
  expect(f.remote.state.calls).toBe(1);
});
