import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { StudioRuntimes } from "../../apps/server/src/modules/skills/studio-runtime.ts";
import { fixture } from "./fixture.mjs";
const f = await fixture({
  NXLLM_RAM_BUDGET_MB: "6656",
  NXLLM_MAX_THREADS: "4",
});
const runtime = new StudioRuntimes(".nxllm-dev/runtime", ".nxllm-dev/models");
f.ctx.assignments.ctx.studioRuntimes = runtime;
const results = [];
try {
  for (const language of ["python", "r", "ocr"]) {
    try {
      const kind = language === "ocr" ? "ocr" : "science";
      if (!runtime.describe(kind).ready)
        throw Error(kind + " assets unavailable");
      let s = { ...f.spec, objective: "Compare transit performance", language };
      if (kind === "ocr") {
        const canvas = createCanvas(1100, 400),
          pen = canvas.getContext("2d");
        pen.fillStyle = "white";
        pen.fillRect(0, 0, 1100, 400);
        pen.fillStyle = "black";
        pen.font = "bold 62px Arial";
        pen.fillText("NEXUS LOCAL OCR TEST", 40, 100);
        pen.fillText("Invoice total 125.50 USD", 40, 210);
        const id = await f.add("invoice.png", canvas.toBuffer("image/png"));
        s = {
          conversationId: f.c,
          objective: "Run OCR and extract text for review",
          files: [id],
          ocr: true,
        };
      }
      const x = await f.until(
        (await f.create(s)).id,
        kind === "ocr" ? "partially completed" : "completed",
        90000,
      );
      const result = x.data.nodes.find((n) => n.tool === kind);
      assert.match(
        result.result.text,
        kind === "ocr" ? /125\.50/ : /shape 4 9/,
      );
      results.push({
        language,
        ms: result.ms,
        check: result.result.check,
        status: x.status,
        excerpt: result.result.text.slice(0, 150),
      });
    } catch (e) {
      results.push({ language, error: String(e).slice(0, 500) });
      process.exitCode = 1;
    }
  }
} finally {
  await f.env.cleanup();
  writeFileSync(
    "benchmarks/results/tasks-runtimes.json",
    JSON.stringify(results, null, 2),
  );
  console.log(results);
}
