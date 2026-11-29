// Deterministic, single-device, FIFO/QD=1 event model. Timings are estimates, never engine benchmarks.
export const policies = ["none", "lru", "lfu", "layer", "frequency", "cost", "predicted", "hybrid"];

export function simulateTiming({ layout, stream, budgetBytes, fixedBytes, bandwidthBytesPerSec, latencyMs,
  attentionMs, expertMs, policy = "lru", prefetch = 0, predictorMs = null, frequencies = {}, metadataPerEntry = 64 }) {
  if (!policies.includes(policy)) throw new Error(`unknown policy ${policy}`);
  for (const v of [budgetBytes, bandwidthBytesPerSec]) if (!Number.isFinite(v) || v <= 0) throw new Error("positive budget/bandwidth required");
  for (const v of [fixedBytes, latencyMs, attentionMs, expertMs, metadataPerEntry]) if (!Number.isFinite(v) || v < 0) throw new Error("invalid simulation input");
  if (!Number.isInteger(prefetch) || prefetch < 0 || prefetch > layout.experts || (policy === "none" && prefetch)) throw new Error("invalid prefetch count");
  if (!stream.length) throw new Error("empty simulation stream");
  if (prefetch && predictorMs === null && stream.some((r) => r.predictedNext.length && r.predictionMs === null)) throw new Error("prefetch requires measured or explicitly assumed predictor cost");
  if (predictorMs !== null && (!Number.isFinite(predictorMs) || predictorMs < 0)) throw new Error("invalid predictor cost");
  const sizes = new Map(layout.entries.map((e) => [e.key, e]));
  const stagingBytes = layout.k * Math.max(...layout.entries.map((e) => e.readBytes));
  // Fixed arrays for frequency, last use, per-layer demand/misses. Oracle analysis is outside the controller.
  const policyMetadataBytes = layout.entries.length * 24 + layout.layers * 32;
  const poolBytes = budgetBytes - fixedBytes - stagingBytes - policyMetadataBytes;
  const s = { policy, prefetch, budgetBytes, fixedBytes, stagingBytes, policyMetadataBytes, poolBytes,
    infeasible: poolBytes < 0, tokens: new Set(stream.map((r) => `${r.request}:${r.token}`)).size,
    timeMs: 0, computeMs: 0, predictionMs: 0, stallMs: 0, ioServiceMs: 0, ioOverlapMs: 0,
    bytesRead: 0, demandReadBytes: 0, prefetchBytes: 0, usefulPrefetchBytes: 0, wastedPrefetchBytes: 0,
    usefulAtPredictedStepBytes: 0, usefulAtLaterStepBytes: 0, unusedAtPredictedStepBytes: 0, onTimePrefetchBytes: 0, latePrefetchBytes: 0,
    demandHits: 0, demandMisses: 0, timelyPrefetch: 0, latePrefetch: 0, skippedPrefetch: 0, peakPoolBytes: 0 };
  if (s.infeasible) return s;
  const cache = new Map(), freq = new Map(), last = new Map();
  const layerUsed = Array(layout.layers).fill(0), layerMiss = Array(layout.layers).fill(1);
  let used = 0, tick = 0, t = 0, ioUntil = 0, inflation = 0;
  let predicted = new Set();
  const ioIntervals = [], cpuIntervals = [];
  const cpu = (ms, prediction = false) => { cpuIntervals.push([t, t + ms]); t += ms; s[prediction ? "predictionMs" : "computeMs"] += ms; };
  const read = (e, isPrefetch) => {
    const duration = e.readBytes / bandwidthBytesPerSec * 1000 + e.ranges.length * latencyMs;
    const start = Math.max(t, ioUntil);
    ioUntil = start + duration;
    ioIntervals.push([start, ioUntil]);
    s.ioServiceMs += duration; s.bytesRead += e.readBytes;
    s[isPrefetch ? "prefetchBytes" : "demandReadBytes"] += e.readBytes;
    return ioUntil;
  };
  const remove = (e) => {
    cache.delete(e.key); used -= e.charge; layerUsed[e.layer] -= e.charge;
    if (e.prefetched && !e.consumed) s.wastedPrefetchBytes += e.readBytes;
    if (policy === "cost") inflation = e.score;
  };
  const score = (e, incoming) => {
    const count = freq.get(e.key) ?? 0, age = tick - (last.get(e.key) ?? 0);
    if (policy === "lfu") return [count, e.last];
    if (policy === "frequency") return [frequencies[e.key] ?? 0, e.last];
    if (policy === "cost") return [e.score, e.last];
    if (policy === "predicted") return [predicted.has(e.key) ? 1 : 0, e.last];
    if (policy === "layer") return [e.layer === incoming.layer ? 0 : 1, e.last];
    if (policy === "hybrid") {
      const quota = poolBytes * layerMiss[e.layer] / layerMiss.reduce((a, b) => a + b, 0);
      return [layerUsed[e.layer] > quota ? 0 : 1, (count + 1) / (1 + age / Math.max(1, layout.k * layout.layers)), e.last];
    }
    return [e.last];
  };
  const less = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };
  const insert = (base, protectedKeys, prefetching) => {
    const charge = base.readBytes + metadataPerEntry;
    if (charge > poolBytes) return null;
    if (policy === "layer" && charge > poolBytes / layout.layers) return null;
    // Do not evict anything unless enough *completed*, unpinned entries can make room.
    const candidates = [...cache.values()].filter((e) => e.ready <= t && !protectedKeys.has(e.key));
    if (used + charge - candidates.reduce((n, e) => n + e.charge, 0) > poolBytes) return null;
    if (policy === "layer") {
      const local = candidates.filter((e) => e.layer === base.layer).sort((a, b) => a.last - b.last);
      const quota = poolBytes / layout.layers;
      if (layerUsed[base.layer] + charge - local.reduce((n, e) => n + e.charge, 0) > quota) return null;
      for (const e of local) {
        if (layerUsed[base.layer] + charge <= quota) break;
        remove(e);
      }
    }
    while (used + charge > poolBytes) {
      let victim;
      for (const e of candidates) if (cache.has(e.key) && (!victim || less(score(e, base), score(victim, base)))) victim = e;
      remove(victim);
    }
    const e = { ...base, charge, ready: t, last: tick, prefetched: prefetching, consumed: false,
      score: inflation + ((freq.get(base.key) ?? 0) + 1) * (base.readBytes / bandwidthBytesPerSec * 1000 + base.ranges.length * latencyMs) / charge };
    cache.set(e.key, e); used += charge; layerUsed[e.layer] += charge;
    s.peakPoolBytes = Math.max(s.peakPoolBytes, used);
    return e;
  };
  for (const row of stream) {
    if (row.actual.length !== layout.k || new Set(row.actual).size !== layout.k || row.actual.some((key) => !sizes.has(key))) throw new Error("invalid demand set");
    cpu(attentionMs);
    const protectedKeys = new Set(row.actual), missed = [];
    for (const e of cache.values()) if (e.prefetched && !e.deadlineChecked && e.intendedRequest === row.request && e.intendedToken === row.token && e.layer === row.layer) {
      e.deadlineChecked = true;
      if (!protectedKeys.has(e.key)) s.unusedAtPredictedStepBytes += e.readBytes;
    }
    let ready = t;
    for (const key of row.actual) {
      tick++; freq.set(key, (freq.get(key) ?? 0) + 1); last.set(key, tick);
      const e = cache.get(key);
      if (e) {
        e.last = tick;
        e.score = inflation + freq.get(key) * (e.readBytes / bandwidthBytesPerSec * 1000 + e.ranges.length * latencyMs) / e.charge;
        if (e.ready > t) { s.latePrefetch++; ready = Math.max(ready, e.ready); }
        else { s.demandHits++; if (e.prefetched && !e.consumed) s.timelyPrefetch++; }
        if (e.prefetched && !e.consumed) {
          s.usefulPrefetchBytes += e.readBytes;
          const intended = e.intendedRequest === row.request && e.intendedToken === row.token;
          s[intended ? "usefulAtPredictedStepBytes" : "usefulAtLaterStepBytes"] += e.readBytes;
          if (intended) s[e.ready <= t ? "onTimePrefetchBytes" : "latePrefetchBytes"] += e.readBytes;
          e.consumed = true;
        }
      } else {
        s.demandMisses++; layerMiss[row.layer]++;
        const base = sizes.get(key);
        ready = Math.max(ready, read(base, false)); missed.push(base);
      }
    }
    s.stallMs += ready - t; t = ready;
    // Demand misses arrive in the separately budgeted staging area. Residency admission is optional.
    if (policy !== "none") for (const base of missed) insert(base, protectedKeys, false);
    cpu(expertMs);
    predicted = new Set(row.predictedNext.slice(0, prefetch));
    if (prefetch && row.predictedNext.length) {
      cpu(predictorMs ?? row.predictionMs, true);
      // Prediction is used only after the source layer has completed, never before actual prediction time.
      for (const key of predicted) {
        const base = sizes.get(key);
        if (!base || base.layer !== row.layer + 1) throw new Error("invalid prediction target");
        if (cache.has(key)) continue;
        const e = insert(base, predicted, true);
        if (!e) { s.skippedPrefetch++; continue; }
        e.intendedRequest = row.request; e.intendedToken = row.token;
        e.ready = read(e, true);
      }
    }
  }
  for (const e of cache.values()) if (e.prefetched && !e.consumed) s.wastedPrefetchBytes += e.readBytes;
  s.timeMs = t;
  s.ioDrainMs = Math.max(0, ioUntil - t);
  // Exact interval intersection under this model: storage service hidden by compute/prediction.
  let j = 0;
  for (const [start, end] of ioIntervals) {
    while (j < cpuIntervals.length && cpuIntervals[j][1] <= start) j++;
    for (let i = j; i < cpuIntervals.length && cpuIntervals[i][0] < end; i++) s.ioOverlapMs += Math.max(0, Math.min(end, cpuIntervals[i][1]) - Math.max(start, cpuIntervals[i][0]));
  }
  if (s.prefetchBytes !== s.usefulPrefetchBytes + s.wastedPrefetchBytes) throw new Error("prefetch byte conservation failure");
  s.tps = s.tokens * 1000 / t;
  s.hitRate = s.demandHits / (s.demandHits + s.demandMisses + s.latePrefetch);
  return s;
}

// Selection uses tuning latency, includes prediction-off and no-cache candidates, and prefers simpler ties.
export function chooseConfiguration(rows, minimumRelativeGain = 0.02) {
  const valid = rows.filter((r) => !r.infeasible && Number.isFinite(r.timeMs) && r.timeMs > 0);
  const baseline = valid.filter((r) => !r.prefetch).sort((a, b) => a.timeMs - b.timeMs)[0];
  if (!baseline) throw new Error("no feasible prediction-off baseline");
  const best = valid.sort((a, b) => a.timeMs - b.timeMs || a.prefetch - b.prefetch)[0];
  return best.timeMs < baseline.timeMs * (1 - minimumRelativeGain) ? best : baseline;
}
