import { strict as assert } from "node:assert";
import { writeFileSync } from "node:fs";
import { fixture, transit as sample } from "./fixture.mjs";
import { verify } from "../../apps/server/src/modules/evaluation/verify.ts";
import { summarize } from "../../apps/server/src/modules/evaluation/statistics.ts";
import {
  graph,
  spec,
  rules,
  transition,
  effective,
  digest,
} from "../../apps/server/src/modules/automation/plan.ts";
import { schema } from "../../apps/server/src/modules/orchestration/policy.ts";
import { validatePlan } from "../../apps/server/src/modules/reasoning/graph.ts";
import {
  schedule,
  nextSlot,
  hints,
  inside,
} from "../../apps/server/src/modules/automation/schedule.ts";
import {
  classifyFailure,
  fingerprint,
} from "../../apps/server/src/modules/automation/assignments.ts";
import { pressure } from "../../apps/server/src/modules/automation/resources.ts";
import {
  rates,
  transit,
  checkTransit,
} from "../../apps/server/src/modules/automation/measure.ts";
import {
  archive,
  deliver,
  integrity,
} from "../../apps/server/src/modules/automation/deliver.ts";
import { operate } from "../../apps/server/src/modules/automation/operations.ts";
import { AppError } from "../../apps/server/src/modules/shared/index.ts";
const f = await fixture(),
  { ctx, t, u } = f,
  a = ctx.assignments;
const cases = [],
  rows = [],
  checks = [],
  add = (category, subcategory, run) =>
    checks.push({ category, subcategory, run });
const p = schema.parse({}),
  plan = (s, old = [], v = {}) =>
    graph(spec.parse({ objective: "Process request", ...s }), p, v, old).nodes;
const math = { objective: "Compute 18 * 4" },
  source = { objective: "Analyze performance", files: ["a"] };
const task = (s = {}, status = "running") => ({
  id: "demo",
  priority: 3,
  data: {
    spec: spec.parse({ ...math, ...s }),
    revision: 1,
    nodes: plan({ ...math, ...s }),
    versions: {},
    modelMs: 0,
  },
  status,
});
for (const [q, expected, options] of [
  ["Calculate 3 / 4", "calculate"],
  ["احسب ٥", "information"],
  ["Compute 2 * 3 and export Excel", "export-xlsx"],
  ["Create a PDF report", "export-pdf"],
  ["Give a presentation", "export-pptx"],
  ["Produce a chart", "export-svg"],
  ["Return JSON", "export-json"],
  ["Create a DOCX", "export-docx"],
  ["Export HTML", "export-html"],
  ["Package ZIP", "export-zip"],
  ["CSV export", "export-csv"],
  ["Review repository", "information"],
  ["Find missing dataset", "information"],
  ["Research without a query", "information"],
  ["Publish to customers", "information"],
  ["Analyze contracts", "contracts", { files: ["a"] }],
  ["Analyze data", "analysis", { files: ["a"] }],
  ["Fix it", "tests", { repository: "r" }],
  ["Review only", "repository", { repository: "r" }],
  ["Cite sources", "research", { query: "public data" }],
  ["Consult knowledge", "knowledge", { knowledgeBaseIds: ["b"] }],
  ["Check lookup", "database", { database: "x" }],
  ["Prepare a recommendation", "model", { model: true }],
  ["List local files", "client", { client: "desktop" }],
  ["Consult expert", "specialist", { specialist: "agent" }],
])
  add("planning", q, () =>
    assert.ok(
      plan({ objective: q, ...options }).some(
        (n) => n.id === expected || n.tool === expected,
      ),
    ),
  );
