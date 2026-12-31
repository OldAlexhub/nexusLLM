import type { Measurement } from "../evaluation/protocol";
import { quantile, mean } from "./stats";
import type { Registry, Run } from "./registry";
export function performance(rows: Measurement[]) {
  const values = (key: keyof Measurement) =>
    rows
      .map((r) => r[key])
      .filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  const metric = (key: keyof Measurement, fn: (v: number[]) => number) => {
    const x = values(key);
    return x.length ? fn(x) : null;
  };
  const peak = (v: number[]) => Math.max(...v);
  const counts: Record<string, number> = {};
  for (const m of rows) counts[m.outcome] = (counts[m.outcome] ?? 0) + 1;
  return {
    responses: rows.length,
    outcomes: counts,
    elapsedMs: rows.reduce((s, r) => s + r.elapsedMs, 0),
    medianFirstTokenMs: metric("ttftMs", (v) => quantile(v, 0.5)),
    medianMs: metric("latencyMs", (v) => quantile(v, 0.5)),
    p95Ms: metric("latencyMs", (v) => quantile(v, 0.95)),
    meanGenerationTokensPerSecond: metric("generationSpeed", mean),
    meanPromptTokensPerSecond: metric("promptSpeed", mean),
    peakHostMB: metric("ramMB", peak),
    peakVramMB: metric("vramMB", peak),
    peakCpu: metric("cpu", peak),
    maxLoadMs: metric("loadMs", peak),
    meanToolMs: metric("toolMs", mean),
    energyWh: null,
  };
}
export async function monitoring(
  reg: Registry,
  t: string,
  u: string,
  days: number,
) {
  const windows = Array.from(new Set([1, 7, 30, days]));
  const now = Date.now();
  // Only verified outcomes enter quality. Never mix stages, generations, or categories.
  return reg.db.all(
    `SELECT w.days,g.id,h.category,h.stage,
 count(*) FILTER(WHERE h.kind='complete')::int completed,
 count(*) FILTER(WHERE h.kind IN ('load','failure','timeout','integrity','isolation'))::int errors,
 count(*) FILTER(WHERE h.kind='pass')::int verified_pass,
 count(*) FILTER(WHERE h.kind='wrong')::int verified_wrong,
 percentile_disc(0.95) WITHIN GROUP (ORDER BY h.ms) FILTER(WHERE h.kind='complete') p95_ms,
 min(h.at) first_seen,max(h.at) last_seen
 FROM evolution_generations g JOIN evolution_runs r ON g.run=r.id JOIN evolution_health h ON h.generation=g.id
 CROSS JOIN unnest(?::int[]) AS w(days)
 WHERE r.tenant_id=? AND r.user_id=? AND h.at>=?::bigint-86400000::bigint*w.days
 GROUP BY g.id,h.category,h.stage,w.days ORDER BY last_seen DESC,w.days LIMIT 500`,
    ["{" + windows.join(",") + "}", t, u, now],
  );
}
export async function summary(
  reg: import("./competition").Competition,
  t: string,
  u: string,
  id: string,
) {
  const r = await reg.get(t, u, id);
  await reg.owner(t, u);
  const cases = await reg.cases(t, u, r.plan.spec);
  const rows = await reg.samples(id);
  return r.plan.arms.map((a, i) => ({
    arm: i,
    model: a.ref.modelId,
    comparison: performance(
      rows.filter((m) => m.target === i && cases[m.index]?.role !== "shadow"),
    ),
    shadow: performance(
      rows.filter((m) => m.target === i && cases[m.index]?.role === "shadow"),
    ),
  }));
}
export function diagnosis(r: Run) {
  const reports = r.report?.candidates.flatMap((x) => x.against) ?? [];
  const limits = [
    ...new Set(reports.flatMap((x) => [...x.breaches, ...x.uncertain])),
  ];
  const actions: string[] = [];
  if (limits.some((x) => x.includes("Regression")))
    actions.push(
      "Review lost capabilities and increase independently verified general rehearsal coverage.",
    );
  if (limits.some((x) => /memory|latency/i.test(x)))
    actions.push(
      "Check worker size and hardware contention under comparable loads.",
    );
  if (limits.some((x) => /quality floor/.test(x)))
    actions.push(
      "Review development errors, retrieval and output formats before another training job.",
    );
  if (reports.some((x) => x.uncertain.length))
    actions.push(
      "Collect new independent families. Never rescore the final panel for promotion.",
    );
  return {
    limits,
    actions,
    revision: r.revision,
    category: r.plan.spec.category,
    overfitting: "Cannot infer from a single panel",
  };
}
