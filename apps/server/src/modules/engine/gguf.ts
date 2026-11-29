import { closeSync, fstatSync, openSync, readSync } from "node:fs";

/**
 * GGUF (v2/v3) metadata reader. Reads the header, key/value metadata and tensor table — never the weights — using a
 * sliding buffer, so a 30 GB file is analysed in milliseconds with a few MB of memory.
 */

/** ggml tensor types → [elements per block, bytes per block]. Unknown types are reported, not guessed. */
const GGML_TYPES: Record<number, { name: string; block: number; bytes: number }> = {
  0: { name: "F32", block: 1, bytes: 4 },
  1: { name: "F16", block: 1, bytes: 2 },
  2: { name: "Q4_0", block: 32, bytes: 18 },
  3: { name: "Q4_1", block: 32, bytes: 20 },
  6: { name: "Q5_0", block: 32, bytes: 22 },
  7: { name: "Q5_1", block: 32, bytes: 24 },
  8: { name: "Q8_0", block: 32, bytes: 34 },
  9: { name: "Q8_1", block: 32, bytes: 36 },
  10: { name: "Q2_K", block: 256, bytes: 84 },
  11: { name: "Q3_K", block: 256, bytes: 110 },
  12: { name: "Q4_K", block: 256, bytes: 144 },
  13: { name: "Q5_K", block: 256, bytes: 176 },
  14: { name: "Q6_K", block: 256, bytes: 210 },
  15: { name: "Q8_K", block: 256, bytes: 292 },
  16: { name: "IQ2_XXS", block: 256, bytes: 66 },
  17: { name: "IQ2_XS", block: 256, bytes: 74 },
  18: { name: "IQ3_XXS", block: 256, bytes: 98 },
  19: { name: "IQ1_S", block: 256, bytes: 50 },
  20: { name: "IQ4_NL", block: 32, bytes: 18 },
  21: { name: "IQ3_S", block: 256, bytes: 110 },
  22: { name: "IQ2_S", block: 256, bytes: 82 },
  23: { name: "IQ4_XS", block: 256, bytes: 136 },
  24: { name: "I8", block: 1, bytes: 1 },
  25: { name: "I16", block: 1, bytes: 2 },
  26: { name: "I32", block: 1, bytes: 4 },
  27: { name: "I64", block: 1, bytes: 8 },
  28: { name: "F64", block: 1, bytes: 8 },
  29: { name: "IQ1_M", block: 256, bytes: 56 },
  30: { name: "BF16", block: 1, bytes: 2 },
  34: { name: "TQ1_0", block: 256, bytes: 54 },
  35: { name: "TQ2_0", block: 256, bytes: 66 },
  39: { name: "MXFP4", block: 32, bytes: 17 },
};

/** general.file_type → label (llama_ftype). */
const FILE_TYPES: Record<number, string> = {
  0: "F32", 1: "F16", 2: "Q4_0", 3: "Q4_1", 7: "Q8_0", 8: "Q5_0", 9: "Q5_1", 10: "Q2_K", 11: "Q3_K_S", 12: "Q3_K_M", 13: "Q3_K_L",
  14: "Q4_K_S", 15: "Q4_K_M", 16: "Q5_K_S", 17: "Q5_K_M", 18: "Q6_K", 19: "IQ2_XXS", 20: "IQ2_XS", 21: "Q2_K_S", 22: "IQ3_XS",
  23: "IQ3_XXS", 24: "IQ1_S", 25: "IQ4_NL", 26: "IQ3_S", 27: "IQ3_M", 28: "IQ2_S", 29: "IQ2_M", 30: "IQ4_XS", 31: "IQ1_M",
  32: "BF16", 36: "TQ1_0", 37: "TQ2_0", 38: "MXFP4_MOE",
};

type Scalar = number | bigint | boolean | string;
export type GgufValue = Scalar | { arrayType: number; length: number; sample: Scalar[] };

export interface GgufTensor {
  name: string;
  offset: number;
  dims: number[];
  type: number;
  typeName: string;
  elements: number;
  bytes: number | null;
}

export interface GgufInfo {
  version: number;
  dataOffset: number;
  tensorCount: number;
  metadata: Record<string, GgufValue>;
  tensors: GgufTensor[];
}

class Reader {
  private buf: Buffer;
  private start = 0; // file offset of buf[0]
  private len = 0;
  pos = 0; // absolute file offset

  constructor(
    private readonly fd: number,
    private readonly size: number,
    chunk = 4 * 1024 * 1024,
  ) {
    this.buf = Buffer.alloc(chunk);
  }

