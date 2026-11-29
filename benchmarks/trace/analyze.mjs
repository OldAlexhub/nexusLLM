#!/usr/bin/env node
// E2/E3: analyse an expert-routing trace (.nxtr from engine/tools/nexus-trace) and simulate cache policies offline.
// Routing does not depend on the cache, so one recorded run answers "what would policy P at capacity C have read?"
// for every P and C. Results are UPPER BOUNDS for a real engine (no I/O timing, no concurrency effects).
//
// Usage: node benchmarks/trace/analyze.mjs run.nxtr [--phase decode|prefill|all] [--json out.json]
import { readFileSync, writeFileSync } from "node:fs";

/**
 * v1: records carry k expert ids; kind 0 actual, 1 prediction (P1).
 * v2: records carry M slots; kind 0 actual (first k), 1/2/3 ranked predictions P1/P2/P3, 9 timing (3 u64 µs).
 */
export function parseTrace(buf) {
  if (buf.length < 28) throw new Error("truncated NXTR header");
  if (buf.toString("latin1", 0, 4) !== "NXTR") throw new Error("not an NXTR trace");
  const version = buf.readUInt32LE(4);
  if (![1, 2, 3].includes(version)) throw new Error(`unsupported trace version ${version}`);
  const [nLayer, nExpert, k, flags, nPrompt] = [1, 2, 3, 4, 5].map((i) => buf.readUInt32LE(4 + i * 4));
  if (version >= 2 && buf.length < 32) throw new Error("truncated NXTR header");
  const M = version >= 2 ? buf.readUInt32LE(28) : k;
  const headerSize = version >= 2 ? 32 : 28;
  if (!nLayer || nLayer > 65535 || !nExpert || nExpert > 65535 || !k || k > nExpert || M < k || M > Math.max(nExpert, 12)) throw new Error("invalid NXTR dimensions");
  const recSize = 8 + 2 * M;
  if ((buf.length - headerSize) % recSize) throw new Error("truncated NXTR record");
  const actual = [];
  const predicted = [];
  const predictions = { 1: [], 2: [], 3: [] };
  const timing = [];
  const predictionTiming = [];
  const seen = new Set();
  for (let off = headerSize; off + recSize <= buf.length; off += recSize) {
    const token = buf.readUInt32LE(off);
    const layer = buf.readUInt16LE(off + 4);
    const phase = buf.readUInt8(off + 6);
    const kind = buf.readUInt8(off + 7);
    if (layer >= nLayer || phase > 1 || ![0, 1, 2, 3, 9, 10, 11, 12].includes(kind) || (version < 3 && kind >= 10)) throw new Error("invalid NXTR record");
    const key = `${kind}:${layer}:${token}`;
    if (seen.has(key)) throw new Error(`duplicate NXTR record ${key}`);
    seen.add(key);
    if (kind >= 10) {
      if (M < 8) throw new Error("short prediction timing record");
      const startUs = Number(buf.readBigUInt64LE(off + 8));
      const readyUs = Number(buf.readBigUInt64LE(off + 16));
      if (!Number.isSafeInteger(readyUs) || readyUs < startUs) throw new Error("invalid prediction timestamps");
      predictionTiming.push({ token, layer, phase, kind: kind - 9, startUs, readyUs });
      continue;
    }
    if (kind === 9) {
      if (M < 12) throw new Error("short timing record");
      const b = off + 8;
      timing.push({ token, layer, phase, ffnInpUs: Number(buf.readBigUInt64LE(b)), topkUs: Number(buf.readBigUInt64LE(b + 8)), lOutUs: Number(buf.readBigUInt64LE(b + 16)) });
      continue;
    }
    const n = kind === 0 ? k : M;
    const experts = [];
    for (let i = 0; i < n; i++) {
      const e = buf.readUInt16LE(off + 8 + 2 * i);
      if (e !== 0xffff) experts.push(e);
    }
    if (experts.some((e) => e >= nExpert) || new Set(experts).size !== experts.length || (kind === 0 && experts.length !== k)) throw new Error("invalid expert IDs");
    if (kind === 0) actual.push({ token, layer, phase, experts });
    else {
      // For v1-compatible consumers, `predicted` holds P1 truncated to k (same semantics as before).
      predictions[kind]?.push({ token, layer, phase, ranked: experts });
      if (kind === 1) predicted.push({ token, layer, phase, experts: experts.slice(0, k) });
    }
  }
  return { version, nLayer, nExpert, k, M, lookahead: !!(flags & 1), nPrompt, actual, predicted, predictions, timing, predictionTiming };
}

/** Access sequence of (layer, expert) keys in execution order: token-major, layer-major. */
export function accessSequence(records, nExpert) {
  const sorted = [...records].sort((a, b) => a.token - b.token || a.layer - b.layer);
  const seq = [];
  for (const r of sorted) for (const e of r.experts) seq.push(r.layer * nExpert + e);
  return seq;
}

