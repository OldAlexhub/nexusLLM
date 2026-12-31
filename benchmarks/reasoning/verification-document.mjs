import PDFDocument from "pdfkit";
import { writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { testContext } from "../../tests/helpers.ts";
import { reconcileSources } from "../../apps/server/src/modules/reasoning/evidence.ts";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw Error("Use disposable PostgreSQL");
const filename = "Cedar Day Service Rate Schedule 2030.pdf";
const clauses = [
  "Per Trip Core Rate $21.35.",
  "Per Trip Incentive $8.24.",
  "Per Trip Bonus Rate $31.87.",
  "100%-98%: $8.25 above the core rate.",
  "97.99%-90.01%: $7.03 above the core rate.",
  "90%-80.01%: $6.41 above the core rate.",
  "80%: $5.67 above the core rate.",
  "79.99% and below: core rate only, $21.35.",
  "The bonus requires all contracted core hours.",
  "Only trips on the sixth day receive the bonus.",
  "Amendment effective 2030-07-01.",
  "Exception: holiday trips excluded.",
];
const pages = [
  clauses.slice(0, 3),
  clauses.slice(3, 8),
  clauses.slice(8, 10),
  clauses.slice(10),
];
const pdf = new PDFDocument(),
  parts = [];
pdf.on("data", (part) => parts.push(part));
const done = new Promise((resolve) =>
  pdf.on("end", () => resolve(Buffer.concat(parts))),
);
for (const [i, p] of pages.entries()) {
  if (i) pdf.addPage();
  pdf.text(p.join("\n"));
}
pdf.end();
const env = await testContext();
try {
  const { ctx } = env,
    t = (await ctx.tenants.create("Document assessment")).id,
    u = (
      await ctx.identity.createUser({
        username: "reader",
        displayName: "Test",
        password: randomBytes(24).toString("hex"),
        platformRole: "owner",
      })
    ).id;
  const kb = (await ctx.knowledge.create(t, "Cedar")).id;
  ctx.jobs.start(25);
  const id = (
    await ctx.knowledge.addDocument(t, kb, {
      filename,
      mime: "application/pdf",
      data: await done,
    })
  ).document.id;
  const deadline = AbortSignal.timeout(30000);
  while ((await ctx.knowledge.document(t, id)).status !== "indexed") {
    deadline.throwIfAborted();
    await new Promise((r) => setTimeout(r, 100));
  }
  const query = "Check the rates and conflicts in " + filename;
  const runs = [];
  for (let i = 0; i < 5; i++) {
    const c = await ctx.chat.createConversation(t, u, {});
    const start = performance.now();
    let text = "",
      citations = [],
      status,
      usage;
    for await (const e of ctx.chat.studioSend({
      tenantId: t,
      userId: u,
      conversationId: c.id,
      content: query,
      agentConfig: null,
      kbIds: [kb],
      routingMode: "deep",
      signal: deadline,
    })) {
      if (e.event === "delta") text += e.data.text;
      if (e.event === "done") {
        ({ citations, status, usage } = e.data);
      }
    }
    const totalMs = performance.now() - start;
    const raw = performance.now(),
      source = await ctx.knowledge.readNamedSource(t, [kb], query, deadline);
    const extracted = performance.now();
    const report = reconcileSources(
      source.hits.map((h) => ({
        id: h.documentId,
        title: h.title,
        text: h.text,
      })),
      true,
    );
    const verificationMs = performance.now() - extracted;
    const values = clauses.join(" ").match(/\d+\.\d+/g);
    const r = {
      totalMs,
      independentExtractionMs: extracted - raw,
      independentVerificationMs: verificationMs,
      generationMs: 0,
      repairMs: 0,
      extracted: clauses.filter((v) =>
        source.hits.some((h) => h.text.includes(v)),
      ).length,
      required: clauses.length,
      cited: citations.length,
      accurate: citations.filter(
        (c) =>
          c.documentId === id &&
          source.hits.some(
            (h) =>
              h.text.includes(c.excerpt) && c.section.startsWith(h.heading),
          ),
      ).length,
      complete: clauses.filter((v) => text.includes(v)).length,
      precise: values.filter((v) => text.includes(v)).length,
      values: values.length,
      conflict: report.conflict && text.includes("headline incentive"),
      status,
    };
    if (
      usage?.completion_tokens ||
      !r.cited ||
      !r.conflict ||
      r.complete !== r.required ||
      r.cited !== r.accurate ||
      r.values !== r.precise
    )
      throw Error(JSON.stringify(r));
    runs.push(r);
  }
  writeFileSync(
    "benchmarks/results/phase3-document.json",
    JSON.stringify(runs, null, 2) + "\n",
  );
  console.log(runs[0]);
} finally {
  await env.cleanup();
}
