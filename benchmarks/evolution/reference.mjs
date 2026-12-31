import { execFileSync } from "node:child_process";
import {
  proportion,
  mcnemar,
} from "../../apps/server/src/modules/evolution/stats.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
const reference = execFileSync(
  "Rscript",
  ["--vanilla", "benchmarks/evolution/check.R"],
  { encoding: "utf8" },
);
const checks = reference
  .trim()
  .split(/\r?\n/)
  .map((line) => {
    const [n, k, p, l, h] = line.trim().split(/\s+/).map(Number);
    const [a, b] = proportion(k, n);
    const error = Math.max(
      Math.abs(a - l),
      Math.abs(b - h),
      Math.abs(mcnemar(k, n - k) - p),
    );
    assert(error < 1e-10);
    return { k, n, p, l, h, error };
  });
writeFileSync(
  "benchmarks/results/phase9-reference.json",
  JSON.stringify(checks, null, 2) + "\n",
);
console.log(
  checks.length,
  "R binom.test comparisons. Maximum absolute error",
  Math.max(...checks.map((x) => x.error)),
);