export function simulate(seq, capacity, policy) {
  if (!Number.isInteger(capacity) || capacity < 0 || !["lru", "lfu", "belady"].includes(policy)) throw new Error("invalid cache policy or capacity");
  if (capacity <= 0) return { hits: 0, misses: seq.length };
  let hits = 0;
  const resident = new Map(); // key -> metadata
  let clock = 0;
  const freq = new Map();
  let nextUse = null;
  if (policy === "belady") {
    nextUse = new Array(seq.length);
    const last = new Map();
    for (let i = seq.length - 1; i >= 0; i--) {
      nextUse[i] = last.has(seq[i]) ? last.get(seq[i]) : Infinity;
      last.set(seq[i], i);
    }
  }
  for (let i = 0; i < seq.length; i++) {
    const key = seq[i];
    clock++;
    freq.set(key, (freq.get(key) ?? 0) + 1);
    if (resident.has(key)) {
      hits++;
      const m = resident.get(key);
      m.last = clock;
      if (nextUse) m.next = nextUse[i];
      continue;
    }
    if (resident.size >= capacity) {
      let victim = null;
      let best = null;
      for (const [k2, m] of resident) {
        const score = policy === "lru" ? m.last : policy === "lfu" ? freq.get(k2) * 1e9 + m.last : -m.next; // belady: farthest next use
        if (best === null || score < best) (best = score), (victim = k2);
      }
      resident.delete(victim);
    }
    resident.set(key, { last: clock, next: nextUse ? nextUse[i] : 0 });
  }
  return { hits, misses: seq.length - hits };
}

/** Static pinning: profile the first `trainFraction` of tokens, pin the most frequent `capacity` keys, test on the rest. */
export function staticPinned(records, nExpert, capacity, trainFraction = 0.5) {
  const tokens = [...new Set(records.map((r) => r.token))].sort((a, b) => a - b);
  const cut = tokens[Math.floor(tokens.length * trainFraction)] ?? Infinity;
  const train = records.filter((r) => r.token < cut);
  const test = records.filter((r) => r.token >= cut);
  const f = new Map();
  for (const r of train) for (const e of r.experts) f.set(r.layer * nExpert + e, (f.get(r.layer * nExpert + e) ?? 0) + 1);
  const pinned = new Set([...f.entries()].sort((a, b) => b[1] - a[1]).slice(0, capacity).map(([key]) => key));
  let hits = 0;
  let total = 0;
  for (const r of test) for (const e of r.experts) (total++, pinned.has(r.layer * nExpert + e) && hits++);
  return { hits, misses: total - hits };
}

function entropyBits(counts) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return 0;
  return -counts.reduce((h, c) => (c ? h + (c / total) * Math.log2(c / total) : h), 0);
}

