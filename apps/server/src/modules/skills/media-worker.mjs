// Fixed parser/OCR code; inputs are data, never evaluated. Parent imposes Windows Job limits.
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import {
  createCanvas,
  loadImage,
  DOMMatrix,
  ImageData,
  Path2D,
} from "@napi-rs/canvas";
const require = createRequire(import.meta.url);
const input = JSON.parse(await fs.readFile(process.argv[2], "utf8"));
const data = await fs.readFile(input.path);
const limit = (w, h) => {
  if (
    !Number.isFinite(w) ||
    !Number.isFinite(h) ||
    w < 1 ||
    h < 1 ||
    w * h > 16000000 ||
    w > 12000 ||
    h > 12000
  )
    throw Error("Image exceeds 16 million pixels or 12,000 pixels per side.");
};
async function raster() {
  const image = await loadImage(data);
  limit(image.width, image.height);
  const scale = Math.min(1, 2400 / Math.max(image.width, image.height));
  const canvas = createCanvas(
    Math.ceil(image.width * scale),
    Math.ceil(image.height * scale),
  );
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toBuffer("image/png");
}
try {
  if (input.operation === "normalize") {
    await fs.writeFile(input.output, await raster());
    console.log(JSON.stringify({ ok: true }));
  } else {
    const { createWorker } = await import("tesseract.js");
    const worker = await createWorker(
      input.language === "eng"
        ? "eng"
        : input.language === "ara"
          ? "ara"
          : "eng+ara",
      1,
      {
        langPath: input.models,
        gzip: false,
        cacheMethod: "none",
        logger: () => {},
        errorHandler: () => {},
      },
    );
    const results = [];
    const recognize = async (bytes, page) => {
      const { data } = await worker.recognize(bytes);
      if (data.text.length > 100000) throw Error("OCR output too large");
      results.push({ page, text: data.text, confidence: data.confidence });
    };
    try {
      if (input.pdf) {
        globalThis.DOMMatrix = DOMMatrix;
        globalThis.ImageData = ImageData;
        globalThis.Path2D = Path2D;
        const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const pdfRoot = path.dirname(
          require.resolve("pdfjs-dist/package.json"),
        );
        const task = getDocument({
          data: new Uint8Array(data),
          isEvalSupported: false,
          useWorkerFetch: false,
          useSystemFonts: false,
          standardFontDataUrl:
            path.join(pdfRoot, "standard_fonts").replaceAll("\\", "/") + "/",
          wasmUrl: path.join(pdfRoot, "wasm").replaceAll("\\", "/") + "/",
        });
        const doc = await task.promise;
        try {
          if (doc.numPages > 10)
            throw Error(
              "Scan OCR is limited to ten pages per request. Split this PDF.",
            );
          for (let n = 1; n <= doc.numPages; n++) {
            const page = await doc.getPage(n),
              original = page.getViewport({ scale: 1 });
            const scale = Math.min(
                2,
                2400 / Math.max(original.width, original.height),
              ),
              v = page.getViewport({ scale });
            limit(v.width, v.height);
            const canvas = createCanvas(
              Math.ceil(v.width),
              Math.ceil(v.height),
            );
            await page.render({
              canvas,
              canvasContext: canvas.getContext("2d"),
              viewport: v,
            }).promise;
            await recognize(canvas.toBuffer("image/png"), n);
            page.cleanup();
          }
        } finally {
          await task.destroy();
        }
      } else await recognize(await raster(), 1);
    } finally {
      await worker.terminate();
    }
    console.log(
      "NEXUS_MEDIA_RESULT " +
        JSON.stringify({
          pages: results,
          text: results.map((x) => `Page ${x.page}\n${x.text}`).join("\n\n"),
        }),
    );
  }
} catch (e) {
  console.error(String(e?.message ?? e));
  process.exitCode = 1;
}
