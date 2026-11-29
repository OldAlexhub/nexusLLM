import { afterEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.restoreAllMocks();
});

async function fixture() {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const { ctx } = env;
  await ctx.jobs.stop();
  const tenant = await ctx.tenants.create("Task company");
  await ctx.db.run(
    "INSERT INTO models (id,name,kind,file_path,file_size,created_at) VALUES (?,?,?,?,?,?)",
    [
      "task-model",
      "Task model",
      "chat",
      "unit-only-model",
      1,
      new Date().toISOString(),
    ],
  );
  const draft = await ctx.agents.create(
    tenant.id,
    {
      name: "Task specialist",
      config: {
        instructions: "Original published instructions",
        modelId: "task-model",
      },
    },
    null,
  );
  const { agent } = await ctx.agents.publish(
    tenant.id,
    draft.id,
    "Initial version",
    null,
  );
  const created = await ctx.apiKeys.create({
    tenantId: tenant.id,
    name: "Client A",
    scopes: ["agents.invoke", "tasks"],
    agentIds: [agent.id],
  });
  const key = (await ctx.apiKeys.verify(created.key))!;
  const app = await buildServer(ctx);
  cleanup.push(() => app.close());
  const base = `/agents/${agent.slug}/v1`;
  const request = (
    method: "POST" | "GET" | "DELETE",
    path: string,
    payload?: unknown,
    rawKey = created.key,
    headers: Record<string, string> = {},
  ) =>
    app.inject({
      method,
      url: base + path,
      headers: { authorization: `Bearer ${rawKey}`, ...headers },
      ...(payload === undefined ? {} : { payload: payload as any }),
    });
  return { ...env, tenant, agent, key, app, request, rawKey: created.key };
}

it("enforces API scopes, key and workspace privacy, atomic idempotency, queue bounds and frozen configuration", async () => {
  const { ctx, tenant, agent, key, request } = await fixture();
  const other = await ctx.apiKeys.create({
    tenantId: tenant.id,
    name: "Client B",
    scopes: ["agents.invoke", "tasks"],
    agentIds: [agent.id],
  });
  const limited = await ctx.apiKeys.create({
    tenantId: tenant.id,
    name: "Chat only",
    scopes: ["agents.invoke"],
    agentIds: [agent.id],
  });
  expect(
    (await request("POST", "/tasks", { input: "hello" }, limited.key))
      .statusCode,
  ).toBe(403);
  expect(
    (await request("POST", "/tasks", { input: "hello", tools: ["shell"] }))
      .statusCode,
  ).toBe(400);
  const submissions = await Promise.all(
    [1, 2].map(() =>
      request("POST", "/tasks", { input: "Private question" }, undefined, {
        "idempotency-key": "request-1",
      }),
    ),
  );
  expect(submissions.map((r) => r.statusCode)).toEqual([202, 202]);
  const task = submissions[0]!.json();
  expect(task.id).toBe(submissions[1]!.json().id);
  expect(submissions[0]!.headers["cache-control"]).toBe("no-store");
  expect(task).not.toHaveProperty("config");
  expect(task).not.toHaveProperty("request");
  expect(
    (
      await request(
        "POST",
        "/tasks",
        { input: "Different question" },
        undefined,
        { "idempotency-key": "request-1" },
      )
    ).statusCode,
  ).toBe(409);
  expect(
    (await request("GET", `/tasks/${task.id}`, undefined, other.key))
      .statusCode,
  ).toBe(404);
  expect(
    (await request("GET", "/tasks", undefined, other.key)).json().data,
  ).toEqual([]);
  expect(
    (await request("POST", `/tasks/${task.id}/cancel`, {}, other.key))
      .statusCode,
  ).toBe(404);
  expect(
    (await request("DELETE", `/tasks/${task.id}`, undefined, other.key))
      .statusCode,
  ).toBe(404);
  const foreignTenant = await ctx.tenants.create("Foreign company");
  const foreign = await ctx.apiKeys.create({
    tenantId: foreignTenant.id,
    name: "Foreign client",
    scopes: ["agents.invoke", "tasks"],
  });
  expect(
    (await request("GET", `/tasks/${task.id}`, undefined, foreign.key))
      .statusCode,
  ).toBe(404);
  await expect(
    ctx.db.run("UPDATE specialist_tasks SET tenant_id=? WHERE job_id=?", [
      foreignTenant.id,
      task.id,
    ]),
  ).rejects.toThrow(/foreign key/i);
  expect(
    await ctx.jobs.list({ tenantId: tenant.id, privateUserId: "studio-user" }),
  ).toEqual([]);
  await ctx.agents.update(tenant.id, agent.id, {
    config: { instructions: "New draft" },
  });
  await ctx.agents.publish(tenant.id, agent.id, "New version", null);
  const stored = await ctx.db.get<{ config: string }>(
    "SELECT config FROM specialist_tasks WHERE job_id=?",
    [task.id],
  );
  expect(JSON.parse(stored!.config)).toMatchObject({
    instructions: "Original published instructions",
    modelId: "task-model",
  });
  expect(
    (
      await request(
        "POST",
        "/tasks",
        { input: "Private question" },
        undefined,
        { "idempotency-key": "request-1" },
      )
    ).json().version,
  ).toBe(1);
  for (let i = 0; i < 3; i++)
    expect(
      (await request("POST", "/tasks", { input: `queued ${i}` })).statusCode,
    ).toBe(202);
  expect(
    (await request("POST", "/tasks", { input: "too many" })).statusCode,
  ).toBe(429);
  expect((await request("DELETE", `/tasks/${task.id}`)).statusCode).toBe(409);
  expect(
    (await request("POST", `/tasks/${task.id}/cancel`, {})).json().status,
  ).toBe("cancelled");
  expect((await request("DELETE", `/tasks/${task.id}`)).statusCode).toBe(200);
  expect((await ctx.specialistTasks.list(key, agent.id)).data).toHaveLength(3);
});

