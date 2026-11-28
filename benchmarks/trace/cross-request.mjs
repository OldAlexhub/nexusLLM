#!/usr/bin/env node
// Server-realistic replay: requests arrive one after another and the expert cache persists between them.
//  * sequential: all decode-phase accesses of every trace, request after request, through LRU/LFU/Belady
//  * leave-one-out static pinning: learn the hot set on the other workloads, test on the held-out one
// Usage: node benchmarks/trace/cross-request.mjs <dir with *.nxtr> [--json out.json]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { accessSequence, parseTrace, simulate } from "./analyze.mjs";

const dir = process.argv[2];
const files = readdirSync(dir).filter((f) => f.endsWith(".nxtr")).sort();
const traces = files.map((f) => ({ id: f.replace(/\.nxtr$/, ""), t: parseTrace(readFileSync(join(dir, f))) }));
const { nLayer, nExpert, k } = traces[0].t;
const all = nLayer * nExpert;
const fractions = [0.1, 0.25, 0.5, 0.75];
const decode = (t) => t.actual.filter((r) => r.phase === 1);

// Sequential replay with persistent cache.
const seq = traces.flatMap(({ t }) => accessSequence(decode(t), nExpert));
const sequential = fractions.map((f) => {
  const cap = Math.round(all * f);
  const rate = (p) => simulate(seq, cap, p).hits / seq.length;
  return { capacityFraction: f, capacityExperts: cap, lru: rate("lru"), lfu: rate("lfu"), belady: rate("belady") };
});

// Leave-one-out static pinning (does the hot set transfer across workloads?).
const loo = fractions.map((f) => {
  const cap = Math.round(all * f);
  const perWorkload = traces.map(({ id, t }, i) => {
    const freq = new Map();
    traces.forEach((o, j) => {
      if (j === i) return;
      for (const r of decode(o.t)) for (const e of r.experts) freq.set(r.layer * nExpert + e, (freq.get(r.layer * nExpert + e) ?? 0) + 1);
    });
    const pinned = new Set([...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, cap).map(([key]) => key));
    let hits = 0;
    let total = 0;
    for (const r of decode(t)) for (const e of r.experts) (total++, pinned.has(r.layer * nExpert + e) && hits++);
    return { id, hitRate: hits / total };
  });
  return { capacityFraction: f, capacityExperts: cap, mean: perWorkload.reduce((a, b) => a + b.hitRate, 0) / perWorkload.length, perWorkload };
});

const result = { traces: traces.map((x) => x.id), nLayer, nExpert, k, decodeAccesses: seq.length, sequential, leaveOneOutStatic: loo };
if (process.argv.includes("--json")) writeFileSync(process.argv[process.argv.indexOf("--json") + 1], JSON.stringify(result, null, 2));
console.log(`${traces.length} requests replayed in sequence, ${seq.length} decode expert accesses, ${nLayer}×${nExpert} experts, top-${k}`);
console.log("capacity   LRU     LFU     Belady  | static (learned on other workloads)");
for (let i = 0; i < fractions.length; i++) {
  const s = sequential[i];
  console.log(`${String(Math.round(s.capacityFraction * 100)).padStart(3)}% ${String(s.capacityExperts).padStart(5)}  ${(s.lru * 100).toFixed(1).padStart(5)}%  ${(s.lfu * 100).toFixed(1).padStart(5)}%  ${(s.belady * 100).toFixed(1).padStart(5)}%  |  ${(loo[i].mean * 100).toFixed(1).padStart(5)}%  (min ${(Math.min(...loo[i].perWorkload.map((w) => w.hitRate)) * 100).toFixed(1)}%)`);
}
