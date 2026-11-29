# Model Compatibility Registry

Compatibility is only claimed for what has been run. "Verified" means it loaded and produced output on the pinned
engine (llama.cpp b12774, CPU) in a recorded test or benchmark in this repository.

| Model | Architecture | Size (Q4_K_M) | Verified on engine | Evidence | Notes |
|---|---|---:|---|---|---|
| Qwen2.5-0.5B-Instruct | dense (qwen2) | 491 MB | **Yes** | e2e tests; BENCHMARKS E0-1/E0-2 | Test model; chat, streaming, specialists |
| nomic-embed-text-v1.5 | embedding (nomic-bert) | 84 MB | **Yes** | e2e tests (knowledge, memory) | Needs `search_query:`/`search_document:` prefixes (applied automatically) |
| OLMoE-1B-7B-0924-Instruct | MoE (olmoe), 64 experts, top-8, 16 layers | 4.21 GB | **Yes, workstation CPU** | BENCHMARKS E2-1/E2-3/E4-1 | Routing traces and narrow streaming smoke; trained context 4,096 |
| Qwen3-30B-A3B | MoE (qwen3moe), 128 experts, top-8, 48 layers | 18.56 GB | Pending | — | Research target; ~19 GB to be fully resident |
| Qwen2.5-1.5B-Instruct, Qwen3-4B/8B, Qwen2.5-Coder-7B, gpt-oss-20B, Qwen3-Coder-30B-A3B, Qwen3-Embedding-0.6B | various | see catalogue | No | — | In the catalogue; not yet run here |

## Memory anatomy (computed from tensor tables)

`npm run bench:anatomy -- <model.gguf>`

| Model | Routed experts (GiB) | Dense part (GiB) | Routed bytes per token (GiB) | KV per 1024 tokens (MiB, f16) |
|---|---:|---:|---:|---:|
| Qwen3-30B-A3B Q4_K_M | 16.348 | 0.929 | 1.022 | 96 |
| OLMoE-1B-7B Q4_K_M | 3.633 | 0.290 | 0.454 | 128 |
| Qwen2.5-0.5B Q4_K_M | 0 | 0.452 | 0 | 12 |

[Metadata-only report](../benchmarks/results/2026-11-29-model-anatomy.json). Routed bytes sum all actual expert tensors; mixed quantization means layer zero cannot represent every layer. These values exclude read alignment, OS caching and execution buffers. They do not prove that a model fits in RAM.

## Engine notes

* llama-server's host prompt cache (`--cache-ram`) defaults to 8 GiB; Nexus LLM sets it explicitly per worker.
* Weights are memory-mapped (`--load-mode mmap`), so mapped pages are shareable across processes.
* Thinking-capable models (Qwen3, gpt-oss) are controlled with `chat_template_kwargs.enable_thinking`; raw
  thinking text is never stored.

## Production storage status (2026-11-28 recovery)

The designated share is `\\Server-oah\c\models` and the required production-local path is `C:/models`.
Reachability, a reversible write/read probe and free space were checked. Runtime-account access, the actual share
mapping and hardware budget still need owner-side confirmation. No production model has been transferred or
registered by this recovery. Existing workstation models are development evidence only.