  private ensure(n: number) {
    if (this.pos + n > this.size) throw new Error("Unexpected end of file: the GGUF file is truncated or corrupt.");
    if (this.pos >= this.start && this.pos + n <= this.start + this.len) return;
    if (n > this.buf.length) this.buf = Buffer.alloc(n * 2);
    this.start = this.pos;
    this.len = readSync(this.fd, this.buf, 0, this.buf.length, this.pos);
    if (this.len < n) throw new Error("Unexpected end of file.");
  }

  private at(): number {
    return this.pos - this.start;
  }

  u8() { this.ensure(1); const v = this.buf.readUInt8(this.at()); this.pos += 1; return v; }
  i8() { this.ensure(1); const v = this.buf.readInt8(this.at()); this.pos += 1; return v; }
  u16() { this.ensure(2); const v = this.buf.readUInt16LE(this.at()); this.pos += 2; return v; }
  i16() { this.ensure(2); const v = this.buf.readInt16LE(this.at()); this.pos += 2; return v; }
  u32() { this.ensure(4); const v = this.buf.readUInt32LE(this.at()); this.pos += 4; return v; }
  i32() { this.ensure(4); const v = this.buf.readInt32LE(this.at()); this.pos += 4; return v; }
  f32() { this.ensure(4); const v = this.buf.readFloatLE(this.at()); this.pos += 4; return v; }
  f64() { this.ensure(8); const v = this.buf.readDoubleLE(this.at()); this.pos += 8; return v; }
  u64() { this.ensure(8); const v = this.buf.readBigUInt64LE(this.at()); this.pos += 8; return v; }
  i64() { this.ensure(8); const v = this.buf.readBigInt64LE(this.at()); this.pos += 8; return v; }

  str(maxKeep = 1 << 20): string {
    const n = Number(this.u64());
    if (n > 64 * 1024 * 1024) throw new Error("Implausible string length in GGUF metadata.");
    if (n > maxKeep) {
      this.pos += n; // skip without materialising
      return "";
    }
    this.ensure(n);
    const v = this.buf.toString("utf8", this.at(), this.at() + n);
    this.pos += n;
    return v;
  }
}

function readScalar(r: Reader, type: number, keepStrings = true): Scalar {
  switch (type) {
    case 0: return r.u8();
    case 1: return r.i8();
    case 2: return r.u16();
    case 3: return r.i16();
    case 4: return r.u32();
    case 5: return r.i32();
    case 6: return r.f32();
    case 7: return r.u8() !== 0;
    case 8: return r.str(keepStrings ? 1 << 20 : 0);
    case 10: return r.u64();
    case 11: return r.i64();
    case 12: return r.f64();
    default: throw new Error(`Unknown GGUF value type ${type}.`);
  }
}

const SAMPLE = 16;

export function readGguf(path: string): GgufInfo {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const r = new Reader(fd, size);
    const magic = r.u32();
    if (magic !== 0x46554747) throw new Error("This file is not a GGUF model (wrong signature).");
    const version = r.u32();
    if (version < 2 || version > 3) throw new Error(`GGUF version ${version} is not supported.`);
    const tensorCount = Number(r.u64());
    const kvCount = Number(r.u64());
    if (tensorCount > 1_000_000 || kvCount > 1_000_000) throw new Error("Implausible GGUF header.");

    const metadata: Record<string, GgufValue> = {};
    for (let i = 0; i < kvCount; i++) {
      const key = r.str();
      const type = r.u32();
      if (type === 9) {
        const arrayType = r.u32();
        const length = Number(r.u64());
        const sample: Scalar[] = [];
        for (let j = 0; j < length; j++) {
          if (arrayType === 9) throw new Error("Nested GGUF arrays are not supported.");
          const v = readScalar(r, arrayType, j < SAMPLE);
          if (j < SAMPLE) sample.push(v);
        }
        metadata[key] = { arrayType, length, sample };
      } else {
        metadata[key] = readScalar(r, type);
      }
    }

    const tensors: GgufTensor[] = [];
    for (let i = 0; i < tensorCount; i++) {
      const name = r.str();
      const nDims = r.u32();
      if (nDims > 8) throw new Error("Implausible tensor rank.");
      const dims: number[] = [];
      for (let d = 0; d < nDims; d++) dims.push(Number(r.u64()));
      const type = r.u32();
      const offset = Number(r.u64());
      const elements = dims.reduce((a, b) => a * b, 1);
      const t = GGML_TYPES[type];
      tensors.push({ name, offset, dims, type, typeName: t?.name ?? `type${type}`, elements, bytes: t ? Math.ceil(elements / t.block) * t.bytes : null });
    }
    const alignment = Number(metadata["general.alignment"] ?? 32);
    if (!Number.isSafeInteger(alignment) || alignment <= 0) throw new Error("Invalid GGUF alignment.");
    return { version, dataOffset: Math.ceil(r.pos / alignment) * alignment, tensorCount, metadata, tensors };
  } finally {
    closeSync(fd);
  }
}

