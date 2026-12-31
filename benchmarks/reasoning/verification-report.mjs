import { readFileSync, writeFileSync } from "node:fs";
import {
  summarize,
  paired,
} from "../../apps/server/src/modules/evaluation/statistics.ts";
import { items, workloadHash } from "./verification-cases.mjs";
import { blind, fullHash, redact } from "./verification-holdout.mjs";
const cases = items.concat(blind);
const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
const median = (v) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
function group(rows) {
  const summary = summarize(cases, rows);
  return {
    n: rows.length,
    pass: rows.filter((r) => r.score === 1).length,
    ci: summary.ci,
    credit: summary.credit,
    ms: sum(rows, "elapsedMs"),
    ttft: median(rows.map((r) => r.ttftMs).filter(Number.isFinite)),
    median: median(rows.map((r) => r.elapsedMs)),
    failures: rows.filter((r) => r.failed).length,
  };
}
const arms = {},
  data = {};
for (const arm of ["original", "phase2", "phase3"]) {
  const file = "benchmarks/results/phase3-" + arm + ".json",
    raw = JSON.parse(readFileSync(file));
  if (
    raw.workloadHash !== workloadHash ||
    (raw.fullHash && raw.fullHash !== fullHash) ||
    raw.arm !== arm ||
    raw.rows.length !== cases.length ||
    raw.rows.some((r, i) => r.index !== i)
  )
    throw Error("Unpaired " + arm);
  const rows = redact(raw.rows),
    primary = rows.slice(0, items.length),
    holdout = rows.slice(items.length);
  if (!raw.fullHash)
    writeFileSync(file, JSON.stringify({ ...raw, fullHash, rows }));
  data[arm] = primary;
  const select = (fn) => primary.filter((r) => fn(items[r.index], r));
  const subset = (pattern) => select((c) => pattern.test(c.subcategory));
  const sourced = select((c) => !!c.context);
  const incorrect = subset(/^wrong /),
    correct = subset(/^right /);
  const categories = Object.fromEntries(
    [...new Set(items.map((c) => c.category))].map((k) => [
      k,
      group(select((c) => c.category === k)),
    ]),
  );
  const calibration = Object.fromEntries(
    [...new Set(holdout.map((r) => r.confidence).filter(Boolean))].map((k) => [
      k,
      group(holdout.filter((r) => r.confidence === k)),
    ]),
  );
  const simple = subset(/^(greeting|writing)$/);
  arms[arm] = {
    primary: group(primary),
    workerPeakMiB: raw.peakWorkerMiB,
    tokens: sum(primary, "tokens"),
    categories,
    variants: group(select((c) => c.partition === "protected")),
    protected: group(holdout),
    calibration,
    simple: group(simple),
    conflict: group(subset(/^(summary|precision|version|price)$/)),
    incomplete: primary.filter((r) => r.outcome === "incomplete").length,
    wrongAgreement: incorrect.filter((r) => r.agree).length,
    wrongTotal: incorrect.length,
    falseDisagreement: correct.filter((r) => r.disagree).length,
    rightTotal: correct.length,
    rightRetained: group(correct).pass,
    citations: sum(sourced, "refs"),
    invalid: sum(sourced, "invalidRefs"),
    responsesCiting: sourced.filter((r) => r.refs).length,
    unsupportedNumbers: sourced.filter((r) => r.novelNumber).length,
    sourceCount: sourced.length,
  };
}
const comparisons = {};
for (const arm of ["original", "phase2"])
  comparisons[arm] = {
    ...paired(items, data[arm], items, data.phase3, true),
    losses: data[arm]
      .filter((r, i) => r.score === 1 && data.phase3[i].score !== 1)
      .map((r) => items[r.index].id),
    gains: data[arm].filter(
      (r, i) => r.score !== 1 && data.phase3[i].score === 1,
    ).length,
  };
writeFileSync(
  "benchmarks/results/phase3-report.json",
  JSON.stringify({ workloadHash, fullHash, arms, comparisons }, null, 2) + "\n",
);
console.log(comparisons);
