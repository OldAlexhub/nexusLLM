/**
 * Curated model catalog. Every entry's licence, file size and SHA-256 were read from the Hugging Face API on the
 * date in `license.verifiedOn` (see docs/MODEL_COMPATIBILITY.md and docs/LICENSE_REGISTRY.md). URLs are pinned to a
 * repository revision so the bytes cannot change underneath a checksum.
 */
export interface CatalogFile {
  name: string;
  url: string;
  sha256: string;
  size: number;
}

export interface CatalogEntry {
  id: string;
  name: string;
  family: string;
  kind: "chat" | "embedding";
  description: string;
  capabilities: (
    | "chat"
    | "coding"
    | "reasoning"
    | "tools"
    | "embedding"
    | "multilingual"
    | "thinking"
  )[];
  parameters: string;
  activeParameters?: string;
  architecture: "dense" | "moe";
  quantization: string;
  contextLength: number;
  license: {
    id: string;
    url: string;
    commercialUse: boolean;
    verifiedOn: string;
    note?: string;
  };
  source: {
    repo: string;
    revision: string;
    publisher: "official" | "community";
  };
  files: CatalogFile[];
  tier: "test" | "small" | "medium" | "large";
  /** Practical guidance shown before install. */
  notes: string;
  /** Verified to load and answer on the pinned engine build in this repository's tests. */
  verifiedOnEngine: boolean;
}

const hf = (repo: string, rev: string, file: string) =>
  `https://huggingface.co/${repo}/resolve/${rev}/${file}`;
const APACHE = "https://www.apache.org/licenses/LICENSE-2.0";
const VERIFIED = "2026-11-28";

