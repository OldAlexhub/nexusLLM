import { afterEach, expect, it } from "vitest";
import { testContext } from "../helpers";
import { statedFacts } from "../../apps/server/src/modules/memory/facts";
import { newId, nowIso } from "../../apps/server/src/modules/shared";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});
async function fixture() {
  const env = await testContext();
  cleanups.push(env.cleanup);
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Memory company");
  const user = await ctx.identity.createUser({
    username: "memory-owner",
    displayName: "Memory Owner",
    password: "correct horse memory tests",
    platformRole: "owner",
  });
  const conversation = await ctx.chat.createConversation(
    tenant.id,
    user.id,
    {},
  );
  const message = async (content: string, role = "user") => {
    const id = newId("msg");
    await ctx.db.run(
      "INSERT INTO messages (id,conversation_id,tenant_id,role,content,created_at) VALUES (?,?,?,?,?,?)",
      [id, conversation.id, tenant.id, role, content, nowIso()],
    );
    return id;
  };
  const project = async (name: string) => {
    const id = newId("project");
    await ctx.db.run(
      "INSERT INTO projects (id,tenant_id,user_id,name,created_at,updated_at) VALUES (?,?,?,?,?,?)",
      [id, tenant.id, user.id, name, nowIso(), nowIso()],
    );
    return id;
  };
  return { ...env, tenant, user, conversation, message, project };
}

it("extracts only bounded direct statements and excludes fenced, quoted and credential-like text", () => {
  expect(
    statedFacts(
      "My preferred language is TypeScript.\nI prefer short answers for code reviews.",
    ).map((f) => [f.key, f.value]),
  ).toEqual([
    ["preferred language", "TypeScript"],
    ["preference for code reviews", "short answers"],
  ]);
  expect(
    statedFacts(
      "The assistant thinks my city is Paris.\n> My city is Paris.\n```\nMy city is Paris.\n```\nMy password is hello.\nMy API key is nx_live_abc.",
    ),
  ).toEqual([]);
  expect(
    statedFacts(
      Array.from({ length: 10 }, (_, i) => `My option ${i} is value.`).join(
        "\n",
      ),
    ),
  ).toHaveLength(5);
});

it("exports beyond one UI page without exposing another user's personal memories", async () => {
  const { ctx, tenant, user } = await fixture();
  await ctx.db.run(
    "INSERT INTO memories (id,tenant_id,user_id,scope,content,source,created_at,updated_at) SELECT 'mem_export_'||n,?,?,'user','Fact '||n,'owner_entered',?,? FROM generate_series(1,501) n",
    [tenant.id, user.id, nowIso(), nowIso()],
  );
  await ctx.memory.add({
    tenantId: tenant.id,
    userId: "other-user",
    scope: "user",
    content: "Another person's private fact",
    source: "owner_entered",
  });
  await ctx.memory.add({
    tenantId: tenant.id,
    scope: "organization",
    content: "Shared policy",
    source: "owner_entered",
  });
  const mine = [];
  for await (const memory of ctx.memory.exportForUser(
    tenant.id,
    user.id,
    false,
  ))
    mine.push(memory);
  expect(mine).toHaveLength(501);
  const shared = [];
  for await (const memory of ctx.memory.exportForUser(tenant.id, user.id, true))
    shared.push(memory);
  expect(shared).toHaveLength(502);
  expect(shared.some((m) => m.userId === "other-user")).toBe(false);
});

it("requires opt-in and explicit approval, isolates source messages, and rejects stale contradictory replacements", async () => {
  const { ctx, tenant, user, conversation, message } = await fixture();
  const old = await ctx.memory.add({
    tenantId: tenant.id,
    userId: user.id,
    scope: "user",
    content: "My preferred language is English.",
    source: "owner_entered",
  });
  const msg = await message("My preferred language is Arabic.");
  expect(
    await ctx.memory.suggestFromMessage(
      tenant.id,
      user.id,
      conversation.id,
      msg,
    ),
  ).toBe(0);
  await ctx.memory.setLearningPreference(tenant.id, user.id, true);
  const attempts = await Promise.all(
    [1, 2].map(() =>
      ctx.memory.suggestFromMessage(tenant.id, user.id, conversation.id, msg),
    ),
  );
  expect(attempts.reduce((sum, n) => sum + n, 0)).toBe(1);
  expect(
    (
      await ctx.memory.retrieve(
        { tenantId: tenant.id, userId: user.id },
        "preferred language",
        5,
      )
    ).map((m) => m.content),
  ).toEqual([old.content]);
  const [suggestion] = await ctx.memory.suggestions(tenant.id, user.id);
  expect(suggestion!.conflicts.map((m) => m.id)).toEqual([old.id]);
  expect(await ctx.memory.suggestions(tenant.id, "other-user")).toEqual([]);
  await expect(
    ctx.memory.decideSuggestion(
      tenant.id,
      "other-user",
      suggestion!.id,
      "accept",
    ),
  ).rejects.toThrow(/not found/);
  await expect(
    ctx.memory.decideSuggestion(tenant.id, user.id, suggestion!.id, "accept"),
  ).rejects.toThrow(/contradict/);
  await ctx.memory.update(tenant.id, old.id, {
    content: "My preferred language is French.",
  });
  await expect(
    ctx.memory.decideSuggestion(
      tenant.id,
      user.id,
      suggestion!.id,
      "replace",
      suggestion!.revision,
    ),
  ).rejects.toThrow(/changed/);
  const [current] = await ctx.memory.suggestions(tenant.id, user.id);
  const decisions = await Promise.allSettled(
    [1, 2].map(() =>
      ctx.memory.decideSuggestion(
        tenant.id,
        user.id,
        current!.id,
        "replace",
        current!.revision,
      ),
    ),
  );
  expect(decisions.filter((d) => d.status === "fulfilled")).toHaveLength(1);
  expect((await ctx.memory.require(tenant.id, old.id)).status).toBe("archived");
  expect(
    (
      await ctx.memory.retrieve(
        { tenantId: tenant.id, userId: user.id },
        "preferred language",
        5,
      )
    ).map((m) => m.content),
  ).toEqual(["My preferred language is Arabic."]);
  const assistant = await message("My city is Paris.", "assistant");
  await expect(
    ctx.memory.suggestFromMessage(
      tenant.id,
      user.id,
      conversation.id,
      assistant,
    ),
  ).rejects.toThrow(/not found/);
});