export function analyze(trace, phase = "decode", { simulateCache = true } = {}) {
  const recs = trace.actual.filter((r) => phase === "all" || (phase === "decode" ? r.phase === 1 : r.phase === 0));
  const { nLayer, nExpert, k } = trace;
  const tokens = new Set(recs.map((r) => r.token)).size;
  // Usage skew per layer.
  const perLayer = [];
  for (let l = 0; l < nLayer; l++) {
    const counts = new Array(nExpert).fill(0);
    for (const r of recs) if (r.layer === l) for (const e of r.experts) counts[e]++;
    const total = counts.reduce((a, b) => a + b, 0);
    if (!total) continue;
    const sorted = [...counts].sort((a, b) => b - a);
    const top10 = sorted.slice(0, Math.max(1, Math.round(nExpert * 0.1))).reduce((a, b) => a + b, 0) / total;
    perLayer.push({ layer: l, entropyBits: entropyBits(counts), maxEntropyBits: Math.log2(nExpert), top10Share: top10, unused: counts.filter((c) => c === 0).length });
  }
  // Token-to-token reuse: |E_t ∩ E_{t-1}| / k per layer.
  const byLayerToken = new Map();
  for (const r of recs) byLayerToken.set(`${r.layer}:${r.token}`, new Set(r.experts));
  let overlapSum = 0;
  let overlapN = 0;
  for (const r of recs) {
    const prev = byLayerToken.get(`${r.layer}:${r.token - 1}`);
    if (!prev) continue;
    overlapSum += r.experts.filter((e) => prev.has(e)).length / k;
    overlapN++;
  }
  // Reuse distance in tokens (same layer, same expert).
  const lastSeen = new Map();
  const distances = [];
  for (const r of [...recs].sort((a, b) => a.token - b.token)) {
    for (const e of r.experts) {
      const key = r.layer * nExpert + e;
      if (lastSeen.has(key)) distances.push(r.token - lastSeen.get(key));
      lastSeen.set(key, r.token);
    }
  }
  distances.sort((a, b) => a - b);
  const pct = (p) => (distances.length ? distances[Math.min(distances.length - 1, Math.floor(p * distances.length))] : null);
  // Cache simulation across capacities (fractions of all experts).
  const seq = accessSequence(recs, nExpert);
  const allKeys = nLayer * nExpert;
  const caps = [0.05, 0.1, 0.25, 0.5, 0.75].map((f) => Math.max(k + 1, Math.round(allKeys * f)));
  const sims = (simulateCache ? caps : []).map((c) => {
    const rate = (r) => (seq.length ? r.hits / seq.length : 0);
    const st = staticPinned(recs, nExpert, c);
    return {
      capacityExperts: c,
      capacityFraction: c / allKeys,
      lru: rate(simulate(seq, c, "lru")),
      lfu: rate(simulate(seq, c, "lfu")),
      belady: rate(simulate(seq, c, "belady")),
      staticPinned: st.hits + st.misses ? st.hits / (st.hits + st.misses) : 0,
    };
  });
  // Gate-lookahead accuracy: fraction of actual next-layer experts predicted one layer ahead.
  let lookahead = null;
  if (trace.predicted.length) {
    const actualMap = new Map(trace.actual.map((r) => [`${r.layer}:${r.token}`, new Set(r.experts)]));
    let hit = 0;
    let tot = 0;
    for (const p of trace.predicted) {
      if (phase !== "all" && (phase === "decode" ? p.phase !== 1 : p.phase !== 0)) continue;
      const a = actualMap.get(`${p.layer}:${p.token}`);
      if (!a) continue;
      hit += p.experts.filter((e) => a.has(e)).length;
      tot += k;
    }
    lookahead = tot ? { recall: hit / tot, predictions: tot / k } : null;
  }
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return {
    phase,
    tokens,
    layers: perLayer.length,
    nExpert,
    k,
    accesses: seq.length,
    skew: { meanEntropyBits: mean(perLayer.map((x) => x.entropyBits)), maxEntropyBits: Math.log2(nExpert), meanTop10Share: mean(perLayer.map((x) => x.top10Share)), meanUnused: mean(perLayer.map((x) => x.unused)) },
    tokenToTokenOverlap: overlapN ? overlapSum / overlapN : null,
    reuseDistanceTokens: { p50: pct(0.5), p90: pct(0.9), p99: pct(0.99) },
    cache: sims,
    lookahead,
    perLayer,
  };
}

if (process.argv[1]?.endsWith("analyze.mjs")) {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: node benchmarks/trace/analyze.mjs run.nxtr [--phase decode|prefill|all] [--json out.json]");
    process.exit(2);
  }
  const phase = process.argv.includes("--phase") ? process.argv[process.argv.indexOf("--phase") + 1] : "decode";
  const t = parseTrace(readFileSync(file));
  const a = analyze(t, phase);
  if (process.argv.includes("--json")) writeFileSync(process.argv[process.argv.indexOf("--json") + 1], JSON.stringify(a, null, 2));
  console.log(`trace: ${a.tokens} ${phase} tokens, ${a.layers} layers × ${a.nExpert} experts, top-${a.k}`);
  console.log(`skew: entropy ${a.skew.meanEntropyBits?.toFixed(2)} of ${a.skew.maxEntropyBits.toFixed(2)} bits; top-10% experts take ${(a.skew.meanTop10Share * 100).toFixed(1)}% of uses; ${a.skew.meanUnused?.toFixed(1)} unused per layer`);
  console.log(`token-to-token overlap: ${(a.tokenToTokenOverlap * 100).toFixed(1)}% of experts reused from the previous token (random: ${((a.k / a.nExpert) * 100).toFixed(1)}%)`);
  console.log(`reuse distance (tokens): p50 ${a.reuseDistanceTokens.p50}, p90 ${a.reuseDistanceTokens.p90}, p99 ${a.reuseDistanceTokens.p99}`);
  console.log("capacity      LRU     LFU     static  Belady");
  for (const s of a.cache) console.log(`${(s.capacityFraction * 100).toFixed(0).padStart(4)}% ${String(s.capacityExperts).padStart(6)}  ${(s.lru * 100).toFixed(1).padStart(5)}%  ${(s.lfu * 100).toFixed(1).padStart(5)}%  ${(s.staticPinned * 100).toFixed(1).padStart(5)}%  ${(s.belady * 100).toFixed(1).padStart(5)}%`);
  if (a.lookahead) console.log(`gate lookahead (1 layer ahead): recall ${(a.lookahead.recall * 100).toFixed(1)}% of ${a.lookahead.predictions} predictions (random: ${((a.k / a.nExpert) * 100).toFixed(1)}%)`);
}
