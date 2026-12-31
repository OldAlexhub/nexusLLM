import { items, hash } from "./continuity-cases.mjs";
import { testContext } from "../../tests/helpers.ts";
import { verify } from "../../apps/server/src/modules/evaluation/verify.ts";
import {
  summarize,
  paired,
} from "../../apps/server/src/modules/evaluation/statistics.ts";
import { statedFacts } from "../../apps/server/src/modules/memory/facts.ts";
import { estimateTokens } from "../../apps/server/src/modules/reasoning/index.ts";
import { writeFileSync, readFileSync } from "node:fs";
if (process.env.NODE_ENV !== "test" || !process.env.NXLLM_TEST_DATABASE_URL)
  throw Error("Disposable PostgreSQL required");
const env = await testContext(),
  { ctx } = env,
  db = ctx.db,
  memory = ctx.memory;
const current = !!memory.center,
  strict = current && process.env.NEXUS_MEMORY_POLICY === "strict",
  arm = current ? (strict ? "strict" : "current") : "original";
const save = (file, v) =>
  writeFileSync(
    "benchmarks/results/memory-" + file + ".json",
    JSON.stringify(v),
  );
const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const pct = (a, k) => [...a].sort((x, y) => x - y)[Math.ceil(a.length * k) - 1];
const storage = async () =>
  +(await db.get("select pg_total_relation_size('memories') as n")).n;
