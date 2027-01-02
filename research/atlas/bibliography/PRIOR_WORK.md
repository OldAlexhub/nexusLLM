# Prior work and implementation matrix

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

Checked 1 January 2027. Dates for arXiv records are first posting dates. “Preprint consulted” describes the version used. A later venue is not ruled out. Conference labels identify reviewed proceedings. The evidence for ATLAS comes from the local experiments. These papers do not supply performance baselines on this machine.

|Source and date|Version|Approach|Relation to ATLAS|
|---|---|---|---|
|[LLM in a flash: Efficient Large Language Model Inference with Limited Memory](https://doi.org/10.18653/v1/2024.acl-long.678) · 12 Dec 2023|ACL 2024|Flash locality and row bundling|Groups expert projections after routing instead of predicting individual neurons.|
|[FlashMoE: Reducing SSD I/O Bottlenecks via ML-Based Cache Replacement for Mixture-of-Experts Inference on Edge Devices](https://arxiv.org/abs/2601.17063) · 22 Jan 2026|Preprint consulted|Learned SSD cache replacement|Tests a deterministic integer decay rule and a slot bound.|
|[MoE-Infinity: Efficient MoE Inference on Personal Machines with Sparsity-Aware Expert Cache](https://arxiv.org/abs/2401.14361) · 25 Jan 2024|Preprint consulted|Trace-directed replacement and prefetch|Compares previous-token and conditional forecasts on CPU routes.|
|[Fiddler: CPU-GPU Orchestration for Fast Inference of Mixture-of-Experts Models](https://proceedings.iclr.cc/paper_files/paper/2025/hash/8cd1ce03ea58b3d7dfd809e4d42f08ea-Abstract-Conference.html) · 10 Feb 2024|ICLR 2025|CPU and GPU placement of experts|Measures direct reads on CPU without GPU execution.|
|[ProMoE: Fast MoE-based LLM Serving using Proactive Caching](https://arxiv.org/abs/2410.22134) · 29 Oct 2024|Preprint consulted|Predicts later expert use from intermediate state|Uses prior route sets only and retains demand fallback.|
|[PowerInfer: Fast Large Language Model Serving with a Consumer-grade GPU](https://arxiv.org/abs/2312.12456) · 16 Dec 2023|Preprint consulted|Neuron locality and heterogeneous execution|Measures expert-level locality rather than a heterogeneous speedup.|
|[PagedMoE: Cross-Precision Expert Caching for Token-Level Dynamic Precision in SSD-Resident MoE Inference](https://arxiv.org/abs/2611.03173) · 2 Nov 2026|Preprint consulted|Nested cross-precision expert caching|Limits precision work to a reconstruction probe.|
|[APRO-MoE: Adaptive Precision Offloading for Efficient SSD-backed MoE Serving](https://arxiv.org/abs/2612.16084) · 10 Dec 2026|Preprint consulted|Resident low-bit base and selective SSD upgrades|Provides strong prior art for the proposed refinement mechanism.|
|[FlexGen: High-Throughput Generative Inference of Large Language Models with a Single GPU](https://proceedings.mlr.press/v202/sheng23a.html) · 13 Mar 2023|ICML 2023|Offloads tensors across disk, CPU and GPU|Examines short single-request CPU latency.|
|[Any-Precision LLM: Low-Cost Deployment of Multiple, Different-Sized LLMs](https://proceedings.mlr.press/v235/park24e.html) · 16 Feb 2024|ICML 2024|One representation for several precisions|Tests truncation of one representation without retraining.|
|[LMCache: An Efficient KV Cache Layer for Enterprise-Scale LLM Inference](https://arxiv.org/abs/2510.09665) · 8 Oct 2025|Preprint consulted|KV caching across serving requests|Validates local serialized state with a fresh process.|
|[Tutti: Making SSD-Backed KV Cache Practical for Long-Context LLM Serving](https://arxiv.org/abs/2605.03375) · 5 May 2026|Preprint consulted|GPU-oriented SSD cache restoration|Uses sequence serialization and CPU-side reads.|
|[InfiniGen: Efficient Generative Inference of Large Language Models with Dynamic KV Cache Management](https://www.usenix.org/conference/osdi24/presentation/lee) · 28 Jun 2024|OSDI 2024|Selective attention-state transfer|Restores all prefix positions.|
|[OLMoE: Open Mixture-of-Experts Language Models](https://arxiv.org/abs/2409.02060) · 3 Sep 2024|Preprint consulted|Open sparse model|First expert-layout adapter and source of exact route streams.|
|[Qwen3 Technical Report](https://arxiv.org/abs/2505.09388) · 14 May 2025|Preprint consulted|Dense and sparse Qwen3 designs|Second sparse adapter requires 128 destinations per projection.|
|[The Other Half of the Memory Wall: Serving 35B MoEs from SSD with Trained Routing Prediction](https://arxiv.org/abs/2609.18063) · 16 Sep 2026|Preprint consulted|Trained route prediction on SSD|Retains the original router even on prediction failure.|
|[SGLang: Efficient Execution of Structured Language Model Programs](https://arxiv.org/abs/2312.07104) · 12 Dec 2023|Preprint consulted|RadixAttention for shared prefixes|Reuses an identical prefix across fresh processes.|
|[Qwen2.5 Technical Report](https://arxiv.org/abs/2412.15115) · 19 Dec 2024|Preprint consulted|Qwen2.5 family|Dense control for serialization and strict task scoring.|
|[KTransformers: Unleashing the Full Potential of CPU/GPU Hybrid Inference for MoE Models](https://doi.org/10.1145/3731569.3764843) · October 2025|SOSP 2025|AMX kernels and heterogeneous scheduling|Private GGML CPU lookup changes address selection only.|
|[llama.cpp release b12774](https://github.com/ggml-org/llama.cpp/releases/tag/b12774) · 26 Nov 2026|Software|Pinned CPU runtime|Baseline and source for the isolated ABI.|

## Implementation checks

The [pinned llama.cpp release](https://github.com/ggml-org/llama.cpp/releases/tag/b12774) resolves to 1715275. See engine/lazy-experts.cmake for exact model source hashes and research/nvnm/phase15/build15.py for the two backend files. Upstream code is the only external engine built in this study. Public project repositories checked for scope and availability include [Fiddler](https://github.com/efeslab/fiddler), [MoE-Infinity](https://github.com/EfficientMoE/MoE-Infinity), [KTransformers](https://github.com/kvcache-ai/ktransformers), [PowerInfer](https://github.com/SJTU-IPADS/PowerInfer), [LMCache](https://github.com/LMCache/LMCache), and [Tutti](https://github.com/xPU-IO/Tutti). No performance result here constitutes a replication of those systems.

The [MLX PagedMoE project](https://github.com/noahclark556/paged-moe) shares a name with the cross-precision paper. They are separate evidence. The FlashMoE reference concerns SSD caching by Kim et al. Similar names also occur in distributed kernels and diffusion routing. No code attribution was inferred solely from a project name. Original implementation provenance for the recent precision preprints and the SSD FlashMoE paper remains unverified. The review is targeted, not a systematic census.

Prior results already cover offloading, retention, prediction, persistent KV and precision upgrades. The narrower contribution to assess is a reproducible account of a cyclic zero-hit workload and its repair on a version-pinned Windows CPU backend with full-stream comparisons. Whether the same effect survives a larger model, other token mixtures or a constrained system cache remains open.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
