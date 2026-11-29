#!/usr/bin/env node
// All times are estimates. Optional --heldout freezes tuning policy before evaluation.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { readGguf, modelFacts, kvCacheBytes } from "../../apps/server/src/modules/engine/gguf.ts";
import { parseTrace, simulate as simulateSlots } from "../trace/analyze.mjs";
import { expertLayout, decodeStream } from "./model.mjs";
import { traceBytes, traceFiles, traceId, sha256, validateSplit, validateBundle } from "../trace/dataset.mjs";
import { policies, simulateTiming, chooseConfiguration } from "./core.mjs";

const args = process.argv.slice(2);
const opt = (k, d) => args.includes(`--${k}`) ? args[args.indexOf(`--${k}`) + 1] : d;
const num = (k, d) => { const n = Number(opt(k, d)); if (!Number.isFinite(n) || n < 0) throw new Error(`invalid --${k}`); return n; };
const metadata = opt("layout") ? JSON.parse(readFileSync(opt("layout"), "utf8")) : null;
const calibrationPath = opt("storage-calibration");
const calibrationBytes = calibrationPath ? readFileSync(calibrationPath) : null;
const calibration = calibrationBytes ? JSON.parse(calibrationBytes.toString("utf8")) : null;
if (calibrationPath) {
  if (!calibration || typeof calibration !== "object") throw new Error("Invalid storage calibration document");
  if (opt("bandwidth-mbs") !== undefined || opt("latency-ms") !== undefined)
    throw new Error("Use either a measured storage calibration or explicit storage assumptions");
  const service = calibration.serviceModel;
  if (!metadata || calibration.status !== "complete" || calibration.queueDepth !== 1 ||
      !service?.usable || !Number.isFinite(service.bandwidthMBs) || service.bandwidthMBs <= 0 ||
      !Number.isFinite(service.latencyMs) || service.latencyMs < 0 ||
      !/^[a-f0-9]{64}$/.test(calibration.fileSha256 ?? "") || calibration.fileSha256 !== metadata.sha256)
    throw new Error("Calibration must be complete, QD1, positive and bound to the verified layout's model checksum");
}
const info = metadata?.info ?? readGguf(opt("model")), facts = metadata?.facts ?? modelFacts(info), layout = expertLayout(info, facts);
if (metadata) { validateBundle(opt("traces"), metadata.sha256); if (opt("heldout")) validateBundle(opt("heldout"), metadata.sha256); }
const load = (dir) => traceFiles(dir, true).map((f) => {
  const buf = traceBytes(join(dir, f));
  return { id: traceId(f), promptSha256: sha256(readFileSync(join(dir, `${traceId(f)}.prompt.txt`))), sha256: createHash("sha256").update(buf).digest("hex"), trace: parseTrace(buf) };
});
const tuning = load(opt("traces"));
if (!tuning.length) throw new Error("empty tuning trace directory");
const heldout = opt("heldout") ? load(opt("heldout")) : [];
if (opt("heldout") && (!heldout.length || resolve(opt("heldout")) === resolve(opt("traces")) || heldout.some((h) => tuning.some((t) => t.id === h.id || t.sha256 === h.sha256)))) throw new Error("empty or overlapping held-out data");
if (heldout.length) validateSplit(tuning, heldout);
const stream = decodeStream(tuning, layout), heldStream = heldout.length ? decodeStream(heldout, layout) : [];
const frequencies = {};
for (const r of stream) for (const key of r.actual) frequencies[key] = (frequencies[key] ?? 0) + 1;
const residentTps = num("resident-tps", 64);
if (!residentTps) throw new Error("resident throughput must be positive");
const dense = layout.denseBytes, expertToken = layout.entries.reduce((s, e) => s + e.bytes, 0) / layout.experts * layout.k;
const fraction = dense / (dense + expertToken);
const kv = kvCacheBytes(facts, num("ctx", 4096));
if (kv === null) throw new Error("unknown KV size");
const buffers = num("buffers-mb", 300) * 1e6;
const predictorStateBytes = layout.layers * (facts.embeddingLength * (layout.experts + 1) * 4) + (facts.embeddingLength + layout.experts * 3) * 4;
const options = { layout, fixedBytes: dense + kv + buffers, bandwidthBytesPerSec: (calibration?.serviceModel.bandwidthMBs ?? num("bandwidth-mbs", 1000)) * 1e6,
  latencyMs: calibration?.serviceModel.latencyMs ?? num("latency-ms", 0.2), attentionMs: 1000 / residentTps / layout.layers * fraction,
  expertMs: 1000 / residentTps / layout.layers * (1 - fraction), frequencies,
  predictorMs: opt("predictor-us") === undefined ? null : num("predictor-us") / 1000 };
