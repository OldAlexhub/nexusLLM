import type { Table } from "../skills/data";
// Self-contained so the exact computation can be exported with the input digest.
export function analyze(rows: Table["rows"], question: string) {
  if (rows.length < 3 || rows.length > 20001 || rows[0]!.length > 128)
    throw Error("Use 2–20,000 records and at most 128 columns.");
  const names = rows[0]!.map((x) =>
      String(x).trim().toLowerCase().replace(/\W+/g, "_"),
    ),
    data = rows.slice(1),
    n = data.length;
  if (new Set(names).size !== names.length || names.includes(""))
    throw Error("Supply distinct column names.");
  const index = (pattern: RegExp) => names.findIndex((s) => pattern.test(s));
  const num = (x: unknown) =>
    typeof x === "number"
      ? x
      : /^-?\d+(\.\d+)?$/.test(String(x).trim())
        ? Number(x)
        : NaN;
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const round = (x: number) => {
    if (!Number.isFinite(x)) throw Error("Values exceed finite bounds.");
    return +x.toFixed(6);
  };
  const summary: string[] = [],
    issues: string[] = [];
  const cols = names.map((name, j) => {
    const cells = data.map((r) => r[j]),
      v = cells
        .map(num)
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
    const missing = cells.filter((x) => x == null || !String(x).trim()).length;
    if (v.length === 0)
      return {
        name,
        missing,
        type: "categorical",
        distinct: new Set(cells).size,
      };
    const q1 = v[Math.floor(v.length / 4)]!,
      q3 = v[Math.floor(v.length * 0.75)]!,
      w = (q3 - q1) * 1.5;
    return {
      name,
      type: v.length + missing === n ? "numeric" : "mixed",
      missing,
      mean: round(mean(v)),
      range: [v[0], v.at(-1)],
      outliers: v.filter((x) => x < q1 - w || x > q3 + w).length,
    };
  });
  const duplicates = n - new Set(data.map((x) => JSON.stringify(x))).size;
  const id = index(/^(id|trip_id|key)$/),
    date = index(/^(date|timestamp|period|month|time)$/);
  if (id >= 0 && new Set(data.map((r) => r[id])).size !== n)
    issues.push("Repeated keys. A one-to-one join is unsafe.");
  if (duplicates) issues.push(duplicates + " duplicate rows retained.");
  if (data.some((r) => r.length !== names.length))
    issues.push("Uneven row widths.");
  const times = data.map((r) => String(r[date] ?? ""));
  const temporal =
    date >= 0 &&
    times.every(
      (t) =>
        /^\d{4}(-\d{2}(-\d{2})?)?$/.test(t) &&
        Number.isFinite(Date.parse(t)) &&
        new Date(t).toISOString().startsWith(t),
    );
  if (date >= 0 && !temporal)
    issues.push("Date order unverified. Use ISO dates.");
  const sequence = temporal
    ? [...data].sort((a, b) => String(a[date]).localeCompare(String(b[date])))
    : data;
  const on = index(/^on_?time$|^punctual$/),
    route = index(/^(route|line|service|cause)$/);
  const binary = (v: unknown) =>
    /^(1|true|yes|on[ _-]?time)$/i.test(String(v))
      ? 1
      : /^(0|false|no|late)$/i.test(String(v))
        ? 0
        : NaN;
  if (
    on >= 0 &&
    date >= 0 &&
    /transit|punctual|on[- ]?time|declin|delay/i.test(question)
  ) {
    const periods = [...new Set(sequence.map((x) => String(x[date])))];
    if (
      !temporal &&
      !(
        periods.length === 2 &&
        periods[0] === "before" &&
        periods[1] === "after"
      )
    )
      throw Error("Confirm period order with ISO dates or before and after.");
    if (periods.length < 2) throw Error("At least two periods are required.");
    if (sequence.some((x) => !Number.isFinite(binary(x[on]))))
      throw Error("Resolve missing or ambiguous on-time flags.");
    const groups =
      route < 0 ? [] : [...new Set(sequence.map((x) => String(x[route])))];
    const period = (p: string) => {
      const subset = sequence.filter((x) => String(x[date]) === p),
        count = subset.reduce((s, x) => s + binary(x[on]), 0);
      if (count !== subset.filter((x) => binary(x[on]) === 1).length)
        throw Error("Counts disagree.");
      return { subset, count, rate: count / subset.length };
    };
    const a = period(periods[0]!),
      b = period(periods.at(-1)!);
    const diff = (b.rate - a.rate) * 100;
    summary.push(
      "Executive summary — " +
        periods[0] +
        " to " +
        periods.at(-1) +
        ". On-time performance " +
        a.count +
        "/" +
        a.subset.length +
        " (" +
        round(a.rate * 100) +
        "%) to " +
        b.count +
        "/" +
        b.subset.length +
        " (" +
        round(b.rate * 100) +
        "%). Change " +
        round(diff) +
        " percentage points.",
    );
    if (groups.length && groups.length <= 100) {
      const byGroup = groups
        .map((g) => {
          const late = (s: typeof a) =>
            s.subset.filter((x) => String(x[route]) === g && !binary(x[on]))
              .length / s.subset.length;
          return { g, contribution: 100 * (late(a) - late(b)) };
        })
        .sort((x, y) => x.contribution - y.contribution);
      if (
        Math.abs(byGroup.reduce((s, x) => s + x.contribution, 0) - diff) > 1e-7
      )
        throw Error("Group totals disagree.");
      summary.push(
        "Contribution by " +
          names[route] +
          " to the change in punctuality, in points (includes volume mix) — " +
          byGroup
            .slice(0, 8)
            .map((r) => r.g + " " + round(r.contribution))
            .join(", "),
      );
    } else issues.push("No bounded grouping variable for attribution.");
    summary.push(
      "Association only. Causation requires controls for service mix, scheduling and disruptions.",
    );
  }
  const requested = (question.match(/\btarget\s*[:=]\s*([a-z_]\w*)/i) ??
    question.match(
      /\b(?:target|predict|forecast|regress|classify|cluster|optimi[sz]e|minimi[sz]e|maximi[sz]e)\b\s+([a-z_]\w*)/i,
    ))?.[1]?.toLowerCase();
  const feature = (question.match(/\bfeature\s*[:=]\s*([a-z_]\w*)/i) ??
    question.match(
      /\b(?:feature|using|against|from|on)\b\s+([a-z_]\w*)/i,
    ))?.[1]?.toLowerCase();
  const j =
    requested &&
    (names.includes(requested) || /\btarget\s*[:=]/i.test(question))
      ? names.indexOf(requested)
      : index(/^(y|target|outcome|value|label)$/);
  const k =
    feature && (names.includes(feature) || /\bfeature\s*[:=]/i.test(question))
      ? names.indexOf(feature)
      : index(/^(x|feature|input)$/);
  const methods =
    /regress|classif|forecast|monte carlo|simulat|hypothesis|cluster|optimi[sz]|minimi[sz]|maximi[sz]|sensitivity|cross.validation|scenario|importance/i.test(
      question,
    );
  if (methods) {
    if (j < 0)
      throw Error("Specify a numeric target column with target=<name>.");
    const ys = sequence.map((r) =>
      /classif/i.test(question) ? binary(r[j]) : num(r[j]),
    );
    if (!ys.every(Number.isFinite) || n < 6)
      throw Error(
        "Supply at least six complete target values. Classification requires binary labels.",
      );
    const split = Math.floor(n * 0.75);
    if (/forecast/i.test(question)) {
      if (!temporal || new Set(times).size !== n)
        throw Error("Forecast requires unique ISO timestamps.");
      const errors = (lag: number) =>
        mean(
          ys
            .slice(split)
            .map((y, i) =>
              Math.abs(y - mean(ys.slice(split + i - lag, split + i))),
            ),
        );
      const naive = errors(1),
        smooth = errors(3);
      summary.push(
        "Rolling one-step chronological validation. MAE last value " +
          round(naive) +
          ", trailing three " +
          round(smooth) +
          ". Next observation " +
          round(naive <= smooth ? ys.at(-1)! : mean(ys.slice(-3))) +
          ". Assumes regular spacing.",
      );
    }
    if (/monte carlo|simulat|hypothesis|scenario|sensitivity/i.test(question)) {
      let seed = 42;
      const rand = () =>
        (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      const draws = Array.from({ length: 500 }, () =>
        mean(
          Array.from(
            { length: Math.min(1000, n) },
            () => ys[Math.floor(rand() * n)]!,
          ),
        ),
      ).sort((a, b) => a - b);
      summary.push(
        "Monte Carlo resampling (seed 42, 500 draws, sample size " +
          Math.min(1000, n) +
          "). Mean " +
          round(mean(ys)) +
          ", central 95% of simulated means " +
          round(draws[12]!) +
          " to " +
          round(draws[487]!) +
          ". Scenario with values scaled by 1.1 gives " +
          round(mean(ys) * 1.1) +
          ".",
      );
      if (/hypothesis/i.test(question)) {
        const mu = Number(
          question.match(/(?:null|mean)\s*=\s*(-?[\d.]+)/i)?.[1],
        );
        if (!Number.isFinite(mu))
          issues.push("Provide the null mean as null=<value>.");
        else {
          const observed = Math.abs(mean(ys) - mu),
            dev = ys.map((y) => y - mu);
          let more = 0;
          for (let i = 0; i < 500; i++)
            if (
              Math.abs(mean(dev.map((x) => (rand() < 0.5 ? -x : x)))) >=
              observed
            )
              more++;
          summary.push(
            "Two-sided sign randomization test p = " +
              round((more + 1) / 501) +
              ". Absolute effect " +
              round(observed) +
              ". Requires independent symmetric deviations. Practical importance depends on the decision threshold.",
          );
        }
      }
    }
    if (/cluster/i.test(question)) {
      let l = Math.min(...ys),
        h = Math.max(...ys);
      if (l === h) throw Error("No variation for two clusters.");
      for (let i = 0; i < 30; i++) {
        const z = (l + h) / 2;
        l = mean(ys.filter((y) => y <= z));
        h = mean(ys.filter((y) => y > z));
      }
      summary.push(
        "Two one-dimensional cluster centers " +
          round(l) +
          " and " +
          round(h) +
          ". Check sensitivity to outliers.",
      );
    }
    if (/optimi[sz]|minimi[sz]|maximi[sz]/i.test(question)) {
      if (
        !/minimi[sz]|maximi[sz]/i.test(question) ||
        /\b(subject to|constraint|budget|under)\b/i.test(question)
      )
        issues.push(
          "Specify minimize or maximize. Constrained optimization needs a separate model.",
        );
      else {
        const best = /minimi[sz]/i.test(question)
          ? Math.min(...ys)
          : Math.max(...ys);
        summary.push(
          "Best observed " +
            names[j] +
            " " +
            best +
            " at ordered record " +
            (ys.indexOf(best) + 1) +
            ". No extrapolation.",
        );
      }
    }
    if (/regress|classif|importance|cross.validation/i.test(question)) {
      if (
        k < 0 ||
        k === j ||
        /actual|future|post_|outcome|arrival|result|label|(?:^|_)id$/.test(
          names[k]!,
        )
      )
        throw Error(
          "Select an available pre-outcome feature with feature=<name>. Check target leakage.",
        );
      const xs = sequence.map((r) => num(r[k]));
      if (!xs.every(Number.isFinite) || xs.every((x, i) => x === ys[i]))
        throw Error("Incomplete feature or possible target leakage.");
      if (/classif/i.test(question)) {
        const center = (label: number) =>
          mean(xs.slice(0, split).filter((_, i) => ys[i] === label));
        const a = center(0),
          b = center(1);
        if (!Number.isFinite(a + b))
          throw Error("Training must cover both classes.");
        const recall = (label: number) =>
          mean(
            ys
              .slice(split)
              .map((y, i) => ({ y, x: xs[split + i]! }))
              .filter((r) => r.y === label)
              .map((r) =>
                Number(+(Math.abs(r.x - b) < Math.abs(r.x - a)) === label),
              ),
          );
        if (!Number.isFinite(recall(0) + recall(1)))
          throw Error(
            "Holdout lacks one class. Balanced accuracy unavailable.",
          );
        summary.push(
          "Nearest class mean. Positive share " +
            round(mean(ys)) +
            ", holdout recall " +
            round(recall(1)) +
            ", specificity " +
            round(recall(0)) +
            ", balanced accuracy " +
            round((recall(0) + recall(1)) / 2) +
            " versus majority baseline 0.5.",
        );
      } else {
        const fit = (end: number) => {
          const x = xs.slice(0, end),
            y = ys.slice(0, end),
            u = mean(x),
            v = mean(y),
            variance = mean(x.map((a) => (a - u) ** 2));
          if (!variance) throw Error("No training feature variance.");
          const slope = mean(x.map((a, i) => (a - u) * (y[i]! - v))) / variance;
          const errors = (b: number) =>
            ys
              .slice(end, end + Math.ceil(n / 4))
              .map((z, i) => Math.abs(z - v - b * (xs[end + i]! - u)));
          return {
            slope,
            intercept: v - u * slope,
            mae: mean(errors(slope)),
            baseline: mean(errors(0)),
            rmse: Math.sqrt(mean(errors(slope).map((e) => e * e))),
          };
        };
        const f = fit(split);
        summary.push(
          "Single-feature regression. Training rows " +
            split +
            ". Slope " +
            round(f.slope) +
            ", intercept " +
            round(f.intercept) +
            ". Holdout MAE " +
            round(f.mae) +
            ", RMSE " +
            round(f.rmse) +
            ", mean baseline MAE " +
            round(f.baseline) +
            ". Feature omission changes MAE by " +
            round(f.baseline - f.mae) +
            ". Prefer " +
            (f.mae < f.baseline ? "regression" : "baseline") +
            " by MAE. Expanding-window cross-validation MAE " +
            round(mean([fit(Math.floor(n / 2)).mae, f.mae])) +
            ".",
        );
      }
    }
    summary.push(
      "Target " +
        names[j] +
        ". Check sampling, leakage and stability before use. Predictive associations do not establish causality.",
    );
  }
  return { records: n, duplicates, cols, summary, issues };
}
