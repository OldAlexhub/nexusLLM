import { afterEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import {
  cosine,
  memoryPair,
  memoryRevision,
} from "../../apps/server/src/modules/memory/semantic";
import { newId, nowIso } from "../../apps/server/src/modules/shared";
import { buildServer } from "../../apps/server/src/http/server";
import { Embedder } from "../../apps/server/src/modules/knowledge/embedder";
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
    username: "semantic-owner",
    displayName: "Owner",
    password: "correct horse semantic",
    platformRole: "owner",
  });
  const other = await ctx.identity.createUser({
    username: "semantic-other",
    displayName: "Other",
    password: "correct horse other",
    platformRole: "owner",
  });
  const tenant = await ctx.tenants.create("Semantic memory"),
    foreign = await ctx.tenants.create("Foreign");
  const project = newId("project");
  await ctx.db.run(
    "INSERT INTO projects(id,tenant_id,user_id,name,created_at,updated_at) VALUES(?,?,?,?,?,?)",
    [project, tenant.id, user.id, "Scope", nowIso(), nowIso()],
  );
  const embed = vi
    .spyOn(ctx.embedder, "embed")
    .mockImplementation(async (texts) => ({
      modelId: "test-embedding",
      vectors: texts.map(() => new Float32Array([1, 0])),
    }));
  const add = (content: string, extras = {}) =>
    ctx.memory.add({
      tenantId: tenant.id,
      userId: user.id,
      scope: "user",
      content,
      source: "owner_entered",
      ...extras,
    });
  const a = await add("My refund window is 30 days."),
    b = await add("My refund window is 60 days.");
  const review = () =>
    ctx.memory.semanticReview(
      tenant.id,
      user.id,
      null,
      new AbortController().signal,
    );
  return {
    ...env,
    user,
    other,
    tenant,
    foreign,
    project,
    embed,
    add,
    a,
    b,
    review,
  };
}

it("ranks semantic overlap without treating similarity as equivalence, and highlights amounts and negation", () => {
  const base = {
    updatedAt: nowIso(),
    importance: 0.5,
    validUntil: null,
    kind: "semantic",
    status: "active",
  };
  const a = { ...base, id: "a", content: "My refund window is 30 days." },
    b = { ...base, id: "b", content: "My refund window is 60 days." };
  expect(memoryPair(a, b, 0.4)?.possibleConflict).toBe(true);
  expect(
    memoryPair(
      { ...a, content: "We retain logs for 30 days." },
      { ...b, content: "We do not retain logs for 30 days." },
      0.9,
    )?.reasons,
  ).toContain("Different negation: check whether the statements disagree");
  expect(
    memoryPair(
      { ...a, content: "The office is open." },
      { ...b, content: "Our service runs on Linux." },
      0.4,
    ),
  ).toBeNull();
  expect(
    memoryPair(
      { ...a, content: "Use Python for data scripts." },
      { ...b, content: "Python is preferred for data processing." },
      0.91,
    )?.possibleConflict,
  ).toBe(false);
  expect(memoryRevision([a, b])).toBe(memoryRevision([b, a]));
  expect(cosine(new Float32Array([2, 0]), new Float32Array([1, 0]))).toBe(1);
  expect(cosine(new Float32Array([NaN]), new Float32Array([1]))).toBeNull();
});

it("keeps semantic scans and lineage within the owner and project, and excludes expired or archived facts", async () => {
  const f = await fixture();
  const { ctx, tenant, user, a, b } = f;
  await f.add("Other owner's private fact", { userId: f.other.id });
  await f.add("Foreign workspace private fact", { tenantId: f.foreign.id });
  await f.add("Project-specific private fact", {
    scope: "project",
    projectId: f.project,
  });
  await f.add("Expired private fact", {
    validUntil: new Date(Date.now() - 1000).toISOString(),
  });
  const archived = await f.add("Archived private fact");
  await ctx.memory.update(tenant.id, archived.id, { status: "archived" });
  const scan = await f.review();
  expect(scan.examined).toBe(2);
  expect(scan.pairs).toHaveLength(1);
  expect(scan.pairs[0]!.sources.map((s) => s.id).sort()).toEqual(
    [a.id, b.id].sort(),
  );
  await expect(
    ctx.memory.semanticReview(
      tenant.id,
      f.other.id,
      f.project,
      new AbortController().signal,
    ),
  ).rejects.toThrow(/Project.*not found/);
  await expect(
    ctx.memory.reconcile(
      tenant.id,
      f.other.id,
      null,
      [a.id, b.id],
      scan.pairs[0]!.revision,
      "Unauthorized rewrite",
    ),
  ).rejects.toThrow(/Source memory.*not found/);
  const result = await ctx.memory.reconcile(
    tenant.id,
    user.id,
    null,
    [a.id, b.id],
    scan.pairs[0]!.revision,
    "My refund window is 30 days.",
  );
  expect(result.memory.source).toBe("approved_correction");
  expect(result.memory.embedded).toBe(true);
  expect((await ctx.memory.require(tenant.id, a.id)).status).toBe("archived");
  expect(
    (await ctx.memory.reconciliations(tenant.id, user.id, null))[0]!.sources,
  ).toHaveLength(2);
  expect(await ctx.memory.reconciliations(tenant.id, f.other.id, null)).toEqual(
    [],
  );
  await ctx.memory.delete(tenant.id, b.id);
  const history = await ctx.memory.reconciliations(tenant.id, user.id, null);
  expect(history[0]!.sources.find((s) => s.id === b.id)?.content).toBeNull();
  expect(history[0]!.sources.find((s) => s.id === b.id)?.status).toBe(
    "deleted",
  );
});

