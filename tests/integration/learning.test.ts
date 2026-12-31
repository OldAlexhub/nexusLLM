import { beforeAll, afterAll, it, expect, vi } from "vitest";
import { testContext } from "../helpers";
import {
  settings,
  hash,
} from "../../apps/server/src/modules/learning/diagnosis";
import {
  decision,
  inspect,
  exportPool,
} from "../../apps/server/src/modules/learning/review";
import { guard } from "../../apps/server/src/modules/learning/isolation";
import { library } from "../../apps/server/src/modules/evaluation/library";
import { buildServer } from "../../apps/server/src/http/server";
import type { Scope } from "../../apps/server/src/modules/learning/report";
let env: Awaited<ReturnType<typeof testContext>>,
  scope: Scope,
  t: string,
  u: string,
  c: string,
  other: string;
const policy = settings.parse({
  enabled: true,
  conversation: true,
  corrections: true,
  export: true,
  personal: true,
  synthetic: true,
});
const msg = async (id: string, role: string, text: string) => {
  await env.ctx.db.run(
    "INSERT INTO messages(id,tenant_id,conversation_id,role,content,created_at) VALUES(?,?,?,?,?,now()::text)",
    [id, t, c, role, text],
  );
};
const ex = async (answer: string) =>
  env.ctx.db.all<{ id: number; outcome: string; parent_id: number }>(
    "SELECT * FROM experiences WHERE response_id=? ORDER BY id",
    [answer],
  );
