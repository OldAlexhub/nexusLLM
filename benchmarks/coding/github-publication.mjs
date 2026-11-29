// Opt-in acceptance: publishes one new validation receipt to this repository's existing main.
// Requires a clean, committed checkout and its existing authorized Git credential.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/coding/github-publication.mjs --publish-main-receipt
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { testContext } from "../../tests/helpers.ts";
import { newId, nowIso } from "../../apps/server/src/modules/shared/index.ts";
import { GithubRepository } from "../../apps/server/src/modules/coding/github.ts";
import { gitBlobHash } from "../../apps/server/src/modules/coding/remotes.ts";
import { gitDiff } from "../../apps/server/src/modules/coding/diff.ts";

assert.equal(
  process.env.NODE_ENV,
  "test",
  "Use the disposable PostgreSQL wrapper.",
);
assert.ok(
  process.env.NXLLM_TEST_DATABASE_URL,
  "A disposable database is required.",
);
assert.ok(
  process.argv.includes("--publish-main-receipt"),
  "Explicit publication flag required.",
);
const git = (...args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 15000,
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
assert.equal(git("branch", "--show-current"), "main", "Run on main.");
assert.equal(
  git("remote", "get-url", "origin"),
  "https://github.com/OldAlexhub/nexusLLM.git",
  "Unexpected origin.",
);
assert.equal(
  git("status", "--porcelain", "--untracked-files=no"),
  "",
  "Commit tracked changes first.",
);
const expectedParent = git("rev-parse", "HEAD");
const at = new Date().toISOString();
// One unique addition; no existing source is modified by this acceptance check.
const runId = at.replace(/[:.]/g, "-");
const path = `benchmarks/results/${runId}-github-publication-receipt.json`;
const content =
  JSON.stringify(
    {
      kind: "live-github-publication-receipt",
      at,
      expectedParent,
      scope:
        "One new evidence file published through Nexus coding review and GitHub's atomic expected-head commit API.",
      verification:
        "The separate acceptance report records the returned commit and verified remote blob hash.",
    },
    null,
    2,
  ) + "\n";
const report = {
  at,
  sourceCommit: expectedParent,
  repository: "OldAlexhub/nexusLLM",
  branch: "main",
  path,
};
let env, token;
let phase = "authorized-credential";
try {
  // Credentials stay in process memory and the disposable application's encrypted store.
  // Never print subprocess diagnostics, the filled credential, or remote response bodies.
  let credential;
  try {
    credential = execFileSync("git", ["credential", "fill"], {
      input:
        "protocol=https\nhost=github.com\npath=OldAlexhub/nexusLLM.git\n\n",
      encoding: "utf8",
      windowsHide: true,
      timeout: 15000,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
        GCM_INTERACTIVE: "never",
      },
      stdio: ["pipe", "pipe", "pipe"],
      maxBuffer: 65536,
    });
  } catch {
    throw new Error(
      "No existing noninteractive authorized repository credential is available.",
    );
  }
  token = credential
    .split(/\r?\n/)
    .find((line) => line.startsWith("password="))
    ?.slice(9);
  credential = undefined;
  assert.ok(
    token && /^[A-Za-z0-9_]{8,4096}$/.test(token),
    "Unsupported repository credential.",
  );
  phase = "disposable-application";
  env = await testContext();
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Live GitHub acceptance");
  const user = await ctx.identity.createUser({
    username: "github-acceptance",
    displayName: "Acceptance",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const project = newId("project");
  await ctx.db.run(
    "INSERT INTO projects (id,tenant_id,user_id,name,created_at,updated_at) VALUES (?,?,?,?,?,?)",
    [project, tenant.id, user.id, "Publication acceptance", nowIso(), nowIso()],
  );
  const remote = { owner: "OldAlexhub", name: "nexusLLM", branch: "main" };
  const started = Date.now();
  phase = "authenticated-import";
  const imported = await ctx.codingRemotes.import(tenant.id, user.id, project, {
    ...remote,
    token,
    expectedRevision: 0,
    confirm: true,
  });
  assert.equal(
    imported.commit,
    expectedParent,
    "Remote moved or local main has not been pushed; no publication attempted.",
  );
  assert.ok(
    !(await ctx.coding.files(tenant.id, user.id, imported.id)).files.some(
      (file) => file.path === path,
    ),
  );
  phase = "snapshot-proposal-and-review";
  const proposal = await ctx.coding.propose(
    tenant.id,
    user.id,
    imported.id,
    imported.revision,
    "Add one live publication acceptance receipt",
    [{ path, beforeSha: null, content }],
  );
  await ctx.coding.decide(tenant.id, user.id, imported.id, proposal.id, true);
  const review = await ctx.codingRemotes.preview(
    tenant.id,
    user.id,
    imported.id,
  );
  assert.equal(review.files, 1);
  assert.equal(review.baseCommit, expectedParent);
  assert.equal(review.authenticated, true);
  assert.equal(review.diff, gitDiff(path, null, content));
  assert.equal(
    (await ctx.coding.file(tenant.id, user.id, imported.id, path)).content,
    content,
  );
  phase = "publication";
  const published = await ctx.codingRemotes.publish(
    tenant.id,
    user.id,
    imported.id,
    {
      revision: review.revision,
      reviewHash: review.reviewHash,
      message: "Record live Nexus GitHub publication acceptance",
      confirm: true,
    },
  );
  report.publication = published;
  phase = "remote-verification";
  const client = new GithubRepository(
    remote,
    token,
    AbortSignal.timeout(30000),
  );
  const tree = await client.tree(published.commit);
  const entry = tree.find((file) => file.path === path);
  assert.equal(entry?.sha, gitBlobHash(content));
  assert.equal(entry?.mode, "100644");
  assert.equal(await client.blob(entry.sha), content);
  const info = await ctx.codingRemotes.info(tenant.id, user.id, imported.id);
  assert.equal(info.base_commit, published.commit);
  report.result = {
    status: "passed",
    elapsedMs: Date.now() - started,
    importedFiles: imported.files,
    skippedFiles: imported.skipped,
    changedFiles: review.files,
    verifiedBlob: entry.sha,
    applicationBaselineAdvanced: true,
  };
} catch {
  // A publication failure can mean the response was lost after GitHub committed.
  // Do not automatically retry: inspect the branch for the unique receipt path first.
  report.result = {
    status: "failed",
    phase,
    publicationMayHaveOccurred: ["publication", "remote-verification"].includes(
      phase,
    ),
  };
  process.exitCode = 1;
} finally {
  token = undefined;
  await env?.cleanup();
  const output = `benchmarks/results/${runId}-github-publication-acceptance.json`;
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
  console.log(
    JSON.stringify({
      ...report.result,
      report: output,
      publication: report.publication,
    }),
  );
}
