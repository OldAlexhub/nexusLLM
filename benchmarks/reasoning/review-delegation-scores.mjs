// Recompute only the database-number type check; never overwrite the recorded study.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const input = process.argv[2];
if (!input?.endsWith("-delegation.json"))
  throw new Error("Supply a recorded delegation report.");
const bytes = readFileSync(input);
const study = JSON.parse(bytes);
if (study.status !== "measured")
  throw new Error("The study must have finished.");
const output = input.replace(/\.json$/, "-score-review.json");
if (existsSync(output))
  throw new Error("A score review already exists; refusing to overwrite it.");
const results = study.results.map((run) => {
  const database = run.requiredSkus.every((sku) =>
    run.steps.some((step) => {
      if (step.status !== "complete" || step.action.tool !== "database")
        return false;
      return (
        JSON.parse(step.action.input).sku === sku &&
        step.result?.rows?.some(
          (row) =>
            row.sku === sku &&
            row.stock != null &&
            String(row.stock).trim() !== "" &&
            Number.isFinite(Number(row.stock)),
        )
      );
    }),
  );
  const observations = { ...run.observations, database };
  return {
    id: run.id,
    repeat: run.repeat,
    recordedPassed: run.passed,
    recordedObservations: run.observations,
    correctedObservations: observations,
    final: run.final,
    expected: run.expected,
    answerCheck: run.answerCheck,
    correctedPassed:
      run.status === "succeeded" &&
      run.answerCheck.passed &&
      Object.values(observations).every(Boolean),
  };
});
const report = {
  at: new Date().toISOString(),
  input,
  inputSha256: createHash("sha256").update(bytes).digest("hex"),
  correction:
    "Post-run scoring repair: approved PostgreSQL tools intentionally serialize fields as strings or null. Number.isFinite(row.stock) incorrectly rejected valid numeric strings. Recompute numeric parsing for successful database observations only. Task answers, expectations, calculator verification, specialist requirements and isolation checks are unchanged. Successful database steps already passed the application's selected-tool authorization. The original report is preserved.",
  scope: study.scope,
  sourceCommit: study.sourceCommit,
  results,
  summary: {
    passed: results.filter((r) => r.correctedPassed).length,
    total: results.length,
  },
};
writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ output, summary: report.summary }));
