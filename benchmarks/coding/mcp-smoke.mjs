// Live read-only MCP discovery and documentation search through the application.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/coding/mcp-smoke.mjs
import { randomBytes, createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { testContext } from "../../tests/helpers.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use disposable PostgreSQL.");
const at = new Date().toISOString();
const report = {
  at,
  scope:
    "Real public MCP discovery and read-only documentation search; no provider credentials or production database.",
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceHashes: Object.fromEntries(
    ["index.ts", "schema.ts", "transport.ts"].map((name) => {
      const path = "apps/server/src/modules/mcp/" + name;
      return [
        path,
        createHash("sha256").update(readFileSync(path)).digest("hex"),
      ];
    }),
  ),
  endpoint: "https://learn.microsoft.com/api/mcp",
};
let env;
try {
  env = await testContext();
  const { ctx } = env;
  const tenant = await ctx.tenants.create("MCP acceptance");
  const user = await ctx.identity.createUser({
    username: "mcp-smoke",
    displayName: "MCP acceptance",
    password: randomBytes(24).toString("hex"),
    platformRole: "owner",
  });
  const signal = AbortSignal.timeout(90000),
    started = Date.now();
  const saved = await ctx.mcp.create(
    tenant.id,
    user.id,
    { name: "Microsoft Learn", endpoint: report.endpoint, confirm: true },
    signal,
  );
  const server = (await ctx.mcp.list(tenant.id, user.id)).find(
    (s) => s.id === saved.id,
  );
  report.discovered = server.tools.map((t) => ({
    name: t.name,
    supported: !!t.supported,
    definitionHash: t.definition_hash,
    inputSchema: t.definition.inputSchema,
  }));
  const tool = server.tools.find(
    (t) => t.name === "microsoft_docs_search" && t.supported,
  );
  if (!tool)
    throw new Error(
      "Expected supported read-only documentation search is unavailable.",
    );
  await ctx.mcp.approve(tenant.id, user.id, saved.id, {
    tools: [{ id: tool.id, definitionHash: tool.definition_hash }],
    confirmReadOnly: true,
  });
  const args = { query: "PostgreSQL read only transactions statement_timeout" };
  const result = await ctx.mcp.invoke(
    tenant.id,
    user.id,
    tool.id,
    args,
    signal,
  );
  report.result = {
    status: "passed",
    elapsedMs: Date.now() - started,
    tool: tool.name,
    arguments: args,
    responseSha256: createHash("sha256").update(result.text).digest("hex"),
    responseCharacters: result.text.length,
    links: [
      ...new Set(
        result.text.match(/https:\/\/learn\.microsoft\.com\/[^\s"\\)]+/g) ?? [],
      ),
    ],
    providerTextOmitted: true,
    truncated: result.truncated,
  };
  await ctx.mcp.revoke(tenant.id, user.id, saved.id);
} catch (error) {
  report.result = { status: "failed", error: error.message };
  process.exitCode = 1;
} finally {
  await env?.cleanup();
  const output = `benchmarks/results/${at.replace(/[:.]/g, "-")}-mcp-smoke.json`;
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
  console.log(
    JSON.stringify({
      status: report.result.status,
      error: report.result.error,
      elapsedMs: report.result.elapsedMs,
      report: output,
    }),
  );
}
