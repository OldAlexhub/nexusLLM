import { parentPort, workerData } from "node:worker_threads";
import { unzipSync } from "fflate";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";

// Fixed parser code only. Uploaded document bytes are data, never modules or scripts.
// Paths are supplied only by the ingestion job from its own stored document record.
const data =
  typeof workerData.path === "string"
    ? readFileSync(workerData.path)
    : Buffer.from(workerData.data);
const ext = workerData.ext;
const MAX_TEXT = 2_000_000;
function bounded(text) {
  if (text.length > MAX_TEXT)
    throw new Error(
      "Document text exceeds 2 million characters. Split it into smaller documents.",
    );
  return text;
}
function checkOffice() {
  let expanded = 0;
  let files = 0;
  unzipSync(data, {
    filter(file) {
      expanded += file.originalSize;
      files++;
      if (
        file.originalSize > 32 * 1024 ** 2 ||
        expanded > 64 * 1024 ** 2 ||
        files > 5000
      )
        throw new Error(
          "Office document exceeds the safe expanded-size limit.",
        );
      return false;
    },
  });
}
try {
  let text = "";
  const tables = [];
  if (ext === ".docx") {
    checkOffice();
    const { default: mammoth } = await import("mammoth");
    text = (
      await mammoth.extractRawText(
        { buffer: data },
        { externalFileAccess: false },
      )
    ).value;
  } else if (ext === ".xlsx") {
    checkOffice();
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(data);
    let count = 0;
    let cellCount = 0;
    for (const sheet of workbook.worksheets) {
      const table = { name: sheet.name, rows: [], warnings: [] };
      if (
        workerData.tables &&
        (sheet.columnCount > 256 ||
          sheet.rowCount > 50000 ||
          workbook.worksheets.length > 30)
      )
        throw new Error(
          "Analysis supports at most 30 sheets, 256 columns and 50,000 rows per workbook.",
        );
      text += `\n# ${sheet.name}\n`;
      sheet.eachRow((row) => {
        if (++count > 50000)
          throw new Error(
            "Workbook exceeds 50,000 rows. Split it into smaller files.",
          );
        const cells = [];
        row.eachCell({ includeEmpty: false }, (cell) =>
          cells.push(`${cell.address}: ${cell.text}`),
        );
        if (workerData.tables) {
          const values = [];
          for (let col = 1; col <= sheet.columnCount; col++) {
            if (++cellCount > 100000)
              throw new Error(
                "Workbook analysis is limited to 100,000 cells. Split the workbook first.",
              );
            const cell = row.getCell(col);
            let value = cell.value;
            if (
              value &&
              typeof value === "object" &&
              ("formula" in value || "sharedFormula" in value)
            ) {
              if (
                !table.warnings.includes(
                  "Formula cells use saved results; formulas and external links are never executed.",
                )
              )
                table.warnings.push(
                  "Formula cells use saved results; formulas and external links are never executed.",
                );
              value = value.result ?? null;
            }
            values.push(
              value == null
                ? null
                : typeof value === "number" ||
                    typeof value === "boolean" ||
                    typeof value === "string"
                  ? value
                  : cell.text,
            );
          }
          table.rows.push(values);
        }
        text += `${cells.join("; ")}\n`;
        bounded(text);
      });
      if (workerData.tables) tables.push(table);
    }
  } else if (ext === ".pdf") {
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const standardFontDataUrl =
      join(
        dirname(
          createRequire(import.meta.url).resolve("pdfjs-dist/package.json"),
        ),
        "standard_fonts",
      ) + "/";
    const task = getDocument({
      data: new Uint8Array(data),
      standardFontDataUrl,
      isEvalSupported: false,
      useSystemFonts: false,
      disableFontFace: true,
      useWorkerFetch: false,
      stopAtErrors: true,
    });
    const document = await task.promise;
    try {
      if (document.numPages > 500)
        throw new Error("PDF exceeds 500 pages. Split it into smaller files.");
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        text += `\n# Page ${pageNumber}\n${content.items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "")).join("")}\n`;
        bounded(text);
        page.cleanup();
      }
      if (!text.replace(/# Page \d+/g, "").trim())
        throw new Error(
          "This PDF has no extractable text. OCR is not installed; upload a searchable PDF or text version.",
        );
    } finally {
      await task.destroy();
    }
  } else throw new Error("Unsupported document parser.");
  parentPort.postMessage({
    text: bounded(text),
    format: ext === ".xlsx" ? "table" : "text",
    ...(workerData.tables ? { tables } : {}),
  });
} catch (error) {
  parentPort.postMessage({
    error: error instanceof Error ? error.message : "Document parsing failed.",
  });
}