const step = (id, depends = [], args = {}) => ({
  id,
  depends,
  budget: 1,
  retries: 1,
  timeoutMs: 500,
  ...args,
});
for (const [name, graph, good] of [
  ["empty", []],
  ["self", [step("a", ["a"])]],
  ["cycle", [step("a", ["b"]), step("b", ["a"])]],
  ["missing", [step("a", ["b"])]],
  ["duplicate", [step("a"), step("a")]],
  ["deep cycle", [step("a", ["c"]), step("b", ["a"]), step("c", ["b"])]],
  ["too wide", Array.from({ length: 33 }, (_, i) => step(String(i)))],
  ["invalid budget", [step("a", [], { budget: 0 })]],
  ["unbounded timeout", [step("a", [], { timeoutMs: Infinity })]],
  ["retry cap", [step("a", [], { retries: 4 })]],
  ["empty identifier", [step("")]],
  ["fan-in", [step("a"), step("b"), step("c", ["a", "b"])], true],
  ["unordered", [step("b", ["a"]), step("a")], true],
  [
    "chain",
    Array.from({ length: 32 }, (_, i) =>
      step(String(i), i ? [String(i - 1)] : []),
    ),
    true,
  ],
])
  add("dependency", name, () =>
    good ? validatePlan(graph) : assert.throws(() => validatePlan(graph)),
  );
for (const [name, obj, node, parent] of [
  ["barrier", source, "analysis", "input-0"],
  ["baseline", { repository: "a" }, "baseline", "repository"],
  ["patch", { repository: "a" }, "repair", "baseline"],
  ["retest", { repository: "a" }, "tests", "repair"],
  ["report export", math, "export-md", "report"],
  ["qa gate", math, "qa", "export-md"],
])
  add("dependency", name, () =>
    assert.ok(
      plan(obj)
        .find((n) => n.id === node)
        .depends.includes(parent),
    ),
  );
for (const [name, cfg, date, expected] of [
  [
    "spring gap",
    { kind: "daily", time: "02:30" },
    "2026-03-08T05:00Z",
    "2026-03-09T06:30Z",
  ],
  [
    "fall fold",
    { kind: "daily", time: "01:30" },
    "2026-11-01T04:00Z",
    "2026-11-01T05:30Z",
  ],
  [
    "second fold skipped",
    { kind: "daily", time: "01:30" },
    "2026-11-01T05:31Z",
    "2026-11-02T06:30Z",
  ],
  [
    "month end",
    { kind: "monthly", day: 31 },
    "2026-02-01T04:00Z",
    "2026-03-31T11:00Z",
  ],
  ["next Monday", { kind: "weekly" }, "2026-01-02T04:00Z", "2026-01-05T12:00Z"],
  [
    "Kathmandu",
    { kind: "daily", zone: "Asia/Kathmandu" },
    "2026-01-01T00:00Z",
    "2026-01-01T01:15Z",
  ],
  [
    "interval",
    { kind: "interval", minutes: 35 },
    "2026-01-01T00:00Z",
    "2026-01-01T00:35Z",
  ],
  [
    "explicit start",
    { kind: "interval", at: Date.parse("2026-01-01T00:01Z") },
    "2026-01-01T00:00Z",
    "2026-01-01T00:01Z",
  ],
  [
    "leap",
    { kind: "cron", cron: "0 0 29 2 *" },
    "2026-01-01T00:00Z",
    "2028-02-29T05:00Z",
  ],
  [
    "business",
    { kind: "cron", cron: "*/15 9-16 * * 1-5" },
    "2026-01-02T14:08Z",
    "2026-01-02T14:15Z",
  ],
  [
    "Sunday alias",
    { kind: "cron", cron: "0 6 * * 7" },
    "2026-01-01T00:00Z",
    "2026-01-04T11:00Z",
  ],
  ["once past", { kind: "once", at: 1000 }, "2026-01-01T00:00Z", null],
])
  add("scheduler", name, () =>
    assert.equal(
      nextSlot(schedule.parse(cfg), Date.parse(date)),
      expected ? Date.parse(expected) : null,
    ),
  );
for (const cron of ["0 25 * * *", "1 0 *", "*/0 1 * * *", "30 6 31 4 *"])
  add("scheduler", "reject " + cron, () =>
    assert.throws(() =>
      nextSlot(schedule.parse({ kind: "cron", cron }), Date.now()),
    ),
  );
