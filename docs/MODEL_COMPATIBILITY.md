# Model Compatibility Registry

Compatibility is only claimed for what has been run. "Verified" means it loaded and produced output on the pinned
engine (llama.cpp b12774, CPU) in a recorded test or benchmark in this repository.

| Model | Architecture | Size (Q4_K_M) | Verified on engine | Evidence | Notes |
|---|---|---:|---|---|---|
| Qwen2.5-0.5B-Instruct | dense (qwen2) | 491 MB | **Yes** | e2e tests; BENCHMARKS E0-1/E0-2 | Test model; chat, streaming, specialists |
| Qwen3-4B-Instruct-2507 | dense (qwen3) | 2.50 GB | **Yes, workstation CPU** | [Six coding trials](../benchmarks/results/2026-11-29T21-32-55-782Z-verified-debugging.json), [six GPU training and CPU adapter trials](../benchmarks/results/2026-11-29T21-42-58-633Z-retention-training.json) | Apache-2.0 original weights; separately pinned community GGUF; narrow replay/retention study passes, broad customer acceptance remains open |
| nomic-embed-text-v1.5 | embedding (nomic-bert) | 84 MB | **Yes** | e2e tests (knowledge, memory) | Needs `search_query:`/`search_document:` prefixes (applied automatically) |
| OLMoE-1B-7B-0924-Instruct | MoE (olmoe), 64 experts, top-8, 16 layers | 4.21 GB | **Yes, workstation CPU** | BENCHMARKS E2-1/E2-3/E4-1 | Routing traces and short actual NVMe Q2/Q4 streaming comparisons; trained context 4,096 |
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

## Production storage status (2026-11-29)

The four GGUFs above (Qwen2.5 0.5B, Nomic Embed Text v1.5, OLMoE and Qwen3-30B-A3B) are now present on
`\\Server-oah\c\models`. Every destination file passed a full SHA-256 read and size verification. The workstation
originals remain intact. See the [verified manifest](../infrastructure/nexus/server-oah-models.json) for exact
filenames, bytes, hashes and pinned download sources.

The intended production-local directory is `C:/models`. The owner still needs to confirm the share mapping,
runtime-account access and actual server memory budget, then discover/import the files in Model Manager.
No model has been registered or run by this recovery inside the production application. A verified file copy
is separate from model compatibility and live inference. Start with Qwen2.5 0.5B and Nomic for acceptance;
Qwen3-30B-A3B remains subject to its physical-memory requirement.


Qwen3 4B Instruct 2507 Q4_K_M has now been added separately to the same model share. Its 2,497,281,120 bytes passed full source and staged-destination SHA-256 verification before the final filename was published. [Additional model manifest](../infrastructure/nexus/server-oah-qwen3-4b.json). The original four models and workstation copy were preserved. This gives the owner a tested larger CPU chat/coding candidate to discover after deployment; it does not establish SERVER-OAH service-account access or inference. The GPU training weights and private adapters were not transferred.
