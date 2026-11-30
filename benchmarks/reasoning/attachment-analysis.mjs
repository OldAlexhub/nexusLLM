// Real CPU inference against a synthetic attachment; never reads production conversations.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/attachment-analysis.mjs baseline
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testContext } from "../../tests/helpers.ts";
import { complete } from "../../apps/server/src/modules/chat/inference.ts";

if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Run with the disposable PostgreSQL test wrapper.");
const label = process.argv[2] ?? "candidate";
if (!/^[a-z0-9-]+$/.test(label)) throw new Error("Invalid report label");
const startedAt = new Date().toISOString();
const hash = (value) => createHash("sha256").update(value).digest("hex");
const sourceFiles = [
  "apps/server/src/modules/attachments/index.ts",
  "apps/server/src/modules/knowledge/parse.ts",
  "apps/server/src/modules/knowledge/chunk.ts",
  "apps/server/src/modules/chat/index.ts",
];
const csv = [
  "Tag,Location,Status,Visits",
  "AVI-101,North,Active,12",
  "AVI-102,South,Inactive,0",
  "AVI-103,North,Active,8",
  "AVI-103,North,Active,8",
  "AVI-104,South,Active,6",
  "AVI-105,North,Inactive,0",
  "AVI-106,South,Active,4",
  "AVI-107,,Active,2",
].join("\n");
const query = "analyze this for me please";
process.env.NXLLM_LLAMA_SERVER ??= join(
  process.cwd(),
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const env = await testContext({
  NXLLM_MAX_THREADS: "4",
  NXLLM_RAM_BUDGET_MB: "8192",
});
const report = {
  startedAt,
  label,
  scope:
    "Synthetic CSV attachment through actual attachment retrieval, prompt preparation and pinned CPU inference. Not the user's CSV or production server.",
  scoringLimit: "Lexical smoke checks only. Mentioning a duplicate or value does not prove correct analysis; inspect the retained answers for contradictions, invented fields and truncation.",
  sourceHashes: Object.fromEntries(
    sourceFiles.map((path) => [path, hash(readFileSync(path))]),
  ),
  fixture: {
    filename: "synthetic-avi-tags.csv",
    content: csv,
    sha256: hash(csv),
    query,
  },
  settings: {
    threads: 4,
    ramBudgetMb: 8192,
    profile: "balanced",
    maxTokens: 600,
    temperature: 0,
    seed: 42,
  },
  results: [],
};
try {
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Synthetic attachment evaluation");
  const user = await ctx.identity.createUser({
    username: "attachment-evaluation",
    displayName: "Synthetic benchmark",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const conversation = await ctx.chat.createConversation(
    tenant.id,
    user.id,
    {},
  );
  await ctx.attachments.add(
    tenant.id,
    user.id,
    conversation.id,
    report.fixture.filename,
    Buffer.from(csv),
  );
  for (const filename of [
    "qwen2.5-0.5b-instruct-q4_k_m.gguf",
    "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
  ]) {
    const model = await ctx.models.importLocal(
      join(process.cwd(), ".nxllm-dev/models", filename),
      "reference",
    );
    const references = await ctx.attachments.search(
      tenant.id,
      user.id,
      conversation.id,
      query,
    );
    let prepared;
    const start = Date.now();
    try {
      const signal = AbortSignal.timeout(180000);
      prepared = await ctx.chat.prepare({
        tenantId: tenant.id,
        config: null,
        history: [{ role: "user", content: query }],
        query,
        references,
        modelId: model.id,
        profileId: "balanced",
        memoryAccess: null,
        maxTokens: 600,
        temperature: 0,
        signal,
      });
      const answer = await complete(
        prepared.lease,
        { ...prepared.params, seed: 42 },
        signal,
      );
      const checks = {
        usesActualData: /AVI-10[1-7]|North|South/.test(answer.content),
        mentionsDuplicateAndTag:
          /duplicat/i.test(answer.content) && /AVI-103/.test(answer.content),
        doesNotRequestMissingFile:
          !/(please|could you|can you).{0,65}(provide|upload|attach|share|send).{0,60}(text|file|document|information)/is.test(
            answer.content,
          ),
        noUnrelatedExerciseExample:
          !/cardiovascular|benefits of exercise/i.test(answer.content),
      };
      report.results.push({
        model: model.name,
        sha256: model.sha256,
        elapsedMs: Date.now() - start,
        messages: prepared.params.messages,
        citations: prepared.citations,
        content: answer.content,
        usage: answer.usage,
        timings: answer.timings,
        finishReason: answer.finishReason,
        checks,
      });
      console.log(
        JSON.stringify({
          model: model.name,
          checks,
          elapsedMs: Date.now() - start,
        }),
      );
    } finally {
      prepared?.lease.release();
      await ctx.engine.pool.unload(model.id);
    }
  }
} finally {
  const path = `benchmarks/results/${startedAt.replace(/[:.]/g, "-")}-attachment-${label}.json`;
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n");
  console.log(path);
  await env.cleanup();
}
