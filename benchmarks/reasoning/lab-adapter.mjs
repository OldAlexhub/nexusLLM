import { testContext } from "../../tests/helpers.ts";
import {
  restoreAdapter,
  sourceReport,
  adapterSha256,
} from "./retained-adapter.mjs";
import { writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { paired } from "../../apps/server/src/modules/evaluation/statistics.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw Error("Use disposable PostgreSQL");
process.env.NXLLM_LLAMA_SERVER = join(
  process.cwd(),
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const env = await testContext({
  NXLLM_MAX_THREADS: "4",
  NXLLM_RAM_BUDGET_MB: "3072",
});
try {
  const { ctx } = env,
    lab = ctx.evaluation.lab;
  const tenant = await ctx.tenants.create("Adapter lab");
  const user = await ctx.identity.createUser({
    username: "adapter-lab",
    displayName: "Adapter lab",
    password: "temporary local fixture only",
    platformRole: "owner",
  });
  const base = await ctx.models.importLocal(
    join(process.cwd(), ".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf"),
    "reference",
    "Qwen2.5 0.5B Q4_K_M",
  );
  const at = new Date().toISOString(),
    adapterId = await restoreAdapter(ctx, tenant, user, base, at);
  const model = {
    modelId: base.id,
    mode: "raw",
    maxTokens: 96,
    contextLength: 2048,
  };
  const { id } = await lab.start(tenant.id, user.id, {
    profile: "quick",
    targets: [
      { ...model, label: "Foundation" },
      { ...model, label: "Retained Harbor Desk", adapterId },
    ],
  });
  ctx.jobs.start(100);
  const deadline = Date.now() + 240000;
  while (true) {
    const run = await lab.detail(tenant.id, user.id, id);
    if (run.status === "failed" || Date.now() > deadline)
      throw Error(run.error || "Deadline");
    if (run.status === "succeeded") {
      const { cases, results, hash, lab_config, targets, lab_summary } = run;
      assert.equal(results.length, 40);
      assert.equal(targets[1].adapterSha256, adapterSha256);
      for (const m of results) {
        assert.notEqual(m.score, null, m.reason);
        assert.equal(m.trace.contextLength, 2048);
      }
      assert.equal((await ctx.training.approved(tenant.id)).length, 0);
      assert.equal((await ctx.evaluation.list(tenant.id, user.id)).length, 0);
      const report = {
        at,
        sourceReport,
        scope:
          "Real local CPU inference with a retained private training candidate. No approval or training.",
        hash,
        lab_config,
        targets,
        summary: lab_summary,
        paired: paired(
          cases,
          results.filter((m) => !m.target),
          cases,
          results.filter((m) => m.target),
          true,
        ),
        observations: results.map((m) => ({
          ...m,
          id: cases[m.index].id,
          version: cases[m.index].version,
        })),
      };
      writeFileSync(
        "benchmarks/results/phase1-adapter.json",
        JSON.stringify(report, null, 2) + "\n",
      );
      console.log(
        lab_summary.map((s) => [s.n, s.accuracy, s.p95]),
        report.paired,
      );
      break;
    }
    await wait(300);
  }
} finally {
  await env.cleanup();
}
