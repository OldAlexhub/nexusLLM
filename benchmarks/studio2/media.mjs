import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";
import PDFDocument from "pdfkit";
import { StudioRuntimes } from "../../apps/server/src/modules/skills/studio-runtime.ts";
import { localMedia } from "../../apps/server/src/modules/skills/media.ts";
import { Engine } from "../../apps/server/src/modules/engine/index.ts";
import { silentLogger } from "../../apps/server/src/modules/shared/index.ts";
const root = path.resolve(".nxllm-dev/studio2-acceptance");
await fs.mkdir(root, { recursive: true });
const vulkan = process.argv.includes("--vulkan");
if (vulkan) delete process.env.NXLLM_LLAMA_SERVER;
else
  process.env.NXLLM_LLAMA_SERVER = path.resolve(
    ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
const engine = new Engine(
  {
    runtimeDir: path.resolve(".nxllm-dev/runtime"),
    limits: { ramBudgetMb: 8192, maxThreads: 4, idleUnloadMinutes: 5 },
  },
  { get: async (k, d) => d },
  silentLogger,
);
const ctx = {
  engine,
  studioRuntimes: new StudioRuntimes(".nxllm-dev/runtime", ".nxllm-dev/models"),
};
const canvas = createCanvas(1200, 480),
  c = canvas.getContext("2d");
c.fillStyle = "white";
c.fillRect(0, 0, 1200, 480);
c.fillStyle = "black";
c.font = "bold 56px Arial";
c.fillText("NEXUS LOCAL OCR TEST", 40, 90);
c.font = "48px Arial";
c.fillText("Invoice total: 125.50 USD", 40, 180);
c.font = "60px Arial";
c.direction = "rtl";
c.fillText("مرحبا بالعالم", 1100, 300);
const png = canvas.toBuffer("image/png");
await fs.writeFile(path.join(root, "ocr.png"), png);
const chunks = [];
const doc = new PDFDocument({ size: [600, 240], margin: 0 });
doc.on("data", (x) => chunks.push(x));
const ended = new Promise((r) => doc.on("end", r));
doc.image(png, 0, 0, { width: 600, height: 240 });
doc.end();
await ended;
const pdf = Buffer.concat(chunks);
await fs.writeFile(path.join(root, "scan.pdf"), pdf);
const evidence = {
  at: new Date().toISOString(),
  scope:
    "Real local media runtimes with shared engine admission and Windows Job limits; browser/API integration tested separately",
  results: {},
};
function record(name, r) {
  evidence.results[name] = {
    text: r.text,
    durationMs: r.durationMs,
    peakMemoryBytes: r.peakMemoryBytes,
    ...(r.acceleration
      ? { acceleration: r.acceleration, device: r.device }
      : {}),
    ...(r.pages ? { pages: r.pages } : {}),
    ...(r.audio ? { audioBytes: r.audio.length } : {}),
  };
  console.log(name, JSON.stringify(evidence.results[name]));
}
try {
  const image = await localMedia(
    ctx,
    "ocr",
    { content: png, filename: "ocr.png" },
    AbortSignal.timeout(200000),
  );
  record("imageOcr", image);
  assert.match(image.text, /NEXUS/i);
  assert.match(image.text, /125/);
  const scan = await localMedia(
    ctx,
    "ocr",
    { content: pdf, filename: "scan.pdf" },
    AbortSignal.timeout(200000),
  );
  record("scanOcr", scan);
  assert.match(scan.text, /NEXUS/i);
  const spoken = await localMedia(
    ctx,
    "speak",
    {
      text: "Hello. I am Nexus. I can help you analyze documents and answer questions.",
    },
    AbortSignal.timeout(150000),
  );
  record("speech", spoken);
  await fs.writeFile(path.join(root, "speech.wav"), spoken.audio);
  const wav = spoken.audio;
  let rate = 0,
    samples;
  for (let p = 12; p + 8 <= wav.length;) {
    const id = wav.toString("ascii", p, p + 4),
      size = wav.readUInt32LE(p + 4);
    p += 8;
    if (id === "fmt ") rate = wav.readUInt32LE(p + 4);
    if (id === "data") samples = wav.subarray(p, p + size);
    p += size + (size % 2);
  }
  const count = Math.floor(((samples.length / 2) * 16000) / rate),
    normalized = Buffer.alloc(44 + count * 2);
  normalized.write("RIFF");
  normalized.writeUInt32LE(normalized.length - 8, 4);
  normalized.write("WAVEfmt ", 8);
  normalized.writeUInt32LE(16, 16);
  normalized.writeUInt16LE(1, 20);
  normalized.writeUInt16LE(1, 22);
  normalized.writeUInt32LE(16000, 24);
  normalized.writeUInt32LE(32000, 28);
  normalized.writeUInt16LE(2, 32);
  normalized.writeUInt16LE(16, 34);
  normalized.write("data", 36);
  normalized.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++)
    normalized.writeInt16LE(
      samples.readInt16LE(
        Math.min(samples.length / 2 - 1, Math.floor((i * rate) / 16000)) * 2,
      ),
      44 + i * 2,
    );
  await fs.writeFile(path.join(root, "recording.wav"), normalized);
  const transcript = await localMedia(
    ctx,
    "transcribe",
    { content: normalized, filename: "recording.wav", language: "en" },
    AbortSignal.timeout(150000),
  );
  record("transcription", transcript);
  assert.match(transcript.text, /Nexus/i);
  assert.match(transcript.text, /documents/i);
  c.direction = "ltr";
  c.fillStyle = "white";
  c.fillRect(0, 0, 1200, 480);
  c.fillStyle = "red";
  c.fillRect(100, 80, 300, 300);
  c.fillStyle = "blue";
  c.beginPath();
  c.arc(800, 240, 150, 0, Math.PI * 2);
  c.fill();
  const shapes = canvas.toBuffer("image/png");
  await fs.writeFile(path.join(root, "shapes.png"), shapes);
  const vision = await localMedia(
    ctx,
    "vision",
    {
      content: shapes,
      filename: "shapes.png",
      question: "Name the two colored shapes in this image.",
      acceleration: vulkan ? "vulkan" : "cpu",
    },
    AbortSignal.timeout(150000),
  );
  record("vision", vision);
  evidence.visionCorrect =
    /red.*square/i.test(vision.text) && /blue.*circle/i.test(vision.text);
  evidence.arabicRecognized = /مرحبا/.test(image.text);
  evidence.complete = true;
} catch (e) {
  evidence.error = String(e.stack ?? e);
  console.error(evidence.error);
  process.exitCode = 1;
} finally {
  await engine.pool.stopAll();
  await fs.writeFile(
    path.join(
      root,
      vulkan ? "media-vulkan-evidence.json" : "media-evidence.json",
    ),
    JSON.stringify(evidence, null, 2),
  );
}