for (const [name, fn] of [
  ["overnight boundary", () => !inside("07:00", "22:00", "07:00")],
  [
    "Arabic morning",
    () =>
      hints("ابدأ دلوقتي وخلّصه قبل ما أصحى", "UTC", Date.UTC(2026, 1, 1, 10))
        .deadline === Date.UTC(2026, 1, 2, 7),
  ],
  [
    "relative deadline",
    () => hints("in the next two hours", "UTC", 1).deadline === 7200001,
  ],
  [
    "tentative recurrence",
    () => hints("كل يوم الصبح جهزلي تقرير", "UTC").recurring,
  ],
])
  add("scheduler", name, () => assert.ok(fn()));
for (const [msg, tool, expected, retry] of [
  ["ECONNRESET", "read", "Temporary infrastructure failure", true],
  ["database disconnected", "export", "Temporary infrastructure failure", true],
  ["network outage", "research", "Temporary infrastructure failure", true],
  ["disk quota", "report", "Insufficient resources", true],
  ["out of memory", "model", "Insufficient resources", true],
  ["model output", "model", "Model output failure", true],
  ["worker missing", "model", "Model unavailable", true],
  ["verification", "export", "Verification failure", false],
  ["missing pages", "research", "Unavailable external source", true],
  ["tool crashed", "tests", "Tool execution failure", true],
  ["column missing", "analysis", "Incompatible file format", false],
  [AppError.forbidden("denied"), "read", "Permission denial", false],
  [AppError.notFound("project"), "repository", "Missing dependency", false],
  [AppError.invalid("bad"), "calculate", "Invalid input", false],
])
  add("recovery", String(msg), () => {
    const [kind, , r] = classifyFailure(
      typeof msg === "string" ? Error(msg) : msg,
      { tool },
    );
    assert.deepEqual([kind, r], [expected, retry]);
  });
for (const [name, obj, id, reuse, v] of [
  ["amended report", source, "input-0", true],
  ["source revision", source, "input-0", false, { a: "2" }],
  ["dependent analysis", source, "analysis", false, { a: "2" }],
  ["replacement source", { files: ["b"] }, "input-0", false],
  ["same analysis", source, "analysis", true],
  ["volatile context", source, "memory", false],
])
  add("recovery", name, () => {
    const prev = plan(source, [], { a: "1" }).map((n) => ({
      ...n,
      state: "verified",
    }));
    assert.equal(
      plan(obj, prev, v ?? { a: "1" }).find((n) => n.id === id).state ===
        "verified",
      reuse,
    );
  });
const hardware = {
  freeMB: 4096,
  diskMB: 6000,
  cpu: 20,
  reservedMB: 0,
  active: 0,
  busy: false,
  inference: false,
};
for (const [
  name,
  sample,
  policy,
  resolve,
  expected = "ok",
  tool = "report",
] of [
  ["idle", {}, {}],
  ["low free", { freeMB: 200 }, {}, {}, "Memory"],
  ["reserved", { reservedMB: 8000 }, { ramMB: 8010 }, {}, "Memory"],
  ["no disk", { diskMB: 50 }, {}, {}, "Insufficient"],
  ["owner disk", {}, { diskMB: 0 }, {}, "Insufficient"],
  ["task disk", {}, {}, { quotaMB: 0 }, "Insufficient"],
  ["cpu", { cpu: 90 }, { cpu: 85 }, {}, "CPU"],
  ["cpu equality", { cpu: 90 }, { cpu: 90 }],
  ["project concurrency", { active: 1 }, { concurrency: 1 }, {}, "Concurrency"],
  ["yield", { busy: true }, {}, {}, "Yielding"],
  ["interactive slot", { inference: true }, {}, {}, "Inference", "model"],
  [
    "gpu usage",
    { gpu: { use: 90, free: 2048, used: 1024 } },
    { gpu: 80 },
    {},
    "GPU",
    "model",
  ],
  [
    "VRAM cap",
    { gpu: { use: 30, free: 1024, used: 4096 } },
    { vramMB: 2048 },
    {},
    "GPU",
    "model",
  ],
  [
    "GPU headroom",
    { gpu: { use: 0, free: 50, used: 4000 } },
    {},
    {},
    "GPU",
    "specialist",
  ],
  ["CPU path", { gpu: { use: 99, free: 0, used: 9000 } }, { gpu: 1 }],
  ["closed night", {}, { zone: "UTC" }, { overnight: true }, "Outside"],
  [
    "night ram",
    {},
    { zone: "UTC", night: { start: "11:00", end: "14:00", ramMB: 100 } },
    { overnight: true },
    "Memory",
    "analysis",
  ],
  [
    "night model cap",
    {},
    { zone: "UTC", night: { start: "11:00", end: "14:00", modelSeconds: 0 } },
    { overnight: true },
    "Night",
    "model",
  ],
  [
    "night cpu",
    { cpu: 80 },
    { zone: "UTC", night: { start: "11:00", end: "14:00" } },
    { overnight: true },
    "CPU",
  ],
  [
    "night disk",
    {},
    { zone: "UTC", night: { start: "11:00", end: "14:00", diskMB: 0 } },
    { overnight: true },
    "Insufficient",
  ],
])
  add("resource", name, () =>
    assert.ok(
      (
        pressure(
          { ...hardware, ...sample },
          rules.parse(policy),
          task(resolve),
          [{ tool }],
          Date.UTC(2026, 1, 1, 12),
        ) ?? "ok"
      ).startsWith(expected),
    ),
  );