it("serializes approvals, fences changed sources and preserves the earliest expiry", async () => {
  const f = await fixture();
  const { ctx, tenant, user, a, b } = f;
  const stale = (await f.review()).pairs[0]!;
  const expires = new Date(Date.now() + 3600000).toISOString();
  await ctx.memory.update(tenant.id, b.id, { validUntil: expires });
  await expect(
    ctx.memory.reconcile(
      tenant.id,
      user.id,
      null,
      [a.id, b.id],
      stale.revision,
      "My refund window is 30 days.",
    ),
  ).rejects.toThrow(/changed/);
  const pair = (await f.review()).pairs[0]!;
  const results = await Promise.allSettled(
    ["My refund window is 30 days.", "My refund window is 60 days."].map(
      (content) =>
        ctx.memory.reconcile(
          tenant.id,
          user.id,
          null,
          [a.id, b.id],
          pair.revision,
          content,
        ),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const result = results.find(
    (r) => r.status === "fulfilled",
  ) as PromiseFulfilledResult<any>;
  expect(result.value.memory.validUntil).toBe(expires);
  expect(
    await ctx.memory.reconciliations(tenant.id, user.id, null),
  ).toHaveLength(1);
});

it("refuses stale scans and missing models without modifying facts, and releases the scan guard after cancellation", async () => {
  const f = await fixture();
  const { ctx, tenant, a } = f;
  f.embed.mockResolvedValueOnce(null);
  await expect(f.review()).rejects.toThrow(/embedding model/);
  f.embed.mockImplementationOnce(async () => {
    await ctx.memory.update(tenant.id, a.id, { importance: 0.9 });
    return {
      modelId: "test",
      vectors: [new Float32Array([1, 0]), new Float32Array([1, 0])],
    };
  });
  await expect(f.review()).rejects.toThrow(/Memory changed/);
  let started!: () => void;
  const begin = new Promise<void>((resolve) => {
    started = resolve;
  });
  f.embed.mockImplementationOnce(
    async (_texts, _mode, signal) =>
      new Promise((_resolve, reject) => {
        signal!.addEventListener(
          "abort",
          () => reject(new Error("cancelled")),
          { once: true },
        );
        started();
      }),
  );
  const controller = new AbortController();
  const pending = ctx.memory.semanticReview(
    tenant.id,
    f.user.id,
    null,
    controller.signal,
  );
  const expectation = expect(pending).rejects.toThrow(/cancelled/);
  await begin;
  await expect(f.review()).rejects.toThrow(/already running/);
  controller.abort();
  await expectation;
  expect((await f.review()).pairs).toHaveLength(1);
  expect((await ctx.memory.require(tenant.id, a.id)).status).toBe("active");
});

it("requires authenticated CSRF-protected confirmation and rolls facts and lineage back on audit failure", async () => {
  const f = await fixture();
  const { ctx, user, tenant, a, b } = f;
  const app = await buildServer(ctx);
  cleanup.push(() => app.close());
  const session = await ctx.identity.createSession(user.id, tenant.id, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  const pair = (await f.review()).pairs[0]!;
  const payload = {
    ids: [a.id, b.id],
    revision: pair.revision,
    content: "My refund window is 30 days.",
    confirm: true,
  };
  expect(
    (await app.inject({ url: "/api/studio/memory/reconciliations" }))
      .statusCode,
  ).toBe(401);
  expect(
    (
      await app.inject({
        url: "/api/studio/memory/reconcile",
        method: "POST",
        cookies: { nxllm_session: session.token },
        payload,
      })
    ).statusCode,
  ).toBe(403);
  const request = {
    url: "/api/studio/memory/reconcile",
    method: "POST" as const,
    cookies: { nxllm_session: session.token },
    headers: { "x-nexus-llm": "studio" },
    payload,
  };
  expect(
    (await app.inject({ ...request, payload: { ...payload, confirm: false } }))
      .statusCode,
  ).toBe(400);
  vi.spyOn(ctx.audit, "record").mockRejectedValueOnce(
    new Error("audit unavailable"),
  );
  expect((await app.inject(request)).statusCode).toBe(500);
  expect((await ctx.memory.require(tenant.id, a.id)).status).toBe("active");
  expect((await ctx.memory.require(tenant.id, b.id)).status).toBe("active");
  expect(await ctx.memory.reconciliations(tenant.id, user.id, null)).toEqual(
    [],
  );
});

it("rejects embedding truncation before inference and always releases the lease", async () => {
  const release = vi.fn();
  const embedder = new Embedder(
    {
      defaultModel: async () => ({
        id: "m",
        name: "nomic",
        facts: { architecture: "nomic" },
      }),
      workerModel: () => ({}),
    } as any,
    { pool: { acquire: async () => ({ ctxPerSlot: 128, release }) } } as any,
  );
  await expect(
    embedder.embed(["x".repeat(600)], "document", undefined, {
      rejectTruncation: true,
    }),
  ).rejects.toThrow(/context/);
  expect(release).toHaveBeenCalledOnce();
});
