import { analyze } from "../reasoning/analysis";
import { readTables } from "../skills/data";
import type { Output } from "./plan";
import { AppError } from "../shared";
export type Document = {
  filename: string;
  content: Buffer;
  sha256: string;
  extracted_text: string;
};
type Rows = NonNullable<Output["rows"]>;
// Kept self-contained to ship a runnable reproduction with the results.
export function transit(rows: Rows) {
  const names = rows[0]!.map((x) =>
    String(x).trim().toLowerCase().replace(/\W+/g, "_"),
  );
  const fields = [
    "provider",
    "period",
    "scheduled_hours",
    "actual_hours",
    "completed_trips",
    "on_time_pct",
    "revenue",
    "complaints",
    "vehicle_availability_pct",
  ];
  const indexes = fields.map((f) => names.indexOf(f));
  if (
    indexes.includes(-1) ||
    new Set(names).size !== names.length ||
    rows.length < 3
  )
    throw Error("schema");
  const seen = new Set<string>();
  const data = rows
    .slice(1)
    .map((r) => {
      const [provider, period, ...cells] = indexes.map((i) =>
        String(r[i] ?? "").trim(),
      );
      if (
        !provider ||
        !period ||
        seen.has(JSON.stringify([provider, period])) ||
        cells.some((x) => !/^\d+(\.\d+)?$/.test(x))
      )
        throw Error("row");
      seen.add(JSON.stringify([provider, period]));
      const [s, a, n, p, v, c, b] = cells.map(Number) as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      if (
        !s ||
        !a ||
        !n ||
        p > 100 ||
        b > 100 ||
        !Number.isSafeInteger(n) ||
        !Number.isSafeInteger(c) ||
        v > 1e12 ||
        a > 1e9 ||
        s > 1e9
      )
        throw Error("range");
      const raw = [(100 * a) / s, n / a, v / a, (1000 * c) / n];
      if (raw.some((x) => !Number.isFinite(x))) throw Error("range");
      return {
        provider,
        period,
        p,
        b,
        raw,
        row: [
          provider,
          period,
          s,
          a,
          n,
          p,
          v,
          c,
          b,
          ...raw.map((x) => +x.toFixed(6)),
        ],
      };
    })
    .sort(
      (a, b) =>
        a.provider.localeCompare(b.provider) ||
        a.period.localeCompare(b.period),
    );
  const changes: string[] = [];
  for (let i = 1; i < data.length; i++) {
    const x = data[i]!,
      y = data[i - 1]!;
    if (x.provider !== y.provider) continue;
    const diff = +(x.p - y.p).toFixed(5);
    const observations = [
      x.b < y.b ? "Lower vehicle availability" : "",
      x.raw[0]! < y.raw[0]! ? "Lower service delivery" : "",
      x.raw[3]! > y.raw[3]! ? "Higher complaints per 1,000 trips" : "",
    ].filter(Boolean);
    const unit = Math.abs(diff) === 1 ? "point" : "points";
    changes.push(
      `${x.provider} ${y.period} to ${x.period} • On-time performance went from ${y.p}% to ${x.p}% (${diff} percentage ${unit}).` +
        (observations.length ? " " + observations.join(". ") + "." : ""),
    );
  }
  return {
    rows: [
      [
        ...fields,
        "delivery_pct",
        "trips_per_hour",
        "revenue_per_hour",
        "complaints_per_1000",
      ],
      ...data.map((x) => x.row),
    ],
    changes,
  };
}
export function checkTransit(rows: Rows) {
  for (const row of rows.slice(1)) {
    const [s, a, n, , v, c, , delivery, trips, revenue, complaints] = row
      .slice(2)
      .map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    for (const [got, want, scale] of [
      [delivery * s, a * 100, s],
      [trips * a, n, a],
      [revenue * a, v, a],
      [complaints * n, c * 1000, n],
    ] as const)
      if (
        !Number.isFinite(got) ||
        Math.abs(got - want) > scale * 0.000001 + Math.abs(want) * 1e-12
      )
        throw Error("verification");
  }
}
export function rates(docs: Document[]): Output {
  const records = docs.flatMap((d) => {
    const hits = d.extracted_text.split(/\r?\n/).flatMap((line, i) => {
      const m =
        /^\s*(contract|amendment|rate)\s+([\w.-]+)\s+(?:effective\s+)?(\d{4}-\d\d-\d\d)\s+(?:rate\s+)?\$?(\d+(?:\.\d{1,2})?)\s+(?:units\s+)?(\d+)\s*$/i.exec(
          line,
        );
      if (!m) return [];
      const cents = Math.round(+m[4]! * 100),
        units = +m[5]!;
      if (
        !Number.isSafeInteger(cents * units) ||
        !units ||
        !Number.isFinite(Date.parse(m[3]!)) ||
        new Date(m[3]!).toISOString().slice(0, 10) !== m[3]!
      )
        throw AppError.invalid("Invalid date or rate.");
      return [
        {
          id: m[2]!,
          kind: m[1]!.toLowerCase(),
          date: m[3]!,
          cents,
          units,
          ref: d.filename + " L" + (i + 1),
        },
      ];
    });
    if (
      !hits.length ||
      d.extracted_text
        .split(/\r?\n/)
        .filter((line) => /^\s*(contract|amendment|rate)\b/i.test(line))
        .length !== hits.length
    )
      throw AppError.invalid(
        "Include one contract, amendment or rate per line with ID, ISO date, dollar rate and units.",
      );
    return hits;
  });
  const rows: Rows = [
      ["Agreement", "Effective", "Rate USD", "Units", "Cost USD", "Authority"],
    ],
    text: string[] = [];
  for (const id of new Set(records.map((r) => r.id))) {
    const group = records
      .filter((r) => r.id === id)
      .sort((a, b) => a.date.localeCompare(b.date));
    const authority = group.filter((r) => r.kind !== "rate"),
      last = authority.at(-1);
    if (
      !last ||
      authority[0]!.kind !== "contract" ||
      authority.filter((x) => x.date === last.date).length > 1
    )
      throw AppError.invalid(
        "Resolve missing or conflicting signed agreements.",
      );
    const cost = (last.cents * last.units) / 100;
    if (Math.round(cost * 100) !== last.cents * last.units)
      throw Error("verification");
    rows.push([id, last.date, last.cents / 100, last.units, cost, last.ref]);
    text.push(
      id +
        " • latest signed " +
        last.kind +
        " applies. " +
        last.units +
        " units at $" +
        last.cents / 100 +
        " = $" +
        cost +
        ". " +
        group
          .map(
            (r) =>
              r.ref +
              " " +
              r.kind +
              " " +
              r.date +
              " $" +
              r.cents / 100 +
              (r.kind === "rate" &&
              (r.cents !== last.cents || r.units !== last.units)
                ? " discrepancy"
                : ""),
          )
          .join(", "),
    );
  }
  return {
    text: text.join("\n"),
    rows,
    check: records.length + " cited lines, integer cents reconciled",
  };
}
export async function measure(docs: Document[], q: string): Promise<Output> {
  const tables = (
    await Promise.all(
      docs.map(async (d) =>
        (await readTables(d.filename, d.content)).map((t) => ({
          ...t,
          name: d.filename + " / " + t.name,
        })),
      ),
    )
  ).flat();
  if (!tables.length || tables.some((t) => t.warnings.length))
    throw AppError.invalid("Resolve worksheet warnings before analysis.");
  const text: string[] = [],
    rows: Rows = [["Source", "Column", "Mean", "Missing", "Records"]];
  for (const t of tables) {
    if (
      t.rows[0]?.some(
        (x) => String(x).toLowerCase().replace(/ /g, "_") === "scheduled_hours",
      ) ||
      /transit/i.test(q)
    ) {
      if (tables.length > 1)
        throw AppError.invalid("Combine transit periods into a single table.");
      const clean = t.rows.map((r) =>
        r.map((x) => (typeof x === "number" ? x : String(x ?? "").trim())),
      );
      const result = transit(clean);
      checkTransit(result.rows);
      const last = result.rows
        .slice(1)
        .sort((a, b) => String(b[1]).localeCompare(String(a[1])))[0]![1];
      const rank = result.rows
        .slice(1)
        .filter((r) => r[1] === last)
        .sort((a, b) => Number(b[5]) - Number(a[5]));
      return {
        rows: result.rows,
        text: [
          "Latest on-time performance, " +
            last +
            " • " +
            rank.map((r) => r[0] + " " + r[5] + "%").join(" vs "),
          ...result.changes,
          "Observed associations only. Review fleet availability and service delivery before attributing cause.",
        ].join("\n"),
        check:
          "Unique provider periods, range checks and inverse arithmetic on every derived metric",
        code:
          "const transit = " +
          transit.toString() +
          "\nconsole.log(JSON.stringify(transit(JSON.parse(require('fs').readFileSync(0,'utf8')))))",
      };
    }
    const result = analyze(t.rows, q);
    text.push(
      t.name +
        " • " +
        result.records +
        " records, " +
        result.duplicates +
        " duplicates. " +
        result.summary.join(" ") +
        " " +
        result.issues.join(" "),
    );
    for (const col of result.cols) {
      rows.push([
        t.name,
        col.name,
        col.mean ?? "",
        col.missing,
        result.records,
      ]);
      if (col.mean !== undefined)
        text.push(col.name + " mean " + col.mean + " • missing " + col.missing);
    }
  }
  return {
    rows,
    text: text.join("\n"),
    check: "Schema, missing values, duplicates and numeric bounds checked",
    code:
      "const analyze = " +
      analyze.toString() +
      "\nconsole.log(JSON.stringify(analyze(JSON.parse(require('fs').readFileSync(0,'utf8'))," +
      JSON.stringify(q) +
      ")))",
  };
}
