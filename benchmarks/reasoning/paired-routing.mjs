// Two eligible models, measured selection, disjoint final tasks and two fixed inference seeds.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/paired-routing.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import os from "node:os";
import { testContext } from "../../tests/helpers.ts";
import { selectMeasuredModel } from "../../apps/server/src/modules/evaluation/routing.ts";
import { scoreAnswer } from "../../apps/server/src/modules/evaluation/scoring.ts";
import { complete } from "../../apps/server/src/modules/chat/inference.ts";
import { agentConfigSchema } from "../../apps/server/src/modules/agents/index.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const fixturePath = "benchmarks/reasoning/paired-routing-cases.json";
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
const at = new Date().toISOString(),
  output = `benchmarks/results/${at.replace(/[:.]/g, "-")}-paired-routing.json`;
const report = {
  at,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      fixturePath,
      "benchmarks/reasoning/paired-routing.mjs",
      "apps/server/src/modules/evaluation/routing.ts",
      "apps/server/src/modules/evaluation/index.ts",
      "apps/server/src/modules/chat/index.ts",
    ].map((path) => [
      path,
      createHash("sha256").update(readFileSync(path)).digest("hex"),
    ]),
  ),
  scope: fixture.scope,
  protocol: {
    threads: 4,
    ramBudgetMiB: 6144,
    context: 4096,
    slots: 1,
    temperature: 0,
    maxTokens: 512,
    selectionSeed: 42,
    heldOutSeeds: [42, 43],
    scoring:
      "Existing strict exact/number/JSON rules; raw answers retained. Two deterministic-seed runs over the same twelve questions are correlated observations.",
    selection:
      "Rank actual private calibration accuracy, then recorded median latency, using the existing measured router. Selection never reads final answers. All models are evaluated on all final cases with the same prompt, output budget and sampling.",
    timing:
      "Shared workstation, not isolated performance measurement; model load is included in elapsed time. No native-engine speedup claim.",
  },
  hardware: { cpu: os.cpus()[0]?.model, physicalRamBytes: os.totalmem() },
  heldOut: [],
  status: "running",
};
const save = () =>
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
let env;
try {
  process.env.NXLLM_LLAMA_SERVER = join(
    process.cwd(),
    ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "6144",
  });
  const { ctx } = env;
  await ctx.settings.set("resources", { maxContext: 4096, chatSlots: 1 });
  const tenant = await ctx.tenants.create("Paired reasoning evaluation");
  const user = await ctx.identity.createUser({
    username: "paired-routing",
    displayName: "Benchmark",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const models = [];
  for (const name of [
    "qwen2.5-0.5b-instruct-q4_k_m.gguf",
    "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
  ])
    models.push(
      await ctx.models.importLocal(
        join(process.cwd(), ".nxllm-dev/models", name),
        "reference",
        name,
      ),
    );
  report.models = models.map(({ id, name, sha256, fileSize }) => ({
    id,
    name,
    sha256,
    fileSize,
  }));
  const suite = await ctx.evaluation.addSuite(
    tenant.id,
    user.id,
    "Fixed arithmetic and constraint calibration",
    fixture.selection,
  );
  const created = await ctx.evaluation.create(
    tenant.id,
    user.id,
    suite.id,
    models.map((m) => ({ label: m.name, modelId: m.id })),
  );
  ctx.jobs.start(100);
  const start = Date.now();
  let run;
  while (Date.now() - start < 650000) {
    run = (await ctx.evaluation.list(tenant.id, user.id)).find(
      (r) => r.id === created.id,
    );
    if (["succeeded", "failed", "cancelled"].includes(run.status)) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  report.calibration = {
    status: run.status,
    elapsedMs: Date.now() - start,
    cases: fixture.selection,
    targets: run.targets,
    results: run.results,
  };
  save();
  if (run.status !== "succeeded")
    throw new Error(run.error || "Calibration did not complete.");
  report.decision = await selectMeasuredModel(
    ctx.db,
    ctx.models,
    ctx.engine,
    tenant.id,
    user.id,
    run.id,
    AbortSignal.timeout(60000),
  );
  console.log(JSON.stringify({ phase: "selected", decision: report.decision }));
  for (const seed of report.protocol.heldOutSeeds) {
    const order = seed === 42 ? models : [...models].reverse();
    for (const model of order) {
      for (const test of fixture.heldOut) {
        const started = Date.now(),
          signal = AbortSignal.timeout(120000);
        const entry = { seed, modelId: model.id, ...test, passed: false };
        let prepared;
        try {
          prepared = await ctx.chat.prepare({
            tenantId: tenant.id,
            config: agentConfigSchema.parse({
              modelId: model.id,
              instructions:
                "Answer accurately and briefly. Follow the requested output format.",
              memory: "none",
            }),
            history: [{ role: "user", content: test.prompt }],
            query: test.prompt,
            memoryAccess: null,
            maxTokens: 512,
            temperature: 0,
            signal,
          });
          const answer = await complete(
            prepared.lease,
            { ...prepared.params, seed },
            signal,
          );
          Object.assign(entry, {
            answer: answer.content,
            ...scoreAnswer(test, answer.content),
            tokens: answer.usage?.completion_tokens ?? 0,
          });
        } catch (error) {
          entry.error = error.message;
        } finally {
          prepared?.lease.release();
        }
        entry.elapsedMs = Date.now() - started;
        report.heldOut.push(entry);
        save();
      }
      console.log(
        JSON.stringify({
          phase: "held-out",
          seed,
          modelId: model.id,
          passed: report.heldOut.filter(
            (r) => r.seed === seed && r.modelId === model.id && r.passed,
          ).length,
          total: fixture.heldOut.length,
        }),
      );
    }
  }
  report.summary = models.map((m) => ({
    modelId: m.id,
    name: m.name,
    selected: report.decision.modelId === m.id,
    trials: report.protocol.heldOutSeeds.map((seed) => {
      const rows = report.heldOut.filter(
        (r) => r.modelId === m.id && r.seed === seed,
      );
      return {
        seed,
        passed: rows.filter((r) => r.passed).length,
        total: rows.length,
        failures: rows.filter((r) => r.error).length,
      };
    }),
  }));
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
      output,
      status: report.status,
      summary: report.summary,
      error: report.error,
    }),
  );
}
