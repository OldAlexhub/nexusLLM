import { afterEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { assessMemoryPair } from "../../apps/server/src/modules/memory/assessment";
import { memoryRevision } from "../../apps/server/src/modules/memory/semantic";
import * as inference from "../../apps/server/src/modules/chat/inference";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function fixture() {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Comparison scope");
  const foreign = await ctx.tenants.create("Other scope");
  const user = await ctx.identity.createUser({
    username: "compare-owner",
    displayName: "Owner",
    password: "correct horse comparison",
    platformRole: "owner",
  });
  const other = await ctx.identity.createUser({
    username: "compare-other",
    displayName: "Other",
    password: "correct horse other comparison",
    platformRole: "owner",
  });
  const add = (content: string, extras = {}) =>
    ctx.memory.add({
      tenantId: tenant.id,
      userId: user.id,
      scope: "user",
      content,
      source: "owner_entered",
      ...extras,
    });
  const left = await add("The support desk opens at 08:00 on weekdays."),
    right = await add("The support desk opens at 10:00 on weekdays.");
  const input = {
    projectId: null,
    ids: [left.id, right.id],
    revision: memoryRevision([left, right]),
  };
  const model = {
    id: "verified-model",
    name: "Fixture",
    sha256: "a".repeat(64),
    licenseVerified: true,
    kind: "chat",
    enabled: true,
  };
  vi.spyOn(ctx.chat, "chooseModel").mockResolvedValue(model as any);
  vi.spyOn(ctx.models, "workerModel").mockReturnValue(model as any);
  const preview = vi
    .spyOn(ctx.engine.pool, "preview")
    .mockResolvedValue({
      fits: true,
      plan: { ctxPerSlot: 8192, oversized: false },
      reason: null,
    } as any);
  const release = vi.fn();
  const acquire = vi
    .spyOn(ctx.engine.pool, "acquire")
    .mockResolvedValue({ ctxPerSlot: 8192, release } as any);
  const judgment = {
    relation: "conflict",
    explanation: "Different opening times for the same desk and weekdays.",
    leftQuote: "08:00",
    rightQuote: "10:00",
  };
  const response = (value: unknown) => ({
    content: JSON.stringify(value),
    finishReason: "stop",
    usage: null,
    timings: null,
    toolCalls: null,
  });
  const complete = vi
    .spyOn(inference, "complete")
    .mockResolvedValue(response(judgment));
  const run = (signal = new AbortController().signal) =>
    assessMemoryPair(ctx, tenant.id, user.id, input, signal);
  return {
    ...env,
    tenant,
    foreign,
    user,
    other,
    add,
    left,
    right,
    input,
    model,
    preview,
    acquire,
    release,
    complete,
    judgment,
    response,
    run,
  };
}

it("returns an advisory comparison tied to exact sources without retrieving or changing other facts", async () => {
  const f = await fixture();
  await f.add("UNRELATED_PRIVATE_TEXT");
  const retrieve = vi.spyOn(f.ctx.memory, "retrieve");
  const result = await f.run();
  expect(result).toMatchObject({
    relation: "conflict",
    advisory: true,
    changesApplied: false,
    sourceRevision: f.input.revision,
  });
  expect(f.release).toHaveBeenCalledTimes(1);
  expect(retrieve).not.toHaveBeenCalled();
  const messages = f.complete.mock.calls[0]![1].messages;
  expect(JSON.stringify(messages)).not.toContain("UNRELATED_PRIVATE_TEXT");
  expect(JSON.parse(messages[1]!.content)).toEqual({
    left: f.left.content,
    right: f.right.content,
  });
  expect((await f.ctx.memory.require(f.tenant.id, f.left.id)).status).toBe(
    "active",
  );
  expect(
    await f.ctx.memory.reconciliations(f.tenant.id, f.user.id, null),
  ).toEqual([]);
});

it("refuses foreign owners, workspaces, scopes, stale revisions, expired and repeated source IDs before inference", async () => {
  const f = await fixture();
  const assess = (input: typeof f.input) =>
    assessMemoryPair(
      f.ctx,
      f.tenant.id,
      f.user.id,
      input,
      new AbortController().signal,
    );
  for (const extras of [
    { userId: f.other.id },
    { tenantId: f.foreign.id },
    { scope: "organization", userId: null },
    { validUntil: "2000-01-01T00:00:00Z" },
  ]) {
    const source = await f.add("Private or expired source", extras);
    await expect(
      assess({
        ...f.input,
        ids: [f.left.id, source.id],
        revision: memoryRevision([f.left, source]),
      }),
    ).rejects.toThrow();
  }
  await expect(
    assess({ ...f.input, ids: [f.left.id, f.left.id] }),
  ).rejects.toThrow("distinct");
  await expect(
    assess({ ...f.input, revision: "0".repeat(64) }),
  ).rejects.toThrow("changed");
  expect(f.acquire).not.toHaveBeenCalled();
});

it("rejects invalid JSON, invented evidence and oversized model contexts and releases failed leases", async () => {
  const f = await fixture();
  f.complete.mockResolvedValueOnce({
    ...f.response(f.judgment),
    content: "not JSON",
  });
  await expect(f.run()).rejects.toThrow("valid comparison");
  f.complete.mockResolvedValueOnce(
    f.response({ ...f.judgment, leftQuote: "invented evidence" }),
  );
  await expect(f.run()).rejects.toThrow("exact source text");
  f.complete.mockResolvedValueOnce(
    f.response({ ...f.judgment, rightQuote: "" }),
  );
  await expect(f.run()).rejects.toThrow("exact source text");
  expect(f.release).toHaveBeenCalledTimes(3);
  f.preview.mockResolvedValue({
    fits: true,
    plan: { ctxPerSlot: 300, oversized: false },
  } as any);
  await expect(f.run()).rejects.toThrow("complete memories");
  expect(f.acquire).toHaveBeenCalledTimes(3);
  f.preview.mockResolvedValue({
    fits: true,
    plan: { ctxPerSlot: 8192, oversized: true },
  } as any);
  await expect(f.run()).rejects.toThrow("safe memory");
});

it("fences changed source text during inference and releases cancellation and concurrency guards", async () => {
  const f = await fixture();
  let started!: () => void, finish!: (value: any) => void;
  const pending = new Promise<void>((resolve) => {
    started = resolve;
  });
  f.complete.mockImplementationOnce(async () => {
    started();
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const running = f.run();
  await pending;
  await expect(f.run()).rejects.toThrow("already running");
  await f.ctx.memory.update(f.tenant.id, f.left.id, {
    content: "The desk opens at 09:00.",
  });
  finish(f.response(f.judgment));
  await expect(running).rejects.toThrow("changed");
  expect(f.release).toHaveBeenCalledTimes(1);
  const controller = new AbortController();
  controller.abort();
  await expect(f.run(controller.signal)).rejects.toThrow();
  expect(f.acquire).toHaveBeenCalledTimes(1);
});

it("requires authenticated CSRF requests and keeps private comparisons outside trusted memory", async () => {
  const f = await fixture();
  const app = await buildServer(f.ctx);
  cleanup.push(() => app.close());
  const session = await f.ctx.identity.createSession(f.user.id, f.tenant.id, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  const request = {
    method: "POST" as const,
    url: "/api/studio/memory/compare",
    payload: f.input,
    headers: { "x-nexus-llm": "studio" },
  };
  expect((await app.inject(request)).statusCode).toBe(401);
  const cookies = { nxllm_session: session.token };
  expect(
    (await app.inject({ ...request, cookies, headers: {} })).statusCode,
  ).toBe(403);
  const result = await app.inject({ ...request, cookies });
  expect(result.statusCode).toBe(200);
  expect(result.json()).toMatchObject({
    changesApplied: false,
    relation: "conflict",
  });
  const audit = await f.ctx.db.get<{ details: string }>(
    "SELECT details FROM audit_log WHERE action='memory.compare'",
  );
  expect(JSON.stringify(audit)).not.toContain("08:00");
  expect((await f.ctx.memory.require(f.tenant.id, f.right.id)).status).toBe(
    "active",
  );
});
