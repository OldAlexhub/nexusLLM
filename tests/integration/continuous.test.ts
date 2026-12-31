import { it, expect } from "vitest";
import { testContext } from "../helpers";
import { library } from "../../apps/server/src/modules/evaluation/library";
import { readFileSync } from "node:fs";
import { schemaMigrations } from "../../apps/server/src/modules/db";
it("keeps private experiments isolated, rejects invalid data and checks both sides of preferences and prior turns", async () => {
  const env = await testContext(),
    { ctx } = env;
  try {
    await ctx.automation.stop();
    const t = (await ctx.tenants.create("Private test")).id;
    const owner = async (name: string) =>
      (
        await ctx.identity.createUser({
          username: name,
          displayName: name,
          password: "example training lab phrase",
          platformRole: "owner",
        })
      ).id;
    const u = await owner("trainer"),
      other = await owner("reviewer");
    const save = (a: unknown) =>
      ctx.training.addDataset(
        t,
        u,
        "Synthetic",
        Array.from({ length: 6 }, (_, i) =>
          JSON.stringify({
            prompt: "Identify color " + i,
            response: "rose",
            ...(!i ? (a as object) : {}),
          }),
        ).join("\n"),
        true,
      );
    await expect(save({ response: "" })).rejects.toThrow(/Line 1/);
    await expect(
      save({ history: [{ role: "assistant", content: "abc" }] }),
    ).rejects.toThrow(/Line 1/);
    const item = library.find((x) => x.partition === "protected")!;
    for (const field of [
      { prompt: item.prompt },
      { rejected: item.prompt },
      {
        history: [
          { role: "user", content: item.prompt },
          { role: "assistant", content: "reply" },
        ],
      },
    ])
      await expect(save(field)).rejects.toThrow(/protected/);
    const d = await save({});
    await expect(ctx.training.inspect(t, other, d.id)).rejects.toThrow();
    expect(await ctx.training.inspect(t, u, d.id)).toHaveLength(6);
    await expect(ctx.continuous.auth(t, u)).rejects.toThrow(/consent/);
    await ctx.db.exec(readFileSync("scripts/rollback-phase10.sql", "utf8"));
    await ctx.db.exec(readFileSync("scripts/rollback-phase9.sql", "utf8"));
    await ctx.db.exec(readFileSync("scripts/rollback-phase8.sql", "utf8"));
    expect(await ctx.db.migrate(schemaMigrations)).toEqual([
      "pg_026_continuous","pg_027_evolution","pg_028_lifecycle",
    ]);
    await ctx.db.run(
      "INSERT INTO models(id,name,kind,file_path,file_size,created_at) VALUES('base8','Scope test','chat','test-only',0,now()::text)",
    );
    await ctx.db.run(
      "INSERT INTO training_snapshots(dataset,manifest) VALUES(?, '{}'::jsonb)",
      [d.id],
    );
    const descendant = (await save({})).id;
    await ctx.db.run(
      "INSERT INTO training_runs(id,tenant_id,created_by,dataset_id,base_model_id,name,configuration,status,storage_path,created_at,updated_at) VALUES('parent8',?,?,?,'base8','Synthetic scope test',?,'failed','test-only',now()::text,now()::text)",
      [t, u, d.id, JSON.stringify({ method: "sft" })],
    );
    await expect(
      ctx.db.run(
        "UPDATE training_runs SET status='approved' WHERE id='parent8'",
      ),
    ).rejects.toThrow(/cannot be activated/);
    await ctx.training.assertUsable(t, u, descendant, "parent8");
    await ctx.db.run(
      "UPDATE training_snapshots SET blocked='Source withdrawn' WHERE dataset=?",
      [d.id],
    );
    await expect(
      ctx.training.assertUsable(t, u, descendant, "parent8"),
    ).rejects.toThrow(/quarantined/);
    await expect(ctx.training.inspect(t, u, d.id)).rejects.toThrow(
      /quarantined/,
    );
    expect(await ctx.training.inspect(t, u, descendant)).toHaveLength(6);
  } finally {
    await env.cleanup();
  }
});
