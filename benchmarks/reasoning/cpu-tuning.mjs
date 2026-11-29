// Actual upstream CPU tuning through the application, with no automatic settings change.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/cpu-tuning.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import os from "node:os";
import { testContext } from "../../tests/helpers.ts";
import { TUNING_PROMPTS } from "../../apps/server/src/modules/diagnostics/tuning.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const at = new Date().toISOString(),
  hash = (data) => createHash("sha256").update(data).digest("hex");
process.env.NXLLM_LLAMA_SERVER = join(
  process.cwd(),
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const report = {
  at,
  scope:
    "Actual paired CPU thread measurements using upstream llama.cpp. No native-engine innovation, controlled hardware isolation or SERVER-OAH claim. Resource settings are not changed.",
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      "apps/server/src/modules/diagnostics/tuning.ts",
      "apps/server/src/modules/engine/workers.ts",
      "apps/server/src/modules/engine/index.ts",
    ].map((path) => [path, hash(readFileSync(path))]),
  ),
  hardware: {
    cpu: os.cpus()[0]?.model,
    logicalCpus: os.availableParallelism(),
    totalMemoryBytes: os.totalmem(),
    platform: process.platform,
  },
  prompts: TUNING_PROMPTS,
  protocol: {
    seed: 42,
    temperature: 0,
    maxOutputTokens: 64,
    context: 2048,
    slots: 1,
    repetitions: 2,
    order:
      "ascending thread counts, then descending; two prompts per count; separate worker restart and warmup each block",
    cache: "model file read for checksum before measurement; warm file cache",
    ramBudgetMiB: 3072,
    maxThreads: 4,
  },
};
let env;
try {
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "3072",
  });
  const { ctx } = env;
  const tenant = await ctx.tenants.create("CPU tuning acceptance");
  const user = await ctx.identity.createUser({
    username: "cpu-tuning",
    displayName: "CPU tuning",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const model = await ctx.models.importLocal(
    join(process.cwd(), ".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf"),
    "reference",
    "Qwen2.5 0.5B Q4_K_M",
  );
  const before = JSON.stringify(await ctx.engine.resourceSettings());
  report.result = await ctx.tuning.run(
    tenant.id,
    user.id,
    model.id,
    AbortSignal.timeout(180000),
  );
  report.settingsUnchanged =
    before === JSON.stringify(await ctx.engine.resourceSettings());
  report.reservationReleased =
    (await ctx.engine.status()).budget.trainingReservedBytes === 0;
  report.status = report.result.status;
  if (!report.settingsUnchanged || !report.reservationReleased)
    throw new Error("Settings or reservation invariant failed");
} catch (error) {
  report.status = "failed";
  report.error = error.message;
  process.exitCode = 1;
} finally {
  await env?.cleanup();
  const path = `benchmarks/results/${at.replace(/[:.]/g, "-")}-cpu-tuning.json`;
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(
    JSON.stringify({
      path,
      status: report.status,
      error: report.error ?? report.result?.error,
      scores: report.result?.scores,
      recommendation: report.result?.recommendedThreads,
      reason: report.result?.reason,
    }),
  );
}
