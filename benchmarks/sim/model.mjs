// Exact tensor slices from GGUF; unsupported layouts fail instead of receiving guessed sizes.
export function expertLayout(info, facts, alignment = 4096) {
  const { blockCount: layers, expertCount: experts, expertUsedCount: k } = facts;
  if (!layers || !experts || !k || facts.splitCount > 1) throw new Error("a complete, unsplit MoE GGUF is required");
  const slices = Array.from({ length: layers }, () => []);
  let denseBytes = 0;
  for (const t of info.tensors) {
    if (!Number.isSafeInteger(t.bytes) || t.bytes <= 0) throw new Error(`unknown tensor size: ${t.name}`);
    const match = t.name.match(/^blk\.(\d+)\.ffn_(gate|up|down)_exps\.weight$/);
    if (!match) {
      if (t.name.includes("_exps")) throw new Error(`unsupported expert tensor: ${t.name}`);
      denseBytes += t.bytes;
      continue;
    }
    const layer = Number(match[1]);
    if (!slices[layer] || t.dims.length !== 3 || t.dims[2] !== experts || t.bytes % experts) throw new Error(`unsupported expert layout: ${t.name}`);
    slices[layer].push({ name: t.name, offset: info.dataOffset + t.offset, bytes: t.bytes / experts });
  }
  if (slices.some((s) => s.length !== 3)) throw new Error("expected gate/up/down tensors at every layer");
  const entries = slices.flatMap((ss, layer) => Array.from({ length: experts }, (_, expert) => {
    const ranges = ss.map((s) => {
      const start = s.offset + expert * s.bytes;
      const offset = Math.floor(start / alignment) * alignment;
      return { offset, bytes: Math.ceil((start + s.bytes) / alignment) * alignment - offset };
    });
    return { key: `${layer}:${expert}`, layer, expert, bytes: ss.reduce((n, s) => n + s.bytes, 0), readBytes: ranges.reduce((n, r) => n + r.bytes, 0), ranges };
  }));
  return { layers, experts, k, denseBytes, entries, slices, alignment };
}

export function decodeStream(traces, layout) {
  const stream = [];
  for (const { id, trace } of traces) {
    if (trace.nLayer !== layout.layers || trace.nExpert !== layout.experts || trace.k !== layout.k) throw new Error(`model/trace mismatch: ${id}`);
    const predictions = new Map(trace.predictions[1].filter((r) => r.phase === 1).map((r) => [`${r.token}:${r.layer}`, r.ranked]));
    const times = new Map(trace.predictionTiming.filter((r) => r.phase === 1 && r.kind === 1).map((r) => [`${r.token}:${r.layer}`, r]));
    const byToken = new Map();
    for (const r of trace.actual.filter((r) => r.phase === 1)) {
      if (!byToken.has(r.token)) byToken.set(r.token, []);
      byToken.get(r.token).push(r);
    }
    if (!byToken.size) throw new Error(`empty decode trace: ${id}`);
    for (const [token, records] of [...byToken].sort((a, b) => a[0] - b[0])) {
      records.sort((a, b) => a.layer - b.layer);
      if (records.length !== layout.layers || records.some((r, l) => r.layer !== l)) throw new Error(`incomplete decode token: ${id}:${token}`);
      for (const r of records) {
        const target = `${token}:${r.layer + 1}`;
        const timing = times.get(target);
        stream.push({ request: id, token, layer: r.layer, actual: r.experts.map((e) => `${r.layer}:${e}`), predictedNext: predictions.get(target)?.map((e) => `${r.layer + 1}:${e}`) ?? [], predictionMs: timing ? (timing.readyUs - timing.startUs) / 1000 : null });
      }
    }
  }
  return stream;
}
