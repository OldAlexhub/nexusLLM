import { extname } from "node:path";
import { Worker } from "node:worker_threads";
import { readFile, stat } from "node:fs/promises";
import { AppError } from "../shared";

/**
 * Text extraction for knowledge ingestion. Uploaded content is untrusted data: it is only ever read as text and
 * never executed or rendered as HTML by the server.
 */

const CODE_EXT = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".ts",
  ".tsx",
  ".py",
  ".r",
  ".sql",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".cc",
  ".cs",
  ".java",
  ".go",
  ".rs",
  ".rb",
  ".php",
  ".ps1",
  ".psm1",
  ".sh",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".cfg",
  ".xml",
  ".css",
  ".scss",
  ".kt",
  ".swift",
]);
const TEXT_EXT = new Set([".txt", ".text", ".log", ".rst"]);
const MD_EXT = new Set([".md", ".markdown", ".mdx"]);
const PLANNED = new Map([
  [".pdf", "PDF"],
  [".docx", "Word"],
  [".doc", "Word"],
  [".xlsx", "Excel"],
  [".xls", "Excel"],
  [".pptx", "PowerPoint"],
]);

export const SUPPORTED_EXTENSIONS = [
  ...TEXT_EXT,
  ...MD_EXT,
  ".pdf",
  ".docx",
  ".xlsx",
  ".csv",
  ".tsv",
  ".json",
  ".jsonl",
  ".html",
  ".htm",
  ...CODE_EXT,
];

let activeParsers = 0;
/** Binary parsers run in bounded workers; concurrent uploads cannot create unbounded parser heaps. */
export async function extractDocument(
  filename: string,
  buf: Buffer | string,
  options: {
    tables?: boolean;
    maxInputBytes?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<ParsedDocument> {
  const ext = extname(filename).toLowerCase();
  if (![".pdf", ".docx", ".xlsx"].includes(ext))
    return parseDocument(
      filename,
      typeof buf === "string" ? await readFile(buf) : buf,
    );
  const maxInputBytes = options.maxInputBytes ?? 20 * 1024 ** 2;
  const inputBytes =
    typeof buf === "string" ? (await stat(buf)).size : buf.length;
  if (inputBytes > maxInputBytes)
    throw AppError.invalid(
      `This document exceeds the ${Math.round(maxInputBytes / 1024 ** 2)} MB parser input limit.`,
    );
  if (activeParsers >= 2)
    throw AppError.unavailable(
      "Two documents are already being processed. Retry this upload when one finishes.",
    );
  activeParsers++;
  try {
    options.signal?.throwIfAborted();
    return await new Promise<ParsedDocument>((resolve, reject) => {
      const worker = new Worker(
        new URL("./document-worker.mjs", import.meta.url),
        {
          workerData: {
            ext,
            ...(typeof buf === "string" ? { path: buf } : { data: buf }),
            tables: options.tables === true,
          },
          resourceLimits: {
            maxOldGenerationSizeMb: 256,
            maxYoungGenerationSizeMb: 32,
          },
        },
      );
      let settled = false;
      const finish = (error?: Error, result?: ParsedDocument) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", abort);
        void worker.terminate().then(() => {
          if (error) reject(AppError.invalid(error.message));
          else resolve(result!);
        }, reject);
      };
      const timer = setTimeout(
        () =>
          finish(
            new Error(
              `Document parsing exceeded ${(options.timeoutMs ?? 30000) / 1000} seconds. Try exporting a simpler document.`,
            ),
          ),
        options.timeoutMs ?? 30000,
      );
      const abort = () =>
        finish(new Error("Document processing was cancelled."));
      options.signal?.addEventListener("abort", abort, { once: true });
      if (options.signal?.aborted) abort();
      worker.once("message", (result) =>
        result.error
          ? finish(new Error(result.error))
          : finish(undefined, result),
      );
      worker.once("error", () =>
        finish(
          new Error(
            "The document parser exceeded its resource limits or could not read this file.",
          ),
        ),
      );
      worker.once("exit", (code) => {
        if (!settled)
          finish(
            new Error(`Document parser exited before completion (${code}).`),
          );
      });
    });
  } finally {
    activeParsers--;
  }
}

export interface ParsedDocument {
  text: string;
  format: "markdown" | "text" | "table" | "json" | "html" | "code";
  tables?: {
    name: string;
    rows: (string | number | boolean | null)[][];
    warnings: string[];
  }[];
}

function decodeUtf8(buf: Buffer): string {
  // Strip a UTF-8 BOM; reject obviously binary content.
  let s = buf.toString("utf8");
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  const sample = s.slice(0, 4000);
  const nul = (sample.match(/\u0000/g) ?? []).length;
  if (nul > 0)
    throw AppError.invalid("This file looks like binary data, not text.");
  return s.replace(/\r\n?/g, "\n");
}

export function delimitedRows(
  text: string,
  delim: string,
  limits?: { rows: number; columns: number; cells: number },
): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  let cells = 0;
  const pushField = () => {
    if (
      limits &&
      (row.length >= limits.columns ||
        cells >= limits.cells ||
        rows.length >= limits.rows)
    )
      throw AppError.invalid(
        `Analysis supports at most ${limits.rows - 1} data rows, ${limits.columns} columns and ${limits.cells} cells.`,
      );
    row.push(field);
    cells++;
    field = "";
    closedQuote = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') ((field += '"'), i++);
      else if (c === '"') {
        quoted = false;
        closedQuote = true;
      } else field += c;
    } else if (c === '"') {
      if (field || closedQuote)
        throw AppError.invalid(
          "A CSV/TSV quote must begin a field or escape another quote inside a quoted field.",
        );
      quoted = true;
    } else if (c === delim) pushField();
    else if (c === "\n")
      (pushField(),
        rows.push(row),
        (row = []),
        (field = ""),
        (closedQuote = false));
    else if (closedQuote && !/\s/.test(c))
      throw AppError.invalid("Unexpected text after a CSV/TSV quoted field.");
    else if (!closedQuote) field += c;
  }
  if (quoted)
    throw AppError.invalid("The CSV/TSV file has an unclosed quoted field.");
  if (field || row.length || closedQuote) (pushField(), rows.push(row));
  return rows.filter((r) => r.some((x) => x.trim()));
}

