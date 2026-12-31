import { unzipSync, zipSync } from "fflate";
import { renderFile } from "../skills/files";
import { readTables } from "../skills/data";
import { extractDocument } from "../knowledge/parse";
import { AppError } from "../shared";
import { digest, type Output } from "./plan";
export type FileResult = { name: string; mime: string; content: Buffer };
export const file = (
  name: string,
  content: string | Buffer,
  mime = "text/plain",
) => ({ name, content: Buffer.from(content), mime });
const escape = (x: string) =>
  x.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export function archive(files: Record<string, Buffer>) {
  const bytes = Buffer.from(zipSync(files)),
    opened = unzipSync(bytes);
  if (
    !Object.keys(files).length ||
    Object.keys(files).some((k) => !files[k]!.equals(opened[k]!))
  )
    throw Error("verification");
  return file("review.zip", bytes, "application/zip");
}
export async function deliver(format: string, o: Output, signal: AbortSignal) {
  const title = "NEXUS report",
    text = o.text,
    rows = o.rows ?? [
      ["Finding"],
      ...text
        .split("\n")
        .filter(Boolean)
        .map((t) => [t]),
    ];
  if (!text.trim()) throw Error("verification");
  if (format === "zip")
    return archive({
      "report.md": Buffer.from(text),
      "evidence.json": Buffer.from(JSON.stringify(o)),
    });
  if (format === "html") {
    const html =
      "<!doctype html><meta charset=utf-8><title>" +
      title +
      "</title><style>body{max-width:70ch;margin:8vh auto;padding:2em;font:17px/1.7 system-ui;color:#163743;white-space:pre-wrap}</style><h1>" +
      title +
      "</h1>" +
      escape(text);
    if (!html.endsWith(escape(text))) throw Error("verification");
    return file("report.html", html, "text/html");
  }
  if (format === "svg") {
    const col =
      rows[0]!.indexOf("on_time_pct") >= 0
        ? 5
        : rows[0]!.indexOf("Cost USD") >= 0
          ? 4
          : rows[0]!.indexOf("Mean") >= 0
            ? 2
            : 1;
    const points = rows.slice(1).filter((r) => typeof r[col] === "number");
    if (!points.length || points.length > 200)
      throw AppError.invalid("Chart requires 1–200 numeric observations.");
    const max = Math.max(1, ...points.map((x) => Math.abs(Number(x[col]))));
    const bars = points
      .map(
        (r, i) =>
          '<g transform="translate(0 ' +
          (60 + 32 * i) +
          ')"><text x="14" y="15">' +
          escape(r.slice(0, Math.min(2, col)).join(" ").slice(-28)) +
          '</text><rect x="260" y="1" height="18" fill="' +
          (Number(r[col]) < 0 ? "#993e24" : "#078374") +
          '" width="' +
          ((Math.abs(Number(r[col])) / max) * 380).toFixed(2) +
          '"/><text x="650" y="15">' +
          r[col] +
          "</text></g>",
      )
      .join("");
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="850" height="' +
      (70 + 32 * points.length) +
      '" font-family="sans-serif" font-size="14"><text x="14" y="30" font-size="20">' +
      escape(String(rows[0]![col])) +
      " · magnitude</text>" +
      bars +
      "</svg>";
    if (
      Array.from(svg.matchAll(/<rect .*?width="([\d.]+)"/g)).filter(
        (m, i) =>
          Math.abs((+m[1]! * max) / 380 - Math.abs(Number(points[i]![col]))) <
          max / 50000,
      ).length !== points.length
    )
      throw Error("verification");
    return file("chart.svg", svg, "image/svg+xml");
  }
  const f = await renderFile(
    {
      format,
      title,
      text,
      rows: ["xlsx", "csv", "json"].includes(format) ? rows : undefined,
    },
    signal,
  );
  const b = f.content;
  if (format === "xlsx" || format === "csv") {
    const [t] = await readTables(f.name, b);
    if (
      !t ||
      t.warnings.length ||
      (format === "xlsx" && t.name !== "Report") ||
      t.rows.length !== rows.length ||
      rows.some((r, i) =>
        r.some(
          (v, j) => ![String(v), "'" + v].includes(String(t.rows[i]![j] ?? "")),
        ),
      )
    )
      throw Error("verification");
  } else if (format === "pdf" || format === "docx") {
    const parsed = await extractDocument(f.name, b, { signal });
    if (
      !parsed.text.includes(title) ||
      !parsed.text
        .replace(/\s/g, "")
        .includes(text.trim().slice(0, 24).replace(/\s/g, ""))
    )
      throw Error("verification");
  } else if (format === "pptx") {
    const slides = Object.entries(unzipSync(b)).filter(([k]) =>
      /^ppt\/slides\/slide\d+\.xml$/.test(k),
    );
    if (
      !slides.length ||
      slides.some(([, v]) => !Buffer.from(v).toString().includes(title))
    )
      throw Error("verification");
  } else if (format === "json") {
    const obj = JSON.parse(b.toString());
    if (obj.text !== text || JSON.stringify(obj.rows) !== JSON.stringify(rows))
      throw Error("verification");
  } else if (!b.toString().includes(text.trim())) throw Error("verification");
  return f;
}
export function integrity(bytes: Buffer, sha: string) {
  if (!bytes.length || digest(bytes) !== sha)
    throw AppError.conflict("Artifact integrity check failed.");
}