for (const [expr, answer] of [
  ["12*7", 84],
  ["7+3*4", 19],
  ["(7+3)*4", 40],
  ["0/7", 0],
  ["5-9", -4],
  ["0.1+0.2", 0.3],
  ["5/0", null],
  ["2^5", null],
  ["sqrt(4)", null],
  ["7+", null],
])
  add("tools", "checked arithmetic " + expr, async () => {
    const r = operate(
      ctx,
      task(),
      { tool: "calculate", input: expr },
      new AbortController().signal,
    );
    if (answer === null) await assert.rejects(r);
    else
      assert.equal(
        (
          await verify(
            { expected: String(answer), method: "number", timeoutMs: 1000 },
            String((await r).rows[1][1]),
          )
        ).score,
        1,
      );
  });
const nonempty = sample
  .trim()
  .split("\n")
  .map((s) => s.split(","));
for (const [name, col, bad] of [
  ["blank provider", 0, ""],
  ["negative cost", 6, "-5"],
  ["missing hours", 3, ""],
  ["bad percentage", 5, "101"],
  ["fractional complaints", 7, "1.2"],
  ["zero denominator", 4, "0"],
  ["nonfinite", 2, "Infinity"],
])
  add("tools", name, () => {
    const data = structuredClone(nonempty);
    data[1][col] = bad;
    assert.throws(() => transit(data));
  });
const doc = (extracted_text) => ({ filename: "test.txt", extracted_text });
for (const [name, text] of [
  [
    "ambiguous amendment",
    "Contract X 2025-01-01 $2 40\nAmendment X 2025-01-01 $3 40",
  ],
  ["unsigned", "Rate X 2026-01-01 $2 3"],
  ["invalid date", "Contract A 2026-02-30 $2 3"],
])
  add("tools", name, () => assert.throws(() => rates([doc(text)])));
for (const [name, policy, obj, key, value] of [
  ["global disabled", { level: 0 }, {}, null, 0],
  ["cap supervised", { level: 2 }, { level: 4 }, null, 2],
  ["owner tool off", { limits: { read: 0 } }, {}, "read", 0],
  ["assignment lower", { level: 4 }, { level: 1 }, null, 1],
  ["assignment disables web", {}, { limits: { research: 0 } }, "research", 0],
  ["assisted tool", { limits: { outbox: 1 } }, {}, "outbox", 1],
  ["project cannot elevate", { level: 4 }, { level: 4 }, "test", 3],
])
  add("permissions", name, () =>
    assert.equal(
      effective(
        [rules.parse({ level: 3 }), rules.parse(policy)],
        task(obj).data.spec,
        key,
      ),
      value,
    ),
  );
