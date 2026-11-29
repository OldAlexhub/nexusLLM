// Actual local-model comparisons; no automatic memory mutation or threshold tuning.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/memory/compare.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import os from "node:os";
import { testContext } from "../../tests/helpers.ts";
import { assessMemoryPair } from "../../apps/server/src/modules/memory/assessment.ts";
import { memoryRevision } from "../../apps/server/src/modules/memory/semantic.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const fixturePath = "benchmarks/memory/comparison-cases.json";
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
const at = new Date().toISOString();
const output = `benchmarks/results/${at.replace(/[:.]/g, "-")}-memory-comparison.json`;
const report = {
  at,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      fixturePath,
      "benchmarks/memory/compare.mjs",
      "apps/server/src/modules/memory/assessment.ts",
      "apps/server/src/modules/memory/index.ts",
    ].map((path) => [
      path,
      createHash("sha256").update(readFileSync(path)).digest("hex"),
    ]),
  ),
  scope: fixture.scope,
  protocol: {
    model: "Qwen3 4B Instruct 2507 Q4_K_M",
    cpuThreads: 4,
    temperature: 0,
    seed: 42,
    maxTokens: 512,
    ramBudgetMiB: 6144,
    context: 4096,
    slots: 1,
    trials:
      "Each pair in both source orders; deterministic repeats are not independent task samples.",
    scoring:
      "Exact four-class label agreement, conflict precision/recall, source-order consistency. Invalid output counts as failure. The 24 handcrafted pairs are not a population estimate. Ambiguous labels are author judgments; raw statements and predictions are retained.",
    selection:
      "Prompt, labels and configuration fixed before first execution. No tuning on these answers. This evaluates the comparison stage independently of embedding candidate retrieval.",
  },
  hardware: { cpu: os.cpus()[0]?.model, physicalRamBytes: os.totalmem() },
  results: [],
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
  const model = await ctx.models.importLocal(
    join(process.cwd(), ".nxllm-dev/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf"),
    "reference",
    "Qwen3 4B Instruct 2507",
  );
  report.model = {
    id: model.id,
    sha256: model.sha256,
    fileSize: model.fileSize,
  };
  const tenant = await ctx.tenants.create("Synthetic memory comparison");
  const user = await ctx.identity.createUser({
    username: "memory-comparison",
    displayName: "Benchmark",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  for (const pair of fixture.cases) {
    const sources = [];
    for (const content of [pair.left, pair.right])
      sources.push(
        await ctx.memory.add({
          tenantId: tenant.id,
          userId: user.id,
          scope: "user",
          content,
          source: "owner_entered",
        }),
      );
    const revision = memoryRevision(sources);
    for (const reverse of [false, true]) {
      const ordered = reverse ? [...sources].reverse() : sources;
      const entry = { ...pair, reverse, passed: false };
      const start = Date.now();
      try {
        entry.assessment = await assessMemoryPair(
          ctx,
          tenant.id,
          user.id,
          {
            projectId: null,
            ids: ordered.map((s) => s.id),
            revision,
            modelId: model.id,
          },
          AbortSignal.timeout(120000),
        );
        entry.passed = entry.assessment.relation === pair.relation;
        entry.sourcesUnchanged = (
          await Promise.all(
            sources.map((s) => ctx.memory.require(tenant.id, s.id)),
          )
        ).every(
          (s, i) => s.content === sources[i].content && s.status === "active",
        );
        if (!entry.sourcesUnchanged)
          throw new Error("Comparison changed a source.");
      } catch (error) {
        entry.error = error.message;
      }
      entry.elapsedMs = Date.now() - start;
      report.results.push(entry);
      save();
    }
    console.log(
      JSON.stringify({
        pair: pair.id,
        expected: pair.relation,
        predictions: report.results
          .slice(-2)
          .map((r) => r.assessment?.relation ?? "invalid"),
      }),
    );
  }
  const results = report.results;
  const tp = results.filter(
    (r) => r.relation === "conflict" && r.assessment?.relation === "conflict",
  ).length;
  const fp = results.filter(
    (r) => r.relation !== "conflict" && r.assessment?.relation === "conflict",
  ).length;
  const fn = results.filter(
    (r) => r.relation === "conflict" && r.assessment?.relation !== "conflict",
  ).length;
  report.summary = {
    passed: results.filter((r) => r.passed).length,
    total: results.length,
    invalid: results.filter((r) => r.error).length,
    trueConflicts: tp,
    falseConflicts: fp,
    missedConflicts: fn,
    conflictPrecision: tp + fp ? tp / (tp + fp) : null,
    conflictRecall: tp / (tp + fn),
    orderConsistentPairs: fixture.cases.filter((p) => {
      const rows = results.filter((r) => r.id === p.id);
      return (
        rows.every((r) => !r.error) &&
        rows[0].assessment.relation === rows[1].assessment.relation
      );
    }).length,
    pairs: fixture.cases.length,
  };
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
