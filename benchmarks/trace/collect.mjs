#!/usr/bin/env node
// E2 trace collection: renders the standard workloads with the model's own chat template (llama-server
// /apply-template), runs nexus-trace on each (prefill + greedy decode, gate-lookahead predictions), measures the
// instrumentation overhead with a matching --no-trace run, and analyses each trace offline.
// Usage: node benchmarks/trace/collect.mjs --bin <engine bin dir> --model <moe.gguf> --label L [--gen 96] [--threads 16]
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { environment, storageInfo, preflight, startSampler } from "../lib/system.mjs";
import { analyze, parseTrace } from "./analyze.mjs";
import { compareLogits, runCheckedSequence } from "./verify.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const a = process.argv.slice(2);
const opt = (k, d) => (a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d);
const bin = resolve(opt("bin"));
const model = resolve(opt("model"));
const label = opt("label", "trace");
if (!/^[a-zA-Z0-9_-]+$/.test(label)) throw new Error("invalid trace label");
const gen = opt("gen", "96");
const threads = opt("threads", "16");
const hook = opt("hook", "full");
if (!["full", "topk"].includes(hook)) throw new Error("invalid hook");
const ctx = opt("ctx", "8192");
const repack = opt("repack", "0");
const repeats = Number(opt("repeats", "3"));
if (!["0", "1"].includes(repack) || !Number.isInteger(repeats) || repeats < 1 || !Number.isInteger(Number(gen)) || Number(gen) < 1) throw new Error("invalid collection options");
// Keep long-context prompts inside the model's trained context (routing beyond it is not representative).
const contextChars = opt("context-chars", null);
const exe = (n) => n === "nexus-trace" && opt("trace-exe") ? resolve(opt("trace-exe")) : join(bin, process.platform === "win32" ? `${n}.exe` : n);
const GB = 1024 ** 3;
const outDir = join(root, ".nxllm-dev", "traces", label);
mkdirSync(outDir, { recursive: true });

const size = statSync(model).size;
const reserveGb = opt("reserve-gb", null);
const pfOptions = { requiredBytes: size * (repack === "1" ? 2 : 1) + 1.5 * GB, diskPath: dirname(model), ...(reserveGb ? { reserveBytes: Number(reserveGb) * GB } : {}) };
const pf = preflight(pfOptions);
console.log(`preflight: available ${(pf.memory.availableBytes / GB).toFixed(1)} GB, CPU busy ${pf.cpuBusyPercent.toFixed(0)}%`);
if (!pf.ok) {
  console.error(`REFUSED: ${pf.problems.join("; ")}`);
  process.exit(3);
}
const modelHasher = createHash("sha256");
for await (const bytes of createReadStream(model)) modelHasher.update(bytes);
const modelSha256 = modelHasher.digest("hex");
if (opt("model-sha256") && modelSha256 !== opt("model-sha256").toLowerCase()) throw new Error("model SHA-256 mismatch");

const freePort = () => new Promise((r) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });

// 1) Render prompts with the model's own template.
const only = opt("only", null)?.split(",");
const w = JSON.parse(readFileSync(resolve(opt("workloads", join(root, "benchmarks", "workloads", "standard.json"))), "utf8")).workloads.filter((x) => !only || only.includes(x.id) || only.includes(x.category)).map((x) => {
  if (!x.contextFile) return x;
  const c = readFileSync(join(root, x.contextFile), "utf8").slice(0, contextChars ? Number(contextChars) : (x.contextChars ?? 20000));
  return { ...x, messages: x.messages.map((m) => ({ ...m, content: m.content.replace("{{CONTEXT}}", c) })) };
});
// Exercise callback microbatch mapping on the longest input before spending time on the short cases.
w.sort((a, b) => b.messages.reduce((n, m) => n + m.content.length, 0) - a.messages.reduce((n, m) => n + m.content.length, 0));
const port = await freePort();
if (!w.length) throw new Error("no workloads selected");
const srv = spawn(exe("llama-server"), ["-m", model, "--host", "127.0.0.1", "--port", String(port), "-c", "512", "-t", "2", "-ngl", "0", "--no-repack", "--no-webui", "--cache-ram", "0"], { windowsHide: true, stdio: "ignore" });
let serverError;
const serverClosed = new Promise((resolveClose) => srv.once("close", resolveClose));
srv.on("error", (e) => { serverError = e; });
const serverSampler = startSampler({ pid: srv.pid, onAbort: (why) => { serverError = new Error(why); srv.kill(); } });
try {
let healthy = false;
for (const deadline = Date.now() + 120000; Date.now() < deadline;) {
  if (serverError || srv.exitCode !== null) throw serverError ?? new Error("template server exited");
  try {
    if ((await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; }
  } catch {
    /* loading */
  }
  await new Promise((r) => setTimeout(r, 200));
}
if (!healthy) throw new Error("template server startup timed out");
for (const x of w) {
  const r = await fetch(`http://127.0.0.1:${port}/apply-template`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: x.messages }), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`template HTTP ${r.status}`);
  x.prompt = (await r.json()).prompt;
  if (typeof x.prompt !== "string" || !x.prompt.length) throw new Error("empty rendered prompt");
  writeFileSync(join(outDir, `${x.id}.prompt.txt`), x.prompt);
}
} finally {
srv.kill();
await serverClosed;
await serverSampler.stop();
}

