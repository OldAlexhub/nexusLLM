# Comparison with original research

These are author-reported results under different workloads. None supplies a matched baseline for the present host.

| Original publication | Memory and device | Model example | Reported result | Boundary for ATLAS |
|---|---|---|---|---|
| [Alizadeh et al., LLM in a flash](https://arxiv.org/pdf/2312.11514) | M1 Max, half-model memory experiment | OPT 6.7B, 16 bit | 4 to 5 times naive CPU loading | Windowing and contiguous flash transfers precede ATLAS. Activation sparsity differs from exact MoE routes. |
| [Xue et al., MoE-Infinity](https://arxiv.org/pdf/2401.14361) | RTX A5000, 128 GB host for Mixtral | Mixtral 8x7B, 120 GB in the study | 2 to 20 times across selected baseline systems | Request tracing and prefetch have precedent. Host weights fit RAM. |
| [Kim et al., FlashMoE](https://arxiv.org/pdf/2601.17063) | 64 GB RAM, 16 GB RTX 5070 Ti, NVMe | OLMoE and Qwen3 30B A3B | Up to 2.6 times the compared systems | Learned frequency and recency replacement already exists. GPU and NVMe change latency. |
| [Suram, Capacity-Law Serving](https://arxiv.org/abs/2612.15529) | 32 GB host, WSL2, NVMe, CPU | Qwen3 235B A22B, 132.4 GiB | 0.29 to 0.38 tokens/s at 8 to 12 slots | The closest capacity precedent. Direct reads under Linux differ from Windows views. Reported repack failure illustrates why stock flags matter. |
| [Liang et al., SSD-LLaMA](https://arxiv.org/abs/2609.18110) | Hybrid CPU and GPU with an SSD, RAM and VRAM hierarchy | Trillion parameter scale | Title reports over one token/s | Three tiers and batched expert delivery have precedent. Hardware differs. |
| [llama.cpp b12774](https://github.com/ggml-org/llama.cpp/tree/171527522610996f5f0acf12334e185156ca8f44) | CPU build, local Windows measurements | OLMoE 6.919B | See metrics.csv | The pinned common driver turns off repacking and warmup. This measures specific flags, not every default. |

The first four sources cover flash scheduling, hierarchical caching, online prediction, union demand and out-of-core CPU inference. The fifth is included for architecture only. No absolute speed ranking follows from these papers. No claim of first demonstration or new eviction algorithm is supported.
