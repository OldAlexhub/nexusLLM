import type { GgufInfo } from "../engine/gguf";
import { AppError } from "../shared";
// Input width, query width, value width, layers. Only the pinned manifests.
const topology: Record<string, [number, number, number, number]> = {
  "qwen2.5-0.5b-instruct": [896, 896, 128, 24],
  "qwen2.5-1.5b-instruct": [1536, 1536, 256, 28],
  "qwen3-4b-instruct-2507": [2560, 4096, 1024, 36],
};
export function verifyLayout(
  info: GgufInfo,
  bytes: number,
  base: { id: string; architecture: string },
  config: { rank: number; alpha?: number; targets?: string[] },
) {
  const shape = topology[base.id],
    m = info.metadata;
  if (
    !shape ||
    m["general.architecture"] !== base.architecture ||
    m["general.type"] !== "adapter" ||
    m["adapter.type"] !== "lora" ||
    m["adapter.lora.alpha"] !== (config.alpha ?? config.rank * 2)
  )
    throw AppError.invalid("Incompatible adapter metadata or scaling.");
  const [input, q, v, layers] = shape;
  const expected = new Map<string, number[]>();
  for (let i = 0; i < layers; i++)
    for (const proj of config.targets ?? ["q_proj", "v_proj"]) {
      const prefix = "blk." + i + ".attn_" + proj[0] + ".weight.lora_";
      expected.set(prefix + "a", [input, config.rank]);
      expected.set(prefix + "b", [config.rank, proj === "q_proj" ? q : v]);
    }
  let offset = 0;
  for (const t of info.tensors) {
    if (
      !expected.has(t.name) ||
      String(expected.get(t.name)) !== String(t.dims) ||
      t.type !== 0 ||
      !t.bytes ||
      t.offset !== offset
    )
      throw AppError.invalid(
        "Invalid adapter tensor inventory, layout or shape.",
      );
    expected.delete(t.name);
    offset += t.bytes;
  }
  if (expected.size || bytes !== info.dataOffset + offset)
    throw AppError.invalid("Truncated or incomplete adapter.");
}
