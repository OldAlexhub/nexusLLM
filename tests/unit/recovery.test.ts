import { afterEach, expect, it } from "vitest";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { testContext } from "../helpers";
import { Jobs } from "../../apps/server/src/modules/jobs";
import { CATALOG } from "../../apps/server/src/modules/models";
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

it("removes only the registered file even when imported bytes match a catalogue entry", async () => {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const { ctx } = env;
  const imported = join(ctx.config.modelsDir, "imported", "one.gguf");
  const unrelated = join(ctx.config.modelsDir, CATALOG[0]!.id, "keep.gguf");
  mkdirSync(join(ctx.config.modelsDir, "imported"), { recursive: true });
  mkdirSync(join(ctx.config.modelsDir, CATALOG[0]!.id), { recursive: true });
  writeFileSync(imported, "registered test bytes");
  writeFileSync(unrelated, "unrelated bytes");
  await ctx.db.run(
    "INSERT INTO models (id,name,kind,file_path,file_size,catalog_id,created_at) VALUES (?,?,?,?,?,?,?)",
    [
      "mdl_remove",
      "Imported",
      "chat",
      imported,
      21,
      CATALOG[0]!.id,
      new Date().toISOString(),
    ],
  );
  const tenant = await ctx.tenants.create("Protected specialist");
  const agent = await ctx.agents.create(
    tenant.id,
    { name: "Uses model", config: { modelId: "mdl_remove" } },
    null,
  );
  await ctx.agents.publish(tenant.id, agent.id, "test", null);
  await ctx.agents.update(tenant.id, agent.id, { config: { modelId: null } });
  await expect(ctx.models.remove("mdl_remove")).rejects.toThrow(
    /published model/,
  );
  expect(existsSync(imported)).toBe(true);
  await ctx.agents.publish(
    tenant.id,
    agent.id,
    "use automatic selection",
    null,
  );
  expect(await ctx.models.remove("mdl_remove")).toEqual({ deletedFiles: true });
  expect(existsSync(imported)).toBe(false);
  expect(existsSync(unrelated)).toBe(true);
});

it("fences stale job completion after a new release recovers the work", async () => {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const first = new Jobs(env.ctx.db, env.ctx.log),
    second = new Jobs(env.ctx.db, env.ctx.log);
  cleanup.push(
    () => first.stop(),
    () => second.stop(),
  );
  let finish!: () => void, entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const held = new Promise<void>((resolve) => {
    finish = resolve;
  });
  first.register(
    "race",
    async () => {
      entered();
      await held;
      return { owner: "old" };
    },
    { resumable: true },
  );
  second.register("race", async () => ({ owner: "new" }), { resumable: true });
  const job = await first.enqueue("race", "deployment overlap", {});
  await first.tick();
  await started;
  await env.ctx.db.run("DELETE FROM leases WHERE name='jobs'");
  await second.tick();
  for (
    let i = 0;
    i < 100 && (await second.require(job.id)).status !== "succeeded";
    i++
  )
    await new Promise((r) => setTimeout(r, 10));
  finish();
  await first.stop();
  expect(await second.require(job.id)).toMatchObject({
    status: "succeeded",
    result: { owner: "new" },
    attempts: 2,
  });
});
