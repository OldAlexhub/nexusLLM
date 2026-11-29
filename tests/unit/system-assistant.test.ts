import { afterEach, expect, it, vi } from "vitest";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import {
  assistantSnapshot,
  explainSystem,
} from "../../apps/server/src/modules/diagnostics/assistant";
import * as inference from "../../apps/server/src/modules/chat/inference";
import type { InstalledModel } from "../../apps/server/src/modules/models";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function fixture() {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const tenant = await env.ctx.tenants.create("Administrative tests");
  const owner = await env.ctx.identity.createUser({
    username: "system-owner",
    displayName: "Owner",
    password: "correct horse administrative tests",
    platformRole: "owner",
  });
  const member = await env.ctx.identity.createUser({
    username: "system-member",
    displayName: "Member",
    password: "correct horse member tests",
    platformRole: null,
  });
  await env.ctx.tenants.addMember(tenant.id, member.id, "client_admin");
  const session = async (id: string) =>
    (
      await env.ctx.identity.createSession(id, tenant.id, {
        mfa: false,
        ip: null,
        userAgent: null,
      })
    ).token;
  const ownerToken = await session(owner.id),
    memberToken = await session(member.id);
  const app = await buildServer(env.ctx);
  cleanup.push(() => app.close());
  return { ...env, tenant, owner, app, ownerToken, memberToken };
}