for (const [key, mutate] of [
  ["revision", (x) => x.data.revision++],
  ["owner assignment", (x) => (x.id = "different")],
  ["source version", (x) => (x.data.versions.file = "changed")],
  ["reviewed objective", (x) => (x.data.spec.objective = "Changed")],
])
  add("permissions", "stale approval " + key, () => {
    const x = task(),
      n = x.data.nodes[0],
      before = fingerprint(x, n, true);
    mutate(x);
    assert.notEqual(fingerprint(x, n, true).hash, before.hash);
  });
for (const [name, fn] of [
  [
    "foreign task",
    async () =>
      a.details(t, "other", (await f.create({ ...math, draft: true })).id),
  ],
  [
    "foreign input",
    () => a.create(t, u, { ...f.spec, conversationId: "missing" }),
  ],
  [
    "tentative discussion",
    () => a.create(t, u, { objective: "Every Monday prepare a report" }),
  ],
  [
    "no schedule escalation",
    () => a.create(t, u, { ...math, level: 2, schedule: { kind: "daily" } }),
  ],
])
  add("permissions", name, () => assert.rejects(fn));
for (const [from, to, allow] of [
  ["running", "paused", true],
  ["verifying", "paused", true],
  ["paused", "queued", true],
  ["paused", "running", false],
  ["paused", "cancelled", true],
  ["waiting for approval", "cancelled", true],
  ["waiting for client", "paused", true],
  ["cancelled", "running", false],
  ["cancelled", "queued", false],
  ["draft", "completed", false],
  ["completed", "cancelled", false],
  ["archived", "paused", false],
  ["failed", "queued", true],
  ["running", "completed", false],
  ["expired", "cancelled", false],
])
  add("controls", from + " to " + to, () => {
    const x = task({}, from);
    if (allow) {
      transition(x, to);
      assert.equal(x.status, to);
    } else assert.throws(() => transition(x, to));
  });
const o = {
  text: "NEXUS findings\nVerified sample",
  rows: [
    ["Provider", "Total"],
    ["Alpha", 150],
    ["Beta", 300],
  ],
};
for (const format of [
  "md",
  "json",
  "html",
  "pdf",
  "docx",
  "pptx",
  "xlsx",
  "csv",
  "svg",
  "zip",
])
  add("deliverables", "reopen " + format, async () => {
    const out = await deliver(format, o, new AbortController().signal);
    assert.ok(out.name.endsWith(format));
    integrity(out.content, digest(out.content));
  });
for (const [name, fn] of [
  [
    "wrong hash",
    () => assert.throws(() => integrity(Buffer.from("bad"), digest("good"))),
  ],
  ["empty archive", () => assert.throws(() => archive({}))],
  [
    "empty report",
    () =>
      assert.rejects(
        deliver("md", { text: " " }, new AbortController().signal),
      ),
  ],
  [
    "no numeric series",
    () =>
      assert.rejects(
        deliver("svg", { text: "No data" }, new AbortController().signal),
      ),
  ],
  [
    "tampered inverse",
    () => {
      const x = transit(nonempty);
      x.rows[2][9]++;
      assert.throws(() => checkTransit(x.rows));
    },
  ],
])
  add("deliverables", name, fn);
for (const [name, props, provider, consumer] of [
  ["citations", { query: "city transit" }, "research", "report"],
  ["advice", { specialist: "a" }, "specialist", "report"],
  [
    "compare contracts",
    { objective: "contracts", files: ["a", "b"] },
    "contracts",
    "report",
  ],
  ["source inspection", source, "input-0", "report"],
  ["outbox scope", { outbox: true }, "report", "outbox"],
  ["data into planning", { ...source, model: true }, "analysis", "model"],
  ["writing style", math, "memory", "report"],
  ["numeric guard", math, "calculate", "report"],
  ["database evidence", { database: "a" }, "database", "report"],
  ["review summary", { repository: "a" }, "tests", "report"],
  ["client gate", { client: "vscode" }, "client", "qa"],
  ["server independent", { client: "desktop" }, "report", "qa"],
  ["knowledge evidence", { knowledgeBaseIds: ["a"] }, "knowledge", "report"],
  ["unresolved scope", { objective: "deploy the service" }, "scope-1", "qa"],
  ["spreadsheet gate", { formats: ["xlsx"] }, "export-xlsx", "qa"],
])
  add("coordination", name, () => {
    const x = plan(props);
    assert.ok(x.find((y) => y.id === consumer).depends.includes(provider));
    assert.notEqual(
      x.find((y) => y.id === provider).role,
      x.find((y) => y.id === consumer).role,
    );
  });
