// Real read-only GitHub import into disposable PostgreSQL; never publishes a remote commit.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/coding/remote-git-smoke.mjs
import { randomBytes, createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { testContext } from "../../tests/helpers.ts";
import { newId, nowIso } from "../../apps/server/src/modules/shared/index.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error(
    "Run through scripts/test-postgres.mjs; a disposable database is required.",
  );
const report = {
  at: new Date().toISOString(),
  scope:
    "real GitHub read/import only; publication requires separate live validation",
  node: process.version,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    [
      "apps/server/src/modules/coding/github.ts",
      "apps/server/src/modules/coding/remotes.ts",
      "apps/server/src/modules/coding/repository-worker.mjs",
    ].map((path) => [
      path,
      createHash("sha256").update(readFileSync(path)).digest("hex"),
    ]),
  ),
};
let env;
try {
  env = await testContext();
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Remote import smoke");
  const user = await ctx.identity.createUser({
    username: "git-smoke",
    displayName: "Smoke",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const project = newId("project");
  await ctx.db.run(
    "INSERT INTO projects (id,tenant_id,user_id,name,created_at,updated_at) VALUES (?,?,?,?,?,?)",
    [project, tenant.id, user.id, "Public source", nowIso(), nowIso()],
  );
  const started = Date.now();
  const imported = await ctx.codingRemotes.import(tenant.id, user.id, project, {
    owner: "OldAlexhub",
    name: "nexusLLM",
    branch: "main",
    expectedRevision: 0,
    confirm: true,
  });
  report.result = {
    status: "passed",
    elapsedMs: Date.now() - started,
    remoteCommit: imported.commit,
    files: imported.files,
    skipped: imported.skipped,
    secretFilesExcluded: !(
      await ctx.coding.files(tenant.id, user.id, imported.id)
    ).files.some((f) => /(?:^|\/)\.env(?:\.|$)/i.test(f.path)),
  };
} catch (error) {
  report.result = { status: "failed", error: error.message };
  process.exitCode = 1;
} finally {
  await env?.cleanup();
  writeFileSync(
    "benchmarks/results/2026-11-29-remote-git-import.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report.result));
}