it("reviews and applies configuration with permission, CSRF, explicit confirmation, stale-preview fencing and undo", async () => {
  const { ctx, app, ownerToken, memberToken } = await fixture();
  const url = "/api/studio/system/assistant/configuration";
  const cookies = { nxllm_session: ownerToken };
  const headers = { "x-nexus-llm": "studio" };
  const get = async () => (await app.inject({ url, cookies })).json();
  const complete = vi.spyOn(inference, "complete");
  const acquire = vi.spyOn(ctx.engine.pool, "acquire");
  expect((await app.inject({ url })).statusCode).toBe(401);
  expect(
    (await app.inject({ url, cookies: { nxllm_session: memberToken } }))
      .statusCode,
  ).toBe(403);
  const preview = await get();
  expect(preview.changes.length).toBeGreaterThan(0);
  expect(await ctx.settings.get("resources", null)).toBe(null);
  const post = {
    url,
    cookies,
    method: "POST" as const,
    payload: { action: "apply", revision: preview.revision, confirm: true },
  };
  expect((await app.inject(post)).statusCode).toBe(403);
  expect(
    (
      await app.inject({
        ...post,
        headers,
        cookies: { nxllm_session: memberToken },
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (
      await app.inject({
        ...post,
        headers,
        payload: { ...post.payload, confirm: false },
      })
    ).statusCode,
  ).toBe(400);
  expect(
    (
      await app.inject({
        ...post,
        headers,
        payload: { ...post.payload, command: "whoami" },
      })
    ).statusCode,
  ).toBe(400);
  // Ordinary manual edits participate in the same serialization boundary.
  expect(
    (
      await app.inject({
        url: "/api/studio/settings/resources",
        method: "PUT",
        cookies,
        headers,
        payload: { threads: 1 },
      })
    ).statusCode,
  ).toBe(200);
  const manual = await ctx.engine.resourceSettings();
  expect((await app.inject({ ...post, headers })).statusCode).toBe(409);
  expect(await ctx.engine.resourceSettings()).toEqual(manual);
  const fresh = await get();
  const applied = await app.inject({
    ...post,
    headers,
    payload: { ...post.payload, revision: fresh.revision },
  });
  expect(applied.statusCode).toBe(200);
  expect(await ctx.engine.resourceSettings()).toEqual(fresh.proposed);
  expect(fresh.proposed).toMatchObject({
    ramBudgetMb: null,
    chatSlots: 1,
    maxContext: 4096,
    allowOversized: false,
    accelerator: "cpu",
  });
  const undo = await get();
  expect(undo.undo.changes.length).toBeGreaterThan(0);
  expect(
    (
      await app.inject({
        ...post,
        headers,
        payload: {
          action: "undo",
          revision: undo.revision,
          undoId: undo.undo.id,
          confirm: true,
        },
      })
    ).statusCode,
  ).toBe(200);
  expect(await ctx.engine.resourceSettings()).toEqual(manual);
  expect((await get()).undo).toBe(null);
  expect(complete).not.toHaveBeenCalled();
  expect(acquire).not.toHaveBeenCalled();
});

it("serializes competing configuration approvals and refuses undo over a later manual edit", async () => {
  const { ctx, app, ownerToken } = await fixture();
  const url = "/api/studio/system/assistant/configuration";
  const cookies = { nxllm_session: ownerToken },
    headers = { "x-nexus-llm": "studio" };
  const get = async () => (await app.inject({ url, cookies })).json();
  const plan = await get();
  const request = {
    url,
    cookies,
    headers,
    method: "POST" as const,
    payload: { action: "apply", revision: plan.revision, confirm: true },
  };
  const responses = await Promise.all([
    app.inject(request),
    app.inject(request),
  ]);
  expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  const undo = await get();
  await app.inject({
    url: "/api/studio/settings/resources",
    method: "PUT",
    cookies,
    headers,
    payload: { maxContext: 2048 },
  });
  const newer = await get();
  expect(newer.undo).toBe(null);
  expect(
    (
      await app.inject({
        ...request,
        payload: {
          action: "undo",
          revision: newer.revision,
          undoId: undo.undo.id,
          confirm: true,
        },
      })
    ).statusCode,
  ).toBe(409);
  expect((await ctx.engine.resourceSettings()).maxContext).toBe(2048);
});

it("rolls back guided configuration and its undo record when audit persistence fails", async () => {
  const { ctx, app, ownerToken } = await fixture();
  const url = "/api/studio/system/assistant/configuration",
    cookies = { nxllm_session: ownerToken };
  const plan = (await app.inject({ url, cookies })).json();
  const audit = vi
    .spyOn(ctx.audit, "record")
    .mockRejectedValueOnce(new Error("injected audit failure"));
  const request = {
    url,
    cookies,
    method: "POST" as const,
    headers: { "x-nexus-llm": "studio" },
    payload: { action: "apply", revision: plan.revision, confirm: true },
  };
  expect((await app.inject(request)).statusCode).toBe(500);
  expect(await ctx.settings.get("resources", null)).toBe(null);
  expect(await ctx.settings.get("resources.assistantRollback", null)).toBe(
    null,
  );
  audit.mockRestore();
  expect((await app.inject(request)).statusCode).toBe(200);
});
function modelFixture(
  ctx: Awaited<ReturnType<typeof testContext>>["ctx"],
  dir: string,
) {
  const path = join(dir, "diagnostic-fixture.gguf");
  writeFileSync(path, "test metadata only");
  const model = {
    id: "diagnostic-model",
    name: "Small diagnostic model",
    kind: "chat",
    filePath: path,
    fileSize: 20,
    sha256: "0".repeat(64),
    licenseVerified: true,
    enabled: true,
    capabilities: [],
    facts: null,
  } as unknown as InstalledModel;
  vi.spyOn(ctx.models, "list").mockResolvedValue([model]);
  vi.spyOn(ctx.models, "get").mockResolvedValue(model);
  vi.spyOn(ctx.models, "defaultModel").mockResolvedValue(model);
  vi.spyOn(ctx.engine.runtime, "serverPath").mockReturnValue(path);
  return model;
}

it("protects diagnostics and explanations with platform permission and CSRF, and works without an installed model", async () => {
  const { ctx, app, ownerToken, memberToken } = await fixture();
  const url = "/api/studio/system/assistant";
  expect((await app.inject({ url })).statusCode).toBe(401);
  expect(
    (await app.inject({ url, cookies: { nxllm_session: memberToken } }))
      .statusCode,
  ).toBe(403);
  const result = await app.inject({
    url,
    cookies: { nxllm_session: ownerToken },
  });
  expect(result.statusCode).toBe(200);
  expect(result.json().canExplain).toBe(false);
  expect(result.json().checks.find((c: any) => c.id === "backup").status).toBe(
    "unverified",
  );
  const post = {
    url,
    method: "POST" as const,
    cookies: { nxllm_session: ownerToken },
    payload: { question: "Help me configure this installation." },
  };
  expect((await app.inject(post)).statusCode).toBe(403);
  expect(
    (await app.inject({ ...post, headers: { "x-nexus-llm": "studio" } }))
      .statusCode,
  ).toBe(409);
  expect(
    (
      await app.inject({
        ...post,
        headers: { "x-nexus-llm": "studio" },
        payload: { question: "a".repeat(1001) },
      })
    ).statusCode,
  ).toBe(400);
  expect(await ctx.settings.get("resources", null)).toBe(null);
});

it("excludes secrets and private content, uses measured context only, and always releases the inference lease", async () => {
  const { ctx, dir, tenant, owner } = await fixture();
  const model = modelFixture(ctx, dir);
  ctx.config.warnings.push("DO-NOT-EXPOSE-SECRET");
  const readMemory = vi.spyOn(ctx.memory, "retrieve"),
    readKnowledge = vi.spyOn(ctx.knowledge, "search");
  const release = vi.fn();
  vi.spyOn(ctx.engine.pool, "acquire").mockResolvedValue({
    ctxPerSlot: 8192,
    release,
  } as any);
  const complete = vi.spyOn(inference, "complete").mockResolvedValue({
    content: "Review the backup in Nexus [backup].",
    finishReason: "stop",
    usage: null,
    timings: null,
    toolCalls: null,
  });
  const snapshot = await assistantSnapshot(ctx);
  expect(snapshot.recommendedModelId).toBe(model.id);
  expect(JSON.stringify(snapshot)).not.toContain("DO-NOT-EXPOSE-SECRET");
  expect(JSON.stringify(snapshot)).not.toContain(ctx.config.dataDir);
  const result = await explainSystem(
    ctx,
    tenant.id,
    owner.id,
    "What is unverified?",
    new AbortController().signal,
  );
  expect(result.changesApplied).toBe(false);
  expect(release).toHaveBeenCalledTimes(1);
  expect(readMemory).not.toHaveBeenCalled();
  expect(readKnowledge).not.toHaveBeenCalled();
  expect(
    complete.mock.calls[0]![1].messages.map((m) => m.content).join("\n"),
  ).not.toContain("DO-NOT-EXPOSE-SECRET");
  expect(await ctx.settings.get("resources", null)).toBe(null);
  complete.mockRejectedValueOnce(new Error("model failure"));
  await expect(
    explainSystem(
      ctx,
      tenant.id,
      owner.id,
      "Retry",
      new AbortController().signal,
    ),
  ).rejects.toThrow("model failure");
  expect(release).toHaveBeenCalledTimes(2);
  const cancelled = new AbortController();
  cancelled.abort();
  await expect(
    explainSystem(ctx, tenant.id, owner.id, "Cancelled", cancelled.signal),
  ).rejects.toThrow();
  expect(complete).toHaveBeenCalledTimes(2);
});

it("refuses oversized recommendations and concurrent requests by the same administrator", async () => {
  const { ctx, dir, app, ownerToken } = await fixture();
  modelFixture(ctx, dir);
  const acquire = vi
    .spyOn(ctx.engine.pool, "acquire")
    .mockResolvedValue({ ctxPerSlot: 8192, release: vi.fn() } as any);
  let finish!: (value: any) => void;
  let started!: () => void;
  const running = new Promise<void>((resolve) => (started = resolve));
  vi.spyOn(inference, "complete").mockImplementation(() => {
    started();
    return new Promise((resolve) => (finish = resolve));
  });
  const request = {
    url: "/api/studio/system/assistant",
    method: "POST" as const,
    cookies: { nxllm_session: ownerToken },
    headers: { "x-nexus-llm": "studio" },
    payload: { question: "Explain the checks" },
  };
  const first = app.inject(request).then((r) => r);
  await Promise.race([
    running,
    first.then((r) => {
      throw new Error(
        `Explanation ended before inference: ${r.statusCode} ${r.body}`,
      );
    }),
  ]);
  expect((await app.inject(request)).statusCode).toBe(409);
  finish({
    content: "Check backups [backup].",
    finishReason: "stop",
    usage: null,
    timings: null,
    toolCalls: null,
  });
  expect((await first).statusCode).toBe(200);
  expect(acquire).toHaveBeenCalledTimes(1);
  const preview = await ctx.engine.pool.preview(
    ctx.models.workerModel((await ctx.models.list())[0]!),
  );
  vi.spyOn(ctx.engine.pool, "preview").mockResolvedValue({
    ...preview,
    fits: true,
    plan: { ...preview.plan!, oversized: true },
  });
  expect((await assistantSnapshot(ctx)).canExplain).toBe(false);
});
