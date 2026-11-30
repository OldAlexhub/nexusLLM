import { parentPort, workerData as input } from "node:worker_threads";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
const safeCell = (value) =>
  typeof value === "string" &&
  /^[\s]*[=+@-]/.test(value) &&
  !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(value.trim())
    ? `'${value}`
    : (value ?? "");
try {
  let content;
  if (input.format === "pdf") {
    const { default: PDFDocument } = await import("pdfkit");
    const doc = new PDFDocument({
      size: "A4",
      margin: 48,
      info: { Title: input.title, Author: "Nexus LLM" },
    });
    const chunks = [];
    let size = 0;
    const finished = new Promise((resolve, reject) => {
      doc.on("data", (c) => {
        size += c.length;
        if (size > 10 * 1024 ** 2) {
          doc.destroy();
          reject(new Error("PDF exceeds 10 MB."));
        } else chunks.push(c);
      });
      doc.on("error", reject);
      doc.on("end", () => resolve(Buffer.concat(chunks)));
    });
    const font = join(
      dirname(
        createRequire(import.meta.url).resolve("pdfjs-dist/package.json"),
      ),
      "standard_fonts",
      "LiberationSans-Regular.ttf",
    );
    doc.font(font).fontSize(20).text(input.title).moveDown();
    doc.fontSize(10).text(input.text, { lineGap: 3 });
    if (input.rows?.length)
      for (const row of input.rows) {
        doc
          .moveDown(0.3)
          .text(row.map((v) => v ?? "").join("  |  "), { lineGap: 2 });
      }
    doc.end();
    content = await finished;
  } else if (input.format === "docx") {
    const {
      Document,
      Packer,
      Paragraph,
      HeadingLevel,
      Table,
      TableRow,
      TableCell,
    } = await import("docx");
    const children = [
      new Paragraph({ text: input.title, heading: HeadingLevel.TITLE }),
      ...input.text.split("\n").map((text) => new Paragraph(text)),
    ];
    if (input.rows?.length)
      children.push(
        new Table({
          rows: input.rows.map(
            (row) =>
              new TableRow({
                children: row.map(
                  (v) =>
                    new TableCell({
                      children: [new Paragraph(String(v ?? ""))],
                    }),
                ),
              }),
          ),
        }),
      );
    content = await Packer.toBuffer(
      new Document({
        creator: "Nexus LLM",
        title: input.title,
        sections: [{ children }],
      }),
    );
  } else if (input.format === "xlsx") {
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Nexus LLM";
    const sheet = workbook.addWorksheet("Report");
    sheet.addRows(
      (input.rows?.length
        ? input.rows
        : [[input.title], ...input.text.split("\n").map((line) => [line])]
      ).map((row) => row.map(safeCell)),
    );
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.columns.forEach((c) => (c.width = 24));
    content = Buffer.from(await workbook.xlsx.writeBuffer());
  } else if (input.format === "pptx") {
    const { default: PptxGenJS } = await import("pptxgenjs");
    const pptx = new PptxGenJS();
    pptx.layout = "LAYOUT_WIDE";
    pptx.author = "Nexus LLM";
    pptx.title = input.title;
    const lines = input.text.split("\n");
    const pages = [];
    let part = "";
    for (const line of lines) {
      if (part.length + line.length > 1100) {
        pages.push(part);
        part = "";
      }
      for (let i = 0; i < line.length; i += 1000) {
        const s = line.slice(i, i + 1000);
        if (part.length + s.length > 1100) {
          pages.push(part);
          part = "";
        }
        part += s + "\n";
      }
    }
    if (part.trim()) pages.push(part);
    if (!pages.length) pages.push(input.title);
    if (pages.length > 30)
      throw new Error(
        "Presentations are limited to 30 slides. Shorten the report.",
      );
    for (const [i, text] of pages.entries()) {
      const slide = pptx.addSlide();
      slide.background = { color: "F7FAFA" };
      slide.addText(input.title, {
        x: 0.6,
        y: 0.4,
        w: 12.1,
        h: 0.6,
        fontSize: 26,
        bold: true,
        color: "17474D",
        breakLine: false,
      });
      slide.addText(text, {
        x: 0.65,
        y: 1.3,
        w: 12,
        h: 5.4,
        fontSize: 16,
        color: "233B40",
        breakLine: false,
        fit: "shrink",
        valign: "top",
      });
      slide.addText(`${i + 1} / ${pages.length}`, {
        x: 11.7,
        y: 7,
        w: 1,
        h: 0.25,
        fontSize: 10,
        color: "657A80",
      });
    }
    content = Buffer.from(await pptx.write({ outputType: "nodebuffer" }));
  } else if (input.format === "csv") {
    const rows = input.rows?.length
      ? input.rows
      : [[input.title], ...input.text.split("\n").map((s) => [s])];
    content = Buffer.from(
      rows
        .map((row) =>
          row
            .map((v) => `"${String(safeCell(v)).replace(/"/g, '""')}"`)
            .join(","),
        )
        .join("\r\n") + "\r\n",
    );
  } else if (input.format === "json") {
    if (input.rows)
      content = Buffer.from(
        JSON.stringify(
          { title: input.title, text: input.text, rows: input.rows },
          null,
          2,
        ),
      );
    else {
      JSON.parse(input.text);
      content = Buffer.from(input.text);
    }
  } else content = Buffer.from(input.text);
  if (content.length > 10 * 1024 ** 2)
    throw new Error("The generated file exceeds 10 MB.");
  parentPort.postMessage({ content });
} catch (error) {
  parentPort.postMessage({
    error: error instanceof Error ? error.message : "File creation failed.",
  });
}
