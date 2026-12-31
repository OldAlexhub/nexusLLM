import {
  library,
  libraryHash,
  examples,
} from "../../apps/server/src/modules/evaluation/library.ts";
import { verify } from "../../apps/server/src/modules/evaluation/verify.ts";
import { runSandbox } from "../../apps/server/src/modules/coding/sandbox.ts";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const queries = {
  "Ordered filter": (c) =>
    "select id from t where value > " +
    c.prompt.match(/value > (\d+)/)[1] +
    " order by value desc",
  "Grouped aggregate": () =>
    "select team,sum(value) from t group by team order by team",
  "Anti-join": () =>
    "select id from t a where not exists (select 1 from t b where b.team=a.team and b.value>a.value) order by id",
  "Running window": () =>
    "select id,sum(value) over(partition by team order by id) from t order by id",
  "Domain example": () =>
    "select team,sum(value) from t group by team order by team",
};
assert.equal(library.length, 1000);
assert.equal(
  new Set(library.map((c) => c.prompt + "\n" + c.context)).size,
  1000,
);
const categories = {};
for (const cat of new Set(library.map((x) => x.category))) {
  const items = library.filter((c) => c.category === cat);
  categories[cat] = ["beginner", "intermediate", "advanced", "expert"].map(
    (d) => items.filter((c) => c.difficulty === d).length,
  );
  assert.deepEqual(categories[cat], [25, 35, 25, 15]);
}
assert.equal(Object.keys(categories).length, 10);
const checks = {},
  errors = [];
const traces = library.filter(
  (c) => c.method === "json" && c.category === "Programming",
);
const code =
  'const {test,assert}=require("nexus:test");\n' +
  traces
    .map((c) => {
      const expr = c.prompt
        .split("expression: ")[1]
        .split(" Return only JSON.")[0];
      return (
        'test("' +
        c.id +
        '",()=>assert.deepEqual((' +
        expr +
        ")," +
        c.expected +
        "));"
      );
    })
    .join("\n");
const run = await runSandbox(
  [{ path: "trace.js", content: code }],
  ["trace.js"],
);
assert.equal(run.tests.length, traces.length);
for (const t of run.tests)
  if (!t.passed) errors.push({ id: t.name, reason: t.error });
const partitions = Object.fromEntries(
  ["development", "validation", "protected"].map((p) => [
    p,
    library.filter((c) => c.partition === p).length,
  ]),
);
assert.deepEqual(Object.values(partitions), [600, 200, 200]);
const shared = new Map();
for (const c of library.filter((c) => c.context && c.method !== "tool")) {
  if (shared.has(c.context))
    assert.equal(shared.get(c.context), c.partition, c.id);
  shared.set(c.context, c.partition);
}
for (const c of [...library, ...examples]) {
  let answer = c.expected;
  if (c.method === "sql") answer = queries[c.subcategory](c);
  if (c.method === "tool") {
    const { tool, args } = JSON.parse(answer);
    answer = JSON.stringify({ tool, args });
  }
  if (["citation", "grounding"].includes(c.method)) {
    const { answer: value, source } = JSON.parse(answer);
    answer = value + " [" + source + "]";
  }
  if (c.method === "content")
    answer = "Please send a revised invoice by Friday.";
  const result = await verify(c, answer);
  if (result.score !== 1) errors.push({ id: c.id, reason: result.reason });
  checks[c.method] = (checks[c.method] || 0) + 1;
}
const report = {
  at: new Date().toISOString(),
  libraryHash,
  scope:
    "Reference and schema consistency, executable JS reference vectors and independent SQL queries and executed JS trace answers. No model measurements or independent human review.",
  categories,
  partitions,
  traceExecutions: traces.length,
  examples: examples.length,
  checks,
  errors,
};
console.log(
  JSON.stringify({
    checks,
    errors: errors.slice(0, 4),
    failures: errors.length,
  }),
);
if (errors.length) process.exitCode = 1;
else
  writeFileSync(
    "benchmarks/results/phase1-library-validation.json",
    JSON.stringify(report, null, 2) + "\n",
  );