// ------------------------------------------------------------------ derived model facts

export interface ModelFacts {
  architecture: string | null;
  name: string | null;
  sizeLabel: string | null;
  license: string | null;
  quantization: string | null;
  contextLength: number | null;
  blockCount: number | null;
  embeddingLength: number | null;
  headCount: number | null;
  headCountKv: number | null;
  keyLength: number | null;
  valueLength: number | null;
  expertCount: number | null;
  expertUsedCount: number | null;
  vocabSize: number | null;
  poolingType: number | null;
  hasChatTemplate: boolean;
  chatTemplate: string | null;
  kind: "chat" | "embedding" | "completion";
  /** Exact parameter count from the tensor table (this shard only for split files). */
  parameters: number;
  weightBytes: number | null;
  /** Bytes in routed-expert tensors (*_exps). Zero for dense models. */
  expertBytes: number;
  /** Estimated bytes touched per token for MoE: dense part + active-expert share. */
  activeBytesPerToken: number | null;
  splitCount: number;
  tensorTypes: Record<string, number>;
}

function num(v: GgufValue | undefined): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  return null;
}

function str(v: GgufValue | undefined): string | null {
  return typeof v === "string" ? v : null;
}

export function modelFacts(info: GgufInfo): ModelFacts {
  const m = info.metadata;
  const arch = str(m["general.architecture"]);
  const k = (suffix: string) => (arch ? m[`${arch}.${suffix}`] : undefined);
  const headCount = num(k("attention.head_count"));
  const tokens = m["tokenizer.ggml.tokens"];
  const fileType = num(m["general.file_type"]);
  const expertCount = num(k("expert_count"));
  const expertUsed = num(k("expert_used_count"));
  const poolingType = num(k("pooling_type"));
  const chatTemplate = str(m["tokenizer.chat_template"]);

  let weightBytes: number | null = 0;
  let expertBytes = 0;
  const tensorTypes: Record<string, number> = {};
  for (const t of info.tensors) {
    tensorTypes[t.typeName] = (tensorTypes[t.typeName] ?? 0) + 1;
    if (t.bytes === null) weightBytes = null;
    else if (weightBytes !== null) weightBytes += t.bytes;
    if (/_exps\b|_exps\./.test(t.name) && t.bytes) expertBytes += t.bytes;
  }
  const activeBytesPerToken =
    weightBytes !== null && expertCount && expertUsed && expertBytes > 0
      ? Math.round(weightBytes - expertBytes + (expertBytes * expertUsed) / expertCount)
      : weightBytes;

  const embeddingArch = arch ? /bert|nomic|jina|e5|gte/.test(arch) : false;
  const kind: ModelFacts["kind"] = poolingType !== null || embeddingArch ? "embedding" : chatTemplate ? "chat" : "completion";

  return {
    architecture: arch,
    name: str(m["general.name"]),
    sizeLabel: str(m["general.size_label"]),
    license: str(m["general.license"]),
    quantization: fileType !== null ? (FILE_TYPES[fileType] ?? `ftype ${fileType}`) : null,
    contextLength: num(k("context_length")),
    blockCount: num(k("block_count")),
    embeddingLength: num(k("embedding_length")),
    headCount,
    headCountKv: num(k("attention.head_count_kv")) ?? headCount,
    keyLength: num(k("attention.key_length")),
    valueLength: num(k("attention.value_length")),
    expertCount,
    expertUsedCount: expertUsed,
    vocabSize: tokens && typeof tokens === "object" ? tokens.length : null,
    poolingType,
    hasChatTemplate: !!chatTemplate,
    chatTemplate: chatTemplate && chatTemplate.length <= 32_000 ? chatTemplate : null,
    kind,
    parameters: info.tensors.reduce((a, t) => a + t.elements, 0),
    weightBytes,
    expertBytes,
    activeBytesPerToken,
    splitCount: num(m["split.count"]) ?? 1,
    tensorTypes,
  };
}

/** KV cache bytes for a context length (f16 K and V; conservative for sliding-window/hybrid models). */
export function kvCacheBytes(f: ModelFacts, ctx: number, bytesPerElement = 2): number {
  if (!f.blockCount || !f.embeddingLength || !f.headCount) return Math.round(ctx * 0.25 * 1024 * 1024 * 0.5); // unknown: ~0.125 MB/token
  const headDim = f.keyLength ?? Math.floor(f.embeddingLength / f.headCount);
  const vDim = f.valueLength ?? headDim;
  const kv = f.headCountKv ?? f.headCount;
  return f.blockCount * ctx * kv * (headDim + vDim) * bytesPerElement;
}
