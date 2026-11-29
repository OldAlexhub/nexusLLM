import { afterEach, expect, it, vi } from "vitest";
import { Resolver } from "node:dns/promises";
import https from "node:https";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import * as transport from "../../apps/server/src/modules/integrations/transport";
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
const input = {
  name: "Public catalogue",
  description: "Read the approved catalogue",
  endpoint: "https://api.example.com/catalog?format=json",
  queryKeys: ["q"],
  bearerToken: "example-secret-token",
  approved: true,
};
async function fixture() {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const user = await env.ctx.identity.createUser({
    username: "api-tool-owner",
    displayName: "Owner",
    password: "correct horse API integration",
    platformRole: "owner",
  });
  const other = await env.ctx.identity.createUser({
    username: "api-tool-other",
    displayName: "Other",
    password: "correct horse other integration",
    platformRole: "owner",
  });
  const tenant = await env.ctx.tenants.create("API tools"),
    second = await env.ctx.tenants.create("Other workspace");
  return { ...env, user, other, tenant, second };
}

it("rejects private, reserved, alternate-form and embedded IPv4/IPv6 destinations", () => {
  for (const address of [
    "127.0.0.1",
    "10.0.0.1",
    "100.64.0.1",
    "172.31.255.255",
    "169.254.169.254",
    "192.168.1.1",
    "0.0.0.0",
    "255.255.255.255",
    "168.63.129.16",
    "198.18.0.1",
    "::1",
    "::ffff:8.8.8.8",
    "fc00::1",
    "fe80::1",
    "2001:db8::1",
    "2002:7f00:1::",
    "3fff::1",
  ])
    expect(transport.publicAddress(address), address).toBe(false);
  for (const address of ["8.8.8.8", "1.1.1.1", "2001:4860:4860::8888"])
    expect(transport.publicAddress(address)).toBe(true);
  for (const url of [
    "http://api.example.com",
    "file:///C:/secrets",
    "https://127.1",
    "https://2130706433",
    "https://0177.0.0.1",
    "https://user:password@example.com",
    "https://example.com/#fragment",
    "https://[::ffff:127.0.0.1]",
  ])
    expect(() => transport.endpoint(url), url).toThrow();
});

it("refuses mixed public/private DNS answers and pins the checked address through connect-time lookup", async () => {
  const resolve4 = vi
    .spyOn(Resolver.prototype, "resolve4")
    .mockResolvedValue(["8.8.8.8"] as any);
  vi.spyOn(Resolver.prototype, "resolve6").mockRejectedValue(
    new Error("no AAAA"),
  );
  const lookup = await transport.publicLookup(
    "api.example.com",
    new AbortController().signal,
  );
  resolve4.mockResolvedValue(["127.0.0.1"] as any);
  const callback = vi.fn();
  (lookup as any)("api.example.com", { all: true }, callback);
  expect(callback).toHaveBeenCalledWith(null, [
    { address: "8.8.8.8", family: 4 },
  ]);
  expect(resolve4).toHaveBeenCalledTimes(1);
  resolve4.mockResolvedValue(["8.8.8.8", "10.0.0.1"] as any);
  await expect(
    transport.publicLookup("api.example.com", new AbortController().signal),
  ).rejects.toThrow(/public addresses/);
});

it("enforces HTTPS transport bounds, TLS verification, credential redaction and redirect refusal", async () => {
  vi.spyOn(Resolver.prototype, "resolve4").mockResolvedValue([
    "8.8.8.8",
  ] as any);
  vi.spyOn(Resolver.prototype, "resolve6").mockRejectedValue(
    new Error("no AAAA"),
  );
  let status = 200,
    body = Buffer.from('{"result":"example-secret-token"}'),
    headers: Record<string, string> = { "content-type": "application/json" };
  const request = vi.spyOn(https, "request").mockImplementation(((
    url: any,
    options: any,
    callback: any,
  ) => {
    expect(options).toMatchObject({
      method: "GET",
      agent: false,
      rejectUnauthorized: true,
      maxHeaderSize: 8192,
    });
    expect(options.lookup).toBeTypeOf("function");
    const req = new EventEmitter() as any;
    req.end = () =>
      queueMicrotask(() => {
        const res = new PassThrough() as any;
        res.statusCode = status;
        res.headers = headers;
        callback(res);
        if (!res.destroyed) res.end(body);
      });
    return req;
  }) as any);
  const url = transport.endpoint(input.endpoint),
    signal = new AbortController().signal;
  expect(
    (await transport.getPublicText(url, input.bearerToken, signal)).text,
  ).toBe('{"result":"[credential removed]"}');
  expect(request).toHaveBeenCalledTimes(1);
  body = Buffer.from('{"result":"\\u0065xample-secret-token"}');
  expect(
    (await transport.getPublicText(url, input.bearerToken, signal)).text,
  ).toBe('{"result":"[credential removed]"}');
  status = 302;
  headers = {
    location: "http://169.254.169.254",
    "content-type": "application/json",
  };
  await expect(transport.getPublicText(url, null, signal)).rejects.toThrow(
    /Redirects/,
  );
  expect(request).toHaveBeenCalledTimes(3);
  status = 200;
  headers = { "content-type": "text/plain" };
  body = Buffer.alloc(65537, 97);
  await expect(transport.getPublicText(url, null, signal)).rejects.toThrow(
    /64 KiB/,
  );
  body = Buffer.alloc(7000, 97);
  const shortened = await transport.getPublicText(url, null, signal);
  expect(shortened.truncated).toBe(true);
  expect(shortened.text).toHaveLength(6000);
  body = Buffer.from([255]);
  await expect(transport.getPublicText(url, null, signal)).rejects.toThrow(
    /UTF-8/,
  );
  body = Buffer.from("{}");
  headers = { "content-type": "application/json", "content-encoding": "gzip" };
  await expect(transport.getPublicText(url, null, signal)).rejects.toThrow(
    /unsupported/,
  );
});

