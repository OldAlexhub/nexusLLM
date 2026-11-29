import { parentPort, workerData } from "node:worker_threads";
import { unzipSync } from "fflate";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// Fixed parser code only. Uploaded document bytes are data, never modules or scripts.
const data = Buffer.from(workerData.data);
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
    for (const sheet of workbook.worksheets) {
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
        text += `${cells.join("; ")}\n`;
        bounded(text);
      });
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
  });
} catch (error) {
  parentPort.postMessage({
    error: error instanceof Error ? error.message : "Document parsing failed.",
  });
}
