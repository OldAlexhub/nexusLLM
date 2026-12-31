# Phase 1 inference integration

The production model loader is unchanged. The Python orchestrator starts an isolated native worker per request. The two accepted v3 GGUF files are checked against SHA-256 allowlists in research/nvnm/inference.py. The CPU baseline is the existing MSVC llama.cpp b12774 build. The sparse worker uses the separately built E4 lazy-expert DLL set to avoid startup prefetch of the three routed tensors. That distinction applies to sparse A as well. It is not a fresh speed measurement of the ordinary prefetching runtime.

| Mode | Execution |
|---|---|
| A | Mapped model. Lazy standard weights without additional repacking by default. Separate CPU thread, batch and repacking cells |
| B | LLAMA_LOAD_MODE_NONE with lazy loading off, ordinary Windows private allocation. The OS retains control over backing and eviction |
| C | Existing nexus_expert_stream with file-order coalescing, LRU or LFU and synchronous or overlapped transfers. OLMoE only |
| D | Read-only neural regions. Block on demand, copy to the reserved tensor address, protect and lease |
| E | Same storage and arithmetic with overlapped slots. Dense prediction learns adjacency from previously observed graph nodes. Sparse issuance uses the current selected IDs only |
| F | Retain shared mapped tensors, rerank clean cache victims by access frequency, recency and charge, decline costly speculation, shrink under pressure and regrow in steps |

Dense Qwen redirects only contiguous gate, up and down FFN matrices. The graph scheduler asks before each observed operation. The worker holds leased source blocks until the completion callback. Repeated operations teach the next-block predictor, so a read can span intervening computation. Sparse OLMoE observes ffn_moe_topk after routing and acquires all three slices of each unique active expert. They remain leased through layer execution. The next router boundary releases the prior leases. Concurrent reads inside a routed set are not evidence of transfer across the next layer's arithmetic. The original E4 C implementation already coalesces adjacent demand. D–F preserve independent block ownership instead.

Exactness is scoped to the tested models and workloads. Repacking, incompatible strides, unknown extra expert tensors and missing metadata cannot be silently accepted for redirected storage. No future routing trace drives live inference. The E4 predictor was evaluated historically using traces. It is not an inference predictor in these trials. The seven replay policies are static preference, LRU, LFU, segmented, measured read cost, layer preference and adaptive. The cost variant depends on actual timings. The folded one-region replay cannot measure advantages of inter-layer placement. Counters and periodic snapshots record policy outcomes, not every individual victim identity.

The ordinary engine remains the fallback. No automatic switch, training, quality approximation, KV offload, background service, GPU, external API or operating-system paging changes. Use A to rerun a failed trial when admitted. A refusal cannot trigger a less constrained worker.
