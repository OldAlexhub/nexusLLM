#!/usr/bin/env node
// Nexus LLM benchmark runner (E0). Two modes:
//   llama-bench  synthetic-token kernel throughput via upstream llama-bench (valid for dense-model speed only:
//                synthetic tokens do not produce realistic MoE routing)
//   server       real fixed prompts through llama-server: greedy, fixed length, prompt cache off; measures speed,
//                output hashes (for byte-identity checks) and machine-wide memory/disk accounting
// Every run is preceded by a resource preflight and watched by an abort-on-low-memory sampler.
//
// Examples:
//   node benchmarks/bench.mjs llama-bench --bin <dir> --model <gguf> --label qwen05-official --threads 8,16 --load-mode mmap,none
//   node benchmarks/bench.mjs server --bin <dir> --model <gguf> --label qwen05-mmap --threads 8 --load-mode mmap --repeats 3
import { createHash } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { environment, storageInfo, preflight, startSampler, stats } from "./lib/system.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const GB = 1024 ** 3;
const exe = (dir, name) => join(dir, process.platform === "win32" ? `${name}.exe` : name);

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "true";
      o[k] = v;
    } else o._.push(a);
  }
  return o;
}

const list = (v, d) => String(v ?? d).split(",").map((x) => x.trim()).filter(Boolean);

function sha256File(path) {
  return new Promise((res, rej) => {
    const h = createHash("sha256");
    import("node:fs").then(({ createReadStream }) => createReadStream(path).on("data", (c) => h.update(c)).on("end", () => res(h.digest("hex"))).on("error", rej));
  });
}

function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
    s.on("error", rej);
  });
}

function versionOf(bin) {
  return new Promise((res) => execFile(exe(bin, "llama-server"), ["--version"], { windowsHide: true }, (_e, out, err) => res(`${out}${err}`.trim().split("\n").slice(-2).join(" | "))));
}

function save(label, result) {
  const dir = join(root, "benchmarks", "results");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${label}.json`);
  writeFileSync(file, JSON.stringify(result, null, 2));
  return file;
}

function gate(requiredBytes, opts) {
  const pf = preflight({ requiredBytes, diskPath: opts.model ? dirname(opts.model) : ".", ...(opts.reserveGb ? { reserveBytes: Number(opts.reserveGb) * GB } : {}), ...(opts.maxCpu ? { maxCpuBusy: Number(opts.maxCpu) } : {}) });
  console.log(`preflight: available ${(pf.memory.availableBytes / GB).toFixed(1)} GB, CPU busy ${pf.cpuBusyPercent.toFixed(0)}%`);
  if (!pf.ok) {
    console.error(`REFUSED: ${pf.problems.join("; ")}`);
    if (opts.force !== "true") process.exit(3);
    console.error("--force given: continuing despite preflight problems (results will be marked).");
  }
  return pf;
}

// ------------------------------------------------------------------ llama-bench mode

async function runLlamaBench(o) {
  const model = resolve(o.model);
  const bin = resolve(o.bin);
  const size = statSync(model).size;
  const pf = gate(size + 1 * GB, o);
  const matrix = [];
  for (const t of list(o.threads, "8")) for (const lm of list(o["load-mode"], "mmap")) for (const fa of list(o.fa, "auto")) for (const d of list(o.depth, "0")) matrix.push({ t, lm, fa, d });
  const runs = [];
  for (const m of matrix) {
    const a = ["-m", model, "-t", m.t, "-lm", m.lm, "-fa", m.fa, "-d", m.d, "-p", o.p ?? "512", "-n", o.n ?? "128", "-r", o.r ?? "5", "-o", "jsonl", "-ngl", "0"];
    console.log(`> llama-bench ${a.slice(2).join(" ")}`);
    const child = spawn(exe(bin, "llama-bench"), a, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let aborted = null;
    const sampler = startSampler({ pid: child.pid, onAbort: (why) => ((aborted = why), child.kill()) });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", () => {});
    const code = await new Promise((r) => child.on("exit", r));
    const resources = await sampler.stop();
    const rows = out.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
    for (const r of rows) console.log(`  ${r.n_prompt ? `pp${r.n_prompt}` : `tg${r.n_gen}`}${r.n_depth ? `@d${r.n_depth}` : ""}: ${r.avg_ts.toFixed(2)} ± ${r.stddev_ts.toFixed(2)} tok/s`);
    runs.push({ config: m, exitCode: code, aborted, results: rows.map((r) => ({ test: r.n_prompt ? "pp" : "tg", n_prompt: r.n_prompt, n_gen: r.n_gen, n_depth: r.n_depth, avg_ts: r.avg_ts, stddev_ts: r.stddev_ts, samples_ts: r.samples_ts, build: r.build_commit, cpu: r.cpu_info, type: r.model_type, threads: r.n_threads })), resources });
  }
  const file = save(o.label ?? "llama-bench", { mode: "llama-bench", label: o.label, environment: environment({ storage: storageInfo(model), binary: await versionOf(bin), model: basename(model), modelBytes: size, modelSha256: o["skip-hash"] ? null : await sha256File(model) }), preflight: pf, runs });
  console.log(`saved ${file}`);
}

// ------------------------------------------------------------------ server mode (real prompts)

function loadWorkloads(path, only) {
  const w = JSON.parse(readFileSync(path, "utf8"));
  return w.workloads
    .filter((x) => !only || only.includes(x.id) || only.includes(x.category))
    .map((x) => {
      if (!x.contextFile) return x;
      const ctx = readFileSync(join(root, x.contextFile), "utf8").slice(0, x.contextChars ?? 20000);
      return { ...x, messages: x.messages.map((m) => ({ ...m, content: m.content.replace("{{CONTEXT}}", ctx) })) };
    });
}

async function waitHealthy(port, child, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (child.exitCode !== null) throw new Error(`llama-server exited (${child.exitCode})`);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`);
      if (r.ok) return;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("llama-server did not become healthy");
}

