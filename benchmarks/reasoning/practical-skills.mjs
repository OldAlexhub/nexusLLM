// Real skill execution and public web I/O, with synthetic inputs and no production data.
// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/practical-skills.mjs
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { testContext } from "../../tests/helpers.ts";
import {
  research,
  providerSchema,
} from "../../apps/server/src/modules/skills/web.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error("Use the disposable PostgreSQL wrapper.");
const at = new Date().toISOString(),
  env = await testContext(),
  report = {
    at,
    scope:
      "Actual deterministic skills and live public HTTP requests. No engine speed or model intelligence claim.",
    results: [],
  };
try {
  const { ctx } = env,
    tenant = await ctx.tenants.create("Synthetic skill benchmark"),
    user = await ctx.identity.createUser({
      username: "benchmark",
      displayName: "Benchmark",
      password: "isolated benchmark account only",
      platformRole: "owner",
    });
  await ctx.skills.savePreferences(tenant.id, user.id, {
    timeZone: "America/New_York",
    researchEnabled: false,
  });
  const c = await ctx.chat.createConversation(tenant.id, user.id, {}),
    scope = {
      tenantId: tenant.id,
      userId: user.id,
      conversationId: c.id,
      signal: AbortSignal.timeout(60000),
    };
  const csv = await ctx.attachments.add(
    tenant.id,
    user.id,
    c.id,
    "sales.csv",
    Buffer.from("team,revenue\nA,10\nB,20\nA,10\nC,\n"),
  );
  for (const [id, input] of [
    ["time", {}],
    ["calculate", { expression: "(18/100)*250" }],
    ["data", { attachmentId: csv.id }],
    ...["pdf", "docx", "xlsx", "csv", "pptx"].map((format) => [
      "export",
      {
        format,
        title: "Measured report",
        text: "Four rows, one exact duplicate, revenue sum 40.",
        rows: [
          ["team", "revenue"],
          ["A", 10],
          ["B", 20],
          ["A", 10],
          ["C", null],
        ],
      },
    ]),
  ]) {
    const start = performance.now();
    try {
      const result = await ctx.skills.execute(id, input, scope);
      report.results.push({
        skill: id,
        input,
        latencyMs: performance.now() - start,
        result: {
          text: result.text,
          data: result.data,
          files: result.files?.map(({ id, url, ...f }) => f),
        },
      });
    } catch (e) {
      report.results.push({ skill: id, input, error: e.message });
    }
  }
  const provider = providerSchema.parse({
    enabled: true,
    url:
      process.env.NXLLM_BENCH_SEARXNG_URL ??
      "https://search.utilibre.org/search",
  });
  for (const input of [
    { operation: "search", query: "SearXNG JSON search API documentation" },
    {
      operation: "compare",
      urls: [
        "https://docs.searxng.org/dev/search_api.html",
        "https://docs.searxng.org/admin/settings/settings_search.html",
      ],
    },
  ]) {
    const start = performance.now();
    try {
      const result = await research(
        provider,
        input,
        AbortSignal.timeout(60000),
      );
      report.results.push({
        skill: "research",
        provider: provider.url,
        input,
        latencyMs: performance.now() - start,
        result: {
          disclosure: result.disclosure,
          sources: result.sources.map(({ excerpt, ...s }) => ({
            ...s,
            excerptPreview: excerpt.slice(0, 80),
            excerptCharacters: excerpt.length,
            excerptSha256: createHash("sha256").update(excerpt).digest("hex"),
          })),
        },
      });
    } catch (e) {
      report.results.push({
        skill: "research",
        provider: provider.url,
        input,
        latencyMs: performance.now() - start,
        error: e.message,
      });
    }
  }
  report.engineWorkers = ctx.engine.pool.status().length;
} finally {
  await env.cleanup();
  const path = `benchmarks/results/${at.replace(/[:.]/g, "-")}-practical-skills.json`;
  writeFileSync(path, JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({
      path,
      checks: report.results.length,
      failures: report.results
        .filter((x) => x.error)
        .map((x) => ({ skill: x.skill, error: x.error })),
      engineWorkers: report.engineWorkers,
    }),
  );
}
