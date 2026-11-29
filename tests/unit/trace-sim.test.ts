import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM module without types
import { analyze, parseTrace, simulate } from "../../benchmarks/trace/analyze.mjs";

function makeTrace(records: { token: number; layer: number; phase: number; kind: number; experts: number[] }[], nLayer: number, nExpert: number, k: number) {
  const recSize = 8 + 2 * k;
  const buf = Buffer.alloc(28 + records.length * recSize);
  buf.write("NXTR", 0, "latin1");
  [1, nLayer, nExpert, k, 1, 0].forEach((v, i) => buf.writeUInt32LE(v, 4 + i * 4));
  records.forEach((r, i) => {
    const o = 28 + i * recSize;
    buf.writeUInt32LE(r.token, o);
    buf.writeUInt16LE(r.layer, o + 4);
    buf.writeUInt8(r.phase, o + 6);
    buf.writeUInt8(r.kind, o + 7);
    r.experts.forEach((e, j) => buf.writeUInt16LE(e, o + 8 + 2 * j));
  });
  return buf;
}

describe("cache simulator", () => {
  it("matches exhaustive optimal eviction on all length-six traces of three objects", () => {
    const optimum = (seq: number[], cap: number, pos = 0, resident: number[] = []): number => {
      if (pos === seq.length) return 0;
      const key = seq[pos]!;
      if (resident.includes(key)) return 1 + optimum(seq, cap, pos + 1, resident);
      if (resident.length < cap) return optimum(seq, cap, pos + 1, [...resident, key]);
      return Math.max(...resident.map((_, victim) => optimum(seq, cap, pos + 1, resident.map((v, i) => i === victim ? key : v))));
    };
    for (let code = 0; code < 3 ** 6; code++) {
      const seq = Array.from({ length: 6 }, (_, i) => Math.floor(code / 3 ** i) % 3);
      for (const cap of [1, 2]) expect(simulate(seq, cap, "belady").hits).toBe(optimum(seq, cap));
    }
  });
  it("Belady is never worse than LRU or LFU and matches textbook cases", () => {
    // Cyclic scan larger than capacity: LRU gets 0 hits, Belady keeps a stable subset.
    const seq = Array.from({ length: 40 }, (_, i) => i % 5);
    expect(simulate(seq, 4, "lru").hits).toBe(0);
    const opt = simulate(seq, 4, "belady").hits;
    expect(opt).toBeGreaterThan(20);
    for (const p of ["lru", "lfu"]) expect(opt).toBeGreaterThanOrEqual(simulate(seq, 4, p).hits);
    expect(simulate([1, 1, 1], 1, "lru").hits).toBe(2);
    expect(simulate([1, 2, 1], 0, "lru").hits).toBe(0);
  });

  it("parses traces and reports skew, overlap and lookahead recall", () => {
    const recs = [];
    for (let t = 0; t < 20; t++) {
      for (let l = 0; l < 2; l++) {
        const experts = t % 2 ? [0, 1] : [0, 2]; // expert 0 always hot
        recs.push({ token: t, layer: l, phase: t < 4 ? 0 : 1, kind: 0, experts });
        if (l === 1) recs.push({ token: t, layer: 1, phase: t < 4 ? 0 : 1, kind: 1, experts: [0, 3] }); // half right
      }
    }
    const tr = parseTrace(makeTrace(recs, 2, 8, 2));
    expect(tr.actual).toHaveLength(40);
    expect(tr.predicted).toHaveLength(20);
    const a = analyze(tr, "decode");
    expect(a.tokens).toBe(16);
    expect(a.tokenToTokenOverlap).toBeCloseTo(0.5, 5); // expert 0 repeats, the other alternates
    expect(a.lookahead.recall).toBeCloseTo(0.5, 5);
    expect(a.skew.meanUnused).toBe(5);
    for (const s of a.cache) expect(s.belady).toBeGreaterThanOrEqual(s.lru);
  });

  it("rejects foreign files", () => {
    expect(() => parseTrace(Buffer.from("GGUF0000000000000000000000000000"))).toThrow(/not an NXTR/);
  });
});
