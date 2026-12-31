import type { Item } from "./definition";
import type { Measurement as M } from "./protocol";
export function latest(rows: M[]) {
  const map = new Map<string, M>();
  for (const m of rows) {
    const k = [m.target, m.index, m.trial].join("/");
    if ((map.get(k)?.attempt ?? 0) < m.attempt) map.set(k, m);
  }
  return [...map.values()];
}
const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
const rate = (n: number, d: number) => (d ? n / d : null);
const pct = (xs: number[], p: number) =>
  xs.length
    ? [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * p) - 1]!
    : null;
const family = (c: Item) => JSON.stringify([c.category, c.subcategory]);
// Weighted Hoeffding bound on independent, bounded family means. Within-family dependence is unrestricted.
function interval(cells: [string, number][], paired = false) {
  const groups = new Map<string, number>();
  for (const [k] of cells) groups.set(k, (groups.get(k) ?? 0) + 1);
  const estimate = mean(cells.map((x) => x[1]));
  const sum = [...groups.values()].reduce(
    (s, n) => s + (n / cells.length) ** 2,
    0,
  );
  const width = (paired ? 2 : 1) * Math.sqrt((Math.log(40) * sum) / 2);
  return {
    estimate,
    n: cells.length,
    families: groups.size,
    effectiveN: sum ? 1 / sum : 0,
    ci:
      estimate === null
        ? null
        : ([
            Math.max(paired ? -1 : 0, estimate - width),
            Math.min(1, estimate + width),
          ] as [number, number]),
  };
}
export function paired(
  a: Item[],
  baseline: M[],
  b: Item[],
  candidate: M[],
  sameMode: boolean,
) {
  const k = (c: Item, m: M) => JSON.stringify([c, m.seed, m.trial]);
  const left = new Map(
    baseline.filter((m) => m.attempt === 1).map((m) => [k(a[m.index]!, m), m]),
  );
  const right = candidate.filter((m) => m.attempt === 1);
  const cells: [string, number][] = [];
  for (const m of right) {
    const c = b[m.index]!,
      other = left.get(k(c, m));
    if (other && other.score !== null && m.score !== null)
      cells.push([family(c), +(m.score === 1) - +(other.score === 1)]);
  }
  const stats = interval(cells, true),
    margin = 0.02;
  const decision =
    !sameMode ||
    !stats.ci ||
    stats.effectiveN < 30 ||
    stats.n !== left.size ||
    stats.n !== right.length
      ? "Insufficient evidence"
      : stats.ci[0] > margin
        ? "Measured improvement"
        : stats.ci[1] < -margin
          ? "Measured regression"
          : "No meaningful detected difference";
  return { ...stats, decision, margin };
}
export function summarize(cases: Item[], rows: M[]) {
  const last = latest(rows),
    scored = last.filter((m) => m.score !== null),
    first = rows.filter((m) => m.attempt === 1 && m.score !== null);
  const uncertainty = scored.filter(
    (m) => cases[m.index]!.method === "uncertainty",
  );
  const pos = (m: M) => cases[m.index]!.expected === "UNKNOWN";
  const predicts = (m: M) => m.outcome.endsWith("_uncertain");
  const tp = uncertainty.filter((m) => pos(m) && predicts(m)).length,
    p = uncertainty.filter(pos).length,
    n = uncertainty.filter(predicts).length;
  const metric = (k: keyof M) =>
    last
      .map((m) => m[k])
      .filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  const evidence = (k: string) =>
    scored.filter((m) => typeof m.evidence[k] === "boolean");
  const fraction = (k: string) =>
    mean(evidence(k).map((m) => +!!m.evidence[k]));
  const recovered = last.filter((m) => m.attempt > 1);
  const accuracy = interval(
    scored.map((m) => [family(cases[m.index]!), +(m.score === 1)]),
  );
  const latency = metric("latencyMs");
  const grounded = scored.filter((m) => m.evidence.assessable === true);
  const confidence = scored.filter(
    (m) => typeof m.evidence.confidence === "number",
  );
  return {
    total: last.length,
    attempts: rows.length,
    n: scored.length,
    uniqueCases: new Set(last.map((m) => m.index)).size,
    accuracy: accuracy.estimate,
    ci: accuracy.ci,
    families: accuracy.families,
    credit: mean(scored.map((m) => m.score!)),
    precision: rate(tp, n),
    recall: rate(tp, p),
    f1: rate(2 * tp, p + n),
    positives: p,
    predicted: n,
    unsupported: fraction("unsupported"),
    hallucination: mean(grounded.map((m) => +!!m.evidence.unsupported)),
    assessable: grounded.length,
    citations: fraction("citationCorrect"),
    citationN: evidence("citationCorrect").length,
    adherence: fraction("adherent"),
    adherenceN: evidence("adherent").length,
    completion: mean(
      last.map((m) => +(m.latencyMs !== null && m.outcome !== "incomplete")),
    ),
    first: mean(first.map((m) => +(m.score === 1))),
    firstN: first.length,
    recovered: mean(recovered.map((m) => +(m.score === 1))),
    retryN: recovered.length,
    brier: mean(
      confidence.map(
        (m) => (Number(m.evidence.confidence) - +(m.score === 1)) ** 2,
      ),
    ),
    latency: mean(latency),
    latencyN: latency.length,
    median: pct(latency, 0.5),
    p95: pct(latency, 0.95),
    ttft: mean(metric("ttftMs")),
    generation: mean(metric("generationSpeed")),
    prompt: mean(metric("promptSpeed")),
    load: mean(metric("loadMs")),
    peakRam: pct(metric("ramMB"), 1),
    peakVram: pct(metric("vramMB"), 1),
    cpu: mean(metric("cpu")),
    gpu: mean(metric("gpu")),
    timeout: mean(last.map((m) => +(m.outcome === "timeout"))),
    tool: mean(metric("toolMs")),
    verify: mean(metric("verifyMs")),
    elapsed: mean(metric("elapsedMs")),
  };
}
