// Sustained local run. Publish only aggregates for the held-out material.
import { createHash } from "node:crypto";
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { testContext } from "../../tests/helpers.ts";
import { summarize } from "../../apps/server/src/modules/evaluation/statistics.ts";
import { weaknesses } from "../../apps/server/src/modules/evaluation/weaknesses.ts";
import { libraryHash } from "../../apps/server/src/modules/evaluation/library.ts";
if (process.env.NODE_ENV !== "test" || !process.env.NXLLM_TEST_DATABASE_URL)
  throw Error("Use disposable PostgreSQL");
const binary =
  process.env.NXLLM_LLAMA_SERVER ||
  join(
    process.cwd(),
    ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
process.env.NXLLM_LLAMA_SERVER = binary;
const env = await testContext({
  NXLLM_MAX_THREADS: "6",
  NXLLM_RAM_BUDGET_MB: "3072",
});
try {
  const { ctx } = env,
    lab = ctx.evaluation.lab;
  const tenant = (await ctx.tenants.create("Comprehensive lab")).id;
  const owner = (
    await ctx.identity.createUser({
      username: "full-lab",
      displayName: "Laboratory",
      password: "temporary local acceptance only",
      platformRole: "owner",
    })
  ).id;
  const path = join(
    process.cwd(),
    ".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf",
  );
  const model = await ctx.models.importLocal(
    path,
    "reference",
    "Qwen2.5 0.5B Q4_K_M",
  );
  const { id } = await lab.start(tenant, owner, {
    profile: "comprehensive",
    targets: [
      {
        mode: "raw",
        modelId: model.id,
        label: model.name,
        contextLength: 4096,
        maxTokens: 96,
      },
    ],
    concurrency: 2,
  });
  ctx.jobs.start(200);
  const start = Date.now();
  let printed = -1;
  while (true) {
    const r = (await lab.list(tenant, owner))[0];
    if (r.status === "succeeded") break;
    if (r.status === "failed" || Date.now() - start > 3600000)
      throw Error(r.error || "Comprehensive deadline");
    const { n } = await ctx.db.get(
      "SELECT count(*) AS n FROM evaluation_observations WHERE run_id=?",
      [id],
    );
    if (Math.floor(+n / 50) > printed) {
      printed = Math.floor(+n / 50);
      console.log(new Date().toISOString(), n, "of 1000");
    }
    await sleep(1500);
  }
  const {
    cases,
    results,
    hash,
    targets,
    lab_config,
    lab_summary,
    created_at,
    updated_at,
  } = await lab.detail(tenant, owner, id);
  assert.equal(hash, libraryHash);
  assert.equal(cases.length, 1000);
  assert.equal(results.length, 1000);
  assert.equal(new Set(results.map((r) => r.index)).size, 1000);
  const by = (field) =>
    Object.fromEntries(
      [...new Set(cases.map((c) => c[field]))].map((value) => {
        const ms = results.filter((m) => cases[m.index][field] === value);
        return [value, summarize(cases, ms)];
      }),
    );
  const outcomes = {};
  for (const r of results) outcomes[r.outcome] = (outcomes[r.outcome] || 0) + 1;
  const report = {
    created_at,
    updated_at,
    hash,
    scope:
      "Complete single-host run. Only aggregate metrics retained. No prompts, responses, keys or per-item labels.",
    engineSHA256: createHash("sha256")
      .update(readFileSync(binary))
      .digest("hex"),
    lab_config,
    targets,
    summary: lab_summary[0],
    outcomes,
    categories: by("category"),
    difficulty: by("difficulty"),
    partitions: by("partition"),
    weaknesses: weaknesses(cases, results).map(({ ids, ...group }) => group),
  };
  writeFileSync(
    "benchmarks/results/phase1-comprehensive.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(report.summary, report.outcomes);
} finally {
  await env.cleanup();
}
