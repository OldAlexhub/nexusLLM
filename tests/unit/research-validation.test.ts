import { describe, expect, it } from "vitest";
// @ts-expect-error research ESM module
import { simulateTiming, chooseConfiguration, policies } from "../../benchmarks/sim/core.mjs";
// @ts-expect-error research ESM module
import { evaluate, ranked, leadTimes } from "../../benchmarks/trace/predictability.mjs";
// @ts-expect-error research ESM module
import { compareLogits, runCheckedSequence } from "../../benchmarks/trace/verify.mjs";
// @ts-expect-error research ESM module
import { parseTrace } from "../../benchmarks/trace/analyze.mjs";
// @ts-expect-error research ESM module
import { expertLayout, decodeStream } from "../../benchmarks/sim/model.mjs";
// @ts-expect-error research ESM module
import { validateSplit } from "../../benchmarks/trace/dataset.mjs";

const layout = { layers: 2, experts: 3, k: 1, entries: Array.from({ length: 6 }, (_, i) => ({ key: `${Math.floor(i / 3)}:${i % 3}`, layer: Math.floor(i / 3), bytes: 100, readBytes: 100, ranges: [{ bytes: 100 }] })) };
const row = (token: number, layer: number, expert = 0, prediction: string[] = []) => ({ request: "a", token, layer, actual: [`${layer}:${expert}`], predictedNext: prediction, predictionMs: 0 });
const base = { layout, budgetBytes: 10000, fixedBytes: 100, bandwidthBytesPerSec: 1000, latencyMs: 10, attentionMs: 20, expertMs: 30, stream: [row(0, 0), row(0, 1), row(1, 0), row(1, 1)] };

describe("timing simulation accounting", () => {
  it("matches a hand-computed no-cache execution and full-cache reuse", () => {
    const none = simulateTiming({ ...base, policy: "none" });
    expect(none.bytesRead).toBe(400);
    expect(none.timeMs).toBeCloseTo(4 * (20 + 110 + 30));
    expect(none.ioOverlapMs).toBe(0);
    const lru = simulateTiming({ ...base, policy: "lru" });
    expect(lru.bytesRead).toBe(200);
    expect(lru.demandHits).toBe(2);
    expect(lru.timeMs).toBeCloseTo(200 + 220);
  });
  it("charges predictor work, shares an in-flight read, and separates late from ready hits", () => {
    const r = simulateTiming({ ...base, stream: [row(0, 0, 0, ["1:0"]), row(0, 1)], prefetch: 1, predictorMs: 15 });
    expect(r.bytesRead).toBe(200);
    expect(r.latePrefetch).toBe(1);
    expect(r.demandHits).toBe(0);
    expect(r.predictionMs).toBe(15);
    expect(r.ioOverlapMs).toBeCloseTo(20);
    expect(r.prefetchBytes).toBe(r.usefulPrefetchBytes + r.wastedPrefetchBytes);
    expect(r.latePrefetchBytes).toBe(100);
    expect(r.onTimePrefetchBytes).toBe(0);
  });
  it("counts false predictions still resident at end and delays demand behind their reads", () => {
    const r = simulateTiming({ ...base, stream: [row(0, 0, 0, ["1:1"]), row(0, 1)], prefetch: 1 });
    expect(r.wastedPrefetchBytes).toBe(100);
    expect(r.unusedAtPredictedStepBytes).toBe(100);
    expect(r.usefulPrefetchBytes).toBe(0);
    expect(r.bytesRead).toBe(300);
    expect(r.timeMs).toBeGreaterThan(simulateTiming({ ...base, stream: [row(0, 0), row(0, 1)] }).timeMs);
  });
  it("never evicts outstanding reads even when the pool holds only one entry", () => {
    const r = simulateTiming({ ...base, budgetBytes: 572, stream: [row(0, 0, 0, ["1:0", "1:1"]), row(0, 1)], prefetch: 2 });
    expect(r.poolBytes).toBe(164);
    expect(r.skippedPrefetch).toBe(1);
    expect(r.peakPoolBytes).toBeLessThanOrEqual(r.poolBytes);
    expect(r.bytesRead).toBe(200);
    expect(r.usefulPrefetchBytes).toBe(100);
  });
  it("conserves bytes and budgets across all policies and variable object sizes", () => {
    const varied = { ...layout, entries: layout.entries.map((e, i) => ({ ...e, bytes: 100 + i * 11, readBytes: 100 + i * 11 })) };
    const stream = Array.from({ length: 30 }, (_, i) => row(Math.floor(i / 2), i % 2, i % 3, i % 2 ? [] : [`1:${(i + 2) % 3}`]));
    for (const policy of policies) for (const budgetBytes of [1, 800, 2000]) {
      const r = simulateTiming({ ...base, layout: varied, stream, policy, budgetBytes, prefetch: policy === "none" ? 0 : 1 });
      if (r.infeasible) continue;
      expect(r.bytesRead).toBe(r.demandReadBytes + r.prefetchBytes);
      expect(r.prefetchBytes).toBe(r.usefulPrefetchBytes + r.wastedPrefetchBytes);
      expect(r.demandHits + r.demandMisses + r.latePrefetch).toBe(stream.length);
      expect(r.peakPoolBytes).toBeLessThanOrEqual(r.poolBytes);
      expect(r.timeMs).toBeCloseTo(r.computeMs + r.predictionMs + r.stallMs);
    }
  });
  it("disables prediction when its latency benefit does not clear the threshold", () => {
    const off = { policy: "none", prefetch: 0, timeMs: 100 };
    expect(chooseConfiguration([off, { policy: "lru", prefetch: 1, timeMs: 99 }])).toEqual(off);
    expect(chooseConfiguration([off, { policy: "lru", prefetch: 1, timeMs: 90 }]).prefetch).toBe(1);
    expect(() => simulateTiming({ ...base, bandwidthBytesPerSec: 0 })).toThrow();
    expect(() => simulateTiming({ ...base, prefetch: 1, stream: [{ ...row(0, 0, 0, ["1:0"]), predictionMs: null }] })).toThrow(/predictor cost/);
  });
});

