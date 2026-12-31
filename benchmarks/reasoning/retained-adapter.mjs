import { readFileSync, mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
const sha = (data) => createHash("sha256").update(data).digest("hex");
const sourceReport =
  "benchmarks/results/2026-11-29T18-17-10-737Z-domain-training.json";
const prior = JSON.parse(readFileSync(sourceReport, "utf8"));
const source = join(
  process.cwd(),
  ".nxllm-dev/domain-training/2026-11-29T18-17-10-737Z",
);
const adapterBytes = readFileSync(join(source, "adapter.gguf"));
const adapterSha256 = sha(adapterBytes);
if (
  adapterSha256 !==
  "b660ccdf592331dbd3146a210f6ec3d71b54fa8e2672ffcbba11cc630483e066"
)
  throw new Error("The retained experiment adapter changed.");
const fixture = JSON.parse(
  readFileSync("benchmarks/reasoning/domain-training-cases.json", "utf8"),
);

export { sourceReport, prior, fixture, adapterSha256 };
export async function restoreAdapter(ctx, tenant, user, base, at) {
  if (
    !process.env.NXLLM_TEST_DATABASE_URL ||
    process.env.NODE_ENV !== "test" ||
    !ctx.config.databaseSchema.startsWith("test_") ||
    ctx.config.databaseUrl !== process.env.NXLLM_TEST_DATABASE_URL
  )
    throw Error("Use disposable PostgreSQL");
  if (base.sha256 !== prior.model.sha256) throw Error("Base checksum mismatch");
  // Reconstitute only the retained experiment fixture inside the disposable database.
  // This does not implement or claim a general adapter import API.
  const examples = fixture.policies.flatMap((p) => [
    ...p.train.map((q) => ({
      prompt: fixture.promptPrefix + q + fixture.promptSuffix,
      response: p.value,
      split: "train",
    })),
    {
      prompt: fixture.promptPrefix + p.validation + fixture.promptSuffix,
      response: p.value,
      split: "validation",
    },
  ]);
  const dataset = await ctx.training.addDataset(
    tenant.id,
    user.id,
    "Retained synthetic experiment",
    examples.map((row) => JSON.stringify(row)).join("\n"),
    true,
  );
  const id = "train_retained_review",
    storage = join(ctx.config.dataDir, "training", tenant.id, "runs", id);
  mkdirSync(storage, { recursive: true });
  copyFileSync(join(source, "adapter.gguf"), join(storage, "adapter.gguf"));
  await ctx.db.run(
    "INSERT INTO training_runs (id,tenant_id,created_by,dataset_id,base_model_id,name,configuration,status,storage_path,adapter_sha256,metrics,created_at,updated_at) VALUES (?,?,?,?,?,?,?,'trained',?,?,?,?,?)",
    [
      id,
      tenant.id,
      user.id,
      dataset.id,
      base.id,
      "Retained Harbor Desk adapter",
      JSON.stringify(prior.configuration),
      storage,
      adapterSha256,
      readFileSync(join(source, "metrics.json"), "utf8"),
      at,
      at,
    ],
  );

  return id;
}
