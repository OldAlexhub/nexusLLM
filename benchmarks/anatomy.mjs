#!/usr/bin/env node
// Memory anatomy of a GGUF model from its header and tensor table only (no weights are read; partial downloads work).
// Groups tensor bytes into routed experts, shared experts, attention, embeddings/lm_head, router and the rest, and
// derives the expert bytes a token touches (top-k × layers × bytes per expert) and the KV cost per 1k tokens.
// Usage: node --import tsx benchmarks/anatomy.mjs <model.gguf> [more.gguf ...] [--json]
const { readGguf, modelFacts, kvCacheBytes } = await import("../apps/server/src/modules/engine/gguf.ts");

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;
const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const out = [];
for (const f of files) {
  const info = readGguf(f);
  const x = modelFacts(info);
  const groups = {};
  for (const t of info.tensors) {
    const g = /_exps/.test(t.name) ? "routed_experts" : /shexp/.test(t.name) ? "shared_experts" : /^token_embd|^output\.weight/.test(t.name) ? "embeddings_lm_head" : /attn/.test(t.name) ? "attention" : /ffn_gate_inp/.test(t.name) ? "router" : /ffn_(up|down|gate)\.weight/.test(t.name) ? "dense_ffn" : "norms_other";
    groups[g] = (groups[g] ?? 0) + (t.bytes ?? 0);
  }
  const moeLayers = new Set(info.tensors.filter((t) => /_exps/.test(t.name)).map((t) => t.name.split(".")[1])).size;
  // Quantization can give layers different byte sizes. Do not extrapolate layer zero to the entire model.
  const perExpert = x.expertCount && moeLayers ? x.expertBytes / x.expertCount / moeLayers : 0;
  const r = {
    file: f.split(/[\\/]/).pop(),
    architecture: x.architecture,
    layers: x.blockCount,
    moeLayers,
    experts: x.expertCount,
    topK: x.expertUsedCount,
    parameters: x.parameters,
    quantization: x.quantization,
    weightBytes: x.weightBytes,
    groups,
    bytesPerExpertPerLayer: perExpert,
    expertSizeMethod: "Mean over actual routed tensor bytes across all MoE layers",
    routedBytesPerToken: x.expertCount ? x.expertBytes * (x.expertUsedCount ?? 0) / x.expertCount : 0,
    denseBytes: (x.weightBytes ?? 0) - x.expertBytes,
    kvBytesPer1kTokens: kvCacheBytes(x, 1024),
    contextLength: x.contextLength,
  };
  out.push(r);
  if (!process.argv.includes("--json")) {
    console.log(`## ${r.file}: ${r.architecture}, ${r.layers} layers (${moeLayers} MoE), ${r.experts ?? 0} experts top-${r.topK ?? 0}, ${(r.parameters / 1e9).toFixed(2)}B params, ${r.quantization}`);
    for (const [g, b] of Object.entries(groups).sort((a, b) => b[1] - a[1])) console.log(`   ${g.padEnd(20)} ${(b / GiB).toFixed(3).padStart(8)} GiB  ${((b / r.weightBytes) * 100).toFixed(1).padStart(5)}%`);
    if (r.experts) console.log(`   mean expert/layer ${(perExpert / MiB).toFixed(2)} MiB; routed bytes per token ${(r.routedBytesPerToken / GiB).toFixed(3)} GiB; dense ${(r.denseBytes / GiB).toFixed(3)} GiB`);
    console.log(`   KV per 1024 tokens (f16) ${(r.kvBytesPer1kTokens / MiB).toFixed(1)} MiB; native context ${r.contextLength}`);
  }
}
if (process.argv.includes("--json")) console.log(JSON.stringify(out, null, 2));
