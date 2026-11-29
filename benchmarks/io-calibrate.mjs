#!/usr/bin/env node
// Bounded read-only calibration; never runs concurrently with inference in the research workflow.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, writeFileSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { environment, storageInfo, preflight, startSampler, stats } from "./lib/system.mjs";
const a = process.argv.slice(2);
const opt = (key, def) => a.includes(`--${key}`) ? a[a.indexOf(`--${key}`) + 1] : def;
const file = resolve(opt("file")), bin = resolve(opt("bin"));
const seconds = Number(opt("seconds", 1)), repeats = Number(opt("repeats", 3));
const sizes = opt("sizes", "65536,1179648,4194304").split(",").map(Number);
if (!Number.isFinite(seconds) || seconds < 0.1 || seconds > 3 || !Number.isInteger(repeats) || repeats < 1 || repeats > 5 || !sizes.length || sizes.length > 4 || sizes.some((s) => !Number.isInteger(s) || s < 4096 || s > 4194304)) throw new Error("invalid calibration bounds");
const report = { environment: environment({ storage: storageInfo(file) }), file: basename(file), fileBytes: statSync(file).size, queueDepth: 1, rows: [], summaries: [], status: "running" };
const save = () => { if (opt("json")) writeFileSync(opt("json"), JSON.stringify(report, null, 2)); };
report.initialPreflight = preflight({ requiredBytes: 128 * 1024 ** 2, diskPath: dirname(file) });
if (!report.initialPreflight.ok) { report.status = "refused"; save(); throw new Error(report.initialPreflight.problems.join("; ")); }
const fileHash = createHash("sha256");
for await (const chunk of createReadStream(file)) fileHash.update(chunk);
report.fileSha256 = fileHash.digest("hex");
if (opt("sha256") && report.fileSha256 !== opt("sha256")) { report.status = "refused"; save(); throw new Error("Calibration file checksum mismatch"); }
report.binarySha256 = createHash("sha256").update(readFileSync(bin)).digest("hex");
report.fileVerification = "Full source SHA-256 before calibration; device caches may be warm";
save();
for (const size of sizes) for (let repeat = 0; repeat < repeats; repeat++) {
  const check = preflight({ requiredBytes: 128 * 1024 ** 2, diskPath: dirname(file) });
  if (!check.ok) { report.status = "refused"; report.preflight = check; save(); throw new Error(check.problems.join("; ")); }
  const r = await new Promise((resolveRun, reject) => {
    const p = spawn(bin, [file, "unbuffered", String(size), "1", String(seconds), String(1234 + repeat)], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "", aborted = false;
    const sampler = startSampler({ pid: p.pid, onAbort: () => { aborted = true; p.kill(); } });
    const timeout = setTimeout(() => { aborted = true; p.kill(); }, 15000);
    p.stdout.on("data", (b) => { out += b; }); p.stderr.on("data", (b) => { err += b; });
    p.on("error", async (e) => { clearTimeout(timeout); await sampler.stop(); reject(e); });
    p.on("close", async (code) => {
      clearTimeout(timeout); const resources = await sampler.stop();
      try {
        if (code !== 0 || aborted) throw new Error(`calibration failed: ${err}`);
        const raw = JSON.parse(out);
        if (!raw.reads || !raw.seconds || !raw.mb_per_s) throw new Error("empty I/O run");
        resolveRun({ ...raw, repeat, preflight: check, resources });
      } catch (e) { reject(e); }
    });
  });
  report.rows.push(r); save();
}
report.summaries = sizes.map((size) => ({ readBytes: size, bandwidthMBs: stats(report.rows.filter((r) => r.read_bytes === size).map((r) => r.mb_per_s)), latencyP50Ms: stats(report.rows.filter((r) => r.read_bytes === size).map((r) => r.lat_ms_p50)) }));
// Fit service_ms = fixed_latency_ms + bytes / bandwidth, avoiding double-counting latency in effective MB/s.
const points = sizes.map((size) => ({ x: size, y: stats(report.rows.filter((r) => r.read_bytes === size).map((r) => r.seconds * 1000 / r.reads)).mean }));
const mx = points.reduce((s, p) => s + p.x, 0) / points.length, my = points.reduce((s, p) => s + p.y, 0) / points.length;
const variance = points.reduce((s, p) => s + (p.x - mx) ** 2, 0);
const slope = variance ? points.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / variance : NaN;
const intercept = my - slope * mx;
report.serviceModel = { kind: "QD1 linear fit of per-read elapsed time; includes tool overhead and device effects", usable: slope > 0 && intercept >= 0,
  bandwidthMBs: slope > 0 ? 0.001 / slope : null, latencyMs: Number.isFinite(intercept) ? intercept : null,
  residualMs: points.map((p) => p.y - (intercept + slope * p.x)) };
report.status = "complete"; save();
console.log(JSON.stringify(report.summaries, null, 2));
