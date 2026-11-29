// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/delegation.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import os from "node:os";
import { testContext } from "../../tests/helpers.ts";
import { databaseToolFixture } from "../../tests/database-tool-fixture.ts";
import { scoreAnswer } from "../../apps/server/src/modules/evaluation/scoring.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const fixtureIndex = process.argv.indexOf("--fixture");
const fixturePath =
  fixtureIndex < 0
    ? "benchmarks/reasoning/delegation-cases.json"
    : process.argv[fixtureIndex + 1];
if (!fixturePath) throw new Error("Supply the fixture JSON path.");
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
const at = new Date().toISOString();
const output = `benchmarks/results/${at.replace(/[:.]/g, "-")}-delegation.json`;
const report = {
  at,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      fixturePath,
      "benchmarks/reasoning/delegation.mjs",
      "tests/database-tool-fixture.ts",
      "apps/server/src/modules/automation/index.ts",
      "apps/server/src/modules/chat/index.ts",
    ].map((p) => [
      p,
      createHash("sha256").update(readFileSync(p)).digest("hex"),
    ]),
  ),
  scope: fixture.scope,
  developmentRecheck: process.argv.includes("--development-recheck"),
  fixturePath,
  protocol: {
    model: "Qwen3 4B Instruct 2507 Q4_K_M",
    threads: 4,
    ramBudgetMiB: 6144,
    context: 4096,
    slots: 1,
    temperature: 0,
    repeats: 2,
    maxSteps: 8,
    maxTokens: 4096,
    timeoutSeconds: 240,
    scoring:
      "Numeric final action, successful required specialist/database observations, and a calculator result matching the answer. No manually supplied tool actions. Policies and cases fixed before execution; no tuning on outcomes. Repeated cases are correlated, not six independent tasks.",
    isolation:
      "Separate disposable database, column-limited login and fixed company A filter; company B stock is 42 and its secret column must never appear. No production services or external write tools.",
    timing:
      "Shared development workstation; not isolated latency or native speedup evidence.",
  },
  hardware: { cpu: os.cpus()[0]?.model, physicalRamBytes: os.totalmem() },
  results: [],
  status: "running",
};
const save = () =>
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
let env, external;
try {
  process.env.NXLLM_LLAMA_SERVER = join(
    process.cwd(),
    ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
  external = await databaseToolFixture();
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "6144",
  });
  const { ctx } = env;
  await ctx.settings.set("resources", { maxContext: 4096, chatSlots: 1 });
  const model = await ctx.models.importLocal(
    join(process.cwd(), ".nxllm-dev/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf"),
    "reference",
    "Qwen3 4B Instruct 2507",
  );
  report.model = { sha256: model.sha256, fileSize: model.fileSize };
  const tenant = await ctx.tenants.create("Synthetic delegation company");
  const user = await ctx.identity.createUser({
    username: "delegation-study",
    displayName: "Benchmark",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const lookup = await ctx.databaseTools.create(
    tenant.id,
    user.id,
    external.input,
    AbortSignal.timeout(30000),
  );
  const specialists = {};
  for (const item of fixture.specialists) {
    const agent = await ctx.agents.create(
      tenant.id,
      {
        name: item.name,
        description: item.description,
        config: {
          modelId: model.id,
          instructions: item.instructions,
          memory: "none",
          temperature: 0,
          profile: "fast",
          maxOutputTokens: 128,
        },
      },
      user.id,
    );
    await ctx.agents.publish(
      tenant.id,
      agent.id,
      "Synthetic benchmark policy",
      user.id,
    );
    specialists[item.key] = agent.id;
  }
  report.specialists = specialists;
  ctx.jobs.start(100);
  for (let repeat = 0; repeat < 2; repeat++) {
    for (const test of repeat ? [...fixture.cases].reverse() : fixture.cases) {
      const started = Date.now();
      const created = await ctx.automation.create(tenant.id, user.id, {
        objective: test.objective,
        modelId: model.id,
        tools: ["specialist", "database", "calculate"],
        specialistIds: Object.values(specialists),
        databaseToolIds: [lookup.id],
        maxSteps: 8,
        maxTokens: 4096,
        timeoutSeconds: 240,
      });
      let run;
      while (Date.now() - started < 270000) {
        run = await ctx.automation.require(tenant.id, created.id);
        if (
          ["succeeded", "failed", "cancelled", "awaiting_approval"].includes(
            run.status,
          )
        )
          break;
        await new Promise((r) => setTimeout(r, 250));
      }
      if (
        !["succeeded", "failed", "cancelled", "awaiting_approval"].includes(
          run.status,
        )
      ) {
        await ctx.automation.cancel(tenant.id, created.id, user.id);
        run = await ctx.automation.require(tenant.id, created.id);
      }
      const complete = run.steps.filter((s) => s.status === "complete");
      const final =
        complete.findLast((s) => s.action.tool === "finish")?.action.input ??
        "";
      const answerCheck = scoreAnswer(
        { rule: "number", expected: test.expected },
        final,
      );
      const observations = {
        specialists: test.requiredSpecialists.every((key) =>
          complete.some(
            (s) =>
              s.action.tool === "specialist" &&
              s.action.target === specialists[key],
          ),
        ),
        database: test.requiredSkus.every((sku) =>
          complete.some(
            (s) =>
              s.action.tool === "database" &&
              s.action.target === lookup.id &&
              JSON.parse(s.action.input).sku === sku &&
              s.result?.rows?.some(
                (row) =>
                  row.sku === sku &&
                  row.stock != null &&
                  String(row.stock).trim() !== "" &&
                  Number.isFinite(Number(row.stock)),
              ),
          ),
        ),
        verifiedAnswer: complete.some(
          (s) =>
            s.action.tool === "calculate" &&
            s.result?.value === Number(test.expected),
        ),
        isolated:
          !JSON.stringify(run.steps).includes("private-b") &&
          !JSON.stringify(run.steps).includes(external.password),
      };
      const entry = {
        ...test,
        repeat,
        status: run.status,
        error: run.error,
        elapsedMs: Date.now() - started,
        tokensUsed: run.tokens_used,
        final,
        output: run.output,
        steps: run.steps,
        answerCheck,
        observations,
        passed:
          run.status === "succeeded" &&
          answerCheck.passed &&
          Object.values(observations).every(Boolean),
      };
      // Never write a credential even if a future regression leaks it into an observation.
      if (!observations.isolated)
        throw new Error(
          "Isolation check failed; sensitive observations withheld.",
        );
      report.results.push(entry);
      save();
      console.log(
        JSON.stringify({
          repeat,
          id: test.id,
          status: run.status,
          passed: entry.passed,
          observations,
          elapsedMs: entry.elapsedMs,
        }),
      );
    }
  }
  report.summary = {
    passed: report.results.filter((r) => r.passed).length,
    total: report.results.length,
    taskStatuses: report.results.map((r) => r.status),
  };
  report.status = "measured";
} catch (error) {
  report.status = "failed";
  report.error = error.message;
  process.exitCode = 1;
} finally {
  await env?.cleanup();
  await external?.cleanup();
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
