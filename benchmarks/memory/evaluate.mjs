// Real local embedding measurements on a fixed hand-authored policy-memory fixture, not a broad quality claim.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/memory/evaluate.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { testContext } from "../../tests/helpers.ts";
import {
  cosine,
  memoryPair,
} from "../../apps/server/src/modules/memory/semantic.ts";
import { normalizedMemory } from "../../apps/server/src/modules/memory/facts.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const at = new Date().toISOString(),
  hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const datasetPath = "benchmarks/memory/cases.json",
  data = readFileSync(datasetPath),
  cases = JSON.parse(data);
process.env.NXLLM_LLAMA_SERVER = join(
  process.cwd(),
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const report = {
  at,
  scope:
    "Real CPU embeddings on 18 hand-authored policy-memory pairs; candidate retrieval and warning cues, not autonomous truth classification.",
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      "apps/server/src/modules/memory/semantic.ts",
      "apps/server/src/modules/knowledge/embedder.ts",
    ].map((path) => [path, hash(readFileSync(path))]),
  ),
  dataset: {
    path: datasetPath,
    sha256: hash(data),
    threshold: 0.8,
    selection:
      "Fixed before running this fixture; no threshold selection from either split.",
  },
};
let env;
try {
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "3072",
  });
  const { ctx } = env;
  const model = await ctx.models.importLocal(
    join(process.cwd(), ".nxllm-dev/models/nomic-embed-text-v1.5.Q4_K_M.gguf"),
    "reference",
    "Nomic semantic acceptance",
  );
  await ctx.models.setDefault("embedding", model.id);
  report.model = {
    name: model.name,
    sha256: model.sha256,
    fileSize: model.fileSize,
  };
  const texts = cases.flatMap((c) => [c.a, c.b]),
    started = Date.now();
  const vectors = await ctx.embedder.embed(
    texts,
    "document",
    AbortSignal.timeout(120000),
    { rejectTruncation: true },
  );
  report.embeddingElapsedMs = Date.now() - started;
  const base = {
    updatedAt: at,
    validUntil: null,
    importance: 0.5,
    kind: "semantic",
    status: "active",
  };
  report.cases = cases.map((c, i) => {
    const similarity = cosine(
      vectors.vectors[i * 2],
      vectors.vectors[i * 2 + 1],
    );
    if (similarity === null) throw new Error("Invalid embedding vectors");
    const pair = memoryPair(
      { ...base, id: "a", content: c.a },
      { ...base, id: "b", content: c.b },
      similarity,
    );
    return {
      ...c,
      cosine: similarity,
      candidate: !!pair,
      possibleConflict: pair?.possibleConflict ?? false,
      cues: pair?.reasons ?? [],
      exactDuplicateBaseline: normalizedMemory(c.a) === normalizedMemory(c.b),
    };
  });
  report.summary = Object.fromEntries(
    ["development", "held-out"].map((split) => {
      const rows = report.cases.filter((r) => r.split === split),
        positive = (r) => r.relation !== "distinct";
      const tp = rows.filter((r) => positive(r) && r.candidate).length,
        fp = rows.filter((r) => !positive(r) && r.candidate).length;
      const positives = rows.filter(positive).length;
      return [
        split,
        {
          cases: rows.length,
          positives,
          truePositiveCandidates: tp,
          falsePositiveCandidates: fp,
          recall: tp / positives,
          precision: tp + fp ? tp / (tp + fp) : null,
          exactDuplicateBaselineRecall:
            rows.filter((r) => positive(r) && r.exactDuplicateBaseline).length /
            positives,
          falseConflictWarnings: rows.filter(
            (r) => r.relation !== "contradiction" && r.possibleConflict,
          ).length,
          contradictions: rows.filter((r) => r.relation === "contradiction")
            .length,
          contradictionsWithWarning: rows.filter(
            (r) => r.relation === "contradiction" && r.possibleConflict,
          ).length,
        },
      ];
    }),
  );
  report.status = "measured";
} catch (error) {
  report.status = "failed";
  report.error = error.message;
  process.exitCode = 1;
} finally {
  await env?.cleanup();
  const path = `benchmarks/results/${at.replace(/[:.]/g, "-")}-memory-semantic.json`;
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n");
  console.log(
    JSON.stringify({
      status: report.status,
      error: report.error,
      elapsedMs: report.embeddingElapsedMs,
      summary: report.summary,
      report: path,
    }),
  );
}
