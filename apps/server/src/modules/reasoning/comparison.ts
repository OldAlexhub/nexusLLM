import { Plan, step } from "./graph";
// Explicit directions and limits only. Dominance does not need invented weights.
export async function compareTable(query: string, signal: AbortSignal) {
  if (!/\b(compare|recommend|choose|rank)\b/i.test(query)) return;
  const table = query
    .split("\n")
    .filter((s) => s.trim().startsWith("|"))
    .map((s) =>
      s
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((s) => s.trim()),
    );
  if (
    table.length < 3 ||
    table.length > 31 ||
    !/^(option|alternative)$/i.test(table[0]![0]!)
  )
    return;
  const criteria = table[0]!
    .slice(1)
    .map((s) =>
      s.match(/^([\w -]+)\s*\((min|max)(?:,\s*([<>]=)\s*(-?[\d.]+))?\)$/i),
    );
  if (!criteria.length || criteria.some((m) => !m) || criteria.length > 12)
    return;
  const options = table
    .slice(1)
    .filter((row) => !row.every((cell) => /^:?-+:?$/.test(cell)));
  if (options.length < 2) return;
  const rules = criteria.map((m) => ({
    label: m![1]!.trim(),
    sign: m![2]!.toLowerCase() === "min" ? -1 : 1,
    test: m![3],
    limit: Number(m![4]),
  }));
  if (
    new Set(options.map((row) => row[0])).size !== options.length ||
    options.some(
      (row) =>
        row.length !== rules.length + 1 ||
        !row[0] ||
        row.slice(1).some((v) => !v || !Number.isFinite(Number(v))),
    ) ||
    rules.some((r) => r.test && !Number.isFinite(r.limit))
  )
    return {
      text: "Use distinct option names and complete numeric values in comparable units.",
      missing: true,
    };
  const evaluate = (row: string[]) => {
    const violated = rules.filter((r, j) =>
      r.test === "<="
        ? Number(row[j + 1]) > r.limit
        : r.test === ">="
          ? Number(row[j + 1]) < r.limit
          : false,
    );
    return {
      name: row[0]!,
      values: rules.map((r, j) => r.sign * Number(row[j + 1])),
      violated,
    };
  };
  const stages = options.map((row, i) =>
    step(
      "option " + (i + 1),
      [],
      "local",
      "complete numeric criteria",
      () => evaluate(row),
      Boolean,
      { inputs: row },
    ),
  );
  const plan = await new Plan(stages, signal, 0).execute(2);
  const all = stages.map(
    (s) => plan.values.get(s.id) as ReturnType<typeof evaluate>,
  );
  const eligible = all.filter((o) => !o.violated.length);
  const best = eligible.filter(
    (a) =>
      !eligible.some(
        (b) =>
          b.values.every((x, j) => x >= a.values[j]!) &&
          b.values.some((x, j) => x > a.values[j]!),
      ),
  );
  const lines = all.map(
    (o) =>
      o.name +
      " — " +
      (o.violated.length
        ? "outside limits for " + o.violated.map((r) => r.label).join(", ")
        : best.includes(o)
          ? "feasible and non-dominated"
          : "dominated by another feasible option"),
  );
  const answer =
    best.length === 1
      ? "Recommend " + best[0]!.name + " on the supplied criteria."
      : best.length
        ? "Trade-off remains. Which criterion has priority?"
        : "No option meets all limits.";
  return {
    text: [
      answer,
      ...lines,
      "Assumes comparable inputs. No weights inferred.",
    ].join("\n\n"),
    missing: best.length !== 1,
  };
}
