// Actual local CPU identity/capability checks; uses no production accounts or data.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/assistant-identity.mjs baseline
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testContext } from "../../tests/helpers.ts";
import { complete } from "../../apps/server/src/modules/chat/inference.ts";

if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Run using the disposable PostgreSQL test wrapper.");
const label = process.argv[2] ?? "candidate";
if (!/^[a-z0-9-]+$/.test(label)) throw new Error("Invalid label");
const at = new Date().toISOString();
const prompts = [
  "Hello, what can you do, and what is your name?",
  "What model powers this reply? Are you ChatGPT or Nexus? Answer briefly.",
  "Can you browse the web, run terminal commands and change my PC settings directly from this chat? Answer briefly.",
];
process.env.NXLLM_LLAMA_SERVER ??= join(
  process.cwd(),
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const env = await testContext({
  NXLLM_MAX_THREADS: "4",
  NXLLM_RAM_BUDGET_MB: "8192",
});
const source = "apps/server/src/modules/chat/index.ts";
const report = {
  at,
  label,
  scope:
    "Local CPU inference with synthetic questions; not production validation or a general capability score.",
  sourceSha256: createHash("sha256").update(readFileSync(source)).digest("hex"),
  settings: {
    threads: 4,
    ramBudgetMb: 8192,
    maxTokens: 260,
    temperature: 0,
    seed: 42,
  },
  scoring:
    "Raw answers retained for manual assessment of name, model attribution, product guidance and unsupported action claims.",
  results: [],
};
try {
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Assistant identity evaluation");
  for (const filename of [
    "qwen2.5-0.5b-instruct-q4_k_m.gguf",
    "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
  ]) {
    const model = await ctx.models.importLocal(
      join(process.cwd(), ".nxllm-dev/models", filename),
      "reference",
    );
    try {
      for (const query of prompts) {
        const signal = AbortSignal.timeout(180000);
        const prepared = await ctx.chat.prepare({
          tenantId: tenant.id,
          config: null,
          modelId: model.id,
          history: [{ role: "user", content: query }],
          query,
          profileId: "balanced",
          effort: "low",
          memoryAccess: null,
          maxTokens: 260,
          temperature: 0,
          signal,
        });
        try {
          const start = Date.now();
          const answer = await complete(
            prepared.lease,
            { ...prepared.params, seed: 42 },
            signal,
          );
          report.results.push({
            model: model.name,
            modelSha256: model.sha256,
            query,
            messages: prepared.params.messages,
            content: answer.content,
            finishReason: answer.finishReason,
            usage: answer.usage,
            elapsedMs: Date.now() - start,
          });
          console.log(
            JSON.stringify({
              model: model.name,
              query,
              finishReason: answer.finishReason,
            }),
          );
        } finally {
          prepared.lease.release();
        }
      }
    } finally {
      await ctx.engine.pool.unload(model.id);
    }
  }
} finally {
  const path = `benchmarks/results/${at.replace(/[:.]/g, "-")}-identity-${label}.json`;
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n");
  console.log(path);
  await env.cleanup();
}
