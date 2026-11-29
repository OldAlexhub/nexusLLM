#!/usr/bin/env node
// Does upstream's default CPU weight repacking (--repack, on by default) add private memory on top of the mmap'd
// file, and what does it buy in speed? Runs nexus-trace --no-trace alternately with and without --no-repack
// (ABAB order to expose cache-state effects) and records peak private bytes, working set, speed and output hash.
// Usage: node benchmarks/repack-memory.mjs --bin <engine bin> --model <gguf> --prompt-file <rendered prompt> [--gen 96] [--threads 16] [--pairs 2]
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { environment, storageInfo, preflight, startSampler } from "./lib/system.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const a = process.argv.slice(2);
const opt = (k, d) => (a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d);
const GB = 1024 ** 3;
const MB = 1024 ** 2;
const bin = join(resolve(opt("bin")), process.platform === "win32" ? "nexus-trace.exe" : "nexus-trace");
const model = resolve(opt("model"));
const prompt = resolve(opt("prompt-file"));
const pf = preflight({ requiredBytes: statSync(model).size + 1.5 * GB, reserveBytes: Number(opt("reserve-gb", "2")) * GB });
console.log(`preflight: available ${(pf.memory.availableBytes / GB).toFixed(1)} GB, CPU busy ${pf.cpuBusyPercent.toFixed(0)}%`);
if (!pf.ok) {
  console.error(`REFUSED: ${pf.problems.join("; ")}`);
  process.exit(3);
}

const run = (extra) =>
  new Promise((res) => {
    const p = spawn(bin, ["-m", model, "--prompt-file", prompt, "--no-trace", "-n", opt("gen", "96"), "-t", opt("threads", "16"), "-tb", opt("threads", "16"), "-c", opt("ctx", "4096"), ...extra], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let aborted = null;
    const s = startSampler({ pid: p.pid, onAbort: (w) => ((aborted = w), p.kill()) });
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("exit", async (code) => {
      const r = await s.stop();
      const line = out.split("\n").find((l) => l.startsWith("{"));
      const sum = line ? JSON.parse(line) : null;
      // Windows stderr turns "\n" into "\r\n"; a missing marker yields null (never an empty-string hash that compares equal).
      const text = err.split(/--- generated text ---\r?\n/)[1];
      res({ repack: !extra.includes("--no-repack"), code, aborted, decodeTps: sum?.decode_tps ?? null, prefillTps: sum?.prefill_tps ?? null, resources: r, outputSha256: text ? createHash("sha256").update(text).digest("hex") : null });
    });
  });

const rows = [];
for (let i = 0; i < Number(opt("pairs", "2")); i++) for (const extra of [[], ["--no-repack"]]) rows.push(await run(extra));
for (const r of rows)
  console.log(`${r.repack ? "repack on " : "repack off"}  decode ${r.decodeTps?.toFixed(2)} tok/s  prefill ${r.prefillTps?.toFixed(0)} tok/s  peak private ${(r.resources.procPeakPrivateBytes / MB).toFixed(0)} MB  peak WS ${(r.resources.procPeakWorkingSetBytes / MB).toFixed(0)} MB  private WS ${(r.resources.procPeakWorkingSetPrivateBytes / MB).toFixed(0)} MB  min available ${(r.resources.systemMinAvailableBytes / GB).toFixed(1)} GB  out ${r.outputSha256.slice(0, 12)}${r.aborted ? `  ABORTED ${r.aborted}` : ""}`);
mkdirSync(join(root, "benchmarks", "results"), { recursive: true });
const file = join(root, "benchmarks", "results", `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${opt("label", "repack-memory")}.json`);
writeFileSync(file, JSON.stringify({ environment: environment({ storage: storageInfo(model), model: basename(model) }), preflight: pf, rows }, null, 2));
console.log(`saved ${file}`);
