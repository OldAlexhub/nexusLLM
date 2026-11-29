// Small-model application latency/queue experiment. No native speedup claim.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/concurrent-inference.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import os from "node:os";
import { testContext } from "../../tests/helpers.ts";
import { streamCompletion } from "../../apps/server/src/modules/chat/inference.ts";
import { processMemoryBytes } from "../../apps/server/src/modules/engine/workers.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const at = new Date().toISOString(),
  output = `benchmarks/results/${at.replace(/[:.]/g, "-")}-concurrent-inference.json`;
const report = {
  at,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      "benchmarks/reasoning/concurrent-inference.mjs",
      "apps/server/src/modules/engine/workers.ts",
      "apps/server/src/modules/engine/index.ts",
      "apps/server/src/modules/chat/inference.ts",
    ].map((p) => [
      p,
      createHash("sha256").update(readFileSync(p)).digest("hex"),
    ]),
  ),
  scope:
    "Actual local CPU engine leases, streaming completions and queue latency with a small model. This is not an HTTP load test, cold-storage experiment, intelligence score or original inference speedup.",
  protocol: {
    model: "Qwen2.5 0.5B Q4_K_M",
    threads: 4,
    ramBudgetMiB: 2048,
    contextPerSlot: 4096,
    slots: 2,
    concurrency: [1, 2, 4],
    rounds: 3,
    temperature: 0,
    seed: 42,
    maxTokens: 128,
    state:
      "One unscored warm-up, then repeated prompt with the application's bounded host prompt cache enabled. Reverse concurrency order in round 2. Shared workstation; optional GPU training and other programs may be active, so these are development observations, not isolated throughput estimates.",
    measurement:
      "TTFT is request start before lease acquisition to first nonempty streamed delta. Includes queue wait. Decode throughput comes from llama-server timing counters. Sampled process working set is an observed lower bound on the true peak; no cold disk-read claim.",
  },
  hardware: {
    cpu: os.cpus()[0]?.model,
    physicalRamBytes: os.totalmem(),
    availableAtStart: os.freemem(),
  },
  batches: [],
  status: "running",
};
const save = () =>
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
let env, timer;
const guard = new AbortController();
try {
  if (os.freemem() < 3.5 * 1024 ** 3)
    throw new Error(
      "Insufficient available RAM for 2 GiB work plus unchanged 1.5 GiB reserve.",
    );
  process.env.NXLLM_LLAMA_SERVER = join(
    process.cwd(),
    ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "2048",
  });
  const { ctx } = env;
  await ctx.settings.set("resources", { maxContext: 4096, chatSlots: 2 });
  const model = await ctx.models.importLocal(
    join(process.cwd(), ".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf"),
    "reference",
    "Qwen2.5 0.5B",
  );
  report.model = { sha256: model.sha256, fileSize: model.fileSize };
  const workerModel = ctx.models.workerModel(model);
  report.plan = await ctx.engine.pool.preview(workerModel);
  report.peakSampledWorkingSetBytes = 0;
  report.minimumAvailableBytes = os.freemem();
  let sampling = false;
  timer = setInterval(async () => {
    if (sampling) return;
    sampling = true;
    try {
      report.minimumAvailableBytes = Math.min(
        report.minimumAvailableBytes,
        os.freemem(),
      );
      const pid = ctx.engine.pool.status()[0]?.pid;
      if (pid)
        report.peakSampledWorkingSetBytes = Math.max(
          report.peakSampledWorkingSetBytes,
          (await processMemoryBytes(pid)) ?? 0,
        );
      if (
        os.freemem() < 1.5 * 1024 ** 3 ||
        report.peakSampledWorkingSetBytes > 2048 * 1024 ** 2
      )
        guard.abort(new Error("Process budget or system reserve reached."));
    } finally {
      sampling = false;
    }
  }, 500);
  const request = async () => {
    const start = performance.now(),
      signal = AbortSignal.any([guard.signal, AbortSignal.timeout(120000)]);
    const result = { firstTokenMs: null, answer: "", completed: false };
    let lease;
    try {
      lease = await ctx.engine.pool.acquire(workerModel, { signal });
      result.queueAndAcquireMs = performance.now() - start;
      for await (const event of streamCompletion(
        lease,
        {
          messages: [
            { role: "system", content: "Follow the user's instructions." },
            {
              role: "user",
              content:
                "Describe how a public library catalogs books, lends them to readers and tracks returns. Write one detailed paragraph.",
            },
          ],
          maxTokens: 128,
          temperature: 0,
          seed: 42,
        },
        signal,
      )) {
        if (event.type === "delta" && event.content) {
          result.firstTokenMs ??= performance.now() - start;
          result.answer += event.content;
        }
        if (event.type === "done")
          Object.assign(result, {
            completed: !!result.answer,
            finishReason: event.finishReason,
            usage: event.usage,
            timings: event.timings,
          });
      }
    } catch (error) {
      result.error = error.message;
    } finally {
      lease?.release();
    }
    result.wallMs = performance.now() - start;
    result.outputSha256 = createHash("sha256")
      .update(result.answer)
      .digest("hex");
    return result;
  };
  report.warmup = await request();
  if (!report.warmup.completed)
    throw new Error(report.warmup.error || "Warm-up did not complete.");
  for (let round = 0; round < 3; round++)
    for (const concurrency of round % 2 ? [4, 2, 1] : [1, 2, 4]) {
      guard.signal.throwIfAborted();
      const start = performance.now();
      const results = await Promise.all(
        Array.from({ length: concurrency }, request),
      );
      const batch = {
        round,
        concurrency,
        wallMs: performance.now() - start,
        results,
      };
      batch.tokensPerSecond =
        results.reduce((sum, r) => sum + (r.usage?.completion_tokens ?? 0), 0) /
        (batch.wallMs / 1000);
      report.batches.push(batch);
      save();
      console.log(
        JSON.stringify({
          round,
          concurrency,
          completed: results.filter((r) => r.completed).length,
          tokensPerSecond: batch.tokensPerSecond,
        }),
      );
    }
  const stats = (values) => {
    values = values.filter(Number.isFinite).sort((a, b) => a - b);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return {
      n: values.length,
      mean,
      median:
        values.length % 2
          ? values[Math.floor(values.length / 2)]
          : (values[values.length / 2 - 1] + values[values.length / 2]) / 2,
      min: values[0],
      max: values.at(-1),
      sampleSD:
        values.length > 1
          ? Math.sqrt(
              values.reduce((s, v) => s + (v - mean) ** 2, 0) /
                (values.length - 1),
            )
          : null,
    };
  };
  report.summary = [1, 2, 4].map((concurrency) => {
    const batches = report.batches.filter((b) => b.concurrency === concurrency),
      rows = batches.flatMap((b) => b.results);
    return {
      concurrency,
      completed: rows.filter((r) => r.completed).length,
      total: rows.length,
      firstTokenMs: stats(rows.map((r) => r.firstTokenMs)),
      wallMs: stats(rows.map((r) => r.wallMs)),
      aggregateTokensPerSecond: stats(batches.map((b) => b.tokensPerSecond)),
      uniqueOutputHashes: new Set(rows.map((r) => r.outputSha256)).size,
    };
  });
  guard.signal.throwIfAborted();
  report.status = report.batches.every((b) =>
    b.results.every((r) => r.completed),
  )
    ? "measured"
    : "measured with request failures";
} catch (error) {
  report.status = "failed";
  report.error = error.message;
  process.exitCode = 1;
} finally {
  clearInterval(timer);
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
