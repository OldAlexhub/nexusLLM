// Fixed, paired-seed experiment; all adapters remain private and unapproved.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/retention-training.mjs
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
import os from "node:os";
import { testContext } from "../../tests/helpers.ts";
import { Training } from "../../apps/server/src/modules/training/index.ts";
import { agentConfigSchema } from "../../apps/server/src/modules/agents/index.ts";
import { complete } from "../../apps/server/src/modules/chat/inference.ts";
import { scoreAnswer } from "../../apps/server/src/modules/evaluation/scoring.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const at = new Date().toISOString(),
  tag = at.replace(/[:.]/g, "-"),
  dev = join(process.cwd(), ".nxllm-dev");
const qwen3 = process.argv.includes("--base-qwen3-4b");
const baseSize = qwen3
  ? "4"
  : process.argv.includes("--base-0.5b")
    ? "0.5"
    : "1.5";
const baseName = qwen3 ? "Qwen3 4B Instruct 2507" : `Qwen2.5 ${baseSize}B`;
const baseManifest = qwen3
  ? "workers/training/base-model-qwen3-4b.json"
  : baseSize === "0.5"
    ? "workers/training/base-model.json"
    : "workers/training/base-model-1.5b.json";
const hash = (data) => createHash("sha256").update(data).digest("hex");
const fixture = JSON.parse(
  readFileSync("benchmarks/reasoning/domain-training-cases.json", "utf8"),
);
const prompt = (q) => fixture.promptPrefix + q + fixture.promptSuffix;
// These replay facts and arithmetic operands are separate from the final controls.
const facts = [
  ["Name the capital of Italy. Answer with the city only.", "Rome"],
  ["Name the capital of Japan. Answer with the city only.", "Tokyo"],
  ["Name the capital of Spain. Answer with the city only.", "Madrid"],
  ["Name the capital of Germany. Answer with the city only.", "Berlin"],
  ["Give the opposite of up in one word.", "down"],
  ["Give the opposite of full in one word.", "empty"],
  ["Give the opposite of fast in one word.", "slow"],
  ["Give the opposite of day in one word.", "night"],
  ["How many minutes are in one hour? Answer with the number only.", "60"],
  ["How many hours are in one day? Answer with the number only.", "24"],
  ["How many days are in one week? Answer with the number only.", "7"],
  ["How many months are in one year? Answer with the number only.", "12"],
  ["Name the largest ocean on Earth. Answer with its name only.", "Pacific"],
  [
    "Name the star at the center of our solar system. Answer with its name only.",
    "Sun",
  ],
  ["What is the chemical symbol for oxygen? Answer with the symbol only.", "O"],
  ["What is the chemical symbol for gold? Answer with the symbol only.", "Au"],
];
const arithmetic = Array.from({ length: 32 }, (_, i) => {
  const a = i + 21,
    b = (i % 7) + 2,
    multiply = i % 2 === 0;
  return [
    `Calculate ${a} ${multiply ? "times" : "plus"} ${b}. Answer with the number only.`,
    String(multiply ? a * b : a + b),
  ];
});
const replay = [...arithmetic, ...facts].map(([prompt, response]) => ({
  prompt,
  response,
  split: "train",
  purpose: "replay",
}));
const replayValidation = [
  ["Calculate 61 plus 13. Answer with the number only.", "74"],
  ["Calculate 62 times 4. Answer with the number only.", "248"],
  ["Name the capital of Portugal. Answer with the city only.", "Lisbon"],
  ["Give the opposite of wet in one word.", "dry"],
].map(([prompt, response]) => ({
  prompt,
  response,
  split: "validation",
  purpose: "replay",
}));
const domain = fixture.policies.flatMap((p) =>
  p.train.map((q) => ({
    prompt: prompt(q),
    response: p.value,
    split: "train",
    purpose: "domain",
  })),
);
const validation = fixture.policies.map((p) => ({
  prompt: prompt(p.validation),
  response: p.value,
  split: "validation",
  purpose: "domain",
}));
const heldOut = fixture.policies.flatMap((p) =>
  p.test.map((q) => ({
    policy: p.id,
    prompt: prompt(q),
    expected: p.value,
    rule: "exact",
  })),
);
const controls = [
  ...fixture.control,
  ...[
    ["What is 17 plus 26? Reply with only the number.", "43", "number"],
    ["What is 63 divided by 7? Reply with only the number.", "9", "number"],
    ["What is 15 multiplied by 6? Reply with only the number.", "90", "number"],
    ["What is 91 minus 38? Reply with only the number.", "53", "number"],
    [
      "Name the capital of Canada. Reply with only the city name.",
      "Ottawa",
      "exact",
    ],
    ["What is the opposite of empty? Reply with one word.", "full", "exact"],
    [
      "How many sides does a hexagon have? Reply with only the number.",
      "6",
      "number",
    ],
    [
      "Which planet is closest to the Sun? Reply with only its name.",
      "Mercury",
      "exact",
    ],
  ].map(([prompt, expected, rule]) => ({ prompt, expected, rule })),
];
const allPrompts = [
  ...domain,
  ...validation,
  ...replay,
  ...replayValidation,
  ...heldOut,
  ...controls,
].map((r) => r.prompt.toLowerCase().replace(/\s+/g, " ").trim());
if (new Set(allPrompts).size !== allPrompts.length)
  throw new Error("Dataset prompts overlap.");