export const CATALOG: CatalogEntry[] = [
  {
    id: "qwen3-4b-instruct-2507-q4km",
    name: "Qwen3 4B Instruct 2507",
    family: "Qwen3",
    kind: "chat",
    description:
      "Non-thinking instruction model; optional local LoRA training uses pinned original Qwen weights.",
    capabilities: ["chat", "coding", "reasoning", "tools", "multilingual"],
    parameters: "4B",
    architecture: "dense",
    quantization: "Q4_K_M",
    contextLength: 262144,
    license: {
      id: "Apache-2.0",
      url: "https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507/blob/cdbee75f17c01a7cc42f958dc650907174af0554/LICENSE",
      commercialUse: true,
      verifiedOn: "2026-11-29",
    },
    source: {
      repo: "unsloth/Qwen3-4B-Instruct-2507-GGUF",
      revision: "a06e946bb6b655725eafa393f4a9745d460374c9",
      publisher: "community",
    },
    files: [
      {
        name: "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
        url: hf(
          "unsloth/Qwen3-4B-Instruct-2507-GGUF",
          "a06e946bb6b655725eafa393f4a9745d460374c9",
          "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
        ),
        sha256:
          "3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597",
        size: 2497281120,
      },
    ],
    tier: "small",
    notes:
      "Apache-licensed original weights; community GGUF quantization. Use the platform's bounded context; full advertised context requires much more memory. Training availability is separate from inference.",
    verifiedOnEngine: true,
  },
  {
    id: "qwen2.5-0.5b-instruct-q4km",
    name: "Qwen2.5 0.5B Instruct",
    family: "Qwen2.5",
    kind: "chat",
    description:
      "Tiny, fast assistant for testing and simple tasks. Runs on any CPU.",
    capabilities: ["chat", "tools", "multilingual"],
    parameters: "0.63B",
    architecture: "dense",
    quantization: "Q4_K_M",
    contextLength: 32768,
    license: {
      id: "Apache-2.0",
      url: APACHE,
      commercialUse: true,
      verifiedOn: VERIFIED,
    },
    source: {
      repo: "Qwen/Qwen2.5-0.5B-Instruct-GGUF",
      revision: "9217f5db79a29953eb74d5343926648285ec7e67",
      publisher: "official",
    },
    files: [
      {
        name: "qwen2.5-0.5b-instruct-q4_k_m.gguf",
        url: hf(
          "Qwen/Qwen2.5-0.5B-Instruct-GGUF",
          "9217f5db79a29953eb74d5343926648285ec7e67",
          "qwen2.5-0.5b-instruct-q4_k_m.gguf",
        ),
        sha256:
          "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db",
        size: 491400032,
      },
    ],
    tier: "test",
    notes:
      "Good for checking that everything works. Too small for reliable company knowledge answers.",
    verifiedOnEngine: true,
  },
  {
    id: "qwen2.5-1.5b-instruct-q4km",
    name: "Qwen2.5 1.5B Instruct",
    family: "Qwen2.5",
    kind: "chat",
    description:
      "Small general assistant; responsive on CPU, suitable for FAQ-style specialists.",
    capabilities: ["chat", "tools", "multilingual"],
    parameters: "1.5B",
    architecture: "dense",
    quantization: "Q4_K_M",
    contextLength: 32768,
    license: {
      id: "Apache-2.0",
      url: APACHE,
      commercialUse: true,
      verifiedOn: VERIFIED,
    },
    source: {
      repo: "Qwen/Qwen2.5-1.5B-Instruct-GGUF",
      revision: "91cad51170dc346986eccefdc2dd33a9da36ead9",
      publisher: "official",
    },
    files: [
      {
        name: "qwen2.5-1.5b-instruct-q4_k_m.gguf",
        url: hf(
          "Qwen/Qwen2.5-1.5B-Instruct-GGUF",
          "91cad51170dc346986eccefdc2dd33a9da36ead9",
          "qwen2.5-1.5b-instruct-q4_k_m.gguf",
        ),
        sha256:
          "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e",
        size: 1117320736,
      },
    ],
    tier: "small",
    notes: "A sensible first real model for a 32 GB CPU server.",
    verifiedOnEngine: false,
  },
  {
    id: "qwen3-4b-q4km",
    name: "Qwen3 4B",
    family: "Qwen3",
    kind: "chat",
    description:
      "Capable small model with optional thinking mode for harder questions.",
    capabilities: ["chat", "reasoning", "thinking", "tools", "multilingual"],
    parameters: "4B",
    architecture: "dense",
    quantization: "Q4_K_M",
    contextLength: 40960,
    license: {
      id: "Apache-2.0",
      url: APACHE,
      commercialUse: true,
      verifiedOn: VERIFIED,
    },
    source: {
      repo: "Qwen/Qwen3-4B-GGUF",
      revision: "bc640142c66e1fdd12af0bd68f40445458f3869b",
      publisher: "official",
    },
    files: [
      {
        name: "Qwen3-4B-Q4_K_M.gguf",
        url: hf(
          "Qwen/Qwen3-4B-GGUF",
          "bc640142c66e1fdd12af0bd68f40445458f3869b",
          "Qwen3-4B-Q4_K_M.gguf",
        ),
        sha256:
          "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5",
        size: 2497280256,
      },
    ],
    tier: "small",
    notes:
      "Thinking mode improves reasoning but uses more tokens (slower answers).",
    verifiedOnEngine: false,
  },
  {
    id: "qwen3.5-9b-q4km",
    name: "Qwen3.5 9B",
    family: "Qwen3.5",
    kind: "chat",
    description:
      "Local text generation for coding, tool use and reasoning. Supports non-thinking mode for structured file edits.",
    capabilities: [
      "chat",
      "coding",
      "tools",
      "reasoning",
      "thinking",
      "multilingual",
    ],
    parameters: "9B",
    architecture: "dense",
    quantization: "Q4_K_M",
    contextLength: 262144,
    license: {
      id: "Apache-2.0",
      url: APACHE,
      commercialUse: true,
      verifiedOn: "2027-01-02",
      note: "Unsloth GGUF conversion of Qwen/Qwen3.5-9B. No vision projector is included.",
    },
    source: {
      repo: "unsloth/Qwen3.5-9B-GGUF",
      revision: "3885219b6810b007914f3a7950a8d1b469d598a5",
      publisher: "community",
    },
    files: [
      {
        name: "Qwen3.5-9B-Q4_K_M.gguf",
        url: hf(
          "unsloth/Qwen3.5-9B-GGUF",
          "3885219b6810b007914f3a7950a8d1b469d598a5",
          "Qwen3.5-9B-Q4_K_M.gguf",
        ),
        sha256:
          "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8",
        size: 5680522464,
      },
    ],
    tier: "medium",
    notes:
      "Use a recent llama.cpp build with Qwen3.5 support. Start with a short context and test the project on your CPU. Published full-precision scores do not establish local quantized performance.",
    verifiedOnEngine: false,
  },
  {
    id: "qwen2.5-coder-7b-instruct-q4km",
    name: "Qwen2.5 Coder 7B Instruct",
    family: "Qwen2.5-Coder",
    kind: "chat",
    description:
      "Strong coding model for code generation, review and explanation.",
    capabilities: ["chat", "coding", "tools"],
    parameters: "7.6B",
    architecture: "dense",
    quantization: "Q4_K_M",
    contextLength: 32768,
    license: {
      id: "Apache-2.0",
      url: APACHE,
      commercialUse: true,
      verifiedOn: VERIFIED,
    },
    source: {
      repo: "Qwen/Qwen2.5-Coder-7B-Instruct-GGUF",
      revision: "13fb94bfda8c8cf22497dc57b78f391a9acb426a",
      publisher: "official",
    },
    files: [
      {
        name: "qwen2.5-coder-7b-instruct-q4_k_m.gguf",
        url: hf(
          "Qwen/Qwen2.5-Coder-7B-Instruct-GGUF",
          "13fb94bfda8c8cf22497dc57b78f391a9acb426a",
          "qwen2.5-coder-7b-instruct-q4_k_m.gguf",
        ),
        sha256:
          "509287f78cb4d4cf6b3843734733b914b2c158e43e22a7f4bf5e963800894d3c",
        size: 4683073536,
      },
    ],
    tier: "medium",
    notes: "Speed on the target CPU has not been benchmarked yet.",
    verifiedOnEngine: false,
  },
  {
    id: "qwen3-8b-q4km",
    name: "Qwen3 8B",
    family: "Qwen3",
    kind: "chat",
    description:
      "General-purpose model with thinking mode; good quality for company specialists.",
    capabilities: ["chat", "reasoning", "thinking", "tools", "multilingual"],
    parameters: "8.2B",
    architecture: "dense",
    quantization: "Q4_K_M",
    contextLength: 40960,
    license: {
      id: "Apache-2.0",
      url: APACHE,
      commercialUse: true,
      verifiedOn: VERIFIED,
    },
    source: {
      repo: "Qwen/Qwen3-8B-GGUF",
      revision: "7c41481f57cb95916b40956ab2f0b139b296d974",
      publisher: "official",
    },
    files: [
      {
        name: "Qwen3-8B-Q4_K_M.gguf",
        url: hf(
          "Qwen/Qwen3-8B-GGUF",
          "7c41481f57cb95916b40956ab2f0b139b296d974",
          "Qwen3-8B-Q4_K_M.gguf",
        ),
        sha256:
          "d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785",
        size: 5027783488,
      },
    ],
    tier: "medium",
    notes: "Speed on the target CPU has not been benchmarked yet.",
    verifiedOnEngine: false,
  },
  {
    id: "gpt-oss-20b-mxfp4",
    name: "gpt-oss 20B",
    family: "gpt-oss",
    kind: "chat",
    description:
      "Open-weight reasoning model (Mixture-of-Experts, ~3.6B active parameters per token).",
    capabilities: ["chat", "reasoning", "thinking", "tools"],
    parameters: "21B",
    activeParameters: "3.6B",
    architecture: "moe",
    quantization: "MXFP4",
    contextLength: 131072,
    license: {
      id: "Apache-2.0",
      url: APACHE,
      commercialUse: true,
      verifiedOn: VERIFIED,
      note: "Also subject to the gpt-oss usage policy published with the model.",
    },
    source: {
      repo: "ggml-org/gpt-oss-20b-GGUF",
      revision: "41e8a94d15d62070b36cf4553a0250717ecf46b8",
      publisher: "official",
    },
    files: [
      {
        name: "gpt-oss-20b-MXFP4.gguf",
        url: hf(
          "ggml-org/gpt-oss-20b-GGUF",
          "41e8a94d15d62070b36cf4553a0250717ecf46b8",
          "gpt-oss-20b-MXFP4.gguf",
        ),
        sha256:
          "27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901",
        size: 12109566624,
      },
    ],
    tier: "large",
    notes:
      "12.1 GB of weights plus context. Not yet benchmarked on this hardware.",
    verifiedOnEngine: false,
  },
  {
    id: "qwen3-coder-30b-a3b-instruct-q4km",
    name: "Qwen3 Coder 30B-A3B Instruct",
    family: "Qwen3-Coder",
    kind: "chat",
    description:
      "Large coding Mixture-of-Experts model (~3.3B active parameters per token).",
    capabilities: ["chat", "coding", "tools"],
    parameters: "30.5B",
    activeParameters: "3.3B",
    architecture: "moe",
    quantization: "Q4_K_M",
    contextLength: 262144,
    license: {
      id: "Apache-2.0",
      url: APACHE,
      commercialUse: true,
      verifiedOn: VERIFIED,
      note: "Community GGUF conversion (unsloth) of the Apache-2.0 base model Qwen/Qwen3-Coder-30B-A3B-Instruct; no official GGUF was found.",
    },
    source: {
      repo: "unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF",
      revision: "b17cb02dd882d5b6ab62fc777ad2995f19668350",
      publisher: "community",
    },
    files: [
      {
        name: "Qwen3-Coder-30B-A3B-Instruct-Q4_K_M.gguf",
        url: hf(
          "unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF",
          "b17cb02dd882d5b6ab62fc777ad2995f19668350",
          "Qwen3-Coder-30B-A3B-Instruct-Q4_K_M.gguf",
        ),
        sha256:
          "fadc3e5f8d42bf7e894a785b05082e47daee4df26680389817e2093056f088ad",
        size: 18556689568,
      },
    ],
    tier: "large",
    notes:
      "18.6 GB file: exceeds a 16 GB budget unless Experimental oversized loading is enabled. Not yet benchmarked.",
    verifiedOnEngine: false,
  },
  {
    id: "nomic-embed-text-v1.5-q4km",
    name: "Nomic Embed Text v1.5",
    family: "nomic-embed",
    kind: "embedding",
    description:
      "Local text embeddings (768 dimensions) for knowledge search and memory.",
    capabilities: ["embedding"],
    parameters: "137M",
    architecture: "dense",
    quantization: "Q4_K_M",
    contextLength: 2048,
    license: {
      id: "Apache-2.0",
      url: APACHE,
      commercialUse: true,
      verifiedOn: VERIFIED,
    },
    source: {
      repo: "nomic-ai/nomic-embed-text-v1.5-GGUF",
      revision: "0188c9bf409793f810680a5a431e7b899c46104c",
      publisher: "official",
    },
    files: [
      {
        name: "nomic-embed-text-v1.5.Q4_K_M.gguf",
        url: hf(
          "nomic-ai/nomic-embed-text-v1.5-GGUF",
          "0188c9bf409793f810680a5a431e7b899c46104c",
          "nomic-embed-text-v1.5.Q4_K_M.gguf",
        ),
        sha256:
          "d4e388894e09cf3816e8b0896d81d265b55e7a9fff9ab03fe8bf4ef5e11295ac",
        size: 84106624,
      },
    ],
    tier: "test",
    notes:
      "Recommended: enables meaning-based search in knowledge bases and memory.",
    verifiedOnEngine: true,
  },
  {
    id: "qwen3-embedding-0.6b-q8",
    name: "Qwen3 Embedding 0.6B",
    family: "Qwen3-Embedding",
    kind: "embedding",
    description: "Multilingual embeddings with long inputs (1024 dimensions).",
    capabilities: ["embedding", "multilingual"],
    parameters: "0.6B",
    architecture: "dense",
    quantization: "Q8_0",
    contextLength: 32768,
    license: {
      id: "Apache-2.0",
      url: APACHE,
      commercialUse: true,
      verifiedOn: VERIFIED,
    },
    source: {
      repo: "Qwen/Qwen3-Embedding-0.6B-GGUF",
      revision: "370f27d7550e0def9b39c1f16d3fbaa13aa67728",
      publisher: "official",
    },
    files: [
      {
        name: "Qwen3-Embedding-0.6B-Q8_0.gguf",
        url: hf(
          "Qwen/Qwen3-Embedding-0.6B-GGUF",
          "370f27d7550e0def9b39c1f16d3fbaa13aa67728",
          "Qwen3-Embedding-0.6B-Q8_0.gguf",
        ),
        sha256:
          "06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439",
        size: 639150592,
      },
    ],
    tier: "small",
    notes:
      "Better for non-English documents; larger than Nomic Embed (0.6B vs 137M parameters).",
    verifiedOnEngine: false,
  },
];

/** Excluded after licence review — kept here so the reason is visible. */
export const EXCLUDED_MODELS = [
  {
    name: "Qwen2.5 3B Instruct",
    reason:
      "Licensed under the Qwen Research License (not Apache-2.0); commercial client-serving is restricted.",
  },
];

export function catalogEntry(id: string): CatalogEntry | undefined {
  return CATALOG.find((c) => c.id === id);
}
