// Real inference acceptance for private candidate review, using retained measured weights.
// No training or production publication. Run via scripts/test-postgres.mjs --script --import tsx.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { testContext } from "../../tests/helpers.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const at = new Date().toISOString(),
  tag = at.replace(/[:.]/g, "-"),
  sha = (data) => createHash("sha256").update(data).digest("hex");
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
const cases = fixture.control.map(({ prompt, expected, rule }) => ({
  prompt,
  expected,
  rule,
}));
process.env.NXLLM_LLAMA_SERVER = join(
  process.cwd(),
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const report = {
  at,
  scope:
    "Private pre-approval answer review using a previously trained CPU adapter; no retraining or production approval",
  sourceReport,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      "apps/server/src/modules/training/index.ts",
      "apps/server/src/modules/training/review.ts",
      "apps/server/src/modules/evaluation/index.ts",
      "apps/server/src/modules/chat/index.ts",
      "benchmarks/reasoning/adapter-review.mjs",
    ].map((path) => [path, sha(readFileSync(path))]),
  ),
  adapterSha256,
  protocol: {
    temperature: 0,
    seed: 42,
    maxTokens: 512,
    controls: cases.length,
    note: "Application evaluation uses its standard prompt/configuration. This is separate from the original 64-token domain benchmark.",
  },
};
let env;
try {
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "3072",
  });
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Private adapter review acceptance");
  const user = await ctx.identity.createUser({
    username: "adapter-review",
    displayName: "Adapter review",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const base = await ctx.models.importLocal(
    join(process.cwd(), ".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf"),
    "reference",
  );
  if (base.sha256 !== prior.model.sha256)
    throw new Error(
      "Base model differs from the original training experiment.",
    );
  report.base = { sha256: base.sha256, fileSize: base.fileSize };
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
  report.unapprovedBefore =
    (await ctx.training.approved(tenant.id)).length === 0;
  try {
    await ctx.training.workerModel(tenant.id, id, base.id);
    throw new Error("Normal inference unexpectedly accepted a candidate");
  } catch (error) {
    if (!/not approved/.test(error.message)) throw error;
    report.normalInferenceRefused = true;
  }
  const suite = await ctx.evaluation.addSuite(
    tenant.id,
    user.id,
    "General controls before approval",
    cases,
  );
  const run = await ctx.evaluation.create(tenant.id, user.id, suite.id, [
    { label: "Base", modelId: base.id },
    { label: "Private candidate", modelId: base.id, adapterId: id },
  ]);
  ctx.jobs.start(100);
  let result;
  const deadline = Date.now() + 600000;
  while (Date.now() < deadline) {
    result = (await ctx.evaluation.list(tenant.id, user.id)).find(
      (r) => r.id === run.id,
    );
    if (result && !["queued", "running"].includes(result.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (result?.status !== "succeeded")
    throw new Error(result?.error || "Evaluation did not complete");
  const review = await ctx.training.review(tenant.id, id, user.id);
  report.comparisons = review.comparisons;
  report.results = result.results;
  report.targets = result.targets;
  if (review.comparisons.length !== 1)
    throw new Error("Missing matching comparison");
  if (review.comparisons[0].regressed > 0) {
    try {
      await ctx.training.approve(tenant.id, id, user.id, false, {
        token: review.token,
        acceptRegression: false,
        acceptUnevaluated: false,
      });
      throw new Error("Regression approval unexpectedly succeeded");
    } catch (error) {
      if (!/answers regressed/.test(error.message)) throw error;
      report.unacknowledgedRegressionRefused = true;
    }
  }
  report.unapprovedAfter =
    (await ctx.training.list(tenant.id, user.id))[0].status === "trained" &&
    (await ctx.training.approved(tenant.id)).length === 0;
  if (!report.unapprovedBefore || !report.unapprovedAfter)
    throw new Error("The candidate was published");
  report.status = "measured";
} catch (error) {
  report.status = "failed";
  report.error = error.message;
  process.exitCode = 1;
} finally {
  await env?.cleanup();
  const path = `benchmarks/results/${tag}-adapter-review.json`;
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n");
  console.log(
    JSON.stringify({
      path,
      status: report.status,
      error: report.error,
      comparisons: report.comparisons?.map(({ cases, ...c }) => c),
      unapprovedAfter: report.unapprovedAfter,
      unacknowledgedRegressionRefused: report.unacknowledgedRegressionRefused,
    }),
  );
}