const budgets = opt("budgets-gb", "1.25,1.5,2,3,4.5").split(",").map(Number);
const results = [], selected = [], references = [];
for (const budget of budgets) {
  const tuningRows = [];
  for (const policy of policies) for (const prefetch of policy === "none" ? [0] : policy === "predicted" ? [layout.k] : [0, layout.k]) {
    const r = simulateTiming({ ...options, stream, budgetBytes: budget * 1e9, policy, prefetch, fixedBytes: options.fixedBytes + (prefetch ? predictorStateBytes : 0) });
    tuningRows.push(r); results.push({ dataset: "tuning", ...r });
  }
  const winner = chooseConfiguration(tuningRows);
  const evaluation = heldout.length ? simulateTiming({ ...options, stream: heldStream, budgetBytes: budget * 1e9, policy: winner.policy, prefetch: winner.prefetch, fixedBytes: options.fixedBytes + (winner.prefetch ? predictorStateBytes : 0) }) : null;
  const withoutPrediction = heldout.length && winner.prefetch ? simulateTiming({ ...options, stream: heldStream, budgetBytes: budget * 1e9, policy: winner.policy, prefetch: 0 }) : null;
  selected.push({ budgetGb: budget, selectedOn: "tuning estimated latency only", policy: winner.policy, prefetch: winner.prefetch, tuning: winner, heldout: evaluation,
    heldoutWithoutPrediction: withoutPrediction,
    heldoutPredictionTimeReduction: withoutPrediction ? 1 - evaluation.timeMs / withoutPrediction.timeMs : null });
  // Classical Belady is exact for equal-size serial references, not concurrent timing or variable-size objects.
  const equal = layout.entries.every((e) => e.readBytes === layout.entries[0].readBytes);
  const minEntryBytes = Math.min(...layout.entries.map((e) => e.readBytes));
  const capacity = Math.max(0, Math.floor(winner.poolBytes / (minEntryBytes + 64)));
  const oracle = simulateSlots(stream.flatMap((r) => r.actual), capacity, "belady");
  references.push({ budgetGb: budget, kind: "Belady in relaxed equal-size serial model: every entry charged at the smallest actual size; no layer pinning or prefetch; not a latency bound",
    capacityExperts: capacity, actualSizesEqual: equal, assumedEntryBytes: minEntryBytes, ...oracle, optimisticDemandReadBytes: oracle.misses * minEntryBytes });
}
const report = { version: 2, status: "simulation only", model: basename(opt("model", metadata?.model)), assumptions: {
  storage: "FIFO single device, QD=1, latency charged for each of three aligned tensor slices; no coalescing",
  compute: "uniform per-layer split proportional to dense/active-expert bytes; calibrated only by supplied resident TPS",
  memory: "dense + KV + supplied buffer reserve + staging + policy metadata + aligned cache entries + predictor state",
  workload: "decode only, first repeat per prompt, cold cache initially, persistent across sorted requests; prefill excluded",
  predictor: "P1 issued after source-layer compute; measured v3 cost or explicitly supplied assumption; no future routing",
  limitations: "no OS cache, physical memory enforcement, CPU/I-O contention, thermal drift, repacking or graph overhead; none is not llama.cpp mmap",
  selection: "2% minimum estimated latency gain to enable prediction; native validation still required",
  frequencyProfile: "trained on the complete tuning split before replay; tuning performance is resubstitution, not validation",
}, inputs: { residentTps, bandwidthMBs: options.bandwidthBytesPerSec / 1e6, latencyMs: options.latencyMs, predictorMs: options.predictorMs,
  storageCalibration: calibration ? { file: basename(calibrationPath), sha256: sha256(calibrationBytes), storage: calibration.environment.storage, serviceModel: calibration.serviceModel } : null,
  denseBytes: dense, kvBytes: kv, buffersBytes: buffers, predictorStateBytes, expertBytesByLayer: layout.slices.map((s) => s.reduce((n, e) => n + e.bytes, 0)),
  traces: tuning.map(({ id, sha256 }) => ({ id, sha256 })), heldout: heldout.map(({ id, sha256 }) => ({ id, sha256 })) }, results, selected, references };
if (opt("json")) writeFileSync(opt("json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ status: report.status, selected: selected.map((s) => ({ budgetGb: s.budgetGb, policy: s.policy, prefetch: s.prefetch, tuningTps: s.tuning.tps, heldoutTps: s.heldout?.tps })), reference: references }, null, 2));
