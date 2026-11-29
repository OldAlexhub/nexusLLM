// Predeclared one-run domain adaptation and independent output evaluation; no production publication.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/domain-training.mjs
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { testContext } from "../../tests/helpers.ts";
import { Training } from "../../apps/server/src/modules/training/index.ts";
import { agentConfigSchema } from "../../apps/server/src/modules/agents/index.ts";
import { complete } from "../../apps/server/src/modules/chat/inference.ts";
import { scoreAnswer } from "../../apps/server/src/modules/evaluation/scoring.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const at = new Date().toISOString(),
  tag = at.replace(/[:.]/g, "-"),
  hash = (data) => createHash("sha256").update(data).digest("hex");
const datasetPath = "benchmarks/reasoning/domain-training-cases.json",
  fixtureBytes = readFileSync(datasetPath),
  fixture = JSON.parse(fixtureBytes);
const prompt = (q) => fixture.promptPrefix + q + fixture.promptSuffix;
const training = fixture.policies.flatMap((p) =>
  p.train.map((q) => ({
    prompt: prompt(q),
    response: p.value,
    split: "train",
  })),
);
const validation = fixture.policies.map((p) => ({
  prompt: prompt(p.validation),
  response: p.value,
  split: "validation",
}));
const test = fixture.policies.flatMap((p) =>
  p.test.map((q) => ({
    policy: p.id,
    prompt: prompt(q),
    expected: p.value,
    rule: "exact",
  })),
);
const jsonl = [...training, ...validation]
  .map((r) => JSON.stringify(r))
  .join("\n");
const allPrompts = [...training, ...validation, ...test].map((r) =>
  r.prompt.toLowerCase().trim(),
);
if (new Set(allPrompts).size !== allPrompts.length)
  throw new Error("Dataset splits overlap");