const assignmentResults = [];
for (const [name, config, expectation] of [
  ["arithmetic", math, "72"],
  ["manual expression", { ...math, expression: "25+5" }, "30"],
  ["negative balance", { objective: "Compute 101 - 132" }, "-31"],
  ["owner draft", { ...math, draft: true }, "72"],
  ["supervision", { ...math, level: 1 }, "72"],
  [
    "deterministic data",
    {
      objective: "Compare transit performance",
      files: f.spec.files,
      conversationId: f.c,
    },
    "-19",
  ],
  ["chart", { ...math, formats: ["svg"] }, "svg"],
  ["html", { ...math, formats: ["html"] }, "html"],
  ["table", { ...math, formats: ["csv"] }, "csv"],
  ["archive", { ...math, formats: ["zip"] }, "zip"],
  ["structured evidence", { ...math, formats: ["json"] }, "json"],
  ["mixed delivery", { ...math, formats: ["html", "csv", "json"] }, "csv"],
  ["no memory", { ...math, memory: false }, "72"],
  ["private outbox", { ...math, outbox: true }, "72"],
  ["dependent child", { ...math, parent: "parent" }, "72"],
])
  add("end-to-end", name, async () => {
    if (config.parent)
      ((config.parent = assignmentResults[0].id),
        (config.depends = [config.parent]));
    const x = await f.create(config);
    if (config.draft) await a.control(t, u, x.id, { op: "start" });
    if (config.level === 1 || config.outbox) {
      const y = await f.until(x.id, "waiting for approval");
      const [node, approval] = Object.entries(y.data.approvals)[0];
      await a.control(t, u, x.id, { op: "approve", node, hash: approval.hash });
    }
    const r = await f.until(x.id);
    const details = await a.details(t, u, x.id);
    if (/^-?\d/.test(expectation))
      assert.ok(
        r.data.nodes
          .find((n) => n.tool === "report")
          .result.text.includes(expectation),
      );
    else assert.ok(details.files.some((f) => f.name.endsWith(expectation)));
    for (const file of details.files) await a.download(t, u, x.id, file.id);
    assignmentResults.push({
      id: x.id,
      queue: r.data.started - r.created_at,
      elapsed: r.data.ended - r.created_at,
      retries: r.data.nodes.reduce((s, n) => s + n.tries - 1, 0),
      files: details.files.length,
    });
  });
try {
  const start = Date.now();
  for (const [index, { category, subcategory, run }] of checks.entries()) {
    const item = {
      category,
      subcategory,
      method: "exact",
      expected: "passed",
      timeoutMs: 30000,
    };
    cases.push(item);
    let failure;
    const before = performance.now();
    try {
      await run();
    } catch (e) {
      failure = String(e).slice(0, 240);
      console.error(category, subcategory, failure);
    }
    const verdict = await verify(item, failure ?? "passed");
    rows.push({
      index,
      target: "local-engine",
      attempt: 1,
      trial: 1,
      latencyMs: performance.now() - before,
      ramMB: process.memoryUsage().rss / 1048576,
      ...verdict,
      category,
      subcategory,
      failure,
    });
  }
  const report = {
    summary: summarize(cases, rows),
    distribution: Object.fromEntries(
      [...new Set(cases.map((c) => c.category))].map((k) => [
        k,
        cases.filter((c) => c.category === k).length,
      ]),
    ),
    elapsedMs: Date.now() - start,
    assignments: assignmentResults.map(({ id, ...r }) => r),
    rows,
  };
  writeFileSync(
    "benchmarks/results/tasks-lab.json",
    JSON.stringify(report, null, 2),
  );
  console.log(report.distribution, report.summary.accuracy, report.elapsedMs);
  assert.ok(rows.length >= 200);
  assert.equal(report.summary.accuracy, 1);
} finally {
  await f.env.cleanup();
}
