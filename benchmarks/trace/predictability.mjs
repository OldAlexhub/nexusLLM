#!/usr/bin/env node
// E2 validation of expert predictability (decode phase). For every (token t, layer l) with actual top-k set A:
//   predictor returns a ranked list; we prefetch its first m entries P_m (m = k, k+2, 1.5k, 2k).
//   hits = |P_m ∩ A|; precision = hits/m; recall = hits/k; false positives = m − hits; misses = k − hits.
//   useful bytes = hits × bytes_per_expert(l); wasted bytes = false positives × bytes_per_expert(l).
// Predictors (each uses only information available at its prediction point; see docs/BENCHMARKS.md E2-2):
//   P1 gate lookahead from l_out(l−1) · P2 from ffn_inp(l−1) (earlier) · P3 from l_out(l−2) (two layers ahead)
//   B1 previous token's experts at layer l (tokens < t only) · B2 most frequent at layer l so far (tokens < t only)
// Lead time: time between the prediction point and the moment layer l's routing is known (topk timestamp).
// Usage: node --import tsx benchmarks/trace/predictability.mjs --model <gguf> --tune <dir> --heldout <dir>
//          --tune-workloads benchmarks/workloads/standard.json --heldout-workloads benchmarks/workloads/heldout.json [--json out]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseTrace } from "./analyze.mjs";
import { traceBytes, traceFiles, traceId, sha256, validateSplit, validateBundle } from "./dataset.mjs";

export function ranked(trace) {
  const { k } = trace;
  const actual = new Map();
  for (const r of trace.actual) actual.set(`${r.layer}:${r.token}`, r.experts);
  const lists = { P1: new Map(), P2: new Map(), P3: new Map(), B1: new Map(), B2: new Map() };
  for (const [kind, name] of [[1, "P1"], [2, "P2"], [3, "P3"]]) for (const p of trace.predictions[kind] ?? []) lists[name].set(`${p.layer}:${p.token}`, p.ranked);
  // Baselines from strictly earlier tokens.
  const byLayer = new Map();
  for (const r of trace.actual) (byLayer.get(r.layer) ?? byLayer.set(r.layer, []).get(r.layer)).push(r);
  for (const [layer, rs] of byLayer) {
    rs.sort((x, y) => x.token - y.token);
    const freq = new Map();
    for (let i = 0; i < rs.length; i++) {
      const r = rs[i];
      const byFreq = [...freq.entries()].sort((x, y) => y[1] - x[1]).map(([e]) => e);
      if (i > 0) {
        const prev = rs[i - 1].experts;
        lists.B1.set(`${layer}:${r.token}`, [...prev, ...byFreq.filter((e) => !prev.includes(e))]);
        lists.B2.set(`${layer}:${r.token}`, byFreq);
      }
      for (const e of r.experts) freq.set(e, (freq.get(e) ?? 0) + 1); // updated only AFTER predicting token r
    }
  }
  return { actual, lists, k };
}

const prepared = new WeakMap();
export function evaluate(traces, predictor, m, expertBytes, filter = () => true) {
  let hits = 0;
  let n = 0;
  let predictedCount = 0, actualCount = 0, eligible = 0;
  let useful = 0;
  let wasted = 0;
  const perLayer = new Map();
  for (const { t, category } of traces) {
    if (!filter(category)) continue;
    if (!prepared.has(t)) prepared.set(t, ranked(t));
    const { actual, lists, k } = prepared.get(t);
    for (const r of t.actual) {
      if (r.phase !== 1) continue;
      eligible++;
      const key = `${r.layer}:${r.token}`;
      const list = lists[predictor].get(key);
      if (!list || list.length < Math.min(m, 1)) continue;
      const set = new Set(actual.get(key));
      const P = list.slice(0, m);
      const h = P.filter((e) => set.has(e)).length;
      const b = expertBytes.get(r.layer) ?? 0;
      hits += h;
      predictedCount += P.length;
      actualCount += r.experts.length;
      n++;
      useful += h * b;
      wasted += (P.length - h) * b;
      const pl = perLayer.get(r.layer) ?? { hits: 0, n: 0 };
      pl.hits += h;
      pl.n++;
      perLayer.set(r.layer, pl);
    }
    void k;
  }
  const k = traces[0]?.t.k;
  return {
    predictor,
    m,
    samples: n,
    predictedCount, actualCount, truePositives: hits, falsePositives: predictedCount - hits, falseNegatives: actualCount - hits,
    coverage: eligible ? n / eligible : null,
    precision: predictedCount ? hits / predictedCount : null,
    recall: actualCount ? hits / actualCount : null,
    falsePositivesPerLayerToken: n ? (predictedCount - hits) / n : null,
    potentialUsefulBytes: useful,
    potentialWastedBytes: wasted,
    wastedShareOfPrefetch: useful + wasted ? wasted / (useful + wasted) : null,
    perLayerRecall: [...perLayer.entries()].sort((x, y) => x[0] - y[0]).map(([l, v]) => ({ layer: l, recall: v.hits / (v.n * k) })),
  };
}

