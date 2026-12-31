// Inference unit: one independent assessment family. Repeat trials never increase n.
export type Pair = {
  family: string;
  group: string;
  before: number;
  after: number;
  msA: number;
  msB: number;
  ramA?: number | null;
  ramB?: number | null;
};
export const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
export const quantile = (x: number[], p: number) =>
  [...x].sort((a, b) => a - b)[Math.max(0, Math.ceil(p * x.length) - 1)]!;
export function random(seed: number) {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
}
export function shuffle<T>(a: T[], seed: number) {
  const r = random(seed),
    out = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
// Binomial lower tail via log-sum-exp. Stable for unbalanced and large panels.
function tail(k: number, n: number, p: number) {
  if (k < 0) return 0;
  if (k >= n || p === 0) return 1;
  if (p === 1) return 0;
  let term = n * Math.log1p(-p),
    sum = term;
  for (let i = 1; i <= k; i++) {
    term += Math.log((n - i + 1) / i) + Math.log(p) - Math.log1p(-p);
    sum = Math.max(sum, term) + Math.log1p(Math.exp(-Math.abs(sum - term)));
  }
  return Math.min(1, Math.exp(sum));
}
export function mcnemar(w: number, l: number) {
  if (!Number.isInteger(w) || !Number.isInteger(l) || w < 0 || l < 0)
    throw Error("Invalid discordant pairs");
  return Math.min(1, 2 * tail(Math.min(w, l), w + l, 0.5));
}
function upper(k: number, n: number, alpha: number) {
  if (k === n) return 1;
  let lo = 0,
    hi = 1;
  for (let j = 0; j < 50; j++) {
    const mid = (hi + lo) / 2;
    if (tail(k, n, mid) > alpha) lo = mid;
    else hi = mid;
  }
  return hi;
}
export function proportion(k: number, n: number, alpha = 0.05) {
  if (
    n <= 0 ||
    !Number.isInteger(n) ||
    k < 0 ||
    k > n ||
    !Number.isInteger(k) ||
    alpha <= 0 ||
    alpha >= 1
  )
    throw Error("Invalid binomial sample");
  return [1 - upper(n - k, n, alpha / 2), upper(k, n, alpha / 2)] as const;
}
function groupBy<T>(rows: T[], key: (r: T) => string) {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(r);
  }
  return [...map.values()];
}
export function paired(
  rows: Pair[],
  seed = 42,
  alpha = 0.05,
  comparisons = 1,
  margin = 0.05,
) {
  if (
    !rows.length ||
    rows.some(
      (r) =>
        !r.group ||
        !r.family ||
        [r.before, r.after].some((x) => ![0, 1].includes(x)) ||
        ![r.msA, r.msB].every((x) => Number.isFinite(x) && x > 0),
    ) ||
    comparisons < 1 ||
    alpha <= 0 ||
    alpha >= 1
  )
    throw Error("Complete binary pairs and positive timings required");
  // Strict family success requires all cases and repetitions to pass.
  const clusters = groupBy(rows, (x) => x.family).map((a) => {
    if (a.some((r) => r.group !== a[0]!.group))
      throw Error("A family spans multiple strata");
    return {
      group: a[0]!.group,
      a: +a.every((x) => x.before === 1),
      b: +a.every((x) => x.after === 1),
      speed: mean(a.map((x) => Math.log(x.msB / x.msA))),
    };
  });
  const n = clusters.length,
    wins = clusters.filter((x) => x.b > x.a).length,
    losses = clusters.filter((x) => x.b < x.a).length;
  const before = mean(clusters.map((x) => x.a)),
    after = mean(clusters.map((x) => x.b)),
    effect = (wins - losses) / n;
  const error = alpha / comparisons;
  // Joint exact marginal bounds on discordance protect even an all-tie sample.
  const win = proportion(wins, n, error / 2),
    loss = proportion(losses, n, error / 2);
  const lower = win[0] - loss[1],
    upper = win[1] - loss[0];
  const rng = random(seed),
    strata = groupBy(clusters, (x) => x.group),
    boot: number[] = [],
    ratios: number[] = [];
  for (let i = 0; i < 2000; i++) {
    let sum = 0,
      ratio = 0;
    for (const group of strata)
      for (let j = 0; j < group.length; j++) {
        const x = group[Math.floor(rng() * group.length)]!;
        sum += x.b - x.a;
        ratio += x.speed;
      }
    boot.push(sum / n);
    ratios.push(Math.exp(ratio / n));
  }
  const faster = clusters.filter((x) => x.speed < 0).length,
    slower = clusters.filter((x) => x.speed > 0).length;
  const p = mcnemar(wins, losses),
    adjusted = Math.min(1, p * comparisons);
  const a = rows.map((x) => x.msA),
    b = rows.map((x) => x.msB);
  const ram = (k: "ramA" | "ramB") =>
    rows.every((x) => typeof x[k] === "number" && x[k]! > 0)
      ? Math.max(...rows.map((x) => x[k]!))
      : null;
  return {
    n,
    observations: rows.length,
    before,
    after,
    effect,
    relative: before ? effect / before : null,
    wins,
    losses,
    ties: n - wins - losses,
    p,
    adjusted,
    comparisons,
    alpha,
    lower,
    upper,
    challengerInterval: proportion(Math.round(after * n), n, error),
    bootstrap: [quantile(boot, error / 2), quantile(boot, 1 - error / 2)],
    nonInferior: lower > -margin,
    equivalent: lower > -margin && upper < margin,
    finding:
      lower > 0
        ? "improvement"
        : upper < 0
          ? "regression"
          : lower > -margin && upper < margin
            ? "equivalent"
            : lower > -margin
              ? "non-inferior"
              : "inconclusive",
    latency: {
      medianA: quantile(a, 0.5),
      medianB: quantile(b, 0.5),
      p95A: quantile(a, 0.95),
      p95B: quantile(b, 0.95),
      ratio: Math.exp(mean(clusters.map((x) => x.speed))),
      upper: quantile(ratios, 1 - error / 2),
      signP: Math.min(1, mcnemar(faster, slower) * comparisons),
    },
    peakA: ram("ramA"),
    peakB: ram("ramB"),
  };
}
export type Estimate = ReturnType<typeof paired>;
export function planSize(
  effect: number,
  discordance: number,
  alpha = 0.05,
  power = 0.8,
) {
  // Hoeffding bound for mean of paired differences in [-1,1].
  if (!(
    effect > 0 &&
    effect <= discordance &&
    discordance <= 1 &&
    alpha > 0 &&
    alpha < 1 &&
    power > 0 &&
    power < 1
  ))
    throw Error("Invalid planning inputs");
  return Math.ceil(
    (2 *
      (Math.sqrt(Math.log(2 / alpha)) + Math.sqrt(Math.log(1 / (1 - power)))) **
        2) /
      effect ** 2,
  );
}
export function frontier<
  T extends { quality: number; ms: number; memory: number },
>(rows: T[]) {
  return rows.filter(
    (x) =>
      !rows.some(
        (y) =>
          y.quality >= x.quality &&
          y.ms <= x.ms &&
          y.memory <= x.memory &&
          (y.quality > x.quality || y.ms < x.ms || y.memory < x.memory),
      ),
  );
}