// 2) Trace each workload; 3) overhead run without the callback.
const runTool = (args) =>
  new Promise((res, reject) => {
    const p = spawn(exe("nexus-trace"), args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let aborted = null;
    const s = startSampler({ pid: p.pid, onAbort: (why) => ((aborted = why), p.kill()) });
    const timeout = setTimeout(() => { aborted = "run timeout"; p.kill(); }, 600000);
    p.on("error", async (e) => { clearTimeout(timeout); await s.stop(); reject(e); });
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err = (err + d).slice(-200000)));
    p.on("close", async (code) => {
      clearTimeout(timeout);
      const resources = await s.stop();
      const line = out.split("\n").find((l) => l.startsWith("{"));
      // Windows stderr turns "\n" into "\r\n"; a missing marker yields null (never an empty-string hash that compares equal).
      const text = err.split(/--- generated text ---\r?\n/)[1];
      try { res({ code, aborted, summary: line ? JSON.parse(line) : null, resources, textSha256: text ? createHash("sha256").update(text).digest("hex") : null, errTail: err.slice(-800) }); }
      catch (e) { reject(e); }
    });
  });

const common = ["-m", model, "-t", threads, "-tb", threads, "-c", ctx, "-n", gen, "-ngl", "0", repack === "1" ? "--repack" : "--no-repack"];
const manifest = JSON.parse(readFileSync(join(root, "workers/inference/engine-manifest.json"), "utf8"));
const report = { label, environment: environment({ storage: storageInfo(model), model: basename(model), modelBytes: size, modelSha256, pinnedCommit: manifest.commit, binarySha256: createHash("sha256").update(readFileSync(exe("nexus-trace"))).digest("hex") }), preflight: pf, gen: Number(gen), threads: Number(threads), repack: Number(repack), ctx: Number(ctx), repeats, workloads: [] };
if (opt("resume-report")) {
  const previous = JSON.parse(readFileSync(resolve(opt("resume-report")), "utf8"));
  for (const key of ["label", "gen", "threads", "repack", "ctx", "repeats"]) if (previous[key] !== report[key]) throw new Error(`resume configuration changed: ${key}`);
  for (const key of ["modelSha256", "binarySha256", "pinnedCommit"]) if (previous.environment[key] !== report.environment[key]) throw new Error(`resume provenance changed: ${key}`);
  if ((previous.hook ?? "full") !== hook) throw new Error("resume hook changed");
  const complete = (r) => r.sameOutput && r.correctness?.aToTrace.pass && r.correctness?.aToB.pass;
  report.workloads = previous.workloads.filter(complete);
  report.interruptions = [...(previous.interruptions ?? []), ...previous.workloads.filter((r) => !complete(r))];
  report.resumedFrom = basename(opt("resume-report"));
  for (const r of report.workloads) {
    const prompt = w.find((x) => x.id === r.id)?.prompt;
    if (!prompt || createHash("sha256").update(prompt).digest("hex") !== r.promptSha256 || createHash("sha256").update(readFileSync(join(outDir, `${r.id}.r${r.repeat}.nxtr`))).digest("hex") !== r.traceSha256) throw new Error("resume artifacts/workloads changed");
  }
}
mkdirSync(join(root, "benchmarks", "results"), { recursive: true });
const file = join(root, "benchmarks", "results", `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${label}.json`);
const checkpoint = () => { writeFileSync(`${file}.tmp`, JSON.stringify(report, null, 2)); renameSync(`${file}.tmp`, file); };
report.command = process.argv.slice(2);
report.hook = hook;
report.status = "running";
checkpoint();
process.on("uncaughtExceptionMonitor", (error) => { report.status = "failed"; report.error = error.message; checkpoint(); });
let failed = false;
for (const x of w) {
 for (let repeat = 0; repeat < repeats; repeat++) {
  if (report.workloads.some((r) => r.id === x.id && r.repeat === repeat)) continue;
  const check = preflight(pfOptions);
  if (!check.ok) { failed = true; report.workloads.push({ id: x.id, repeat, refused: check }); break; }
  const pfile = join(outDir, `${x.id}.prompt.txt`);
  const tfile = join(outDir, `${x.id}.r${repeat}.nxtr`);
  const verify = (tag) => join(outDir, `${x.id}.r${repeat}.${tag}.nxlg`);
  // Order matters (the first run may pay for paging the model in): untraced, traced, untraced again.
  const sequence = await runCheckedSequence(runTool, [
    [...common, "--prompt-file", pfile, "--no-trace", "--verify-out", verify("a")],
    [...common, "--prompt-file", pfile, "--trace-out", tfile, "--hook", hook, ...(hook === "full" ? ["--lookahead"] : []), "--verify-out", verify("traced")],
    [...common, "--prompt-file", pfile, "--no-trace", "--verify-out", verify("b")],
  ], Number(gen));
  if (!sequence.complete) {
    const last = sequence.runs.at(-1);
    console.error(`${x.id}: nexus-trace failed (${last?.code}) ${last?.aborted ?? ""}\n${last?.errTail ?? ""}`);
    failed = true;
    report.workloads.push({ id: x.id, repeat, failedRuns: sequence.runs });
    checkpoint();
    break;
  }
  const [plainA, traced, plainB] = sequence.runs;
  const plain = { ...plainB, summary: { ...plainB.summary, decode_ms: (plainA.summary.decode_ms + plainB.summary.decode_ms) / 2, decode_tps: (plainA.summary.decode_tps + plainB.summary.decode_tps) / 2 } };
  const untracedIdentical = plainA.textSha256 === plainB.textSha256;
  const t = parseTrace(readFileSync(tfile));
  if (t.actual.filter((r) => r.phase === 1).length !== Number(gen) * t.nLayer) throw new Error("incomplete trace");
  const correctness = { aToTrace: compareLogits(readFileSync(verify("a")), readFileSync(verify("traced")), Number(gen)), aToB: compareLogits(readFileSync(verify("a")), readFileSync(verify("b")), Number(gen)) };
  const dec = analyze(t, "decode");
  const pre = analyze(t, "prefill", { simulateCache: false });
  // Identity is only claimed when all three outputs were actually captured.
  const sameOutput = traced.textSha256 !== null && plainA.textSha256 !== null && traced.textSha256 === plain.textSha256 && untracedIdentical;
  const overhead = plain.summary ? traced.summary.decode_ms / plain.summary.decode_ms - 1 : null;
  console.log(`${x.id} (${x.category}): prompt ${traced.summary.prompt_tokens} tok, decode ${traced.summary.decode_tps.toFixed(2)} tok/s traced vs ${plain.summary?.decode_tps.toFixed(2)} untraced (overhead ${(overhead * 100).toFixed(1)}%), output identical: ${sameOutput}`);
  console.log(`   decode: overlap prev token ${(dec.tokenToTokenOverlap * 100).toFixed(1)}%, top-10% share ${(dec.skew.meanTop10Share * 100).toFixed(1)}%, lookahead recall ${dec.lookahead ? (dec.lookahead.recall * 100).toFixed(1) + "%" : "n/a"}, LRU@25% ${(dec.cache[2].lru * 100).toFixed(1)}% vs Belady ${(dec.cache[2].belady * 100).toFixed(1)}%`);
  if (!sameOutput || !correctness.aToTrace.pass || !correctness.aToB.pass) failed = true;
  report.workloads.push({ id: x.id, repeat, category: x.category, promptSha256: createHash("sha256").update(x.prompt).digest("hex"), traceSha256: createHash("sha256").update(readFileSync(tfile)).digest("hex"), traced: traced.summary, untraced: plain.summary, plainA: plainA.summary, plainB: plainB.summary, textSha256: traced.textSha256, overhead, sameOutput, correctness, resources: traced.resources, decode: { ...dec, perLayer: undefined }, prefill: { ...pre, perLayer: undefined }, perLayerDecode: dec.perLayer });
  checkpoint();
  if (failed) break;
 }
 if (failed) break;
}
report.status = failed ? "failed" : "complete";
checkpoint();
console.log(`saved ${file}`);
if (failed) process.exitCode = 1;