export function leadTimes(traces) {
  const out = { P1: [], P2: [], P3: [] };
  const costs = { P1: [], P2: [], P3: [] };
  for (const { t } of traces) {
    if (t.version < 3) continue; // v2 source timestamps are not prediction-ready timestamps.
    const tm = new Map(t.timing.map((x) => [`${x.layer}:${x.token}`, x]));
    for (const p of t.predictionTiming) {
      if (p.phase !== 1) continue;
      const target = tm.get(`${p.layer}:${p.token}`);
      if (!target?.topkUs || p.readyUs > target.topkUs) throw new Error("prediction not available before target routing");
      out[`P${p.kind}`].push(target.topkUs - p.readyUs);
      costs[`P${p.kind}`].push(p.readyUs - p.startUs);
    }
  }
  const q = (v, p) => (v.length ? [...v].sort((x, y) => x - y)[Math.floor(p * (v.length - 1))] : null);
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { n: v.length, p10Us: q(v, 0.1), p50Us: q(v, 0.5), p90Us: q(v, 0.9), costP50Us: q(costs[k], 0.5), costP90Us: q(costs[k], 0.9) }]));
}

if (process.argv[1]?.endsWith("predictability.mjs")) {
const a = process.argv.slice(2);
const opt = (k, d) => a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d;
const { readGguf, modelFacts } = await import("../../apps/server/src/modules/engine/gguf.ts");
const { expertLayout } = await import("../sim/model.mjs");
const metadata = opt("layout") ? JSON.parse(readFileSync(opt("layout"), "utf8")) : null;
const info = metadata?.info ?? readGguf(opt("model"));
const layout = expertLayout(info, metadata?.facts ?? modelFacts(info));
if (metadata) { validateBundle(opt("tune"), metadata.sha256); if (opt("heldout")) validateBundle(opt("heldout"), metadata.sha256); }
const expertBytes = new Map(layout.slices.map((ss, l) => [l, ss.reduce((n, s) => n + s.bytes, 0)]));
const categories = (file) => Object.fromEntries(JSON.parse(readFileSync(file, "utf8")).workloads.map((w) => [w.id, w.category]));
const load = (dir, cats) => traceFiles(dir).map((f) => {
  const id = traceId(f);
  if (!cats[id]) throw new Error(`uncatalogued trace ${id}`);
  const bytes = traceBytes(join(dir, f));
  const t = parseTrace(bytes);
  const promptSha256 = sha256(readFileSync(join(dir, `${id}.prompt.txt`)));
  if (t.nLayer !== layout.layers || t.nExpert !== layout.experts || t.k !== layout.k || !t.actual.some((r) => r.phase === 1)) throw new Error(`empty/mismatched trace ${id}`);
  return { id, sha256: sha256(bytes), promptSha256, category: cats[id], t };
});
const tune = load(opt("tune"), categories(opt("tune-workloads")));
const held = opt("heldout") ? load(opt("heldout"), categories(opt("heldout-workloads"))) : [];
if (!tune.length) throw new Error("empty tuning dataset");
if (opt("heldout")) {
  validateSplit(tune, held);
  const expected = Object.keys(categories(opt("heldout-workloads")));
  if (expected.some((id) => !held.some((h) => h.id === id))) throw new Error("held-out workload collection incomplete");
}
const k = tune[0].t.k;
const ms = [...new Set([k, k + 2, Math.round(1.5 * k), 2 * k].filter((m) => m <= tune[0].t.M))];
const predictors = ["P1", "P2", "P3", "B1", "B2"];
const cats = [...new Set([...tune, ...held].map((x) => x.category))];
const report = { status: held.length ? "held-out evaluation" : "tuning only; held-out evaluation unavailable", datasets: { tuning: tune.map(({id,sha256,promptSha256,category})=>({id,sha256,promptSha256,category})), heldout: held.map(({id,sha256,promptSha256,category})=>({id,sha256,promptSha256,category})) }, definitions: { precision: "intersection / number actually predicted", recall: "intersection / number actually activated", bytes: "potential payload bytes before cache filtering; actual I/O waste belongs to the simulator", leadTime: "target routing time minus prediction completion; includes interference from other research predictors", independence: "repeat runs are not independent prompts; no learned predictor; m chosen on tuning only" }, model: opt("model", metadata?.model).split(/[\\/]/).pop(), k, M: tune[0].t.M, expertBytesByLayer: Object.fromEntries(expertBytes), expertBytesRange: [Math.min(...expertBytes.values()), Math.max(...expertBytes.values())], ms, tune: {}, heldout: {}, heldoutByCategory: {}, leadTime: { tune: leadTimes(tune), heldout: leadTimes(held) } };
for (const p of predictors) {
  report.tune[p] = ms.map((m) => evaluate(tune, p, m, expertBytes));
  report.heldout[p] = ms.map((m) => evaluate(held, p, m, expertBytes));
  report.heldoutByCategory[p] = Object.fromEntries(cats.map((c) => [c, evaluate(held, p, k, expertBytes, (x) => x === c).recall]));
}
// m chosen on the TUNING set only: smallest m whose P1 recall ≥ 0.95, else the largest m.
const chosen = report.tune.P1.find((r) => r.recall >= 0.95)?.m ?? ms.at(-1);
report.chosenM = { rule: "smallest m with tuning-set P1 recall >= 0.95, else largest m", m: chosen, tune: report.tune.P1.find((r) => r.m === chosen), heldout: report.heldout.P1.find((r) => r.m === chosen) };

if (opt("json")) writeFileSync(opt("json"), JSON.stringify(report, null, 2));
const pct = (x) => (x === null ? "  n/a" : `${(x * 100).toFixed(1)}%`.padStart(6));
console.log(`${report.model}: k=${k}, M=${report.M}, ${report.expertBytesRange.map((b)=>(b/1e6).toFixed(2)).join("-")} MB per expert; tuning ${tune.length} workloads, held-out ${held.length}`);
console.log("predictor  m   | tuning: precision recall wasted% | held-out: precision recall wasted%");
for (const p of predictors)
  for (let i = 0; i < ms.length; i++) {
    const t = report.tune[p][i];
    const h = report.heldout[p][i];
    console.log(`${p.padEnd(9)} ${String(ms[i]).padStart(3)}  | ${pct(t.precision)} ${pct(t.recall)} ${pct(t.wastedShareOfPrefetch)} | ${pct(h.precision)} ${pct(h.recall)} ${pct(h.wastedShareOfPrefetch)}`);
  }
console.log(`held-out recall at m=k by category: ${predictors.map((p) => `${p} ${cats.map((c) => `${c}=${pct(report.heldoutByCategory[p][c]).trim()}`).join(" ")}`).join(" | ")}`);
for (const [set, lt] of Object.entries(report.leadTime)) console.log(`lead time (${set}, decode, traced): ${Object.entries(lt).map(([p, v]) => `${p} p50 ${v.p50Us}µs (p10 ${v.p10Us}, p90 ${v.p90Us})`).join(" · ")}`);
console.log(`m chosen on tuning set: ${chosen} -> held-out precision ${pct(report.chosenM.heldout.precision)}, recall ${pct(report.chosenM.heldout.recall)}`);

}