beforeAll(async () => {
  env = await testContext();
  const { ctx } = env;
  await ctx.automation.stop();
  t = (await ctx.tenants.create("Test")).id;
  const create = (username: string) =>
    ctx.identity.createUser({
      username,
      displayName: username,
      password: "synthetic secure fixture phrase",
      platformRole: "owner",
    });
  u = (await create("first")).id;
  other = (await create("second")).id;
  scope = [t, u, ""];
  c = (await ctx.chat.createConversation(t, u, {})).id;
});
afterAll(async () => {
  await env.cleanup();
});
it("starts off, requires both consents and never promotes a rating", async () => {
  const { db, learning: l } = env.ctx;
  await msg("off", "user", "11 + 2");
  expect(await l.drain()).toBe(0);
  await l.configure(scope, policy);
  await msg("q1", "user", "184 + 2");
  await msg("r1", "assistant", "184 + 2 = 180");
  await db.run(
    "INSERT INTO feedback(id,tenant_id,message_id,rating,created_by,created_at) VALUES('rating',?,'r1',1,?,now()::text)",
    [t, u],
  );
  await msg("f1", "user", "Correct answer 186");
  await Promise.all([l.drain(), l.drain()]);
  const cases = await ex("r1");
  expect(cases.map((x) => x.outcome)).toEqual([
    "failure",
    "unknown",
    "unknown",
  ]);
  expect(cases[2]?.parent_id).toBe(cases[0]?.id);
  expect(
    await db.get("SELECT status,example FROM learning_candidates"),
  ).toEqual({ status: "privacy-ineligible", example: null });
  await expect(inspect(l, [t, other, ""], cases[0]!.id)).rejects.toThrow();
});
it("isolates users on Studio endpoints and disallows forged labels", async () => {
  const { ctx } = env,
    app = await buildServer(ctx);
  try {
    const auth = await ctx.identity.createSession(other, t, {
      ip: null,
      userAgent: null,
      mfa: false,
    });
    const post = (payload: Record<string, unknown>) =>
      app.inject({
        url: "/api/studio/learning",
        method: "POST",
        headers: {
          "x-nexus-llm": "studio",
          cookie: "nxllm_session=" + auth.token,
        },
        payload,
      });
    expect((await post({ op: "configure", policy })).statusCode).toBe(200);
    expect(
      (await post({ op: "inspect", id: (await ex("r1"))[0]!.id })).statusCode,
    ).toBe(404);
    expect(
      (await post({ op: "review", id: 1, decision: "approve", verified: true }))
        .statusCode,
    ).toBe(400);
    expect((await post({ op: "dashboard" })).json().counts.total).toBe(0);
  } finally {
    await app.close();
  }
});
it("retries a failed consumer without duplicating the source", async () => {
  const { db, learning: l } = env.ctx;
  await msg("q2", "user", "321 - 7");
  await msg("r2", "assistant", "314");
  const trap = vi
    .spyOn(l, "save")
    .mockRejectedValueOnce(new Error("temporary"));
  try {
    await l.drain();
    expect(
      (
        await db.get<{ state: string }>(
          "SELECT state FROM learning_events WHERE message_id='r2'",
        )
      )?.state,
    ).toBe("retry");
    await db.exec("UPDATE learning_events SET next_at=0 WHERE state='retry'");
    await l.drain();
    expect((await ex("r2")).length).toBe(1);
  } finally {
    trap.mockRestore();
  }
});
it("requires independent arithmetic, rechecks export, and revokes on Phase 4 opt-out", async () => {
  const { db, learning: l, memory } = env.ctx;
  const prefs = await memory.center.settings(t, u);
  await memory.center.configure(t, u, { ...prefs, training: true });
  await msg("q3", "user", "183 + 705");
  await msg("r3", "assistant", "887");
  await msg("f3", "user", "Wrong. The correct answer is 888");
  await l.drain();
  const [, fix] = await ex("r3");
  await expect(exportPool(l, scope, "personal")).rejects.toThrow();
  await decision(l, scope, fix!.id, "approve");
  const output = await exportPool(l, scope, "personal", "multi-turn");
  expect(output.records).toHaveLength(1);
  expect(JSON.stringify(output)).toContain("888");
  await memory.center.configure(t, u, { ...prefs, training: false });
  expect(await db.all("SELECT * FROM learning_candidates")).toHaveLength(0);
  await expect(exportPool(l, scope, "personal")).rejects.toThrow();
});
it("removes edited sources, invalidates summaries and honors conversation exclusion", async () => {
  const { db, learning: l } = env.ctx;
  await l.analyze(scope);
  await db.run("UPDATE messages SET content='updated' WHERE id='q2'");
  expect(await ex("r2")).toHaveLength(0);
  expect(await l.briefing(t, u)).toBeUndefined();
  await db.run("UPDATE conversations SET learning_disabled=true WHERE id=?", [
    c,
  ]);
  await msg("excluded", "user", "Do not collect this");
  expect(
    await db.all("SELECT id FROM learning_events WHERE conversation_id=?", [c]),
  ).toHaveLength(0);
  await db.run("UPDATE conversations SET learning_disabled=false WHERE id=?", [
    c,
  ]);
});
it("routes and votes stay distinct from answer correctness", async () => {
  const { db, learning: l } = env.ctx;
  await db.run(
    "INSERT INTO routing_decisions VALUES('route',?,?,?,NULL,'studio','arithmetic','complete',true,?,NULL,now()::text)",
    [
      t,
      u,
      c,
      JSON.stringify({
        selectedId: "test",
        adapterId: "example",
        mode: "fast",
        tools: ["calculate"],
        elapsedMs: 12,
      }),
    ],
  );
  await db.run(
    "UPDATE routing_decisions SET feedback='correction' WHERE id='route'",
  );
  await l.drain();
  const report = await l.analyze(scope);
  expect(
    report?.profiles.find((x) => x.population === "routing")?.unknown,
  ).toBe(1);
  expect(report?.counts?.feedback).toBe(1);
});
it("uses development observations only and excludes protected content and validation", async () => {
  const { db, learning: l } = env.ctx;
  const pack = ["development", "protected", "validation"].map(
    (partition, i) => ({
      id: "case-" + i,
      category: "category-" + i,
      subcategory: "fixture",
      partition,
      prompt: "prompt-" + i,
      context: "",
      expected: "label-" + i,
      method: "exact",
      difficulty: "beginner",
    }),
  );
  await db.run(
    "INSERT INTO evaluation_suites VALUES('suite',?,?,'Test',?,?,now()::text,'pack',1)",
    [t, u, JSON.stringify(pack), hash("test")],
  );
  await db.run(
    "INSERT INTO evaluation_runs(id,tenant_id,created_by,suite_id,targets,created_at,updated_at) VALUES('run',?,?,'suite','[]',now()::text,now()::text)",
    [t, u],
  );
  for (let index = 0; index < 3; index++)
    await db.run(
      "INSERT INTO evaluation_observations VALUES('run',0,?,1,1,?,now()::text)",
      [
        index,
        JSON.stringify({
          index,
          target: 0,
          outcome: "correct",
          answer: "hidden",
          elapsedMs: 2,
        }),
      ],
    );
  await db.exec("UPDATE evaluation_runs SET status='succeeded' WHERE id='run'");
  await l.drain();
  const records = await db.all(
    "SELECT * FROM experiences WHERE population='development'",
  );
  expect(records).toHaveLength(1);
  expect(JSON.stringify(records)).not.toMatch(
    /hidden|prompt-|label-|category-[12]/,
  );
  const g = guard(library);
  const item = library.find((x) => x.partition === "protected")!;
  expect(Boolean(g.check(item.prompt))).toBe(true);
  expect(g.check("new formulation", item.id)).toBe("family");
});
it("suppresses duplicate ticks and retains owner exclusions after restart-equivalent reads", async () => {
  const { learning: l } = env.ctx;
  const first = Date.now() + 86400000;
  const results = await Promise.all([
    l.analyze(scope, "", first, true),
    l.analyze(scope, "", first, true),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  await l.configure(scope, { ...policy, enabled: false });
  expect((await l.policy(scope)).enabled).toBe(false);
  expect((await l.summary(scope)).counts?.total).toBe(0);
});
it("preserves inherited exclusions when a project changes only its reporting window", async () => {
  const { db, learning: l } = env.ctx;
  await l.configure(scope, { ...policy, exclude: ["translation"] });
  const project: Scope = [t, u, "project-window"];
  await db.run(
    "INSERT INTO projects(id,tenant_id,user_id,name,created_at,updated_at) VALUES('project-window',?,?,'Window',now()::text,now()::text)",
    [t, u],
  );
  await l.configure(project, policy);
  await db.run("UPDATE conversations SET project_id=? WHERE id=?", [
    project[2],
    c,
  ]);
  await msg("window-question", "user", "115 * 2");
  await msg("window-response", "assistant", "230");
  await l.drain();
  expect(await ex("window-response")).toHaveLength(1);
  const effective = await l.configure(project, { ...policy, window: 14 });
  expect(effective.exclude).toEqual(["translation"]);
  expect(await ex("window-response")).toHaveLength(1);
  await l.configure(scope, { ...policy, enabled: false });
  expect(await ex("window-response")).toHaveLength(0);
});