try {
  const tenantId = (await ctx.tenants.create("Fixture")).id,
    another = (await ctx.tenants.create("Isolated")).id;
  const user = async (username) =>
    (
      await ctx.identity.createUser({
        username,
        displayName: username,
        password: "fictional isolated temporary passphrase",
        platformRole: "owner",
      })
    ).id;
  const userId = await user("fictional"),
    other = await user("independent");
  const access = { tenantId, userId };
  if (strict)
    await memory.center.configure(tenantId, userId, {
      ...(await memory.center.settings(tenantId, userId)),
      policy: "strict",
    });
  const at = new Date().toISOString();
  for (const id of ["a", "b"])
    await db.run(
      "insert into projects(id,tenant_id,user_id,name,created_at,updated_at) values(?,?,?,?,?,?)",
      [id, tenantId, userId, id, at, at],
    );
  const rows = [];
  for (const [index, item] of items.entries()) {
    const [statement, distractor] = JSON.parse(item.context);
    const scope =
      item.category === "project" ||
      (item.category === "privacy" && item.subcategory === "project")
        ? { ...access, projectId: "a" }
        : access;
    const write = (text) =>
      memory.add({
        ...scope,
        scope: scope.projectId ? "project" : "user",
        content: text,
        source: "user_stated",
      });
    const negative = item.expected === "none";
    const extract = current
      ? memory.center.extract(statement)
      : statedFacts(statement)[0];
    const prior = /^(previous|year|original)$/.test(item.subcategory);
    if (!prior && distractor) await write(distractor);
    const target = await write(
      item.category === "irrelevant"
        ? "I prefer white paper for planning."
        : statement,
    );
    if (prior && distractor) await write(distractor);
    if (item.category === "deletion") await memory.delete(tenantId, target.id);
    await write("I prefer jazz for my commute.");
    await write("My hiking destination is Pine Hill.");
    const read =
      item.category !== "privacy"
        ? scope
        : item.subcategory === "user"
          ? { tenantId, userId: other }
          : item.subcategory === "tenant"
            ? { tenantId: another, userId }
            : { ...access, projectId: "b" };
    const start = performance.now();
    const results = await memory.retrieve(read, item.prompt, 3);
    if (!current && !read.projectId && results.length < 3)
      for (const m of await memory.personalContext(
        read.tenantId,
        read.userId,
        3,
      ))
        if (!results.some((r) => r.id === m.id) && results.length < 3)
          results.push(m);
    const latencyMs = performance.now() - start;
    const rank = results.findIndex((r) => r.id === target.id) + 1;
    const decision = results.length
      ? rank === 1
        ? "target"
        : "other"
      : "none";
    const verdict = await verify(item, decision);
    rows.push({
      ...verdict,
      index,
      target: 0,
      attempt: 1,
      trial: 0,
      seed: 42,
      elapsedMs: latencyMs,
      latencyMs,
      rank,
      count: results.length,
      extract: !!extract,
      tokens: estimateTokens(results.map((r) => r.content).join("\n")),
      stale:
        !prior && !!distractor && results.some((r) => r.content === distractor),
    });
    await db.run("DELETE FROM memories WHERE tenant_id=?", [tenantId]);
  }
  function metrics(rs) {
    const a = summarize(items, rs),
      pos = rs.filter((r) => items[r.index].expected === "target"),
      neg = rs.filter((r) => items[r.index].expected === "none");
    return {
      n: rs.length,
      pass: rs.filter((r) => r.score === 1).length,
      accuracy: a.accuracy,
      ci: a.ci,
      mrr: avg(pos.map((r) => (r.rank ? 1 / r.rank : 0))),
      precision: avg(pos.map((r) => (r.rank ? 1 / r.count : 0))),
      recall: avg(pos.map((r) => +!!r.rank)),
      extra: neg.filter((r) => r.count).length,
      exposed: neg.filter((r) => r.rank).length,
      stale: rs.filter((r) => r.stale).length,
      meanTokens: avg(rs.map((r) => r.tokens)),
      median: pct(
        rs.map((r) => r.latencyMs),
        0.5,
      ),
      p95: pct(
        rs.map((r) => r.latencyMs),
        0.95,
      ),
    };
  }
  const pos = rows.filter((r) => items[r.index].expected === "target"),
    tp = pos.filter((r) => r.extract).length,
    fp = rows.filter(
      (r) => items[r.index].category === "irrelevant" && r.extract,
    ).length;
  const report = {
    hash,
    arm,
    overall: metrics(rows),
    extraction: {
      tp,
      fp,
      positive: pos.length,
      negative: 40,
      precision: tp / (tp + fp),
      recall: tp / pos.length,
    },
    protected: metrics(rows.slice(400)),
    by: Object.fromEntries(
      [...new Set(items.map((i) => i.category))].map((k) => [
        k,
        metrics(rows.filter((r) => items[r.index].category === k)),
      ]),
    ),
    rows,
  };
  if (current) {
    const original = JSON.parse(
      readFileSync("benchmarks/results/memory-original.json"),
    );
    if (original.hash !== hash) throw Error("Workload changed");
    report.paired = paired(items, original.rows, items, rows, true);
    if (strict) {
      const live = JSON.parse(
        readFileSync("benchmarks/results/memory-current.json"),
      );
      if (live.hash !== hash) throw Error("Live policy workload changed");
      report.comparison = {
        ...paired(items, live.rows, items, rows, true),
        protectedRegressions: rows.filter(
          (r) =>
            items[r.index].partition === "protected" &&
            r.score < live.rows[r.index].score,
        ).length,
        automaticPromotion: false,
      };
    }
  }
  save(arm, report);
  console.log(arm, hash, report.overall, report.extraction);
  const sizes = [];
  await db.exec("TRUNCATE TABLE memories CASCADE");
  let previous = 0;
  for (const size of [100, 1000, 10000, 100000]) {
    const start = performance.now();
    await db.run(
      "insert into memories(id,tenant_id,user_id,scope,content,source,created_at,updated_at) select 'seed'||n,?,?,'user','Catalog entry item'||n||' for part'||n,'owner_entered',?,? from generate_series(?::int,?::int) n",
      [tenantId, userId, at, at, previous + 1, size],
    );
    await db.exec("ANALYZE memories");
    const indexMs = performance.now() - start;
    const measure = async (i) => {
      const q = "item" + (1 + ((i * 37) % size));
      const t = performance.now();
      const ms = await memory.retrieve(access, q, 3);
      const ranked = performance.now(),
        tokens = estimateTokens(ms.map((x) => x.content).join("\n"));
      return {
        ms: ranked - t,
        context: performance.now() - ranked,
        hit: ms.some((m) => m.content.includes(q + " ")),
        count: ms.length,
        tokens,
      };
    };
    const timings = [];
    for (let i = 0; i < 16; i++) timings.push(await measure(i));
    const multi = performance.now();
    const batch = await Promise.all(
      Array.from({ length: 8 }, (_, i) => measure(i + 40)),
    );
    const concurrentMs = performance.now() - multi;
    const maintenance = performance.now(),
      summary = await memory.consolidate(tenantId, userId);
    sizes.push({
      size,
      indexMs,
      concurrentMs,
      concurrentHits: batch.filter((x) => x.hit).length,
      consolidationMs: performance.now() - maintenance,
      examined: summary.examined,
      storageBytes: await storage(),
      rssPeakKiB: process.resourceUsage().maxRSS,
      median: pct(
        timings.map((x) => x.ms),
        0.5,
      ),
      p95: pct(
        timings.map((x) => x.ms),
        0.95,
      ),
      assemblyMs: avg(timings.map((x) => x.context)),
      recall: avg(timings.map((x) => +x.hit)),
      precision: avg(timings.map((x) => (x.hit ? 1 / x.count : 0))),
    });
    previous = size;
    console.log(size, sizes.at(-1).median);
    save(arm + "-scale", sizes);
  }
} finally {
  await env.cleanup();
}
