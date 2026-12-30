import { it, expect, afterAll, beforeAll } from "vitest";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { Projects } from "../../apps/server/src/modules/projects";

let env: Awaited<ReturnType<typeof testContext>>,
  app: Awaited<ReturnType<typeof buildServer>>;
let tenantId: string,
  userId: string,
  otherId: string,
  headers: Record<string, string>;
const previous = process.env.NXLLM_LLAMA_SERVER;
beforeAll(async () => {
  process.env.NXLLM_LLAMA_SERVER = resolve(
    ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "8192",
  });
  const { ctx } = env;
  tenantId = (await ctx.tenants.create("Private companion test")).id;
  const owner = async (username: string) =>
    (
      await ctx.identity.createUser({
        username,
        displayName: username,
        password: "isolated companion test phrase",
        platformRole: "owner",
      })
    ).id;
  userId = await owner("companion-test");
  otherId = await owner("different-owner");
  const session = await ctx.identity.createSession(userId, tenantId, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  headers = {
    cookie: "nxllm_session=" + session.token,
    "x-nexus-llm": "studio",
  };
  app = await buildServer(ctx);
});
afterAll(async () => {
  await app?.close();
  await env?.cleanup();
  if (previous === undefined) delete process.env.NXLLM_LLAMA_SERVER;
  else process.env.NXLLM_LLAMA_SERVER = previous;
});

