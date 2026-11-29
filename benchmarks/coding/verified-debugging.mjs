// Actual local CPU generation, isolated execution, explicit review and held-out checks.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/coding/verified-debugging.mjs
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import os from "node:os";
import { zipSync, strToU8 } from "fflate";
import { testContext } from "../../tests/helpers.ts";
import { newId, nowIso } from "../../apps/server/src/modules/shared/index.ts";
import { runSandbox } from "../../apps/server/src/modules/coding/sandbox.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const header = `import {test,assert} from 'nexus:test';`;
const cases = [
  {
    name: "arithmetic",
    instruction:
      "Fix add in math.ts to return a plus b, including negative values. Preserve the exported function signature.",
    files: { "math.ts": "export function add(a:number,b:number){return a-b;}" },
    public: `${header} import {add} from './math.js'; test('addition',()=>assert.equal(add(2,3),5));`,
    heldOut: `${header} import {add} from './math.js'; test('negative',()=>assert.equal(add(-4,7),3)); test('zero',()=>assert.equal(add(0,8),8)); test('fraction',()=>assert.equal(add(0.25,0.5),0.75));`,
  },
  {
    name: "normalization",
    instruction:
      "Fix slug in slug.ts: trim surrounding whitespace, lowercase all text and replace each run of whitespace with one hyphen. Preserve the signature.",
    files: {
      "slug.ts":
        'export function slug(value:string){return value.replace(" ","-");}',
    },
    public: `${header} import {slug} from './slug.js'; test('slug',()=>assert.equal(slug(' Hello World '),'hello-world'));`,
    heldOut: `${header} import {slug} from './slug.js'; test('repeated whitespace',()=>assert.equal(slug(' A   B\tC '),'a-b-c')); test('empty',()=>assert.equal(slug('   '),'')); test('case',()=>assert.equal(slug('NEXUS'),'nexus'));`,
  },
  {
    name: "two-file-calculation",
    instruction:
      "Fix both files: percent(value,rate) in rates.ts must return value times rate divided by 100. total(value,rate) in total.ts must add this percentage to value, not subtract it. Preserve signatures and imports.",
    files: {
      "rates.ts":
        "export const percent=(value:number,rate:number)=>value*rate;",
      "total.ts": `import {percent} from './rates.js'; export const total=(value:number,rate:number)=>value-percent(value,rate);`,
    },
    public: `${header} import {total} from './total.js'; test('tax',()=>assert.equal(total(100,10),110));`,
    heldOut: `${header} import {total} from './total.js'; import {percent} from './rates.js'; test('fractional rate',()=>assert.equal(total(40,2.5),41)); test('zero rate',()=>assert.equal(total(15,0),15)); test('percentage helper',()=>assert.equal(percent(200,5),10));`,
  },
];
const at = new Date().toISOString();
const qwen3 = process.argv.includes("--base-qwen3-4b");
const report = {
  at,
  scope: `Six small synthetic coding tasks, two repeats per case, actual ${qwen3 ? "Qwen3 4B" : "Qwen2.5 0.5B"} CPU inference. The local review action is performed by this acceptance harness. This is not broad repository competence or a security proof.`,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      "apps/server/src/modules/coding/index.ts",
      "apps/server/src/modules/coding/sandbox.ts",
      "apps/server/src/modules/coding/test-worker.mjs",
      "benchmarks/coding/verified-debugging.mjs",
    ].map((p) => [
      p,
      createHash("sha256").update(readFileSync(p)).digest("hex"),
    ]),
  ),
  hardware: { cpu: os.cpus()[0]?.model, physicalRamBytes: os.totalmem() },
  protocol: {
    ramBudgetMiB: qwen3 ? 6144 : 4096,
    trials: 2,
    maxAttempts: 2,
    threads: 4,
    temperature: 0,
    maxOutputTokens: 2048,
    publicTestAvailableOnFailure: true,
    heldOutTestSourceExcludedFromModelSelection: true,
    timing:
      "Shared workstation; downloads may be active. No speed superiority claim.",
  },
  cases,
  runs: [],
  status: "running",
};
const path = `benchmarks/results/${at.replace(/[:.]/g, "-")}-verified-debugging.json`;
const save = () => writeFileSync(path, JSON.stringify(report, null, 2) + "\n");
let env;
try {
  process.env.NXLLM_LLAMA_SERVER = join(
    process.cwd(),
    ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: qwen3 ? "6144" : "4096",
  });
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Coding acceptance");
  const user = await ctx.identity.createUser({
    username: "coding-acceptance",
    displayName: "Acceptance",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const model = await ctx.models.importLocal(
    join(
      process.cwd(),
      ".nxllm-dev/models",
      qwen3
        ? "Qwen3-4B-Instruct-2507-Q4_K_M.gguf"
        : "qwen2.5-0.5b-instruct-q4_k_m.gguf",
    ),
    "reference",
    qwen3 ? "Qwen3 4B Instruct 2507" : "Qwen2.5 0.5B",
  );
  report.model = { name: model.name, sha256: model.sha256 };
  ctx.jobs.start(50);
  for (let trial = 1; trial <= 2; trial++)
    for (const c of cases) {
      const entry = { case: c.name, trial, status: "running" };
      report.runs.push(entry);
      save();
      const files = {
        ...c.files,
        "verify.test.ts": c.public,
        "heldout.test.ts": c.heldOut,
      };
      const project = newId("project");
      await ctx.db.run(
        "INSERT INTO projects (id,tenant_id,user_id,name,created_at,updated_at) VALUES (?,?,?,?,?,?)",
        [project, tenant.id, user.id, c.name, nowIso(), nowIso()],
      );
      const repository = await ctx.coding.importZip(
        tenant.id,
        user.id,
        project,
        "source.zip",
        Buffer.from(
          zipSync(
            Object.fromEntries(
              Object.entries(files).map(([p, v]) => [p, strToU8(v)]),
            ),
          ),
        ),
      );
      entry.before = await runSandbox(
        Object.entries(files).map(([path, content]) => ({ path, content })),
        ["verify.test.ts", "heldout.test.ts"],
      );
      const started = Date.now();
      const job = await ctx.coding.request(tenant.id, user.id, repository.id, {
        instruction: c.instruction,
        paths: Object.keys(c.files),
        testEntries: ["verify.test.ts"],
        revision: 1,
        modelId: model.id,
      });
      let completed;
      do {
        completed = await ctx.jobs.require(job.id);
        if (!["queued", "running"].includes(completed.status)) break;
        await new Promise((r) => setTimeout(r, 200));
      } while (Date.now() - started < 190000);
      entry.elapsedMs = Date.now() - started;
      entry.jobStatus = completed.status;
      entry.error = completed.error;
      entry.attempts = completed.payload.codingAttempts;
      entry.verification =
        completed.result?.verification ?? completed.progress.verification;
      entry.lastDraft = completed.progress.draftPreview;
      if (completed.status === "succeeded") {
        const patch = await ctx.coding.change(
          tenant.id,
          user.id,
          repository.id,
          completed.result.changeId,
        );
        entry.diff = patch.diff;
        await ctx.coding.decide(
          tenant.id,
          user.id,
          repository.id,
          patch.id,
          true,
        );
        const snapshot = await ctx.db.all(
          "SELECT path,content FROM coding_files WHERE repository_id=? ORDER BY path",
          [repository.id],
        );
        entry.after = await runSandbox(snapshot, [
          "verify.test.ts",
          "heldout.test.ts",
        ]);
        entry.status = entry.after.passed ? "passed" : "held-out-failure";
      } else entry.status = "failed";
      save();
      console.log(
        JSON.stringify({
          case: c.name,
          trial,
          status: entry.status,
          attempts: entry.attempts,
          elapsedMs: entry.elapsedMs,
        }),
      );
    }
  report.status = "measured";
  report.summary = {
    passed: report.runs.filter((r) => r.status === "passed").length,
    total: report.runs.length,
  };
} catch (error) {
  report.status = "failed";
  report.error = error.message;
  process.exitCode = 1;
} finally {
  await env?.cleanup();
  save();
  console.log(
    JSON.stringify({
      path,
      status: report.status,
      summary: report.summary,
      error: report.error,
    }),
  );
}
