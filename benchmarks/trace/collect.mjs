#!/usr/bin/env node
// E2 trace collection: renders the standard workloads with the model's own chat template (llama-server
// /apply-template), runs nexus-trace on each (prefill + greedy decode, gate-lookahead predictions), measures the
// instrumentation overhead with a matching --no-trace run, and analyses each trace offline.
// Usage: node benchmarks/trace/collect.mjs --bin <engine bin dir> --model <moe.gguf> --label L [--gen 96] [--threads 16]
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { environment, preflight, startSampler } from "../lib/system.mjs";
import { analyze, parseTrace } from "./analyze.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const a = process.argv.slice(2);
const opt = (k, d) => (a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d);
const bin = resolve(opt("bin"));
const model = resolve(opt("model"));
const label = opt("label", "trace");
const gen = opt("gen", "96");
const threads = opt("threads", "16");
const ctx = opt("ctx", "8192");
// Keep long-context prompts inside the model's trained context (routing beyond it is not representative).
const contextChars = opt("context-chars", null);
const exe = (n) => join(bin, process.platform === "win32" ? `${n}.exe` : n);
const GB = 1024 ** 3;
const outDir = join(root, ".nxllm-dev", "traces", label);
mkdirSync(outDir, { recursive: true });

const size = statSync(model).size;
const reserveGb = opt("reserve-gb", null);
const pf = preflight({ requiredBytes: size + 1.5 * GB, diskPath: dirname(model), ...(reserveGb ? { reserveBytes: Number(reserveGb) * GB } : {}) });
console.log(`preflight: available ${(pf.memory.availableBytes / GB).toFixed(1)} GB, CPU busy ${pf.cpuBusyPercent.toFixed(0)}%`);
if (!pf.ok) {
  console.error(`REFUSED: ${pf.problems.join("; ")}`);
  process.exit(3);
}

const freePort = () => new Promise((r) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });

// 1) Render prompts with the model's own template.
const only = opt("only", null)?.split(",");
const w = JSON.parse(readFileSync(join(root, "benchmarks", "workloads", "standard.json"), "utf8")).workloads.filter((x) => !only || only.includes(x.id) || only.includes(x.category)).map((x) => {
  if (!x.contextFile) return x;
  const c = readFileSync(join(root, x.contextFile), "utf8").slice(0, contextChars ? Number(contextChars) : (x.contextChars ?? 20000));
  return { ...x, messages: x.messages.map((m) => ({ ...m, content: m.content.replace("{{CONTEXT}}", c) })) };
});
const port = await freePort();
const srv = spawn(exe("llama-server"), ["-m", model, "--host", "127.0.0.1", "--port", String(port), "-c", "512", "-t", "2", "--no-webui", "--cache-ram", "0"], { windowsHide: true, stdio: "ignore" });
for (let i = 0; i < 600; i++) {
  try {
    if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) break;
  } catch {
    /* loading */
  }
  await new Promise((r) => setTimeout(r, 200));
}
for (const x of w) {
  const r = await fetch(`http://127.0.0.1:${port}/apply-template`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: x.messages }) });
  x.prompt = (await r.json()).prompt;
  writeFileSync(join(outDir, `${x.id}.prompt.txt`), x.prompt);
}
srv.kill();
await new Promise((r) => (srv.exitCode !== null ? r() : srv.once("exit", r)));

// 2) Trace each workload; 3) overhead run without the callback.
const runTool = (args) =>
  new Promise((res) => {
    const p = spawn(exe("nexus-trace"), args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let aborted = null;
    const s = startSampler({ pid: p.pid, onAbort: (why) => ((aborted = why), p.kill()) });
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err = (err + d).slice(-200000)));
    p.on("exit", async (code) => {
      const resources = await s.stop();
      const line = out.split("\n").find((l) => l.startsWith("{"));
      // Windows stderr turns "\n" into "\r\n"; a missing marker yields null (never an empty-string hash that compares equal).
      const text = err.split(/--- generated text ---\r?\n/)[1];
      res({ code, aborted, summary: line ? JSON.parse(line) : null, resources, textSha256: text ? createHash("sha256").update(text).digest("hex") : null, errTail: err.slice(-800) });
    });
  });

const common = ["-m", model, "-t", threads, "-tb", threads, "-c", ctx, "-n", gen];
const report = { label, environment: environment({ model: basename(model), modelBytes: size }), preflight: pf, gen: Number(gen), threads: Number(threads), workloads: [] };
for (const x of w) {
  const pfile = join(outDir, `${x.id}.prompt.txt`);
  const tfile = join(outDir, `${x.id}.nxtr`);
  // Order matters (the first run may pay for paging the model in): untraced, traced, untraced again.
  const plainA = await runTool([...common, "--prompt-file", pfile, "--no-trace"]);
  const traced = await runTool([...common, "--prompt-file", pfile, "--trace-out", tfile, "--lookahead"]);
  const plainB = await runTool([...common, "--prompt-file", pfile, "--no-trace"]);
  const plain = plainB.summary && plainA.summary ? { ...plainB, summary: { ...plainB.summary, decode_ms: (plainA.summary.decode_ms + plainB.summary.decode_ms) / 2, decode_tps: (plainA.summary.decode_tps + plainB.summary.decode_tps) / 2 } } : plainB;
  const untracedIdentical = plainA.textSha256 === plainB.textSha256;
  if (traced.code !== 0 || !traced.summary) {
    console.error(`${x.id}: nexus-trace failed (${traced.code}) ${traced.aborted ?? ""}\n${traced.errTail}`);
    report.workloads.push({ id: x.id, error: traced.errTail, aborted: traced.aborted });
    continue;
  }
  const t = parseTrace(readFileSync(tfile));
  const dec = analyze(t, "decode");
  const pre = analyze(t, "prefill");
  // Identity is only claimed when all three outputs were actually captured.
  const sameOutput = traced.textSha256 !== null && plainA.textSha256 !== null && traced.textSha256 === plain.textSha256 && untracedIdentical;
  const overhead = plain.summary ? traced.summary.decode_ms / plain.summary.decode_ms - 1 : null;
  console.log(`${x.id} (${x.category}): prompt ${traced.summary.prompt_tokens} tok, decode ${traced.summary.decode_tps.toFixed(2)} tok/s traced vs ${plain.summary?.decode_tps.toFixed(2)} untraced (overhead ${(overhead * 100).toFixed(1)}%), output identical: ${sameOutput}`);
  console.log(`   decode: overlap prev token ${(dec.tokenToTokenOverlap * 100).toFixed(1)}%, top-10% share ${(dec.skew.meanTop10Share * 100).toFixed(1)}%, lookahead recall ${dec.lookahead ? (dec.lookahead.recall * 100).toFixed(1) + "%" : "n/a"}, LRU@25% ${(dec.cache[2].lru * 100).toFixed(1)}% vs Belady ${(dec.cache[2].belady * 100).toFixed(1)}%`);
  report.workloads.push({ id: x.id, category: x.category, traced: traced.summary, untraced: plain.summary, overhead, sameOutput, resources: traced.resources, decode: { ...dec, perLayer: undefined }, prefill: { ...pre, perLayer: undefined }, perLayerDecode: dec.perLayer });
}
mkdirSync(join(root, "benchmarks", "results"), { recursive: true });
const file = join(root, "benchmarks", "results", `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${label}.json`);
writeFileSync(file, JSON.stringify(report, null, 2));
console.log(`saved ${file}`);
