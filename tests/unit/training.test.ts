import { afterEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testContext } from "../helpers";
import { trainingEnvironment } from "../../apps/server/src/modules/training/runtime";
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
const examples = Array.from({ length: 8 }, (_, i) =>
  JSON.stringify({
    prompt: `Approved question ${i}`,
    response: `Approved response ${i}`,
  }),
).join("\n");
async function environment() {
  const env = await testContext();
  cleanups.push(env.cleanup);
  await env.ctx.jobs.stop();
  const user = await env.ctx.identity.createUser({
    username: "training-owner",
    displayName: "Trainer",
    password: "correct horse training fixture",
    platformRole: "owner",
  });
  const tenant = await env.ctx.tenants.create("Training company");
  return { ...env, user, tenant };
}
async function registeredBase(
  ctx: Awaited<ReturnType<typeof testContext>>["ctx"],
) {
  await ctx.db.run(
    "INSERT INTO models (id,name,kind,file_path,file_size,catalog_id,license_verified,created_at) VALUES (?,?,?,?,?,?,?,?)",
    [
      "mdl_train",
      "Training fixture",
      "chat",
      join(ctx.config.modelsDir, "fixture.gguf"),
      1,
      "qwen2.5-0.5b-instruct-q4km",
      1,
      new Date().toISOString(),
    ],
  );
  vi.spyOn(ctx.training, "baseReady").mockReturnValue(true);
  vi.spyOn(ctx.training.runtime, "describe").mockReturnValue({
    ready: true,
    installing: false,
    supported: true,
    device: "cpu",
    pythonVersion: "test",
    installed: {},
  });
}
it("validates approved datasets and isolates the immutable training split by owner", async () => {
  const { ctx, user, tenant } = await environment();
  await expect(
    ctx.training.addDataset(tenant.id, user.id, "Unapproved", examples, false),
  ).rejects.toThrow(/approved/);
  await expect(
    ctx.training.addDataset(
      tenant.id,
      user.id,
      "Duplicates",
      examples +
        "\n" +
        JSON.stringify({
          prompt: "  APPROVED   question 0  ",
          response: "Leak",
        }),
      true,
    ),
  ).rejects.toThrow(/repeats/);
  await expect(
    ctx.training.addDataset(
      tenant.id,
      user.id,
      "Executable",
      Array(6).fill('{"prompt":"a","response":"b","code":"exec"}').join("\n"),
      true,
    ),
  ).rejects.toThrow(/Line 1/);
  const a = await ctx.training.addDataset(
    tenant.id,
    user.id,
    "Approved",
    examples,
    true,
  );
  const b = await ctx.training.addDataset(
    tenant.id,
    user.id,
    "Reordered",
    examples.split("\n").reverse().join("\n"),
    true,
  );
  expect(a).toMatchObject({ trainExamples: 6, validationExamples: 2 });
  const rows = await ctx.training.datasets(tenant.id, user.id);
  expect(rows[0]?.sha256).toBe(rows[1]?.sha256);
  expect(await ctx.training.datasets(tenant.id, "another-user")).toEqual([]);
  expect(a.id).not.toBe(b.id);
});
it("serializes concurrent training requests and prevents duplicate resumes", async () => {
  const { ctx, user, tenant } = await environment();
  await registeredBase(ctx);
  const dataset = await ctx.training.addDataset(
    tenant.id,
    user.id,
    "Approved",
    examples,
    true,
  );
  const input = {
    name: "A",
    datasetId: dataset.id,
    baseModelId: "mdl_train",
    configuration: {},
  };
  const results = await Promise.allSettled([
    ctx.training.create(tenant.id, user.id, input),
    ctx.training.create(tenant.id, user.id, input),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const run = (await ctx.training.list(tenant.id, user.id))[0]!;
  await ctx.training.cancel(tenant.id, run.id, user.id);
  const retries = await Promise.allSettled([
    ctx.training.retry(tenant.id, run.id, user.id),
    ctx.training.retry(tenant.id, run.id, user.id),
  ]);
  expect(retries.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    await ctx.jobs.list({ type: "training.run", active: true }),
  ).toHaveLength(1);
});
it("requires measured results, explicit regression approval, tenant matching and unchanged adapter bytes", async () => {
  const { ctx, user, tenant } = await environment();
  await registeredBase(ctx);
  const dataset = await ctx.training.addDataset(
    tenant.id,
    user.id,
    "Approved",
    examples,
    true,
  );
  const run = await ctx.training.create(tenant.id, user.id, {
    name: "Adapter fixture",
    datasetId: dataset.id,
    baseModelId: "mdl_train",
    configuration: {},
  });
  await expect(
    ctx.training.approve(tenant.id, run.id, user.id, true),
  ).rejects.toThrow(/completed/);
  const row = await ctx.db.get<{ storage_path: string }>(
    "SELECT storage_path FROM training_runs WHERE id=?",
    [run.id],
  );
  // Deliberately a fixture: this test checks authorization/checksums, not real training or GGUF validity.
  const bytes = "adapter authorization test bytes",
    path = join(row!.storage_path, "adapter.gguf");
  mkdirSync(row!.storage_path, { recursive: true });
  writeFileSync(path, bytes);
  await ctx.db.run(
    "UPDATE training_runs SET status='trained',metrics=?,adapter_sha256=? WHERE id=?",
    [
      JSON.stringify({
        validationExamples: 2,
        validationDelta: 0.2,
        adapterNorm: 0.5,
      }),
      createHash("sha256").update(bytes).digest("hex"),
      run.id,
    ],
  );
  await expect(
    ctx.training.approve(tenant.id, run.id, user.id, false),
  ).rejects.toThrow(/worsened/);
  await expect(
    ctx.training.approve(tenant.id, run.id, "another-user", true),
  ).rejects.toThrow();
  await ctx.training.approve(tenant.id, run.id, user.id, true);
  await expect(
    ctx.training.approve(tenant.id, run.id, user.id, true),
  ).rejects.toThrow(/completed/);
  const other = await ctx.tenants.create("Other company");
  await expect(
    ctx.training.workerModel(other.id, run.id, "mdl_train"),
  ).rejects.toThrow(/not approved/);
  await expect(
    ctx.agents.create(
      other.id,
      {
        name: "Cross tenant",
        config: { modelId: "mdl_train", adapterId: run.id },
      },
      user.id,
    ),
  ).rejects.toThrow(/approved adapter/);
  const agent = await ctx.agents.create(
    tenant.id,
    {
      name: "Approved specialist",
      config: { modelId: "mdl_train", adapterId: run.id },
    },
    user.id,
  );
  await ctx.agents.publish(tenant.id, agent.id, "Approved adapter", user.id);
  await expect(
    ctx.training.workerModel(tenant.id, run.id, "mdl_train"),
  ).resolves.toMatchObject({ adapterPath: path, baseModelId: "mdl_train" });
  writeFileSync(path, "tampered");
  await expect(
    ctx.training.workerModel(tenant.id, run.id, "mdl_train"),
  ).rejects.toThrow(/checksum/);
});
it("does not pass application or Nexus credentials to Python workers", () => {
  vi.stubEnv("DATABASE_URL", "must-not-inherit");
  vi.stubEnv("NEXUS_API_TOKEN", "must-not-inherit");
  vi.stubEnv("APP_SECRET", "must-not-inherit");
  const env = trainingEnvironment();
  expect(env).not.toHaveProperty("DATABASE_URL");
  expect(env).not.toHaveProperty("NEXUS_API_TOKEN");
  expect(env).not.toHaveProperty("APP_SECRET");
  expect(env.HF_HUB_OFFLINE).toBe("1");
  vi.unstubAllEnvs();
});
