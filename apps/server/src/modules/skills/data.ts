import { extname } from "node:path";
import { delimitedRows, extractDocument } from "../knowledge/parse";
import { AppError } from "../shared";

type Cell = string | number | boolean | null;
export type Table = { name: string; rows: Cell[][]; warnings: string[] };
export async function readTables(
  filename: string,
  bytes: Buffer,
): Promise<Table[]> {
  const ext = extname(filename).toLowerCase();
  if (ext === ".xlsx")
    return (
      (await extractDocument(filename, bytes, { tables: true })).tables ?? []
    );
  if (ext !== ".csv" && ext !== ".tsv")
    throw AppError.invalid(
      "Data analysis supports CSV, TSV and Excel .xlsx files. Choose one of these attachments.",
    );
  if (bytes.length > 5 * 1024 ** 2)
    throw AppError.invalid("Analysis files must be within 5 MB.");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true })
      .decode(bytes)
      .replace(/^\uFEFF/, "")
      .replace(/\r\n?/g, "\n");
  } catch {
    throw AppError.invalid("Save the CSV or TSV with UTF-8 encoding.");
  }
  const rows = delimitedRows(text, ext === ".tsv" ? "\t" : ",", {
    rows: 50001,
    columns: 256,
    cells: 100000,
  });
  return [{ name: filename, rows, warnings: [] }];
}
const numeric = (value: Cell | undefined): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (
    typeof value !== "string" ||
    !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(value.trim())
  )
    return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const blank = (value: Cell | undefined) =>
  value == null || String(value).trim() === "";
export function analyzeTable(table: Table) {
  if (!table.rows.length)
    throw AppError.invalid("This sheet contains no data.");
  const header = table.rows[0]!,
    rows = table.rows.slice(1),
    width = header.length;
  if (!width)
    throw AppError.invalid("The first row must contain column headers.");
  const seen = new Set<string>();
  let duplicateRows = 0;
  for (const row of rows) {
    const key = JSON.stringify(row);
    if (seen.has(key)) duplicateRows++;
    else seen.add(key);
  }
  const columns = header.map((value, i) => {
    const values = rows.map((r) => r[i]),
      nums = values.map(numeric).filter((n): n is number => n !== null);
    const missing = values.filter(blank).length,
      frequencies = new Map<string, number>();
    for (const value of values) {
      if (blank(value)) continue;
      const key = String(value);
      frequencies.set(key, (frequencies.get(key) ?? 0) + 1);
    }
    const sum = nums.reduce((a, b) => a + b, 0),
      mean = nums.length ? sum / nums.length : null;
    const sorted = [...nums].sort((a, b) => a - b);
    return {
      name: String(value ?? "").trim() || `Column ${i + 1}`,
      index: i,
      missing,
      distinct: frequencies.size,
      numericCount: nums.length,
      numeric: nums.length > 0 && nums.length === rows.length - missing,
      sum: nums.length && Number.isFinite(sum) ? sum : null,
      mean: mean !== null && Number.isFinite(mean) ? mean : null,
      min: sorted[0] ?? null,
      max: sorted.at(-1) ?? null,
      median: sorted.length
        ? sorted.length % 2
          ? sorted[Math.floor(sorted.length / 2)]!
          : sorted[sorted.length / 2 - 1]! / 2 + sorted[sorted.length / 2]! / 2
        : null,
      top: [...frequencies.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([value, count]) => ({ value: value.slice(0, 120), count })),
    };
  });
  return {
    sheet: table.name,
    rows: rows.length,
    columns,
    duplicateRows,
    raggedRows: rows.filter((r) => r.length !== width).length,
    warnings: [
      ...table.warnings,
      "Numeric statistics use plain decimal cells only; currency, percentages and ambiguous thousands separators remain text.",
    ],
  };
}
const escapeXml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
export function chartSvg(
  analysis: ReturnType<typeof analyzeTable>,
  columnIndex?: number,
) {
  const col =
    analysis.columns[
      columnIndex ?? analysis.columns.findIndex((c) => c.top.length > 0)
    ];
  if (!col || !col.top.length)
    throw AppError.invalid("Choose a column with data for the chart.");
  const points = col.top,
    max = Math.max(...points.map((p) => p.count)),
    h = 110 + points.length * 42;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 ${h}" role="img" aria-label="Frequency chart"><rect width="760" height="${h}" fill="#ffffff"/><g font-family="sans-serif" fill="#153b43"><text x="24" y="30" font-size="18">${escapeXml(col.name.slice(0, 55))}: most frequent values</text>${points.map((p, i) => `<text x="24" y="${75 + i * 42}" font-size="12">${escapeXml(p.value.slice(0, 22))}</text><rect x="205" y="${57 + i * 42}" width="${(460 * p.count) / max}" height="25" fill="#16756c"/><text x="${215 + (460 * p.count) / max}" y="${75 + i * 42}" font-size="12">${p.count}</text>`).join("")}<text x="24" y="${h - 15}" font-size="11">Counts from ${analysis.rows} data rows; top ${points.length} values, missing values excluded.</text></g></svg>`;
}
export function analysisMarkdown(analysis: ReturnType<typeof analyzeTable>) {
  const label = (s: string) => s.replace(/[|\r\n]/g, " ");
  return `### ${label(analysis.sheet)}\n\n${analysis.rows} data rows · ${analysis.columns.length} columns · ${analysis.duplicateRows} exact duplicate rows · ${analysis.raggedRows} rows with a different width.\n\n| Column | Missing | Distinct | Numeric cells | Sum | Mean |\n|---|---:|---:|---:|---:|---:|\n${analysis.columns.map((c) => `| ${label(c.name)} | ${c.missing} | ${c.distinct} | ${c.numericCount} | ${c.sum ?? "—"} | ${c.mean ?? "—"} |`).join("\n")}\n\n${analysis.warnings.join("\n\n")}`;
}
