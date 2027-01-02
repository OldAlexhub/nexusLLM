import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import {
  routingOptions,
  selectMeasuredModel,
  workspaceChoice,
} from "../../apps/server/src/modules/evaluation/routing";
import { buildServer } from "../../apps/server/src/http/server";
import { verifiedIdentity } from "../../apps/server/src/modules/models/identity";
import type { WorkerModel } from "../../apps/server/src/modules/engine";
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function fixture() {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const { ctx } = env;
  const user = await ctx.identity.createUser({
    username: "routing",
    displayName: "Router",
    password: "correct horse routing fixture",
    platformRole: "owner",
  });
  const tenant = await ctx.tenants.create("Routing fixture");
  for (const id of ["precise", "fast"]) {
    const bytes = Buffer.from(id),
      path = join(env.dir, id + ".gguf");
    writeFileSync(path, bytes);
    await ctx.db.run(
      "INSERT INTO models(id,name,kind,file_path,file_size,sha256,created_at) VALUES(?,?,?,?,?,?,?)",
      [
        id,
        id,
        "chat",
        path,
        bytes.length,
        createHash("sha256").update(bytes).digest("hex"),
        new Date().toISOString(),
      ],
    );
  }
  const cases = Array.from({ length: 4 }, (_, i) => ({
    prompt: `Return ${i + 1}`,
    expected: String(i + 1),
    rule: "number",
  }));
  const suite = await ctx.evaluation.addSuite(
    tenant.id,
    user.id,
    "Fixture arithmetic",
    cases,
  );
  const run = await ctx.evaluation.create(tenant.id, user.id, suite.id, [
    { label: "Precise", modelId: "precise" },
    { label: "Fast", modelId: "fast" },
  ]);
  const results = [0, 1].flatMap((target) =>
    cases.map((c, index) => ({
      target,
      case: index,
      answer: target === 1 && index === 3 ? "incorrect" : c.expected,
      passed: false,
      latencyMs: target === 0 ? 1000 + index : 10 + index,
      modelId: target === 0 ? "precise" : "fast",
      adapterId: null,
    })),
  );
  const save = () =>
    ctx.db.run(
      "UPDATE evaluation_runs SET status='succeeded',results=? WHERE id=?",
      [JSON.stringify(results), run.id],
    );
  await save();
  const preview = vi
    .spyOn(ctx.engine.pool, "preview")
    .mockResolvedValue({ fits: true, reason: null, plan: null });
  const choose = (owner = user.id, workspace = tenant.id) =>
    selectMeasuredModel(
      ctx.db,
      ctx.models,
      ctx.engine,
      workspace,
      owner,
      run.id,
      AbortSignal.timeout(10000),
    );
  return { ...env, user, tenant, suite, run, results, save, preview, choose };
}
it("automatically prefers measured accuracy, breaks ties by speed and respects memory limits", async () => {
  const f = await fixture();
  const choose = () =>
    workspaceChoice(
      f.ctx.db,
      f.ctx.models,
      f.ctx.engine,
      f.tenant.id,
      f.user.id,
      AbortSignal.timeout(10000),
    );
  expect(await choose()).toMatchObject({
    modelId: "precise",
    routing: { passed: 4 },
  });
  f.results[7]!.answer = "4";
  await f.save();
  expect(await choose()).toMatchObject({
    modelId: "fast",
    routing: { passed: 4 },
  });
  f.preview.mockImplementation(async (model) => ({
    fits: model.id === "precise",
    reason: null,
    plan: null,
  }));
  expect((await choose())?.modelId).toBe("precise");
  f.preview.mockResolvedValue({
    fits: false,
    reason: "over budget",
    plan: null,
  });
  expect(await choose()).toBeNull();
});
it("ranks actual answer checks before latency and uses latency only to break equal scores", async () => {
  const f = await fixture();
  const result = await f.choose();
  expect(result).toMatchObject({
    modelId: "precise",
    passed: 4,
    total: 4,
    medianLatencyMs: 1001.5,
    eligibleCandidates: 2,
  });
  expect(result.candidates[1]).toMatchObject({ passed: 3, eligible: true });
  // Persisted passed flags are intentionally false: routing recomputes checks from answers.
  f.results[7]!.answer = "4";
  await f.save();
  expect((await f.choose()).modelId).toBe("fast");
  expect(await routingOptions(f.ctx.db, f.tenant.id, f.user.id)).toHaveLength(
    1,
  );
});
it("enforces owner/workspace privacy and excludes incomplete, duplicate and changed evidence", async () => {
  const f = await fixture();
  const other = await f.ctx.tenants.create("Other routing workspace");
  await expect(f.choose("another-user")).rejects.toThrow(/not found/);
  await expect(f.choose(f.user.id, other.id)).rejects.toThrow(/not found/);
  expect(await routingOptions(f.ctx.db, other.id, f.user.id)).toEqual([]);
  await f.ctx.db.run("UPDATE evaluation_runs SET status='failed' WHERE id=?", [
    f.run.id,
  ]);
  await expect(f.choose()).rejects.toThrow(/completed/);
  await f.save();
  f.results[7]!.case = 2;
  await f.save();
  await expect(f.choose()).rejects.toThrow(/ambiguous/);
  f.results[7]!.case = 3;
  await f.save();
  await f.ctx.db.run("UPDATE evaluation_suites SET cases='[]' WHERE id=?", [
    f.suite.id,
  ]);
  await expect(f.choose()).rejects.toThrow(/suite changed/);
});
it("keeps memory and file guards intact, falls back only to measured eligible models, and refuses none", async () => {
  const f = await fixture();
  f.preview.mockImplementation(async (model) => ({
    fits: model.id !== "precise",
    reason: "memory fixture",
    plan: null,
  }));
  let decision = await f.choose();
  expect(decision.modelId).toBe("fast");
  expect(decision.candidates[0]!.reason).toMatch(/memory/);
  f.preview.mockResolvedValue({ fits: true, reason: null, plan: null });
  writeFileSync((await f.ctx.models.require("precise")).filePath, "CHANGED");
  decision = await f.choose();
  expect(decision.modelId).toBe("fast");
  expect(decision.candidates[0]!.reason).toMatch(/identity/);
  await f.ctx.db.run("UPDATE models SET enabled=0 WHERE id='fast'");
  await expect(f.choose()).rejects.toThrow(/No evaluated base model/);
  const before = f.preview.mock.calls.length;
  await expect(
    selectMeasuredModel(
      f.ctx.db,
      f.ctx.models,
      f.ctx.engine,
      f.tenant.id,
      f.user.id,
      f.run.id,
      AbortSignal.abort(),
    ),
  ).rejects.toThrow();
  expect(f.preview.mock.calls.length).toBe(before);
});
it("does not repurpose specialist, adapter, legacy, mismatched or zero-pass scores", async () => {
  const f = await fixture();
  const original = (await f.ctx.evaluation.list(f.tenant.id, f.user.id))[0]!
    .targets;
  const update = (targets: unknown) =>
    f.ctx.db.run("UPDATE evaluation_runs SET targets=? WHERE id=?", [
      JSON.stringify(targets),
      f.run.id,
    ]);
  await update(original.map((t) => ({ ...t, modelIdentity: null })));
  expect(await routingOptions(f.ctx.db, f.tenant.id, f.user.id)).toEqual([]);
  await expect(f.choose()).rejects.toThrow(/No evaluated/);
  await update(original.map((t) => ({ ...t, agentId: "specialist" })));
  await expect(f.choose()).rejects.toThrow(/No evaluated/);
  await update(original.map((t) => ({ ...t, effort: "medium" })));
  await expect(f.choose()).rejects.toThrow(/No evaluated/);
  await update(
    original.map((t) => ({
      ...t,
      config: { ...t.config, adapterId: "adapter" },
    })),
  );
  await expect(f.choose()).rejects.toThrow(/No evaluated/);
  await update(original);
  f.results[0]!.modelId = "different";
  await f.save();
  await expect(f.choose()).rejects.toThrow(/do not match/);
  f.results[0]!.modelId = "precise";
  for (const r of f.results) r.answer = "wrong";
  await f.save();
  await expect(f.choose()).rejects.toThrow(/No evaluated/);
});
it("checks real model bytes and invalidates cached verification on replacement", async () => {
  const f = await fixture(),
    model = await f.ctx.models.require("precise");
  expect(
    (await verifiedIdentity(model, AbortSignal.timeout(1000)))?.sha256,
  ).toBe(model.sha256);
  writeFileSync(model.filePath, "corrupt"); // same length, different checksum
  await expect(
    verifiedIdentity(model, AbortSignal.timeout(1000)),
  ).rejects.toThrow(/checksum changed/);
  await expect(verifiedIdentity(model, AbortSignal.abort())).rejects.toThrow();
});
it("requires authenticated CSRF requests and refuses routing overrides of specialists or an explicit model", async () => {
  const f = await fixture();
  const app = await buildServer(f.ctx);
  cleanup.push(() => app.close());
  const session = await f.ctx.identity.createSession(f.user.id, f.tenant.id, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  const cookies = { nxllm_session: session.token };
  expect(
    (await app.inject({ url: "/api/studio/chat/routing" })).statusCode,
  ).toBe(401);
  expect(
    (await app.inject({ url: "/api/studio/chat/routing", cookies })).json(),
  ).toHaveLength(1);
  const conversation = await f.ctx.chat.createConversation(
    f.tenant.id,
    f.user.id,
    {},
  );
  const request = {
    url: `/api/studio/conversations/${conversation.id}/messages`,
    method: "POST" as const,
    cookies,
    payload: {
      content: "Answer",
      evaluationRunId: f.run.id,
      modelId: "precise",
    },
  };
  expect((await app.inject(request)).statusCode).toBe(403);
  expect(
    (await app.inject({ ...request, headers: { "x-nexus-llm": "studio" } }))
      .statusCode,
  ).toBe(400);
  expect(await f.ctx.chat.messages(f.tenant.id, conversation.id)).toEqual([]);
  const agent = await f.ctx.agents.create(
    f.tenant.id,
    { name: "Bound specialist", config: { modelId: "precise" } },
    f.user.id,
  );
  const specialist = await f.ctx.chat.createConversation(
    f.tenant.id,
    f.user.id,
    { agentId: agent.id },
  );
  expect(
    (
      await app.inject({
        ...request,
        url: `/api/studio/conversations/${specialist.id}/messages`,
        headers: { "x-nexus-llm": "studio" },
        payload: {
          content: "Answer",
          evaluationRunId: f.run.id,
          modelId: null,
        },
      })
    ).statusCode,
  ).toBe(400);
});

it("never reuses a loaded worker for a different registered model checksum", async () => {
  const f = await fixture();
  const pool = f.ctx.engine.pool as any;
  const spawn = vi
    .spyOn(pool, "spawnWorker")
    .mockImplementation(async (...args: unknown[]) => {
      const model = args[0] as WorkerModel;
      const worker = {
        id: `worker-${spawn.mock.calls.length}`,
        model,
        state: "ready",
        plan: { slots: 2, ctxPerSlot: 2048 },
        inflight: 0,
        queue: [],
        requests: 0,
        port: 1,
        apiKey: "fixture",
        ready: Promise.resolve(),
      };
      pool.workers.set(pool.key(model.id, model.kind, model.sha256), worker);
      return worker;
    });
  try {
    const model = f.ctx.models.workerModel(
      await f.ctx.models.require("precise"),
    );
    const first = await pool.acquire(model);
    first.release();
    const again = await pool.acquire(model);
    again.release();
    const replaced = await pool.acquire({ ...model, sha256: "a".repeat(64) });
    replaced.release();
    expect(again.workerId).toBe(first.workerId);
    expect(replaced.workerId).not.toBe(first.workerId);
    expect(spawn).toHaveBeenCalledTimes(2);
  } finally {
    pool.workers.clear();
  }
});
