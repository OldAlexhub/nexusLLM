import { expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import ExcelJS from "exceljs";
import {
  delimitedSummary,
  extractDocument,
  parseDocument,
} from "../../apps/server/src/modules/knowledge/parse";

it("counts complete CSV/TSV data including duplicates, blanks and quoted multiline fields", () => {
  const csv = Buffer.from(
    '\uFEFFTag,Location,Note\r\nA,North,"one, two"\r\nA,North,"one, two"\r\nB,,"two\r\nlines"\r\nC,South,"say ""yes"""\r\nD,West,extra,unexpected\r\n',
  );
  const summary = delimitedSummary("tags.csv", csv)!;
  expect(summary).toContain("5 data rows (header excluded), 3 columns");
  expect(summary).toContain("1 exact duplicate row(s)");
  expect(summary).toContain("1 row(s) have a different field count");
  expect(summary).toContain('"Location": 1 missing; 3 distinct');
  expect(summary).toContain('"North" (2)');
  expect(summary).toContain('"one, two" (2)');
  expect(summary).toContain("two\\nlines");
  expect(
    delimitedSummary(
      "tags.tsv",
      Buffer.from("Tag\tStatus\nA\tActive\nB\tActive\n"),
    ),
  ).toContain('"Active" (2)');
  expect(delimitedSummary("note.txt", Buffer.from("hello"))).toBeNull();
  expect(() =>
    parseDocument("bad.csv", Buffer.from('A,B\n"never closed,b')),
  ).toThrow(/unclosed/);
  expect(() =>
    parseDocument("bad.csv", Buffer.from('A,B\n"closed"extra,b')),
  ).toThrow(/Unexpected text/);
});

it("bounds wide CSV summaries while retaining exact whole-file counts", () => {
  const header = Array.from({ length: 12 }, (_, i) => `Column${i}`);
  const row = Array.from({ length: 12 }, () => "x".repeat(300));
  const summary = delimitedSummary(
    "wide.csv",
    Buffer.from([header.join(","), row.join(","), row.join(",")].join("\n")),
  )!;
  expect(summary.length).toBeLessThan(2200);
  expect(summary).toContain("2 data rows (header excluded), 12 columns");
  expect(summary).toContain("first 8 of 12 columns only");
});

it("bounds simultaneous document parser workers and accepts new work after they finish", async () => {
  const bytes = Buffer.from(
    zipSync({
      "[Content_Types].xml": strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
      ),
      "word/document.xml": strToU8(
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Bounded parser fixture.</w:t></w:r></w:p></w:body></w:document>',
      ),
    }),
  );
  const results = await Promise.allSettled(
    Array.from({ length: 4 }, () => extractDocument("fixture.docx", bytes)),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
  expect(results.filter((r) => r.status === "rejected")).toHaveLength(2);
  expect((await extractDocument("fixture.docx", bytes)).text).toContain(
    "Bounded parser fixture",
  );
});

it("extracts DOCX text without rendering or running embedded content", async () => {
  const bytes = zipSync({
    "[Content_Types].xml": strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    ),
    "word/document.xml": strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Refunds are available for thirty days.</w:t></w:r></w:p></w:body></w:document>',
    ),
  });
  expect(
    (await extractDocument("policy.docx", Buffer.from(bytes))).text,
  ).toContain("thirty days");
});

it("extracts workbook sheets and cached cell values", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Products");
  sheet.addRow(["Product", "Price"]);
  sheet.addRow(["Local AI", 42]);
  const buffer = await workbook.xlsx.writeBuffer();
  const parsed = await extractDocument("catalog.xlsx", Buffer.from(buffer));
  expect(parsed.text).toContain("Products");
  expect(parsed.text).toContain("Local AI");
  expect(parsed.text).toContain("42");
});

it("extracts searchable PDF text and rejects malformed binary files", async () => {
  const content = "BT /F1 12 Tf 50 150 Td (Refund policy thirty days) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const start = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((offset) => String(offset).padStart(10, "0") + " 00000 n ")
    .join(
      "\n",
    )}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  expect(
    (await extractDocument("policy.pdf", Buffer.from(pdf))).text,
  ).toContain("Refund policy thirty days");
  await expect(
    extractDocument("broken.docx", Buffer.from("not a zip")),
  ).rejects.toThrow();
});
