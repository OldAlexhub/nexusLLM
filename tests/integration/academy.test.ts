import { expect, it } from "vitest";
import { resolve } from "node:path";
import { testContext } from "../helpers";
import { spec } from "../../apps/server/src/modules/academy/plan";
import type { Scope } from "../../apps/server/src/modules/learning/report";
it("reads only a linked current project document and withdraws evidence when unlinked", async () => {
  const env = await testContext(),
    { ctx } = env,
    { db, academy: a } = ctx;
  try {
    await ctx.automation.stop();
    const t = (await ctx.tenants.create("Reading room")).id;
    const u = (
      await ctx.identity.createUser({
        username: "reader",
        displayName: "Reader",
        platformRole: "owner",
        password: "synthetic reading room password",
      })
    ).id;
    const s: Scope = [t, u, "book"],
      personal: Scope = [t, u, ""];
    const kb = await ctx.knowledge.create(t, "Transit primer", "");
    await db.run(
      "INSERT INTO projects(id,tenant_id,user_id,name,knowledge_base_id,created_at,updated_at) VALUES('book',?,?,'Transit',?,now()::text,now()::text)",
      [t, u, kb.id],
    );
    await db.run(
      "INSERT INTO models(id,name,kind,file_path,file_size,created_at) VALUES('fixture','Reading fixture','chat',?,0,now()::text)",
      [resolve("package.json")],
    );
    ctx.jobs.start(40);
    const { document } = await ctx.knowledge.addDocument(t, kb.id, {
      filename: "handbook.txt",
      mime: "text/plain",
      data: Buffer.from(
        "Chapter One\nShuttle means a short route vehicle.\nChapter Two\nReserve means spare vehicle.",
      ),
    });
    await expect
      .poll(async () => (await ctx.knowledge.document(t, document.id)).status, {
        timeout: 12000,
      })
      .toBe("indexed");
    const input = spec.parse({
      model: "fixture",
      request: "Study document definitions",
      sources: [
        {
          kind: "project",
          value: document.id,
          name: "Handbook",
          rights: "original",
        },
      ],
    });
    await expect(a.draft(s, input)).rejects.toThrow();
    for (const scope of [personal, s])
      await ctx.learning.configure(scope, {
        enabled: true,
        synthetic: true,
        project: true,
        export: true,
      });
    await expect(a.draft(personal, input)).rejects.toThrow();
    const id = await a.draft(s, input);
    await expect(a.get(personal, id)).rejects.toThrow();
    await a.control(s, id, "start");
    await a.due();
    await expect
      .poll(async () => (await a.get(s, id)).data.stage, { timeout: 10000 })
      .toContain("Sources inspected");
    const reading = (await a.dashboard(s, id)).x?.data.reading;
    expect(reading?.records[0]?.training).toBe(false);
    expect(JSON.stringify(reading)).toContain("short route vehicle");
    await db.run("UPDATE projects SET knowledge_base_id=NULL WHERE id='book'");
    expect(JSON.stringify(await a.dashboard(s, id))).not.toContain(
      "short route vehicle",
    );
    await a.due();
    await expect.poll(async () => (await a.get(s, id)).status).toBe("paused");
    expect((await a.get(s, id)).data.calls).toBe(0);
    const personalId = await a.draft(
      personal,
      spec.parse({ model: "fixture", request: "Study percentages" }),
    );
    await ctx.learning.configure(personal, {
      enabled: true,
      synthetic: true,
      project: false,
    });
    expect((await a.get(personal, personalId)).status).toBe("draft");
    await a.control(personal, personalId, "delete");
    expect((await a.dashboard(s)).studies).toHaveLength(0);
  } finally {
    await env.cleanup();
  }
}, 35000);
