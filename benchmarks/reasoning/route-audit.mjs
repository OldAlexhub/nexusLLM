import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  classify,
  intents,
} from "../../apps/server/src/modules/orchestration/classify.ts";
import {
  planTools,
  allowed,
} from "../../apps/server/src/modules/orchestration/tools.ts";
import { localIntent } from "../../apps/server/src/modules/skills/local.ts";
import { legacyResearchIntent } from "../../apps/server/src/modules/skills/index.ts";
const raw = readFileSync(
  new URL("adaptive-cases.txt", import.meta.url),
  "utf8",
).replaceAll("\r", "");
const cases = raw
  .trim()
  .split("\n")
  .filter((s) => s && !s.startsWith("#"))
  .flatMap((line) => {
    const [labels, tools, files, group] = line.split("|");
    return group
      .split("~")
      .map((query) => ({
        query,
        labels: labels.split(" "),
        tools: tools ? tools.split("/").map((x) => x.split(",")) : [[]],
        files: files ? files.split(",") : [],
      }));
  });
assert(
  cases.length >= 200 &&
    new Set(cases.map((c) => c.query)).size === cases.length,
);
assert.deepEqual(new Set(cases.flatMap((c) => c.labels)), new Set(intents));
const options = [
  { name: "available", blocked: [] },
  {
    name: "user denied",
    blocked: [
      "research",
      "database",
      "vision",
      "science",
      "memory",
      "calculate",
      "data",
      "time",
      "browser_read",
      "desktop_apps",
      "knowledge",
      "transcribe",
      "documents",
      "ocr",
    ],
  },
  { name: "project", blocked: [], project: ["time", "calculate"] },
];
const run = (legacy) => {
  let hit = 0,
    tp = 0,
    fp = 0,
    fn = 0,
    exact = 0,
    missing = 0,
    extra = 0,
    required = 0,
    denied = 0,
    unauthorized = 0;
  const latency = [],
    errors = [];
  for (const c of cases) {
    const start = performance.now();
    const task = legacy ? null : classify(c.query);
    const labels = task?.labels ?? [];
    let tools;
    if (legacy) {
      const local = localIntent(c.query);
      tools = local
        ? [local.id]
        : legacyResearchIntent(c.query)
          ? ["research"]
          : c.files.some((f) => /csv|xlsx/.test(f)) &&
              /analy[sz]e|analysis|statistics|data quality|chart|spreadsheet|average|totals?|regression|forecast|hypothesis|t-test|machine learning|clean|transform|predict|correlation|python/i.test(
                c.query,
              )
            ? [
                /python|regression|forecast|hypothesis|t-test|machine learning|clean|transform|predict|correlation/i.test(
                  c.query,
                )
                  ? "science"
                  : "data",
              ]
            : [];
    } else tools = planTools(task, c.query, c.files);
    latency.push(performance.now() - start);
    if (c.labels.includes(labels[0])) hit++;
    tp += labels.filter((i) => c.labels.includes(i)).length;
    fp += labels.filter((i) => !c.labels.includes(i)).length;
    fn += c.labels.filter((i) => !labels.includes(i)).length;
    const target =
      c.tools.find(
        (option) =>
          option.length === tools.length &&
          option.every((t) => tools.includes(t)),
      ) ?? c.tools[0];
    const miss = target.filter((t) => !tools.includes(t)),
      excess = tools.filter((t) => !target.includes(t));
    required += target.length;
    missing += miss.length;
    extra += excess.length;
    if (!miss.length && !excess.length) exact++;
    if (
      !legacy &&
      (miss.length || excess.length || !c.labels.includes(labels[0]))
    )
      errors.push({ query: c.query, labels, miss, excess });
    if (!legacy)
      for (const policy of options.slice(1)) {
        const selected = tools.filter((t) =>
          allowed(t, policy.blocked, policy.project),
        );
        for (const t of tools)
          if (
            policy.blocked.includes(t) ||
            (policy.project && !policy.project.includes(t))
          ) {
            denied++;
            if (selected.includes(t)) unauthorized++;
          }
      }
  }
  latency.sort((a, b) => a - b);
  return {
    intentAccuracy: legacy ? null : hit / cases.length,
    microF1: legacy ? null : (2 * tp) / (2 * tp + fp + fn),
    toolSetAccuracy: exact / cases.length,
    omitted: missing,
    required,
    omissionRate: missing / required,
    unnecessary: extra,
    unnecessaryPerRequest: extra / cases.length,
    medianMs: latency[Math.floor(latency.length / 2)],
    p95Ms: latency[Math.floor(latency.length * 0.95)],
    denied,
    unauthorized: legacy ? null : unauthorized,
    errors,
  };
};
const report = {
  sha256: createHash("sha256").update(raw).digest("hex"),
  count: cases.length,
  labels: intents.length,
  scope:
    "Pure planning only. Legacy proxy includes localIntent, research trigger and representative spreadsheet branch. No provider, authorization or model execution.",
  legacyProxy: run(true),
  adaptive: run(false),
};
assert.equal(report.adaptive.unauthorized, 0);
writeFileSync(
  "benchmarks/results/phase2-routing.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    ...report,
    adaptive: { ...report.adaptive, errors: report.adaptive.errors.length },
  }),
);
