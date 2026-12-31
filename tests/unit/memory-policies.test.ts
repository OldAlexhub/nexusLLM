import { expect, it } from "vitest";
import { testContext } from "../helpers";
import {
  options,
  extract,
  normalize,
  period,
} from "../../apps/server/src/modules/memory/understand";
import { createRequire } from "node:module";
const client = createRequire(import.meta.url)("../../apps/vscode/memory.cjs");
it("uses connection-local corrections, multilingual topics and assignment overrides in shared desktop/editor code", () => {
  const r = client.memoryRequest(
    "خليك فاكر أنا بفضل R في التحليل الإحصائي",
    [],
  );
  expect(client.relevantNotes("statistics script", r.next)).toEqual(r.next);
  const edit = client.memoryRequest(
    "update note 1: I prefer Julia for statistics",
    r.next,
  );
  expect(edit.next).toEqual(["I prefer Julia for statistics"]);
  expect(
    client.relevantNotes(
      "For this assignment only use R for statistics",
      edit.next,
    ),
  ).toEqual([]);
  expect(client.relevantNotes("Explain a CSS variable", edit.next)).toEqual([]);
  expect(() =>
    client.memoryRequest("Remember my verification code is 111111", []),
  ).toThrow();
});
it("treats uncertain dates as ranges and avoids saving quoted or temporary statements", () => {
  expect(normalize("إسمي ١٢٣")).toBe("اسمي 123");
  expect(period("من شهرين", new Date("2026-02-20"))?.start).toContain(
    "2025-12",
  );
  for (const s of [
    "My mother’s name is Ivy.",
    "This time only I prefer R.",
    "We decided to pretend to move.",
    'I prefer "a quote".',
    "I might work for Oz.",
    "من دلوقتي لو سافرت",
    "Remember this.",
  ]) {
    expect(extract(s), s).toBeUndefined();
  }
});
it("requires opt in and repeated independent conversations, supports disabled recall and deduplicates scheduled work", async () => {
  const env = await testContext(),
    { ctx } = env;
  try {
    const t = (await ctx.tenants.create("Fictional policy")).id;
    const u = (
      await ctx.identity.createUser({
        username: "policytest",
        displayName: "Test",
        platformRole: "owner",
        password: "isolated policy test phrase",
      })
    ).id;
    const c = ctx.memory.center;
    const access = { tenantId: t, userId: u };
    const observe = async (i: number) => {
      const conv = await ctx.chat.createConversation(t, u, {});
      const content = "Keep it short and describe a database.";
      await ctx.db.run(
        "INSERT INTO messages(id,conversation_id,tenant_id,role,content,created_at) VALUES(?,?,?,'user',?,?)",
        ["policy" + i, conv.id, t, content, new Date().toISOString()],
      );
      return c.observe(t, u, null, conv.id, "policy" + i, content);
    };
    expect(await observe(0)).toBe(0);
    await c.configure(
      t,
      u,
      options.parse({
        mode: "suggest",
        behavior: true,
        nightly: true,
        weekly: true,
        hour: 0,
      }),
    );
    expect(await observe(1)).toBe(0);
    expect(await observe(2)).toBe(0);
    expect(await observe(3)).toBe(1);
    expect(await ctx.memory.retrieve(access, "concise", 4)).toEqual([]);
    const [review] = await ctx.memory.suggestions(t, u);
    await ctx.memory.decideSuggestion(t, u, review!.id, "accept");
    expect(
      (await ctx.memory.retrieve(access, "Give a concise summary", 3))[0]
        ?.category,
    ).toBe("behavioral");
    const run = () => c.maintain(t, u, false);
    await Promise.all([run(), run()]);
    await run();
    expect(
      await ctx.db.all("SELECT * FROM memory_events WHERE kind='nightly'"),
    ).toHaveLength(1);
    await c.configure(t, u, options.parse({ mode: "disabled" }));
    expect(await ctx.memory.retrieve(access, "concise", 4)).toEqual([]);
    expect(await ctx.memory.personalContext(t, u, 3)).toEqual([]);
    await c.configure(t, u, options.parse({ policy: "strict" }));
    await c.configure(t, u, options.parse({ policy: "balanced" }));
    expect(
      await ctx.db.all("SELECT * FROM memory_events WHERE kind='policy'"),
    ).toHaveLength(2);
    const write = (content: string) =>
      ctx.memory.add({
        ...access,
        scope: "user",
        source: "user_stated",
        content,
      });
    await write("Rose Vale manages Cedar.");
    await write("Cedar depends on Amber.");
    expect(
      (
        await ctx.memory.retrieve(
          access,
          "Show relationships connected to Rose Vale",
          4,
        )
      ).map((m) => m.content),
    ).toContain("Cedar depends on Amber.");
  } finally {
    await env.cleanup();
  }
});