function parseDelimited(text: string, delim: string): string {
  const [header, ...body] = delimitedRows(text, delim);
  if (!header) return "";
  // One record per paragraph: "Column: value; Column: value" keeps each row self-describing for retrieval.
  return body
    .map(
      (r, i) =>
        `Row ${i + 1}: ${header.map((h, j) => `${h.trim() || `Column ${j + 1}`}: ${(r[j] ?? "").trim()}`).join("; ")}`,
    )
    .join("\n\n");
}

/** Exact descriptive counts from the complete CSV/TSV, independent of retrieved excerpts. */
export function delimitedSummary(
  filename: string,
  content: Buffer,
): string | null {
  const extension = extname(filename).toLowerCase();
  if (extension !== ".csv" && extension !== ".tsv") return null;
  const [header, ...rows] = delimitedRows(
    decodeUtf8(content),
    extension === ".csv" ? "," : "\t",
  );
  if (!header) return null;
  const counts = header.slice(0, 8).map((name, index) => {
    const values = rows.map((row) => (row[index] ?? "").trim());
    const present = values.filter(Boolean);
    const frequency = new Map<string, number>();
    for (const value of present)
      frequency.set(value, (frequency.get(value) ?? 0) + 1);
    const mostCommon = [...frequency].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const label = JSON.stringify(
      name.trim().slice(0, 100) || `Column ${index + 1}`,
    );
    return `${label}: ${values.length - present.length} missing; ${frequency.size} distinct nonempty values; most frequent: ${mostCommon.map(([value, count]) => `${JSON.stringify(value.slice(0, 80))} (${count})`).join(", ") || "none"}.`;
  });
  const duplicateRows =
    rows.length - new Set(rows.map((row) => JSON.stringify(row))).size;
  const uneven = rows.filter((row) => row.length !== header.length).length;
  return [
    `Computed from the entire file: ${rows.length} data rows (header excluded), ${header.length} columns.`,
    `${duplicateRows} exact duplicate row(s) beyond their first occurrence; ${uneven} row(s) have a different field count from the header. Duplicate rows are included in all counts.`,
    ...counts,
    ...(header.length > 8
      ? [
          `Column statistics shown for the first 8 of ${header.length} columns only.`,
        ]
      : []),
    "Counts describe the uploaded data; they do not establish whether duplicates or missing values are errors. Values are case-sensitive; whitespace-only cells count as missing. Long labels/values may be shortened. Other supplied excerpts may cover only part of the file.",
  ].join("\n");
}

function flattenJson(value: unknown, prefix = ""): string[] {
  if (value === null || typeof value !== "object")
    return [`${prefix || "value"}: ${String(value)}`];
  if (Array.isArray(value)) {
    if (value.every((v) => v && typeof v === "object" && !Array.isArray(v)))
      return value.map((v, i) => `Item ${i + 1}: ${flattenJson(v).join("; ")}`);
    return value.flatMap((v, i) => flattenJson(v, `${prefix}[${i}]`));
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
    flattenJson(v, prefix ? `${prefix}.${k}` : k),
  );
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi,
      (_m, n, t) =>
        `\n\n${"#".repeat(Number(n))} ${t.replace(/<[^>]+>/g, "").trim()}\n\n`,
    )
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/section|\/article)[^>]*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code =
          e[1]?.toLowerCase() === "x"
            ? parseInt(e.slice(2), 16)
            : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000
          ? String.fromCodePoint(code)
          : " ";
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function parseDocument(filename: string, buf: Buffer): ParsedDocument {
  const ext = extname(filename).toLowerCase();
  const planned = PLANNED.get(ext);
  if (planned) {
    throw AppError.invalid(
      `${planned} files aren't supported yet.`,
      `Save the document as Markdown, plain text, HTML or CSV and upload that instead. ${planned} support is planned.`,
    );
  }
  const text = decodeUtf8(buf);
  if (MD_EXT.has(ext)) return { text, format: "markdown" };
  if (TEXT_EXT.has(ext)) return { text, format: "text" };
  if (ext === ".csv")
    return { text: parseDelimited(text, ","), format: "table" };
  if (ext === ".tsv")
    return { text: parseDelimited(text, "\t"), format: "table" };
  if (ext === ".json") {
    try {
      return { text: flattenJson(JSON.parse(text)).join("\n"), format: "json" };
    } catch {
      throw AppError.invalid(
        "This JSON file could not be read. Check that it is valid JSON.",
      );
    }
  }
  if (ext === ".jsonl") {
    const lines = text.split("\n").filter((l) => l.trim());
    try {
      return {
        text: lines
          .map(
            (l, i) =>
              `Record ${i + 1}: ${flattenJson(JSON.parse(l)).join("; ")}`,
          )
          .join("\n\n"),
        format: "json",
      };
    } catch {
      throw AppError.invalid("This JSON Lines file has an invalid line.");
    }
  }
  if (ext === ".html" || ext === ".htm")
    return { text: htmlToText(text), format: "html" };
  if (CODE_EXT.has(ext)) return { text, format: "code" };
  throw AppError.invalid(
    `Files of type ${ext || "(none)"} aren't supported.`,
    `Supported: ${SUPPORTED_EXTENSIONS.join(", ")}`,
  );
}