describe("prediction validation", () => {
  const t = { k: 2, actual: [{ token: 0, layer: 0, phase: 1, experts: [1, 2] }, { token: 1, layer: 0, phase: 1, experts: [0, 1] }], predictions: { 1: [], 2: [], 3: [] } };
  it("uses the actual prediction count when a baseline has fewer than m candidates", () => {
    const r = evaluate([{ t, category: "coding" }], "B1", 4, new Map([[0, 100]]));
    expect(r.predictedCount).toBe(2);
    expect(r.precision).toBe(0.5);
    expect(r.recall).toBe(0.5);
    expect(r.falsePositives).toBe(1);
    expect(r.potentialWastedBytes).toBe(100);
    expect(r.coverage).toBe(0.5);
  });
  it("does not let changed current/future actual routing alter baseline predictions", () => {
    const before = ranked(t).lists.B2.get("0:1");
    const changed = { ...t, actual: [t.actual[0], { ...t.actual[1], experts: [7, 8] }] };
    expect(ranked(changed).lists.B2.get("0:1")).toEqual(before);
  });
  it("uses completion timestamps and rejects post-routing predictions", () => {
    const trace = { version: 3, timing: [{ token: 0, layer: 1, topkUs: 100 }], predictionTiming: [{ token: 0, layer: 1, phase: 1, kind: 1, startUs: 30, readyUs: 50 }] };
    expect(leadTimes([{ t: trace }]).P1.p50Us).toBe(50);
    expect(leadTimes([{ t: trace }]).P1.costP50Us).toBe(20);
    trace.predictionTiming[0]!.readyUs = 101;
    expect(() => leadTimes([{ t: trace }])).toThrow(/before target/);
  });
});

describe("trace and correctness artifact integrity", () => {
  it("never launches another inference process after an abort or incomplete generation", async () => {
    for (const bad of [{ code: 1, aborted: "low memory" }, { code: 0, summary: { gen_tokens: 1, text_bytes: 1 }, textSha256: "hash" }]) {
      let calls = 0;
      const result = await runCheckedSequence(async () => { calls++; return bad; }, [[], [], []], 32);
      expect(calls).toBe(1);
      expect(result.complete).toBe(false);
    }
  });
  it("accounts for exact aligned tensor slices and refuses unknown model layouts", () => {
    const facts = { blockCount: 1, expertCount: 2, expertUsedCount: 1, splitCount: 1 };
    const info = { dataOffset: 32, tensors: ["gate", "up", "down"].map((part, i) => ({ name: `blk.0.ffn_${part}_exps.weight`, dims: [4, 4, 2], bytes: 64, offset: i * 64 })) };
    const l = expertLayout(info, facts, 64);
    expect(l.entries[0].bytes).toBe(96);
    expect(l.entries[0].readBytes).toBe(192);
    expect(l.entries[1].ranges[0].offset).toBe(64);
    expect(() => expertLayout({ ...info, tensors: info.tensors.slice(0, 2) }, facts)).toThrow(/gate\/up\/down/);
    expect(() => decodeStream([{ id: "a", trace: { nLayer: 1, nExpert: 2, k: 1, predictions: { 1: [] }, predictionTiming: [], actual: [] } }], l)).toThrow(/empty/);
  });
  it("rejects held-out aliases with identical prompts even when traces have different timestamps", () => {
    expect(() => validateSplit([{ id: "a", sha256: "a", promptSha256: "same" }], [{ id: "b", sha256: "b", promptSha256: "same" }])).toThrow(/overlapping/);
  });
  function trace() {
    const b = Buffer.alloc(64, 0);
    b.write("NXTR");
    [3, 1, 2, 1, 0, 0, 12].forEach((v, i) => b.writeUInt32LE(v, 4 + i * 4));
    b.writeUInt8(1, 38);
    b.fill(255, 40); b.writeUInt16LE(0, 40);
    return b;
  }
  it("rejects truncation, duplicates and out-of-range expert IDs", () => {
    const b = trace();
    expect(parseTrace(b).actual).toHaveLength(1);
    expect(() => parseTrace(b.subarray(0, 63))).toThrow(/truncated/);
    expect(() => parseTrace(Buffer.concat([b, b.subarray(32)]))).toThrow(/duplicate/);
    b.writeUInt16LE(2, 40);
    expect(() => parseTrace(b)).toThrow(/expert/);
  });
  it("checks token IDs and every logit, and refuses partial and nonfinite output", () => {
    const a = Buffer.alloc(20);
    a.write("NXLG"); a.writeUInt32LE(2, 4); a.writeInt32LE(1, 8); a.writeFloatLE(0.25, 12); a.writeFloatLE(0.5, 16);
    expect(compareLogits(a, a, 1).byteIdentical).toBe(true);
    const b = Buffer.from(a); b.writeFloatLE(0.6, 16);
    expect(compareLogits(a, b, 1).pass).toBe(false);
    expect(() => compareLogits(a, b.subarray(0, 19), 1)).toThrow(/incomplete/);
    b.writeFloatLE(NaN, 16);
    expect(() => compareLogits(a, b, 1)).toThrow(/nonfinite/);
  });
});
