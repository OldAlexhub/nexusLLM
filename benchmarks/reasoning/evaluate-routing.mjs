// Real local routing acceptance; one available model is not a routing-quality comparison.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/evaluate-routing.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { testContext } from "../../tests/helpers.ts";
import { selectMeasuredModel } from "../../apps/server/src/modules/evaluation/routing.ts";
import { scoreAnswer } from "../../apps/server/src/modules/evaluation/scoring.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const hash = (data) => createHash("sha256").update(data).digest("hex"),
  at = new Date().toISOString();
const datasetPath = "benchmarks/reasoning/routing-cases.json",
  dataset = readFileSync(datasetPath),
  fixture = JSON.parse(dataset);
process.env.NXLLM_LLAMA_SERVER = join(
  process.cwd(),
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const report = {
  at,
  scope:
    "Real CPU evaluation and measured chat routing on a fixed arithmetic fixture. One eligible model; no comparison gain or general intelligence claim.",
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      "apps/server/src/modules/evaluation/index.ts",
      "apps/server/src/modules/evaluation/routing.ts",
      "apps/server/src/modules/evaluation/scoring.ts",
      "apps/server/src/modules/models/identity.ts",
      "apps/server/src/modules/chat/index.ts",
    ].map((path) => [path, hash(readFileSync(path))]),
  ),
  dataset: { path: datasetPath, sha256: hash(dataset) },
  settings: {
    threads: 4,
    ramBudgetMiB: 3072,
    selectionSeed: 42,
    selectionTemperature: 0,
    heldOutProfile: "fast",
    heldOutSampling: "Existing Studio fast profile defaults; no seed override",
    runtime: "llama.cpp b12774 CPU",
  },
};
let env;
try {
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "3072",
  });
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Routing acceptance");
  const user = await ctx.identity.createUser({
    username: "routing-acceptance",
    displayName: "Routing acceptance",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const model = await ctx.models.importLocal(
    join(process.cwd(), ".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf"),
    "reference",
    "Qwen2.5 0.5B Q4_K_M",
  );
  report.model = {
    name: model.name,
    sha256: model.sha256,
    fileSize: model.fileSize,
  };
  const suite = await ctx.evaluation.addSuite(
    tenant.id,
    user.id,
    "Arithmetic routing acceptance",
    fixture.selection,
  );
  const run = await ctx.evaluation.create(tenant.id, user.id, suite.id, [
    { label: model.name, modelId: model.id },
  ]);
  const started = Date.now();
  ctx.jobs.start(100);
  let result;
  while (Date.now() - started < 120000) {
    result = (await ctx.evaluation.list(tenant.id, user.id)).find(
      (r) => r.id === run.id,
    );
    if (["succeeded", "failed", "cancelled"].includes(result.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  report.selection = {
    status: result.status,
    elapsedMs: Date.now() - started,
    passed: result.results.filter((r) => r.passed).length,
    total: fixture.selection.length,
    cases: result.results.map((r) => ({ ...fixture.selection[r.case], ...r })),
  };
  if (result.status !== "succeeded")
    throw new Error(result.error || "Evaluation did not complete");
  report.heldOut = [];
  for (const test of fixture.heldOut) {
    const start = Date.now(),
      decision = await selectMeasuredModel(
        ctx.db,
        ctx.models,
        ctx.engine,
        tenant.id,
        user.id,
        run.id,
        AbortSignal.timeout(60000),
      );
    const conversation = await ctx.chat.createConversation(tenant.id, user.id, {
      profile: "fast",
    });
    for await (const event of ctx.chat.studioSend({
      tenantId: tenant.id,
      userId: user.id,
      conversationId: conversation.id,
      content: test.prompt,
      profile: "fast",
      modelId: decision.modelId,
      routing: decision,
      agentConfig: null,
      signal: AbortSignal.timeout(60000),
    }))
      if (event.event === "error") throw new Error(event.data.message);
    const answer = (await ctx.chat.messages(tenant.id, conversation.id)).find(
      (m) => m.role === "assistant",
    );
    if (answer?.status !== "complete")
      throw new Error("Routed answer did not complete");
    report.heldOut.push({
      ...test,
      answer: answer.content,
      ...scoreAnswer(test, answer.content),
      elapsedMs: Date.now() - start,
      decision: answer.meta.routing,
      stats: answer.meta.stats,
    });
  }
  report.summary = {
    selectionPassed: report.selection.passed,
    selectionTotal: report.selection.total,
    heldOutPassed: report.heldOut.filter((r) => r.passed).length,
    heldOutTotal: report.heldOut.length,
    eligibleModels: 1,
    routingGainEstablished: false,
  };
  report.status = "measured";
} catch (error) {
  report.status = "failed";
  report.error = error.message;
  process.exitCode = 1;
} finally {
  await env?.cleanup();
  const path = `benchmarks/results/${at.replace(/[:.]/g, "-")}-evaluation-routing.json`;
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
