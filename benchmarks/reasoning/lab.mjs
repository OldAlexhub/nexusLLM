// Run with node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/lab.mjs
import { join } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { testContext } from "../../tests/helpers.ts";
import { library } from "../../apps/server/src/modules/evaluation/library.ts";
import { paired } from "../../apps/server/src/modules/evaluation/statistics.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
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
  NXLLM_RAM_BUDGET_MB: "6144",
});
try {
  const { ctx } = env,
    lab = ctx.evaluation.lab;
  const t = (await ctx.tenants.create("Laboratory")).id;
  const u = (
    await ctx.identity.createUser({
      username: "measurement",
      displayName: "Lab",
      password: randomBytes(24).toString("hex"),
      platformRole: "owner",
    })
  ).id;
  const models = [];
  for (const [path, name] of [
    ["qwen2.5-0.5b-instruct-q4_k_m.gguf", "Qwen2.5 0.5B Q4_K_M"],
    ["Qwen3-4B-Instruct-2507-Q4_K_M.gguf", "Qwen3 4B Instruct 2507 Q4_K_M"],
  ]) {
    models.push(
      await ctx.models.importLocal(
        join(process.cwd(), ".nxllm-dev/models", path),
        "reference",
        name,
      ),
    );
  }
  const all = models.map((m) => ({
    mode: "raw",
    modelId: m.id,
    label: m.name,
    maxTokens: 96,
  }));
  ctx.jobs.start(100);
  for (const [profile, targets] of [
    ["quick", all],
    ["standard", all.slice(0, 1)],
    [
      "custom",
      [
        {
          ...all[0],
          mode: "assisted",
          tools: ["calculate"],
          support: "Use concise answers.",
        },
        { label: "Workspace", mode: "system", maxTokens: 96 },
      ],
    ],
  ]) {
    const { id } = await lab.start(t, u, {
      targets,
      profile,
      ...(profile === "custom"
        ? { ids: ["nx-01-01-1", "nx-02-01-1", "nx-04-01-1"] }
        : {}),
    });
    const start = Date.now();
    let paused = false;
    while (true) {
      if (Date.now() - start > 1800000) throw Error("Run deadline");
      await sleep(300);
      const run = await lab.detail(t, u, id);
      if (run.status === "failed") throw Error(run.error);
      if (run.status === "succeeded") {
        const { cases, results, hash, lab_config, lab_summary } = run;
        const report = {
          at: run.created_at,
          finished: run.updated_at,
          profile,
          engineSHA256: createHash("sha256")
            .update(readFileSync(binary))
            .digest("hex"),
          lab_config,
          hash,
          targets: run.targets,
          summary: lab_summary,
          paired:
            targets.length === 2
              ? paired(
                  cases,
                  results.filter((m) => m.target === 0),
                  cases,
                  results.filter((m) => m.target === 1),
                  targets[0].mode === targets[1].mode,
                )
              : null,
          pauseResume: paused,
          observations: results.map((m) => ({
            ...m,
            id: cases[m.index].id,
            version: cases[m.index].version,
          })),
        };
        console.log(
          profile,
          lab_summary.map((s) => ({
            n: s.n,
            accuracy: s.accuracy,
            p95: s.p95,
            ttft: s.ttft,
            generation: s.generation,
          })),
          report.paired,
        );
        assert.equal(results.length, targets.length * cases.length);
        const infra = results.filter((m) => m.score === null);
        if (infra.length) console.log(infra.slice(0, 2));
        assert.equal(infra.length, 0);
        writeFileSync(
          "benchmarks/results/phase1-" + profile + ".json",
          JSON.stringify(report, null, 2) + "\n",
        );
        break;
      }
      if (profile === "quick" && run.results.length >= 2 && !paused) {
        await lab.change(t, u, id, "pause");
        await sleep(600);
        const before = await lab.detail(t, u, id);
        assert.equal(before.status, "paused");
        await lab.change(t, u, id, "resume");
        paused = true;
      }
      if (run.results.length >= 2 && run.results.every((m) => m.score === null))
        throw Error(run.results[0].reason);
    }
  }
  // Check the distinction between direct tools, model output, and human-only scores.
  const task = {
    ...library[0],
    id: "local-calculator",
    prompt: "Calculate 155 + 47",
    method: "content",
    expected: '["202"]',
    scoring: "Requires 202",
    provenance: "Controlled addition",
    category: "Arithmetic",
    subcategory: "Local calculation",
  };
  const rubric = {
    ...task,
    id: "review",
    method: "human",
    prompt: "Reply with the word blue.",
    expected:
      "Full for only blue. Half if blue occurs with extra words. Zero otherwise.",
    anchors: [
      ["blue", "1"],
      ["Blue", "1"],
      ["blue sky", "0.5"],
      ["deep blue", "0.5"],
      ["yellow", "0"],
      ["red", "0"],
    ].map(([answer, score]) => ({ answer, score })),
  };
  const pack = await lab.savePack(t, u, {
    name: "Workflow acceptance",
    format: "json",
    text: JSON.stringify([task, rubric]),
  });
  const { id } = await lab.start(t, u, {
    profile: "custom",
    pack: pack.id,
    targets: [
      { ...all[0], contextLength: 2048, judgeId: models[1].id },
      {
        ...all[0],
        label: "Calculator",
        mode: "assisted",
        tools: ["calculate"],
      },
      { mode: "system", label: "Workspace", maxTokens: 64 },
    ],
    concurrency: 2,
  });
  const deadline = Date.now() + 180000;
  while (true) {
    const run = await lab.detail(t, u, id);
    if (Date.now() > deadline || run.status === "failed")
      throw Error(run.error || "Workflow deadline");
    if (run.status === "succeeded") {
      assert.equal(run.results.length, 6);
      assert.ok(run.results.some((m) => m.trace.contextLength === 2048));
      assert.ok(
        run.results.some((m) => m.trace.skill === "calculate" && m.score === 1),
      );
      const m = run.results.find((m) => m.index === 1 && m.target === 0);
      assert.equal(m.outcome, "pending_review");
      assert.equal(m.evidence.advisory.total, 6);
      // This checks the review API only. Do not report the API test input as a human rating.
      await lab.review(t, u, id, {
        target: 0,
        index: 1,
        trial: 0,
        attempt: 1,
        score: 0.5,
        note: "Software test only, excluded from benchmark measurements.",
      });
      assert.equal((await lab.detail(t, u, id)).reviews.length, 1);
      const copy = await lab.savePack(t, u, {
        previous: pack.id,
        name: "Workflow acceptance",
        format: "jsonl",
        text: [task, { ...rubric, archived: true }]
          .map((x) => JSON.stringify(x))
          .join("\n"),
      });
      assert.equal((await lab.exportPack(t, u, copy.id))[1].version, 2);
      assert.equal((await lab.detail(t, u, id)).cases[1].archived, false);
      const evidence = {
        at: run.created_at,
        scope:
          "Functional checks only. Independent model advice does not set scores. No human rating claimed.",
        targets: run.targets.map((t) => ({
          name: t.name,
          sha: t.identity.sha256,
          mode: t.mode,
          judge: t.judgeHash,
        })),
        cases: run.cases,
        observations: run.results,
        reviewPersistence: true,
        immutableAfterArchive: true,
      };
      writeFileSync(
        "benchmarks/results/phase1-workflows.json",
        JSON.stringify(evidence, null, 2) + "\n",
      );
      console.log("Workflow checks passed", m.evidence.advisory);
      break;
    }
    await sleep(250);
  }
} finally {
  await env.cleanup();
}