it("saves locally before tool routing, recalls a preference in a new thread and isolates owners", async () => {
  const { ctx } = env;
  const fresh = async (content: string) => {
    const conversationId = (
      await ctx.chat.createConversation(tenantId, userId, {})
    ).id;
    let reply = "",
      memories: any[] = [];
    for await (const event of ctx.chat.studioSend({
      tenantId,
      userId,
      conversationId,
      content,
      spoken: true,
      agentConfig: null,
      signal: AbortSignal.timeout(120000),
    })) {
      if (event.event === "delta") reply += (event.data as any).text;
      if (event.event === "start") memories = (event.data as any).memories;
    }
    return { reply, memories };
  };
  const command =
    "Hey Nexus, remember that I prefer paper notebooks for my weather observations.";
  expect((await fresh(command)).reply).toMatch(/Saved to your personal memory/);
  await fresh(command);
  const personal = await ctx.memory.personalContext(tenantId, userId, 3);
  expect(personal).toHaveLength(1);
  expect(await ctx.memory.personalContext(tenantId, otherId, 3)).toEqual([]);
  expect(
    await ctx.memory.retrieve(
      { tenantId, userId: otherId },
      "paper notebooks",
      5,
    ),
  ).toEqual([]);
  const model = await ctx.models.importLocal(
    resolve(".nxllm-dev/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf"),
    "reference",
  );
  await ctx.models.setDefault("chat", model.id);
  const answer = await fresh(
    "Which do I like for logging rainfall, a tablet or a handwritten journal?",
  );
  console.log("New conversation", answer);
  expect(answer.memories[0].id).toBe(personal[0]!.id);
  expect(answer.reply).toMatch(/paper|handwritten|journal/i);
  expect(answer.reply).not.toMatch(
    /prefer (a |the )?tablet|\bI prefer\b|my own/i,
  );
  expect(answer.reply).toMatch(/\byou(?:r)?\b/i);
  await ctx.memory.update(tenantId, personal[0]!.id, { status: "archived" });
  expect(await ctx.memory.personalContext(tenantId, userId, 3)).toEqual([]);
  await ctx.engine.pool.unload(model.id);
});
it("keeps profile fields private and clears them when removed", async () => {
  const { ctx } = env;
  const companion = {
    name: "Mira",
    creator: true,
    preferences: "I prefer short replies.",
  };
  await ctx.skills.savePreferences(tenantId, userId, {
    timeZone: "UTC",
    companion,
  });
  expect((await ctx.skills.runtime(tenantId, userId)).companion).toEqual(
    companion,
  );
  expect(
    (await ctx.skills.runtime(tenantId, otherId)).companion,
  ).toBeUndefined();
  expect((await ctx.skills.runtime(tenantId)).companion).toBeUndefined();
  for (const question of [
    "Who created you?",
    "Who created this personal companion, and who developed the Nexus LLM application?",
  ]) {
    const { id } = await ctx.chat.createConversation(tenantId, userId, {});
    let answer = "";
    for await (const event of ctx.chat.studioSend({
      tenantId,
      userId,
      conversationId: id,
      content: question,
      spoken: true,
      agentConfig: null,
      signal: AbortSignal.timeout(3000),
    })) {
      if (event.event === "delta") answer += (event.data as any).text;
    }
    expect(answer).toMatch(
      /^You created this personal Nexus companion.*Old Alex Hub/,
    );
  }
  await ctx.skills.savePreferences(tenantId, userId, { timeZone: "UTC" });
  expect(
    (await ctx.skills.runtime(tenantId, userId)).companion,
  ).toBeUndefined();
});
it("requires Studio access and project speech permissions and publishes desktop skills explicitly", async () => {
  const { ctx } = env;
  const p = await new Projects(ctx).create(
    tenantId,
    userId,
    {
      name: "Desk tests",
      description: "Check a project",
      templateId: "custom",
    },
    { tools: ["vscode", "calculate"] },
  );
  const request = {
    method: "POST" as const,
    url: "/api/studio/skills/voice?projectId=" + p.id,
    payload: { text: "Test" },
  };
  expect((await app.inject({ ...request, headers })).statusCode).toBe(403);
  expect(
    (await app.inject({ ...request, headers: { "x-nexus-llm": "studio" } }))
      .statusCode,
  ).toBe(401);
  const agent = p.agent!;
  const { key } = await ctx.apiKeys.create({
    tenantId,
    name: "Desk",
    scopes: ["agents.invoke"],
    agentIds: [agent.id],
    createdBy: userId,
  });
  const info = async () =>
    (
      await app.inject({
        url: "/agents/" + agent.slug + "/v1/info",
        headers: { authorization: "Bearer " + key },
      })
    ).json().capabilities.desktopSkills;
  await ctx.agents.publish(tenantId, agent.id, "v1", userId);
  expect(await info()).toEqual(["vscode"]);
  const editorImage = (image: boolean) =>
    app.inject({
      method: "POST",
      url: "/agents/" + agent.slug + "/v1/chat/completions",
      headers: { authorization: "Bearer " + key },
      payload: {
        messages: [{ role: "user", content: "What do you see?" }],
        nexus_editor: "image",
        ...(image
          ? { nexus_image: { format: "png", base64: "aW52YWxpZA==" } }
          : {}),
      },
    });
  expect((await editorImage(false)).statusCode).toBe(400);
  expect((await editorImage(true)).statusCode).toBe(403);
  const {
    makeConnection,
    request: invoke,
    authorize,
  } = createRequire(import.meta.url)("../../apps/vscode/client.cjs");
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  const connection = makeConnection(
    base + "/agents/" + agent.slug + "/v1",
    key,
  );
  const result = await invoke(connection, "/chat/completions", {
    user: connection.user,
    nexus_editor: "ask",
    messages: [{ role: "user", content: "Calculate 21 times 2" }],
  });
  expect(result.choices[0].message.content).toContain("42");
  await expect(authorize(connection, "browser_read")).rejects.toThrow(/Enable/);
  await ctx.agents.update(
    tenantId,
    agent.id,
    { config: { tools: ["browser_read", "desktop_apps", "calculate"] } },
    userId,
  );
  expect(await info()).toEqual(["vscode"]);
  await ctx.agents.publish(tenantId, agent.id, "v2", userId);
  expect(await info()).toEqual(["browser_read", "desktop_apps"]);
  const disabled = await app.inject({
    method: "POST",
    url: "/agents/" + agent.slug + "/v1/chat/completions",
    headers: { authorization: "Bearer " + key },
    payload: {
      nexus_editor: "selection",
      messages: [{ role: "user", content: "explain this" }],
    },
  });
  expect(disabled.statusCode).toBe(403);
  await expect(authorize(connection, "vscode")).rejects.toThrow(/Enable/);
  expect((await authorize(connection, "browser_read")).version).toBe(2);
});