async function runServer(o) {
  const model = resolve(o.model);
  const bin = resolve(o.bin);
  const size = statSync(model).size;
  const required = o["required-gb"] ? Number(o["required-gb"]) * GB : size + 1.5 * GB;
  const pf = gate(required, o);
  const workloads = loadWorkloads(resolve(o.workloads ?? join(root, "benchmarks", "workloads", "standard.json")), o.only ? list(o.only) : null);
  const repeats = Number(o.repeats ?? 3);
  const configs = [];
  for (const t of list(o.threads, "8")) for (const lm of list(o["load-mode"], "mmap")) configs.push({ threads: t, loadMode: lm, ctx: o.ctx ?? "8192", extra: o.extra ? o.extra.split(" ") : [] });
  const out = [];
  for (const c of configs) {
    const port = await freePort();
    const a = ["-m", model, "--host", "127.0.0.1", "--port", String(port), "-c", c.ctx, "-np", "1", "-t", c.threads, "-tb", c.threads, "--load-mode", c.loadMode, "--cache-ram", "0", "--no-webui", "-ngl", "0", ...c.extra];
    console.log(`> llama-server threads=${c.threads} load-mode=${c.loadMode} ctx=${c.ctx} ${c.extra.join(" ")}`);
    const started = Date.now();
    const child = spawn(exe(bin, "llama-server"), a, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let tail = "";
    child.stderr.on("data", (d) => (tail = (tail + d).slice(-4000)));
    let aborted = null;
    const sampler = startSampler({ pid: child.pid, onAbort: (why) => ((aborted = why), child.kill()) });
    const record = { config: c, loadMs: null, aborted, workloads: [], resources: null, error: null };
    try {
      await waitHealthy(port, child, Number(o["load-timeout"] ?? 600) * 1000);
      record.loadMs = Date.now() - started;
      for (const w of workloads) {
        const runs = [];
        for (let r = 0; r < repeats && !aborted; r++) {
          const t0 = Date.now();
          const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ messages: w.messages, max_tokens: w.maxTokens, temperature: 0, top_k: 1, seed: 0, ignore_eos: true, cache_prompt: false, stream: false }),
          });
          const j = await res.json();
          if (!res.ok) throw new Error(`request failed: ${JSON.stringify(j).slice(0, 300)}`);
          const text = j.choices?.[0]?.message?.content ?? "";
          const tm = j.timings ?? {};
          runs.push({
            repeat: r,
            wallMs: Date.now() - t0,
            t0,
            t1: Date.now(),
            promptTokens: tm.prompt_n,
            promptMs: tm.prompt_ms,
            promptTps: tm.prompt_per_second,
            genTokens: tm.predicted_n,
            genMs: tm.predicted_ms,
            genTps: tm.predicted_per_second,
            outputSha256: createHash("sha256").update(text).digest("hex"),
          });
          console.log(`  ${w.id} #${r}: pp ${tm.prompt_n} tok @ ${tm.prompt_per_second?.toFixed(1)} t/s, tg ${tm.predicted_n} tok @ ${tm.predicted_per_second?.toFixed(2)} t/s`);
        }
        const hashes = [...new Set(runs.map((x) => x.outputSha256))];
        record.workloads.push({
          id: w.id,
          category: w.category,
          runs,
          // First repeat runs right after load (process-cold; OS file cache may still be warm). Later repeats are warm.
          firstRun: runs[0] ?? null,
          warm: { promptTps: stats(runs.slice(1).map((x) => x.promptTps)), genTps: stats(runs.slice(1).map((x) => x.genTps)), promptMs: stats(runs.slice(1).map((x) => x.promptMs)) },
          deterministic: hashes.length === 1,
          outputSha256: hashes,
        });
      }
    } catch (e) {
      record.error = `${e.message}${tail ? ` | engine: ${tail.split("\n").slice(-3).join(" ")}` : ""}`;
      console.error(`  ERROR ${record.error}`);
    } finally {
      child.kill();
      await new Promise((r) => (child.exitCode !== null ? r() : child.on("exit", r)));
      record.resources = await sampler.stop();
      record.aborted = aborted;
      if (aborted) console.error(`  ABORTED: ${aborted}`);
    }
    out.push(record);
  }
  const file = save(o.label ?? "server", { mode: "server", label: o.label, note: o.note ?? null, environment: environment({ storage: storageInfo(model), binary: await versionOf(bin), model: basename(model), modelBytes: size, modelSha256: o["skip-hash"] ? null : await sha256File(model) }), preflight: pf, repeats, configs: out });
  console.log(`saved ${file}`);
}

const o = args(process.argv.slice(2));
const mode = o._[0];
if (!o.bin || !o.model || !["llama-bench", "server"].includes(mode)) {
  console.error("usage: node benchmarks/bench.mjs <llama-bench|server> --bin <llama.cpp bin dir> --model <file.gguf> [--label L] [options]");
  process.exit(2);
}
if (!existsSync(o.model)) {
  console.error(`model not found: ${o.model}`);
  process.exit(2);
}
await (mode === "llama-bench" ? runLlamaBench(o) : runServer(o));
