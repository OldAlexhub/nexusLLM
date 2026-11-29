import { expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import ExcelJS from "exceljs";
import { extractDocument } from "../../apps/server/src/modules/knowledge/parse";

it("bounds simultaneous document parser workers and accepts new work after they finish",async()=>{
 const bytes=Buffer.from(zipSync({"[Content_Types].xml":strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),"word/document.xml":strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Bounded parser fixture.</w:t></w:r></w:p></w:body></w:document>')}));
 const results=await Promise.allSettled(Array.from({length:4},()=>extractDocument("fixture.docx",bytes)));
 expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(2);
 expect(results.filter(r=>r.status==='rejected')).toHaveLength(2);
 expect((await extractDocument("fixture.docx",bytes)).text).toContain("Bounded parser fixture");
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