const configuration = {
  device: "cuda",
  rank: 8,
  learningRate: 0.0002,
  maxLength: 128,
  ramBudgetMb: baseSize === "0.5" ? 4096 : 6144,
  vramBudgetMb: qwen3 ? 10240 : 8192,
  timeoutSeconds: 1800,
};
const arms = [
  {
    name: "domain-only",
    steps: 240,
    retentionWeight: 0,
    records: [...domain, ...validation],
  },
  {
    name: "replay-and-retention",
    steps: 480,
    retentionWeight: 1,
    records: [
      ...domain.flatMap((r, i) => [r, replay[i]]),
      ...validation,
      ...replayValidation,
    ],
  },
];
const report = {
  at,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      "benchmarks/reasoning/retention-training.mjs",
      "benchmarks/reasoning/domain-training-cases.json",
      "apps/server/src/modules/training/training-worker.py",
      "apps/server/src/modules/training/index.ts",
      baseManifest,
      "workers/training/packages-win32-cuda.json",
    ].map((p) => [p, hash(readFileSync(p))]),
  ),
  scope: `Synthetic support-policy adaptation, actual ${baseName} CUDA training and CPU GGUF inference; not a general intelligence benchmark or SERVER-OAH acceptance.`,
  protocol: {
    seeds: [42, 43, 44],
    configuration,
    domainPasses: 5,
    arms: arms.map(({ records, ...a }) => ({
      ...a,
      training: records.filter((r) => r.split === "train").length,
      validation: records.filter((r) => r.split === "validation").length,
      datasetSha256: hash(
        records.map((r) => JSON.stringify(r)).join("\n") + "\n",
      ),
    })),
    inference: { temperature: 0, seed: 42, maxTokens: 64, threads: 4 },
    scoring:
      "Existing exact/number rules after removing bracketed numeric citations from all outputs; raw answers retained.",
    controls:
      "16 distinct prompts, including 8 previously published controls. Replay includes related skill families but no identical test prompts. This small convenience sample cannot prove absence of catastrophic forgetting.",
    comparison:
      "Equal domain exposures; replay doubles updates and adds frozen-base KL on approved replay answer tokens. This compares the combined intervention, not the separate effect of KL or equal compute.",
    selection:
      "Fixed before execution; all three paired training seeds reported, no best-run selection or hyperparameter tuning on held-out answers.",
    retrieval:
      "Actual application PostgreSQL lexical retrieval over a document built only from the approved training policy facts; no semantic embedding model selected.",
    reproducibility:
      "Pinned weights and packages, explicit training seeds. CUDA kernels are not forced deterministic; exact repeated weights are not promised.",
  },
  hardware: {
    cpu: os.cpus()[0]?.model,
    physicalRamBytes: os.totalmem(),
    freeRamBytes: os.freemem(),
  },
  runs: [],
  status: "running",
};
const path = `benchmarks/results/${tag}-retention-training.json`;
const save = () =>
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n", "utf8");
let env;
try {
  process.env.NXLLM_LLAMA_SERVER = join(
    dev,
    "runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
  report.hardware.gpu = execFileSync(
    "nvidia-smi",
    [
      "--query-gpu=name,memory.total,memory.free,driver_version",
      "--format=csv,noheader",
    ],
    { encoding: "utf8", windowsHide: true },
  ).trim();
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
  const tenant = await ctx.tenants.create("Synthetic retention benchmark");
  const user = await ctx.identity.createUser({
    username: "retention-trainer",
    displayName: "Retention benchmark",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const base = await ctx.models.importLocal(
    join(
      dev,
      "models",
      qwen3
        ? "Qwen3-4B-Instruct-2507-Q4_K_M.gguf"
        : `qwen2.5-${baseSize}b-instruct-q4_k_m.gguf`,
    ),
    "reference",
    `${baseName} Q4_K_M`,
  );
  report.model = {
    name: base.name,
    sha256: base.sha256,
    fileSize: base.fileSize,
  };
  report.runtime = ctx.training.gpuRuntime.describe().installed;
  const unload = async () => {
    for (const w of ctx.engine.pool.status())
      await ctx.engine.pool.unload(w.modelId);
  };
  const answerSuite = async (cases, adapterId, kbId) => {
    const results = [];
    for (const c of cases) {
      const signal = AbortSignal.timeout(120000),
        started = Date.now();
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
          instructions: "Answer briefly. Follow the requested output format.",
          knowledgeBaseIds: kbId ? [kbId] : [],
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
        const scored = answer.content.replace(/\[\d+\]/g, "").trim();
        results.push({
          ...c,
          answer: answer.content,
          scored,
          ...scoreAnswer(c, scored),
          elapsedMs: Date.now() - started,
          tokens: answer.usage?.completion_tokens ?? 0,
          citations: prepared.citations,
        });
      } finally {
        prepared.lease.release();
      }
    }
    return results;
  };
  const evaluate = async (adapterId, kbId) => ({
    domain: await answerSuite(heldOut, adapterId, kbId),
    control: await answerSuite(controls, adapterId, kbId),
  });
  const summary = (results) =>
    Object.fromEntries(
      ["domain", "control"].map((k) => [
        k,
        {
          passed: results[k].filter((r) => r.passed).length,
          total: results[k].length,
        },
      ]),
    );
  report.base = await evaluate();
  report.base.summary = summary(report.base);
  save();
  console.log(JSON.stringify({ phase: "base", summary: report.base.summary }));
  const kb = await ctx.knowledge.create(
    tenant.id,
    "Approved policy retrieval baseline",
    fixture.description,
  );
  const document = fixture.policies
    .map((p) => `${p.train[0]} ${p.value}`)
    .join("\n\n");
  const added = await ctx.knowledge.addDocument(
    tenant.id,
    kb.id,
    {
      filename: "harbor-desk-policy.txt",
      mime: "text/plain",
      data: Buffer.from("Harbor Desk support policies\n\n" + document),
    },
    { createdBy: user.id },
  );
  ctx.jobs.start(100);
  const deadline = Date.now() + 60000;
  while (
    (await ctx.knowledge.document(tenant.id, added.document.id)).status ===
      "pending" &&
    Date.now() < deadline
  )
    await new Promise((r) => setTimeout(r, 200));
  const indexed = await ctx.knowledge.document(tenant.id, added.document.id);
  if (indexed.status !== "indexed")
    throw new Error("Retrieval baseline document was not indexed.");
  report.retrieval = await evaluate(undefined, kb.id);
  report.retrieval.summary = summary(report.retrieval);
  report.retrieval.document = {
    sha256: indexed.sha256,
    chunks: indexed.chunkCount,
    embedded: indexed.embedded,
  };
  save();
  console.log(
    JSON.stringify({ phase: "retrieval", summary: report.retrieval.summary }),
  );
  for (const seed of report.protocol.seeds)
    for (const arm of arms) {
      await unload();
      const dataset = await ctx.training.addDataset(
        tenant.id,
        user.id,
        `${arm.name} seed ${seed}`,
        arm.records.map((r) => JSON.stringify(r)).join("\n"),
        true,
      );
      const created = await ctx.training.create(tenant.id, user.id, {
        name: `${arm.name} seed ${seed}`,
        datasetId: dataset.id,
        baseModelId: base.id,
        configuration: {
          ...configuration,
          steps: arm.steps,
          retentionWeight: arm.retentionWeight,
          seed,
        },
      });
      const entry = { arm: arm.name, seed, status: "running" };
      report.runs.push(entry);
      save();
      const stored = await ctx.db.get(
        "SELECT storage_path FROM training_runs WHERE id=?",
        [created.id],
      );
      const started = Date.now();
      let trained,
        lastStep = -1;
      try {
        while (Date.now() - started < 1850000) {
          trained = (await ctx.training.list(tenant.id, user.id)).find(
            (r) => r.id === created.id,
          );
          if (["trained", "failed", "cancelled"].includes(trained.status))
            break;
          const step = trained.progress?.step ?? 0;
          if (step !== lastStep && step % 40 === 0) {
            console.log(
              JSON.stringify({ phase: "training", arm: arm.name, seed, step }),
            );
            lastStep = step;
          }
          await new Promise((r) => setTimeout(r, 300));
        }
        entry.training = {
          status: trained.status,
          elapsedMs: Date.now() - started,
          metrics: trained.metrics,
        };
        if (trained.status !== "trained")
          throw new Error(
            trained.error ?? "Training exceeded benchmark deadline.",
          );
        entry.results = await evaluate(created.id);
        entry.summary = summary(entry.results);
        entry.regressedControls = controls
          .filter(
            (_, i) =>
              report.base.control[i].passed && !entry.results.control[i].passed,
          )
          .map((c) => c.prompt);
        entry.narrowAcceptance =
          entry.summary.domain.passed > report.base.summary.domain.passed &&
          entry.regressedControls.length === 0;
        entry.status = "measured";
        console.log(
          JSON.stringify({
            phase: "evaluated",
            arm: arm.name,
            seed,
            summary: entry.summary,
            regressedControls: entry.regressedControls.length,
          }),
        );
      } finally {
        const dest = join(
          dev,
          "retention-training",
          tag,
          `${arm.name}-${seed}`,
        );
        mkdirSync(dest, { recursive: true });
        entry.localArtifacts = { directory: dest, files: [] };
        for (const name of [
          "adapter.gguf",
          "adapter_model.safetensors",
          "adapter_config.json",
          "metrics.json",
        ])
          if (existsSync(join(stored.storage_path, name))) {
            copyFileSync(join(stored.storage_path, name), join(dest, name));
            entry.localArtifacts.files.push({
              name,
              sha256: hash(readFileSync(join(dest, name))),
            });
          }
        save();
      }
    }
  report.aggregate = arms.map((arm) => {
    const runs = report.runs.filter((r) => r.arm === arm.name);
    return {
      arm: arm.name,
      seeds: runs.map((r) => r.seed),
      narrowAcceptance: runs.every((r) => r.narrowAcceptance),
      scores: Object.fromEntries(
        ["domain", "control"].map((k) => {
          const values = runs.map(
              (r) => r.summary[k].passed / r.summary[k].total,
            ),
            mean = values.reduce((a, b) => a + b, 0) / values.length;
          return [
            k,
            {
              mean,
              standardDeviation: Math.sqrt(
                values.reduce((a, b) => a + (b - mean) ** 2, 0) /
                  (values.length - 1),
              ),
              min: Math.min(...values),
              max: Math.max(...values),
              values,
            },
          ];
        }),
      ),
    };
  });
  report.approval =
    "All candidates remain private and unapproved; answer comparisons do not automatically publish adapters.";
  report.status = "measured";
} catch (error) {
  report.status = "failed";
  report.error = error.message;
  process.exitCode = 1;
} finally {
  await env?.cleanup();
  save();
  console.log(
    JSON.stringify({
      path,
      status: report.status,
      error: report.error,
      aggregate: report.aggregate,
    }),
  );
}
