// Portable immutable trace bundles: keep model weights and full logits local, publish routing plus provenance.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { parseTrace } from "./analyze.mjs";

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const traceBytes = (path) => path.endsWith(".gz") ? gunzipSync(readFileSync(path), { maxOutputLength: 256 * 1024 * 1024 }) : readFileSync(path);
export const traceFiles = (dir, firstRepeatOnly = false) => readdirSync(dir).filter((f) => /\.nxtr(?:\.gz)?$/.test(f) && (!firstRepeatOnly || !/\.r\d+\.nxtr/.test(f) || /\.r0\.nxtr/.test(f))).sort();
export const traceId = (file) => file.replace(/(?:\.r\d+)?\.nxtr(?:\.gz)?$/, "");

export function validateBundle(dir, modelSha256) {
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  if (!modelSha256 || manifest.environment.modelSha256 !== modelSha256) throw new Error("bundle/model checksum mismatch");
  const files = traceFiles(dir);
  if (files.length !== manifest.entries.length) throw new Error("bundle file count mismatch");
  for (const entry of manifest.entries) {
    if (!files.includes(entry.filename) || sha256(traceBytes(join(dir, entry.filename))) !== entry.sha256 || sha256(readFileSync(join(dir, `${entry.id}.prompt.txt`))) !== entry.promptSha256) throw new Error(`bundle integrity failure: ${entry.id}`);
  }
  return manifest;
}

export function validateSplit(tune, heldout) {
  if (!tune.length || !heldout.length) throw new Error("empty dataset split");
  for (const h of heldout) if (tune.some((t) => h.id === t.id || h.sha256 === t.sha256 || (h.promptSha256 && h.promptSha256 === t.promptSha256))) throw new Error(`overlapping dataset: ${h.id}`);
}

if (process.argv[1]?.endsWith("dataset.mjs")) {
  const [source, destination, reportPath] = process.argv.slice(2);
  if (!source || !destination || !reportPath || resolve(source) === resolve(destination)) throw new Error("usage: dataset.mjs SOURCE DEST COLLECT_REPORT");
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  if (report.status && report.status !== "complete") throw new Error("collection incomplete");
  if (!report.workloads.length || report.workloads.some((w) => !w.sameOutput || !w.correctness?.aToTrace.pass || !w.correctness?.aToB.pass)) throw new Error("collection correctness gate failed");
  mkdirSync(destination, { recursive: true });
  const entries = [];
  for (const name of traceFiles(source, true)) {
    const bytes = traceBytes(join(source, name));
    const tr = parseTrace(bytes), id = traceId(name);
    const r = report.workloads.find((w) => w.id === id && w.repeat === 0);
    if (!r || sha256(bytes) !== r.traceSha256 || tr.actual.filter((a) => a.phase === 1).length !== report.gen * tr.nLayer) throw new Error(`unverified trace ${name}`);
    const filename = `${id}.r0.nxtr.gz`;
    writeFileSync(join(destination, filename), gzipSync(bytes, { level: 9 }));
    const prompt = readFileSync(join(source, `${id}.prompt.txt`));
    if (sha256(prompt) !== r.promptSha256) throw new Error("prompt changed since collection");
    writeFileSync(join(destination, `${id}.prompt.txt`), prompt);
    entries.push({ id, filename, sha256: sha256(bytes), promptSha256: r.promptSha256, category: r.category });
  }
  writeFileSync(join(destination, "manifest.json"), JSON.stringify({ version: 1, sourceReport: basename(reportPath), environment: report.environment, gen: report.gen, threads: report.threads, ctx: report.ctx, repack: report.repack, entries }, null, 2));
  console.log(`bundled ${entries.length} verified first-repeat traces`);
}
