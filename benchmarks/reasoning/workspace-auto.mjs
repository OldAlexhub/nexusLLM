// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/workspace-auto.mjs
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { testContext } from "../../tests/helpers.ts";
import { workspaceChoice } from "../../apps/server/src/modules/evaluation/routing.ts";

if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw Error("Use disposable PostgreSQL.");
process.env.NXLLM_LLAMA_SERVER = resolve(
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const env = await testContext({
  NXLLM_MAX_THREADS: "4",
  NXLLM_RAM_BUDGET_MB: "8192",
});
const { ctx } = env;
const at = new Date().toISOString();
try {
  await ctx.settings.set("resources", { maxContext: 4096, chatSlots: 1 });
  const tenant = await ctx.tenants.create("Workspace Auto checks");
  const user = await ctx.identity.createUser({
    username: "auto-test",
    displayName: "Auto",
    password: randomUUID(),
    platformRole: "owner",
  });
  const models = [];
  for (const file of [
    process.env.NXLLM_COMPARE_OLMOE === "1"
      ? "olmoe-1b-7b-0924-instruct-q4_k_m.gguf"
      : "qwen2.5-0.5b-instruct-q4_k_m.gguf",
    "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
  ])
    models.push(
      await ctx.models.importLocal(
        resolve(".nxllm-dev/models", file),
        "reference",
      ),
    );
  const choose = () =>
    workspaceChoice(
      ctx.db,
      ctx.models,
      ctx.engine,
      tenant.id,
      user.id,
      AbortSignal.timeout(60000),
    );
  const before = await choose();
  console.log("Before evaluation", before);
  const cases = [
    ["Reply with just the capital city of Australia.", "Canberra"],
    ["Which is larger, 9.11 or 9.9? Reply with just the number.", "9.9"],
    [
      "Pat arrived before Sam. Lee arrived after Sam. Give only the name of the person who arrived second.",
      "Sam",
    ],
    [
      "A price fell from 80 to 60. By what percent did it fall? Return only a number with no percent sign.",
      "25",
    ],
    ["In the string A7B3, return only the digits in reverse order.", "37"],
    [
      "Reply with just the third word in this sentence: winter rain makes flowers grow.",
      "makes",
    ],
  ].map(([prompt, expected]) => ({ prompt, expected, rule: "exact" }));
  const suite = await ctx.evaluation.addSuite(
    tenant.id,
    user.id,
    "General workspace short answers",
    cases,
  );
  const created = await ctx.evaluation.create(
    tenant.id,
    user.id,
    suite.id,
    models.map((m) => ({ modelId: m.id, label: m.name })),
  );
  ctx.jobs.start(100);
  let run;
  const start = Date.now();
  while (Date.now() - start < 300000) {
    run = (await ctx.evaluation.list(tenant.id, user.id)).find(
      (r) => r.id === created.id,
    );
    if (["succeeded", "failed", "cancelled"].includes(run.status)) break;
    await new Promise((r) => setTimeout(r, 350));
  }
  if (run.status !== "succeeded") throw Error(run.error || "Timed out");
  const after = await choose();
  console.log(
    "After evaluation",
    after?.reason,
    after?.modelName,
    after?.routing?.candidates,
  );
  if (!after?.routing) throw Error("Expected an eligible comparison.");
  const report = {
    at,
    scope:
      "Two local CPU models, four threads, 8192 MiB budget, 4096 context. Six synthetic exact-match checks per model. First answer includes worker startup. This is a routing smoke test, not a general intelligence or production benchmark.",
    models: models.map(({ id, name, sha256 }) => ({ id, name, sha256 })),
    cases,
    before,
    after,
    results: run.results,
  };
  writeFileSync(
    "benchmarks/results/" + at.replace(/[:.]/g, "-") + "-workspace-auto.json",
    JSON.stringify(report, null, 2) + "\n",
  );
} finally {
  await env.cleanup();
}
