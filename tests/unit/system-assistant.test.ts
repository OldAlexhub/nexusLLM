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
