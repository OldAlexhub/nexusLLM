import { it, expect, beforeEach, afterEach } from "vitest";
import { testContext } from "../helpers";
import { setTimeout as wait } from "node:timers/promises";
import { buildServer } from "../../apps/server/src/http/server";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spec, type Task } from "../../apps/server/src/modules/automation/plan";
let env: Awaited<ReturnType<typeof testContext>>, t: string, u: string;
const create = async (v: object = {}) =>
  (await env.ctx.assignments.create(t, u, {
    objective: "Calculate 8 * 9",
    ...v,
  })) as Task;
const change = (id: string, op: string, params: object = {}) =>
  env.ctx.assignments.control(t, u, id, { op, ...params });
async function until(id: string, status: string) {
  for (let i = 0; i < 100; i++) {
    await env.ctx.assignments.due();
    const r = await env.ctx.assignments.require(t, u, id);
    if (r.status === status) return r;
    await wait(50);
  }
  throw Error(
    "Expected " +
      status +
      " but got " +
      (await env.ctx.assignments.require(t, u, id)).status,
  );
}
beforeEach(async () => {
  env = await testContext();
  const { ctx } = env;
  t = (await ctx.tenants.create("Test assignments")).id;
  u = (
    await ctx.identity.createUser({
      username: "fixture",
      displayName: "Test",
      password: "temporary automation testing credential",
      platformRole: "owner",
    })
  ).id;
  ctx.jobs.start(50);
  await ctx.jobs.tick();
});
afterEach(async () => env.cleanup());
it("rejects stale approvals, simultaneous approvals and unauthorized reads", async () => {
  const r = await create({ outbox: true }),
    a = env.ctx.assignments;
  const before = await until(r.id, "waiting for approval");
  await change(r.id, "amend", { instruction: "Add a JSON file", revision: 1 });
  const after = await until(r.id, "waiting for approval");
  await expect(
    change(r.id, "approve", {
      node: "outbox",
      hash: before.data.approvals.outbox!.hash,
    }),
  ).rejects.toThrow();
  await expect(a.details(t, "other", r.id)).rejects.toThrow();
  const file = (await a.details(t, u, r.id)).files[0] as { id: string };
  await expect(a.download("other", u, r.id, file.id)).rejects.toThrow();
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      change(r.id, "approve", {
        node: "outbox",
        hash: after.data.approvals.outbox!.hash,
      }),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  await until(r.id, "completed");
  expect(
    await env.ctx.db.all("SELECT at FROM assignment_receipts WHERE task_id=?", [
      r.id,
    ]),
  ).toHaveLength(1);
}, 25000);
it("refuses a revoked tool on resume, including previously verified checkpoints", async () => {
  const r = await create({ outbox: true });
  await until(r.id, "waiting for approval");
  await change(r.id, "pause");
  await env.ctx.assignments.configure(t, u, "", { limits: { calculate: 0 } });
  await change(r.id, "resume");
  expect((await until(r.id, "failed")).data.failure).toBe("Permission denial");
  expect(await env.ctx.db.all("SELECT at FROM assignment_receipts")).toEqual(
    [],
  );
});
it("triggers on the named attachment and rejects temporary chat intake", async () => {
  const { ctx } = env;
  const c = await ctx.chat.createConversation(t, u, {});
  const request = {
    conversationId: c.id,
    arrival: "data.csv",
    objective: "Analyze the dataset",
  };
  const r = await create(request);
  await until(r.id, "waiting for information");
  await ctx.attachments.add(
    t,
    u,
    c.id,
    "data.csv",
    Buffer.from("name,count\nA,4\nB,8"),
  );
  await ctx.assignments.due(Date.now() + 6000);
  const x = await until(r.id, "completed");
  expect(
    x.data.nodes.find((n) => n.tool === "analysis")?.result?.text,
  ).toContain("mean 6");
  await ctx.db.run("UPDATE conversations SET temporary=true WHERE id=?", [
    c.id,
  ]);
  await expect(create(request)).rejects.toThrow();
}, 15000);
it("serializes catch-up runs, honors skip and review, and ends cancelled schedules", async () => {
  const a = env.ctx.assignments;
  await env.ctx.automation.stop();
  const at = Date.now() + 120000;
  for (const missed of ["catch", "review", "skip", "once"]) {
    const r = await create({
      level: 4,
      schedule: { kind: "interval", at, minutes: 1, missed, limit: 3 },
    });
    await a.scheduled(at + 300000);
    const runs = await env.ctx.db.all<Task>(
      "SELECT * FROM assignments WHERE series_id=? ORDER BY slot",
      [r.id],
    );
    expect(runs).toHaveLength(
      missed === "catch" ? 3 : missed === "once" ? 1 : 0,
    );
    if (missed === "catch")
      expect(runs[2]?.data.spec.depends).toContain(runs[1]?.id);
    if (missed === "review")
      expect(
        (await a.dashboard(t, u)).series.find((s) => s.id === r.id)?.state,
      ).toBe("review");
    await a.seriesAction(t, u, r.id, { op: "cancel" });
    await expect(
      a.seriesAction(t, u, r.id, { op: "resume" }),
    ).rejects.toThrow();
  }
});
it("uses the shared desktop and VS Code bridge with revocable task-only controls", async () => {
  const { ctx } = env,
    app = await buildServer(ctx);
  const { assignmentControl, pairInventory } = createRequire(import.meta.url)(
    "../../apps/vscode/client.cjs",
  );
  app.get("/agents/bridge-fixture/v1/info", async () => ({
    version: "fixture",
    capabilities: { desktopSkills: ["vscode"] },
  }));
  try {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const url =
      "http://127.0.0.1:" +
      (app.server.address() as { port: number }).port +
      "/agents/bridge-fixture/v1";
    const root = join(env.dir, "example");
    mkdirSync(root);
    for (const name of ["index.html", ".env", "token.txt"])
      writeFileSync(join(root, name), "private fixture contents");
    const connection = { url, key: "fixture", user: "test" };
    for (const client of ["desktop", "vscode"]) {
      const r = await create({ client });
      await until(r.id, "waiting for client");
      const code = async (op: string) =>
        r.id + "." + ((await change(r.id, op)) as { token: string }).token;
      const token = await code("link");
      const remote = (op: string) =>
        assignmentControl(
          connection,
          "/assignment " + op + " " + token,
          async () => true,
          AbortSignal.timeout(3000),
        );
      expect(await remote("pause")).toContain("paused");
      await remote("resume");
      await until(r.id, "waiting for client");
      await change(r.id, "unlink");
      await expect(remote("status")).rejects.toThrow();
      const cmd = "/pair " + (await code("pair"));
      await expect(
        pairInventory(
          connection,
          cmd,
          client,
          root,
          async () => false,
          AbortSignal.timeout(3000),
        ),
      ).rejects.toThrow();
      await pairInventory(
        connection,
        cmd,
        client,
        root,
        async () => true,
        AbortSignal.timeout(3000),
      );
      const done = await until(r.id, "completed");
      expect(
        done.data.nodes.find((n) => n.tool === "client")?.result?.text,
      ).toBe("index.html");
    }
  } finally {
    await app.close();
  }
}, 25000);
it("requires explicit recurrence, rejects arbitrary tools and invalid limits", async () => {
  for (const raw of [
    { runtime: -1 },
    { level: 5 },
    { tools: ["shell"] },
    { files: new Array(9).fill("f") },
    { limits: { read: 15 } },
  ])
    expect(spec.safeParse({ objective: "Demo", ...raw }).success).toBe(false);
  await expect(
    create({ objective: "Every Monday prepare a report" }),
  ).rejects.toThrow();
});