it("keeps project facts out of personal and other-project retrieval and enforces project ownership", async () => {
  const { ctx, tenant, user, conversation, message, project } = await fixture();
  const a = await project("A"),
    b = await project("B");
  const memory = await ctx.memory.add({
    tenantId: tenant.id,
    userId: user.id,
    projectId: a,
    scope: "project",
    content: "My deployment region is Alexandria.",
    source: "owner_entered",
  });
  expect(
    await ctx.memory.retrieve(
      { tenantId: tenant.id, userId: user.id },
      "deployment region",
      5,
    ),
  ).toEqual([]);
  expect(
    await ctx.memory.retrieve(
      { tenantId: tenant.id, userId: user.id, projectId: b },
      "deployment region",
      5,
    ),
  ).toEqual([]);
  expect(
    await ctx.memory.retrieve(
      { tenantId: tenant.id, userId: "other-user", projectId: a },
      "deployment region",
      5,
    ),
  ).toEqual([]);
  expect(
    (
      await ctx.memory.retrieve(
        { tenantId: tenant.id, userId: user.id, projectId: a },
        "deployment region",
        5,
      )
    ).map((m) => m.id),
  ).toEqual([memory.id]);
  await expect(
    ctx.memory.add({
      tenantId: tenant.id,
      userId: "other-user",
      projectId: a,
      scope: "project",
      content: "Private",
      source: "owner_entered",
    }),
  ).rejects.toThrow(/Project/);
  await ctx.db.run("UPDATE conversations SET project_id=? WHERE id=?", [
    a,
    conversation.id,
  ]);
  await ctx.memory.setLearningPreference(tenant.id, user.id, true);
  const msg = await message("My deployment region is Cairo.");
  await ctx.memory.suggestFromMessage(tenant.id, user.id, conversation.id, msg);
  expect(
    (await ctx.memory.suggestions(tenant.id, user.id))[0]!.project_id,
  ).toBe(a);
  await ctx.db.transaction(async () => {
    await ctx.db.run("UPDATE conversations SET project_id=NULL WHERE id=?", [
      conversation.id,
    ]);
    await ctx.db.run("DELETE FROM projects WHERE id=?", [a]);
  });
  expect(await ctx.memory.suggestions(tenant.id, user.id)).toEqual([]);
  await expect(ctx.memory.require(tenant.id, memory.id)).rejects.toThrow(
    /not found/,
  );
  expect(
    (await ctx.chat.conversation(tenant.id, user.id, conversation.id))
      .projectId,
  ).toBeNull();
});

it("serializes duplicate inserts, consolidates legacy duplicates without deleting history and withholds ambiguous facts", async () => {
  const { ctx, tenant, user } = await fixture();
  const input = {
    tenantId: tenant.id,
    userId: user.id,
    scope: "user" as const,
    content: "My editor is VS Code.",
    source: "owner_entered" as const,
  };
  const memories = await Promise.all(
    Array.from({ length: 5 }, () => ctx.memory.add(input)),
  );
  expect(new Set(memories.map((m) => m.id)).size).toBe(1);
  const id = memories[0]!.id;
  await ctx.db.run(
    "INSERT INTO memories (id,tenant_id,user_id,scope,content,source,created_at,updated_at) SELECT ?,tenant_id,user_id,scope,?,source,created_at,updated_at FROM memories WHERE id=?",
    [newId("legacy"), "my   editor is vs code", id],
  );
  const result = await ctx.memory.consolidate(tenant.id, user.id);
  expect(result).toMatchObject({ archived: 1, retained: 1 });
  expect(
    await ctx.memory.list(tenant.id, {
      scope: "user",
      userId: user.id,
      status: "archived",
    }),
  ).toHaveLength(1);
  // Use a separate fact so the legacy row above does not affect the conflict assertion.
  const english = await ctx.memory.add({
    ...input,
    content: "My preferred language is English.",
  });
  const arabic = await ctx.memory.add({
    ...input,
    content: "My preferred language is Arabic.",
  });
  expect(
    await ctx.memory.retrieve(
      { tenantId: tenant.id, userId: user.id },
      "preferred language",
      5,
    ),
  ).toEqual([]);
  await ctx.memory.update(tenant.id, english.id, { status: "archived" });
  expect(
    (
      await ctx.memory.retrieve(
        { tenantId: tenant.id, userId: user.id },
        "preferred language",
        5,
      )
    ).map((m) => m.id),
  ).toEqual([arabic.id]);
});