it("recovers a completed checkpoint without repeating inference or usage accounting", async () => {
  const { ctx, key, agent } = await fixture();
  const answer = vi
    .spyOn(ctx.specialistTasks as any, "answer")
    .mockResolvedValue({
      output: "Verified answer",
      citations: [],
      usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
      model: "task-model",
      adapter_id: null,
      finish_reason: "stop",
    });
  const task = await ctx.specialistTasks.create(key, agent.id, {
    input: "Question",
  });
  ctx.jobs.start(25);
  await vi.waitFor(
    async () =>
      expect(
        (await ctx.specialistTasks.get(key, agent.id, task.id)).status,
      ).toBe("succeeded"),
    { timeout: 5000 },
  );
  await ctx.db.run(
    "UPDATE jobs SET status='queued',result=NULL,finished_at=NULL WHERE id=?",
    [task.id],
  );
  await ctx.jobs.tick();
  await vi.waitFor(
    async () =>
      expect(
        (await ctx.specialistTasks.get(key, agent.id, task.id)).status,
      ).toBe("succeeded"),
    { timeout: 5000 },
  );
  expect(answer).toHaveBeenCalledTimes(1);
  expect(
    (await ctx.specialistTasks.get(key, agent.id, task.id)).result,
  ).toMatchObject({ output: "Verified answer" });
  expect(
    await ctx.db.all(
      "SELECT id FROM usage_events WHERE api_key_id=? AND endpoint='specialist.tasks'",
      [key.keyId],
    ),
  ).toHaveLength(1);
  expect((await ctx.audit.verify()).ok).toBe(true);
});

it("cancels running work, aborts on key revocation, and refuses expired queued work before inference", async () => {
  const { ctx, key, agent, tenant } = await fixture();
  const answer = vi
    .spyOn(ctx.specialistTasks as any, "answer")
    .mockImplementation(async (...args: unknown[]) => {
      const signal = args[3] as AbortSignal;
      signal.throwIfAborted();
      return new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        }),
      );
    });
  const task = await ctx.specialistTasks.create(key, agent.id, {
    input: "Slow question",
  });
  ctx.jobs.start(25);
  await vi.waitFor(() => expect(answer).toHaveBeenCalledTimes(1));
  await ctx.specialistTasks.cancel(key, agent.id, task.id);
  await vi.waitFor(async () =>
    expect((await ctx.jobs.require(task.id)).status).toBe("cancelled"),
  );
  expect(
    (await ctx.specialistTasks.get(key, agent.id, task.id)).result,
  ).toBeNull();
  const revoked = await ctx.specialistTasks.create(key, agent.id, {
    input: "Revoke while running",
  });
  await vi.waitFor(() => expect(answer).toHaveBeenCalledTimes(2));
  await ctx.apiKeys.revoke(tenant.id, key.keyId);
  await vi.waitFor(
    async () =>
      expect((await ctx.jobs.require(revoked.id)).status).toBe("failed"),
    { timeout: 4000 },
  );
  expect((await ctx.jobs.require(revoked.id)).error).toMatch(/revoked/);
  await expect(
    ctx.specialistTasks.get(key, agent.id, revoked.id),
  ).rejects.toThrow(/revoked/);
  await ctx.jobs.stop();
  const fresh = await ctx.apiKeys.create({
    tenantId: tenant.id,
    name: "Fresh client",
    scopes: ["agents.invoke", "tasks"],
    agentIds: [agent.id],
  });
  const nextKey = (await ctx.apiKeys.verify(fresh.key))!;
  const expired = await ctx.specialistTasks.create(nextKey, agent.id, {
    input: "Expired in the queue",
    timeout_seconds: 30,
  });
  await ctx.db.run("UPDATE specialist_tasks SET created_at=? WHERE job_id=?", [
    new Date(Date.now() - 60000).toISOString(),
    expired.id,
  ]);
  ctx.jobs.start(25);
  await vi.waitFor(async () =>
    expect((await ctx.jobs.require(expired.id)).status).toBe("failed"),
  );
  expect((await ctx.jobs.require(expired.id)).error).toMatch(/deadline/);
  expect(answer).toHaveBeenCalledTimes(2);
});

it("rechecks a specialist's publication before starting queued inference", async () => {
  const { ctx, key, agent, tenant } = await fixture();
  const answer = vi.spyOn(ctx.specialistTasks as any, "answer");
  const task = await ctx.specialistTasks.create(key, agent.id, {
    input: "Queued before unpublishing",
  });
  await expect(ctx.chat.chooseModel("missing-model")).rejects.toThrow(
    /missing or disabled/,
  );
  await ctx.models.setEnabled("task-model", false);
  await expect(ctx.chat.chooseModel("task-model")).rejects.toThrow(
    /missing or disabled/,
  );
  await ctx.models.setEnabled("task-model", true);
  await ctx.agents.unpublish(tenant.id, agent.id);
  ctx.jobs.start(25);
  await vi.waitFor(async () =>
    expect((await ctx.jobs.require(task.id)).status).toBe("failed"),
  );
  expect(answer).not.toHaveBeenCalled();
  expect((await ctx.jobs.require(task.id)).error).toMatch(
    /Published specialist/,
  );
});