it("stores credentials encrypted, scopes tools to their owner/workspace, validates query keys and revokes access", async () => {
  const { ctx, user, other, tenant, second } = await fixture();
  const created = await ctx.integrations.create(tenant.id, user.id, input);
  const raw = await ctx.db.get<{ credential: string }>(
    "SELECT credential FROM http_integrations WHERE id=?",
    [created.id],
  );
  expect(raw!.credential).not.toContain(input.bearerToken);
  expect(ctx.box.open(raw!.credential)).toBe(input.bearerToken);
  const listed = await ctx.integrations.list(tenant.id, user.id);
  expect(JSON.stringify(listed)).not.toContain(input.bearerToken);
  expect(JSON.stringify(listed)).not.toContain(raw!.credential);
  expect(await ctx.integrations.list(tenant.id, other.id)).toEqual([]);
  await expect(
    ctx.integrations.owned(second.id, user.id, created.id),
  ).rejects.toThrow(/not found/);
  await expect(
    ctx.integrations.owned(tenant.id, other.id, created.id),
  ).rejects.toThrow(/not found/);
  const read = vi.spyOn(transport, "getPublicText").mockResolvedValue({
    status: 200,
    bytes: 10,
    text: "catalogue",
    truncated: false,
  });
  const signal = new AbortController().signal;
  await expect(
    ctx.integrations.invoke(
      tenant.id,
      user.id,
      created.id,
      { path: "/admin" },
      signal,
    ),
  ).rejects.toThrow(/unapproved query/);
  expect(read).not.toHaveBeenCalled();
  const result = await ctx.integrations.invoke(
    tenant.id,
    user.id,
    created.id,
    { q: "approved search" },
    signal,
  );
  expect(result.text).toBe("catalogue");
  expect(read.mock.calls[0]![0].href).toBe(
    "https://api.example.com/catalog?format=json&q=approved+search",
  );
  await ctx.integrations.revoke(tenant.id, user.id, created.id);
  expect(
    (await ctx.db.get<{ credential: string | null }>(
      "SELECT credential FROM http_integrations WHERE id=?",
      [created.id],
    ))!.credential,
  ).toBeNull();
  await expect(
    ctx.integrations.invoke(tenant.id, user.id, created.id, {}, signal),
  ).rejects.toThrow(/not found/);
});

it("aborts an in-flight revoked request and enforces route authentication and CSRF", async () => {
  const { ctx, user, tenant } = await fixture();
  const created = await ctx.integrations.create(tenant.id, user.id, input);
  const app = await buildServer(ctx);
  cleanup.push(() => app.close());
  const session = await ctx.identity.createSession(user.id, tenant.id, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  expect(
    (await app.inject({ url: "/api/studio/integrations" })).statusCode,
  ).toBe(401);
  expect(
    (
      await app.inject({
        url: "/api/studio/integrations",
        method: "POST",
        cookies: { nxllm_session: session.token },
        payload: input,
      })
    ).statusCode,
  ).toBe(403);
  let started!: () => void;
  const running = new Promise<void>((resolve) => (started = resolve));
  vi.spyOn(transport, "getPublicText").mockImplementation(
    (_url, _token, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("cancelled")), {
          once: true,
        });
        started();
      }),
  );
  const pending = ctx.integrations.invoke(
    tenant.id,
    user.id,
    created.id,
    {},
    new AbortController().signal,
  );
  const expectation = expect(pending).rejects.toThrow(/cancelled, revoked/);
  await running;
  await expect(
    ctx.integrations.invoke(
      tenant.id,
      user.id,
      created.id,
      {},
      new AbortController().signal,
    ),
  ).rejects.toThrow(/already in progress/);
  await ctx.integrations.revoke(tenant.id, user.id, created.id);
  await expectation;
});

it("runs only task-approved API targets and reuses a completed observation without repeating the request", async () => {
  const { ctx, user, tenant } = await fixture();
  const approved = await ctx.integrations.create(tenant.id, user.id, input);
  const forbidden = await ctx.integrations.create(tenant.id, user.id, {
    ...input,
    name: "Other tool",
  });
  const read = vi.spyOn(transport, "getPublicText").mockResolvedValue({
    status: 200,
    bytes: 10,
    text: "approved result",
    truncated: false,
  });
  const action = (target: string) => ({
    tool: "http",
    input: '{"q":"catalogue"}',
    target,
    summary: "Read catalogue",
  });
  const actions = [
    action(forbidden.id),
    action(approved.id),
    action(approved.id),
    {
      tool: "finish",
      input: "Reported approved result",
      target: "",
      summary: "Finish",
    },
  ];
  vi.spyOn(ctx.automation as any, "generate").mockImplementation(async () => ({
    action: actions.shift(),
    tokens: 20,
  }));
  const task = await ctx.automation.create(tenant.id, user.id, {
    objective: "Look up the catalogue",
    tools: ["http"],
    integrationIds: [approved.id],
    maxSteps: 5,
  });
  for (let i = 0; i < 200; i++) {
    await ctx.jobs.tick();
    const current = await ctx.automation.require(tenant.id, task.id);
    if (current.status === "succeeded") break;
    if (current.status === "failed") throw new Error(current.error!);
    await new Promise((r) => setTimeout(r, 10));
  }
  const result = await ctx.automation.require(tenant.id, task.id);
  expect(result.status).toBe("succeeded");
  expect(result.steps.map((s) => s.status)).toEqual([
    "failed",
    "complete",
    "duplicate",
    "complete",
  ]);
  expect(read).toHaveBeenCalledTimes(1);
});
