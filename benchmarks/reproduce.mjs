#!/usr/bin/env node
// Runs only offline analysis on the committed, synthetic-workload trace bundle. No model loading or downloads.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const bundle = join(root, "benchmarks/fixtures/olmoe-e2v3");
const out = resolve(process.argv[2] ?? join(root, ".nxllm-dev/reproduced-e2v3"));
mkdirSync(out, { recursive: true });
const run = (script, args) => {
  const r = spawnSync(process.execPath, ["--import", "tsx", script, ...args], { cwd: root, windowsHide: true, stdio: "inherit" });
  if (r.error || r.status !== 0) throw r.error ?? new Error(`${script} exited ${r.status}`);
};
const layout = join(bundle, "model.json"), tune = join(bundle, "tune"), heldout = join(bundle, "heldout");
const evaluationArgs = existsSync(join(heldout, "manifest.json")) ? ["--heldout", heldout] : [];
if (!evaluationArgs.length) console.log("TUNING ONLY: completed held-out bundle unavailable; generalization remains unverified.");
run("benchmarks/trace/predictability.mjs", ["--layout", layout, "--tune", tune, ...evaluationArgs, "--tune-workloads", "benchmarks/workloads/standard.json", "--heldout-workloads", "benchmarks/workloads/heldout.json", "--json", join(out, "predictability.json")]);
for (const bandwidth of [1000, 3000]) run("benchmarks/sim/simulate.mjs", ["--layout", layout, "--traces", tune, ...evaluationArgs,
  "--resident-tps", "25", "--bandwidth-mbs", String(bandwidth), "--latency-ms", "0.1", "--json", join(out, `simulation-${bandwidth}.json`)]);
const measuredStorage = join(root, "benchmarks/results/2026-11-29-e4-nvme-io.json");
if (existsSync(measuredStorage)) run("benchmarks/sim/simulate.mjs", ["--layout", layout, "--traces", tune, ...evaluationArgs,
  "--resident-tps", "25", "--storage-calibration", measuredStorage, "--json", join(out, "simulation-measured-nvme.json")]);
console.log(`Offline results saved to ${out}`);
