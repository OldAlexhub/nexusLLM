# Capacity evidence and remaining gate

The workstation has 34,359,738,368 bytes installed (32 GiB, 34.36 GB), with 34,043,850,752 visible. The staged OLMoE file is 4,213,512,672 bytes. Its 195 non-overlapping tensors sum to 4,211,730,432 bytes (3.922 GiB). This reconciles the independent descriptor reader and llama_model_size. The expert portion is 3,720 MiB. The rest is approximately 296.6 MiB. The F16 KV payload at 512 positions is estimated at 64 MiB for 16 layers, 2,048 values per K and V, excluding metadata and allocator rounding. The process counters include other buffers. Neither KV nor total mapped weight residency has been independently isolated.

| Expert cap MiB | Slots | Batch | Routed bytes / cap | Single screen decode t/s |
|---:|---:|---:|---:|---:|
| 64 | 16 | 1 | 58.125 | 5.44 |
| 128 | 32 | 4 | 29.063 | 5.19 |
| 256 | 65 | 32 | 14.531 | 5.50 |
| 512 | 131 | 32 | 7.266 | 8.19 |
| 1024 | 262 | 32 | 3.633 | 10.43 |

All five used real inference with C comparisons at matching batch. The two smallest pools require a smaller prompt batch to bound the simultaneous live set. Do not attribute cross-batch differences to cache size. The same 4,016.62 MiB model was addressable at each point. It did not visit every weight per request. At 256 MiB the direct M median end slot residency was 265,973,760 bytes, process peak working set about 598 MiB and private peak about 395 MiB. File cache and other processes also occupied RAM. The strongest empirical footprint ratio to installed memory is only 0.123. There is no demonstrated above-RAM expansion.

## Larger assets

The local metadata reader used the pinned GGUF library, operating on headers from the model folder on D. It excluded header bytes, padding and a separate projector. It found seven files. The largest, Qwen3 MoE, had 18,550,716,416 tensor bytes (17.28 GiB), 128 experts and a file size of 18,556,685,824 bytes. It exceeds the 8 GiB lab budget, differs from the 64-expert adapter and is itself under installed RAM. No performance was attributed to D. The remaining architectures and counts are in capacity.json within the evidence archive.

A candidate for a separate approved test is [Qwen3-235B-A22B Q4_K_M](https://huggingface.co/unsloth/Qwen3-235B-A22B-GGUF/tree/main/Q4_K_M), about 142 GB across three shards (roughly 132 GiB). The pinned engine includes qwen3moe and the lazy build prepares gate/up/down tensors for this architecture. That is architecture support only. The current experimental binding is intentionally restricted to the checked OLMoE layout. This candidate may still be impractical due to active bytes per token.

Before acquisition, obtain storage and transfer approval, pin the repository revision and all shard digests, and allow room for all shards, operating headroom and scratch. No download was performed. Implement shard-aware file and tensor indexing, dynamic table dimensions, architecture-specific routing and stride validation, plus an explicit fingerprint allowlist. Verify against a smaller compatible example with identical kernels first. Require complete shard indices, non-overlap and unique logical tensor names. Compute actual payload before admission. Validate the always-resident portion plus KV, model graph, staging and the maximum live expert set under current host guards. Refuse if those cannot fit. Require distinct weights above installed bytes, successful generation, full-stream comparisons against a trusted reference, observed device reads and a sustained length with stable total pressure. Do not count the derived pack, reservations, repeated reads, synthetic traces or OS page-file size.
