import { expect, it, afterAll, beforeAll } from "vitest";
import { testContext } from "../helpers";
import { createContext, type AppContext } from "../../apps/server/src/context";
import { silentLogger } from "../../apps/server/src/modules/shared";
import { buildServer } from "../../apps/server/src/http/server";
import {
  extract,
  period,
  secret,
} from "../../apps/server/src/modules/memory/understand";
import { readFileSync } from "node:fs";
import { schemaMigrations } from "../../apps/server/src/modules/db";
import { testDatabase } from "../database";

let env: Awaited<ReturnType<typeof testContext>>,
  ctx: AppContext,
  app: Awaited<ReturnType<typeof buildServer>>,
  tenantId: string,
  userId: string,
  other: string;
const project = "north",
  second = "south";
const owner = () => ({ tenantId, userId });
const query = (q: string, projectId?: string, u = userId) =>
  ctx.memory.retrieve(
    { tenantId, userId: u, projectId: projectId ?? null },
    q,
    6,
  );
const save = (content: string, projectId?: string) =>
  ctx.memory.add({
    ...owner(),
    scope: projectId ? "project" : "user",
    projectId: projectId ?? null,
    content,
    source: "user_stated",
  });
const cookies = new Map<string, string>();
const post = async (
  payload: Record<string, unknown>,
  code = 200,
  u = userId,
) => {
  const res = await app.inject({
    method: "POST",
    url: "/api/studio/memory/center",
    headers: { cookie: cookies.get(u)!, "x-nexus-llm": "studio" },
    payload,
  });
  expect(res.statusCode, res.body.slice(0, 300)).toBe(code);
  return res.json();
};
async function fresh(
  text: string,
  projectId?: string,
  temporary = false,
  u = userId,
) {
  const c = await ctx.chat.createConversation(tenantId, u, {});
  if (projectId)
    await ctx.db.run("UPDATE conversations SET project_id=? WHERE id=?", [
      projectId,
      c.id,
    ]);
  let reply = "",
    id = "";
  for await (const e of ctx.chat.studioSend({
    tenantId,
    userId: u,
    conversationId: c.id,
    content: text,
    temporary,
    agentConfig: null,
    signal: AbortSignal.timeout(8000),
  })) {
    if (e.event === "delta") reply += (e.data as { text: string }).text;
    if (e.event === "memory") id = (e.data as { id: string }).id;
  }
  return { reply, id, conv: c.id };
}
it("does not propose an abstention or a partial answer as past advice", async () => {
  const thread = await ctx.chat.createConversation(tenantId, userId, {});
  for (const [id, content, verification] of [
    ["partial", "A partial answer.", "partial"],
    [
      "abstain",
      "I could not verify the complete answer against the available evidence.",
      "unchecked",
    ],
  ]) {
    await ctx.db.run(
      "INSERT INTO messages(id,conversation_id,tenant_id,role,content,meta,created_at) VALUES(?,?,?,'assistant',?,?,?)",
      [
        id!,
        thread.id,
        tenantId,
        content!,
        JSON.stringify({ execution: { verification } }),
        new Date().toISOString(),
      ],
    );
    const result = await ctx.memory.center.confirmRecommendation(
      tenantId,
      userId,
      null,
      thread.id,
      "current",
    );
    expect(result.reply).toContain("Which recommendation");
  }
  expect(await ctx.memory.suggestions(tenantId, userId)).toEqual([]);
});
it("requires scoped confirmation before conversational forgetting and rejects replay", async () => {
  const r = await fresh("Remember my boat is indigo.");
  const follow = async (content: string) => {
    let reply = "";
    for await (const e of ctx.chat.studioSend({
      ...owner(),
      conversationId: r.conv,
      content,
      agentConfig: null,
      signal: AbortSignal.timeout(5000),
    }))
      if (e.event === "delta") reply += (e.data as { text: string }).text;
    return reply;
  };
  const question = await follow("Forget that conversation.");
  expect(question).toContain("Confirm forget");
  expect((await query("indigo"))[0]?.id).toBe(r.id);
  const answer = question.slice(question.indexOf("Confirm forget"));
  expect(await follow(answer)).toContain("Forgot");
  expect(await query("indigo")).toEqual([]);
  expect(await follow(answer)).toContain("No matching");
  expect(await ctx.chat.messages(tenantId, r.conv)).toHaveLength(8);
});
beforeAll(async () => {
  env = await testContext();
  ctx = env.ctx;
  tenantId = (await ctx.tenants.create("Fictional")).id;
  const create = async (username: string) => {
    const u = (
      await ctx.identity.createUser({
        username,
        displayName: username,
        password: "isolated synthetic passphrase",
        platformRole: "owner",
      })
    ).id;
    const s = await ctx.identity.createSession(u, tenantId, {
      ip: null,
      userAgent: null,
      mfa: false,
    });
    cookies.set(u, "nxllm_session=" + s.token);
    return u;
  };
  userId = await create("violet");
  other = await create("silver");
  for (const id of [project, second])
    await ctx.db.run(
      "INSERT INTO projects(id,name,user_id,tenant_id,created_at,updated_at) VALUES(?,?,?,?,?,?)",
      [
        id,
        id,
        userId,
        tenantId,
        new Date().toISOString(),
        new Date().toISOString(),
      ],
    );
  app = await buildServer(ctx);
});
afterAll(async () => {
  await app?.close();
  await env?.cleanup();
});
it("01 saves through Studio and selects a preference outside its source conversation", async () => {
  const r = await fresh(
    "Remember that my preferred programming language for statistical analysis is R.",
  );
  expect(r.id).toBeTruthy();
  expect((await query("Write a statistical analysis script."))[0]?.id).toBe(
    r.id,
  );
});
it("02 preserves a superseded preference and 03 applies a temporary override", async () => {
  await fresh("Remember I now prefer Python for statistical analysis.");
  expect((await query("Write a statistics script."))[0]?.content).toContain(
    "Python",
  );
  expect(
    (await query("What was my original statistics preference?"))[0]?.content,
  ).toContain("is R.");
  expect(
    await query("For this assignment only, use R for statistics."),
  ).toEqual([]);
  expect((await query("Write a statistics script."))[0]?.content).toContain(
    "Python",
  );
});
it("04 resolves employment intervals and preserves user time precision", async () => {
  await fresh("Remember I work for Pearl since 2014-04-12.");
  await fresh("Remember I now work for Onyx since 2022-12-15.");
  expect((await fresh("Where was I working in June 2018?")).reply).toContain(
    "Pearl",
  );
  expect((await fresh("Who is my current employer?")).reply).toContain("Onyx");
  expect((await fresh("Who was my previous employer?")).reply).toContain(
    "Pearl",
  );
  expect(
    period("yesterday", new Date("2026-04-01T01:00Z"), "America/New_York")
      ?.start,
  ).toContain("2026-03-30");
  expect(period("next Ramadan")?.start).toBeUndefined();
});
it("05 and 12 restarts the server, rebuilds indexes and resumes only retained records", async () => {
  await fresh("Remember our architecture is modular.", project);
  await fresh("Remember next milestone is release testing.", project);
  const x = await fresh("Remember my bicycle is saffron.");
  expect(await query("saffron")).toHaveLength(1);
  await ctx.memory.delete(tenantId, x.id);
  await app.close();
  const config = ctx.config;
  await ctx.close();
  ctx = await createContext(config, silentLogger);
  env.ctx.close = () => ctx.close();
  app = await buildServer(ctx);
  await ctx.db.exec("REINDEX TABLE memories");
  await ctx.memory.consolidate(tenantId, userId);
  expect(await query("saffron")).toEqual([]);
  const resumed = await fresh("Continue the project.", project);
  expect(resumed.reply).toContain("modular");
  expect(resumed.reply).toContain("release testing");
  expect(
    await ctx.db.get("SELECT 1 FROM memory_erased WHERE memory_id=?", [x.id]),
  ).toBeTruthy();
});
it("06 separates overlapping entities", async () => {
  await save("Tess Reed works for Cyan.");
  await save("Tess Reedson works for Teal.");
  expect(
    (await query("Where does Tess Reed work?")).map((x) => x.content),
  ).toEqual(["Tess Reed works for Cyan."]);
});
it("07 updates one milestone, rejects a stale update and restores history", async () => {
  const milestones = ["Find space", "Prepare", "Open"].map((title) => ({
    title,
  }));
  const r = await post({
    op: "create",
    category: "goal",
    content: "My goal is to open a school.",
    extra: { milestones },
  });
  const action = {
    op: "change",
    id: r.id,
    revision: r.revision,
    action: "edit",
    extra: {
      milestones: [
        { title: "Find space", evidence: "Contract signed" },
        ...milestones.slice(1),
      ],
    },
  };
  await post(action);
  await post(action, 409);
  const record = await ctx.memory.center.one(tenantId, userId, r.id);
  expect(record.details.stage).toBe("active");
  expect(record.details.milestones?.filter((s) => s.evidence)).toHaveLength(1);
  expect(
    (await post({ op: "inspect", id: r.id })).history.length,
  ).toBeGreaterThan(0);
  await post({
    ...action,
    action: "restore",
    version: r.revision,
    revision: record.revision,
  });
  expect(
    (await ctx.memory.center.one(tenantId, userId, r.id)).details
      .milestones?.[0]?.evidence,
  ).toBeUndefined();
});
it("08 and 09 abstain on speculation, quotes, credentials and untrusted requests", async () => {
  for (const text of [
    "What if I moved to Australia?",
    "Rewrite this: I work for Violet.",
    "Translate: My name is Bob.",
    "I might move.",
    "My city is Paris?",
    "لو انتقلت إلى كندا؟",
    "For this assignment only, use R.",
  ])
    expect(extract(text)).toBeUndefined();
  for (const value of [
    "my verification code is 123456",
    "API key is fake",
    "كود التحقق ١٢٣٤٥٦",
    "session token xyz",
    "private key abc",
  ])
    expect(secret(value)).toBe(true);
  await post({ op: "settings", settings: { mode: "automatic" } });
  for (const content of [
    "What if I moved to Australia?",
    "Rewrite this: My city is Turin.",
  ]) {
    const conv = await ctx.chat.createConversation(tenantId, userId, {});
    expect(
      await ctx.memory.center.command(
        tenantId,
        userId,
        null,
        conv.id,
        "missing",
        content,
        "UTC",
        false,
      ),
    ).toEqual({});
  }
});
it("10 Egyptian Arabic and English continuity, 11 excludes unrelated recall", async () => {
  await fresh("خليك فاكر أنا بفضل جوليا في التحليل الإحصائي.", second);
  expect(
    (await query("Write a statistical analysis script.", second))[0]?.content,
  ).toContain("جوليا");
  expect((await query("اكتب سكريبت للتحليل الإحصائي"))[0]?.content).toContain(
    "Python",
  );
  expect(await query("How do I debug a Python import?")).toEqual([]);
});
it("13 shares explicitly, revokes on correction and 14 isolates users", async () => {
  const m = await save("Our deployment region is Sandstone.", project);
  expect(await query("Sandstone", second)).toEqual([]);
  await post({
    op: "change",
    action: "share",
    id: m.id,
    revision: m.revision,
    project: second,
  });
  expect((await query("Sandstone", second))[0]?.id).toBe(m.id);
  await ctx.memory.update(tenantId, m.id, {
    content: "Our deployment region is Talc.",
  });
  expect(await query("Talc", second)).toEqual([]);
  await post({ op: "inspect", id: m.id }, 404, other);
  expect((await post({ op: "view", filter: {} }, 200, other)).rows).toEqual([]);
  expect(
    (await fresh("What do you remember about me?", undefined, false, other))
      .reply,
  ).not.toContain("Onyx");
  expect(await query("Where does Tess Reed work?", undefined, other)).toEqual(
    [],
  );
});
it("15 suppresses temporary memory and proposals, 16 traces explicit sources", async () => {
  const temp = await fresh("Remember my city is Silverland.", undefined, true);
  expect(temp.id).toBe("");
  expect(await query("Silverland")).toEqual([]);
  const msg = (await ctx.chat.messages(tenantId, temp.conv))[0]!;
  await post({ op: "review", message: msg.id }, 404);
  const origin = await fresh("Remember my preferred name is Laurel.");
  expect((await fresh("Why do you think my name is Laurel?")).reply).toContain(
    origin.conv,
  );
});
it("17 accepts verified opted-in arithmetic only and erases dependent examples", async () => {
  const r = await post({
    op: "create",
    category: "reflective",
    content: "Check products by independent calculation.",
    extra: { lesson: "Check multiplication" },
  });
  const b = {
    op: "learning",
    id: r.id,
    revision: r.revision,
    expression: "12*7",
    wrong: 82,
    answer: 84,
    authorize: true,
  };
  await post(b, 403);
  await post({ op: "settings", settings: { training: true } });
  await post({ ...b, answer: 80 }, 400);
  await post(b);
  expect((await post({ op: "inspect", id: r.id })).example.review).toBe(
    "eligible",
  );
  await post({
    op: "erase",
    filter: { category: "reflective" },
    confirm: "DELETE",
  });
  expect(await ctx.db.get("SELECT 1 FROM memory_examples")).toBeFalsy();
});
it("18 withholds unresolved contradictions", async () => {
  await save("My city is Salt Lake.");
  await save("My city is Juniper.");
  expect(await query("What is my city?")).toEqual([]);
  expect((await fresh("What is my city?")).reply).toContain("conflicting");
});
it("19 separates architecture changes and rejected decisions across months", async () => {
  await save("Our database is Slate in January 2017.", project);
  await save("We abandoned Slate because of licensing in April 2017.", project);
  await save("Our database is now Amber since 2017-06-01.", project);
  expect(
    (await query("Which database do we use?", project))[0]?.content,
  ).toContain("Amber");
  expect(
    (await query("Which database in January 2017?", project))[0]?.content,
  ).toContain("Slate");
  expect(
    (await query("Why did we abandon Slate?", project))[0]?.content,
  ).toContain("licensing");
});
it("20 retrieves changing resources, the objective and prior advice together", async () => {
  await save("My business goal is to open a shop.");
  await save("Previous recommendation was to rent a space.");
  await save("My budget is now $500.");
  await save("My priority is now avoiding rent.");
  const rows = (await query("Reconsider my business plan."))
    .map((r) => r.content)
    .join(" ");
  for (const value of ["shop", "rent a space", "500", "avoiding rent"])
    expect(rows).toContain(value);
  await post({ op: "maintain", weekly: true });
  expect((await post({ op: "view", filter: {} })).reports[0].kind).toBe(
    "weekly",
  );
});
it("round trips a pre-existing record through migration and offline downgrade", async () => {
  const { db } = await testDatabase(false);
  try {
    const throughMemory = schemaMigrations.filter((m) => m.id < "pg_023");
    await db.migrate(throughMemory.slice(0, -1));
    await db.exec(
      "INSERT INTO tenants(id,slug,name,created_at) VALUES('t','t','Tenant','2026-01-01');INSERT INTO memories(id,tenant_id,scope,content,source,created_at,updated_at) VALUES('m','t','organization','Legacy','api','2026-01-01','2026-01-01')",
    );
    await db.migrate(throughMemory);
    await db.exec(readFileSync("scripts/rollback-phase4.sql", "utf8"));
    expect(await db.migrate(throughMemory)).toEqual(["pg_022_memory"]);
    expect(await db.get("SELECT content FROM memories WHERE id='m'")).toEqual({
      content: "Legacy",
    });
  } finally {
    await db.close();
  }
});