const configuration = {
  steps: 240,
  rank: 8,
  learningRate: 0.0005,
  maxLength: 128,
  ramBudgetMb: 4096,
  timeoutSeconds: 1200,
};
const dev = join(process.cwd(), ".nxllm-dev");
process.env.NXLLM_LLAMA_SERVER = join(
  dev,
  "runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const report = {
  at,
  scope: fixture.description,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      "apps/server/src/modules/training/training-worker.py",
      "apps/server/src/modules/training/index.ts",
      "apps/server/src/modules/chat/inference.ts",
    ].map((path) => [path, hash(readFileSync(path))]),
  ),
  dataset: {
    path: datasetPath,
    sha256: hash(fixtureBytes),
    training: training.length,
    validation: validation.length,
    heldOut: test.length,
    controls: fixture.control.length,
    promptsDisjoint: true,
  },
  configuration,
  protocol: {
    selection:
      "Single predeclared configuration; no test-driven hyperparameter selection",
    inference: {
      temperature: 0,
      seed: 42,
      maxTokens: 64,
      instructions: "Answer briefly. Follow the requested output format.",
    },
    control:
      "Unrelated arithmetic and general-fact checks; narrow format criteria, not a comprehensive forgetting audit",
  },
};
let env, runPath;
try {
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "8192",
  });
  const { ctx } = env;
  ctx.training = new Training({
    ...ctx,
    config: {
      ...ctx.config,
      modelsDir: join(dev, "models"),
      runtimeDir: join(dev, "runtime"),
    },
  });
  const tenant = await ctx.tenants.create("Synthetic Harbor Desk benchmark");
  const user = await ctx.identity.createUser({
    username: "domain-trainer",
    displayName: "Domain benchmark",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const base = await ctx.models.importLocal(
    join(dev, "models/qwen2.5-0.5b-instruct-q4_k_m.gguf"),
    "reference",
    "Qwen2.5 0.5B Q4_K_M",
  );
  report.model = {
    name: base.name,
    sha256: base.sha256,
    fileSize: base.fileSize,
  };
  const answerSuite = async (cases, adapterId) => {
    const results = [];
    for (const c of cases) {
      const started = Date.now(),
        signal = AbortSignal.timeout(120000);
      const candidate = adapterId
        ? await ctx.training.evaluationModel(
            tenant.id,
            adapterId,
            base.id,
            user.id,
          )
        : null;
      const prepared = await ctx.chat.prepare({
        tenantId: tenant.id,
        config: agentConfigSchema.parse({
          modelId: base.id,
          adapterId,
          instructions: report.protocol.inference.instructions,
        }),
        history: [{ role: "user", content: c.prompt }],
        query: c.prompt,
        memoryAccess: null,
        maxTokens: 64,
        temperature: 0,
        signal,
        adapterEvaluation: candidate
          ? { userId: user.id, sha256: candidate.sha256 }
          : undefined,
      });
      try {
        const answer = await complete(
          prepared.lease,
          { ...prepared.params, seed: 42 },
          signal,
        );
        results.push({
          ...c,
          answer: answer.content,
          ...scoreAnswer(c, answer.content),
          elapsedMs: Date.now() - started,
          tokens: answer.usage?.completion_tokens ?? 0,
        });
      } finally {
        prepared.lease.release();
      }
    }
    return results;
  };
  report.before = {
    domain: await answerSuite(test, null),
    control: await answerSuite(fixture.control, null),
  };
  console.log(
    JSON.stringify({
      phase: "baseline",
      domainPassed: report.before.domain.filter((r) => r.passed).length,
      controlPassed: report.before.control.filter((r) => r.passed).length,
    }),
  );
  await ctx.engine.pool.unload(base.id);
  const dataset = await ctx.training.addDataset(
    tenant.id,
    user.id,
    "Original synthetic Harbor Desk fixture",
    jsonl,
    true,
  );
  const run = await ctx.training.create(tenant.id, user.id, {
    name: "Harbor Desk single-run domain experiment",
    datasetId: dataset.id,
    baseModelId: base.id,
    configuration,
  });
  const stored = await ctx.db.get(
    "SELECT storage_path FROM training_runs WHERE id=?",
    [run.id],
  );
  runPath = stored.storage_path;
  ctx.jobs.start(100);
  const started = Date.now();
  let trained,
    lastStep = -1;
  while (Date.now() - started < 1250000) {
    trained = (await ctx.training.list(tenant.id, user.id)).find(
      (r) => r.id === run.id,
    );
    if (["trained", "failed", "cancelled"].includes(trained.status)) break;
    const step = trained.progress?.step ?? 0;
    if (step !== lastStep && step % 20 === 0) {
      console.log(
        JSON.stringify({
          phase: trained.progress?.phase ?? trained.status,
          step,
        }),
      );
      lastStep = step;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  report.training = {
    status: trained.status,
    elapsedMs: Date.now() - started,
    metrics: trained.metrics,
  };
  if (trained.status !== "trained")
    throw new Error(
      trained.error ??
        "Training did not complete within the benchmark deadline",
    );
  if (
    trained.metrics.adapterValidationLoss >
    trained.metrics.baselineValidationLoss
  )
    throw new Error(
      "Validation loss regressed; the adapter is not approved for this benchmark",
    );
  report.adapterApproval =
    "Private evaluation only; candidate remains unapproved";
  report.after = {
    domain: await answerSuite(test, run.id),
    control: await answerSuite(fixture.control, run.id),
  };
  report.summary = Object.fromEntries(
    ["domain", "control"].map((s) => [
      s,
      {
        total: report.before[s].length,
        beforePassed: report.before[s].filter((r) => r.passed).length,
        afterPassed: report.after[s].filter((r) => r.passed).length,
      },
    ]),
  );
  report.status = "measured";
} catch (error) {
  report.status = "failed";
  report.error = error.message;
  process.exitCode = 1;
} finally {
  if (runPath) {
    const dest = join(dev, "domain-training", tag);
    mkdirSync(dest, { recursive: true });
    const files = [
      "adapter.gguf",
      "adapter_model.safetensors",
      "adapter_config.json",
      "metrics.json",
    ];
    report.localArtifacts = { directory: dest, files: [] };
    for (const name of files)
      if (existsSync(join(runPath, name))) {
        copyFileSync(join(runPath, name), join(dest, name));
        report.localArtifacts.files.push({
          name,
          sha256: hash(readFileSync(join(dest, name))),
        });
      }
  }
  await env?.cleanup();
  const path = `benchmarks/results/${tag}-domain-training.json`;
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(
    JSON.stringify({
      path,
      status: report.status,
      summary: report.summary,
      error: report.error,
    }),
  );
}
