# Prior Art: Memory-Constrained and Disk-Streamed LLM Inference

| | |
|---|---|
| Status | E0 research deliverable, first edition (2026-11-28). Required before any expert-caching or prefetching work. |
| Verified this session | kimi-k3-in-c at commit `b26ee8231bfa4390545ef2aec3576fd834b92ba7` (2026-11-16, Apache-2.0), read from source and docs; llama.cpp release b12774 (v1.1.0), capabilities read from the pinned binaries' own `--help`. |
| Not verified this session | Academic papers in §4 are listed from prior knowledge. Their titles, authors and claims must be checked against the original papers before they are cited in results. They are marked **[verify]**. |

Our target regime differs from Kimi's: a 32 GB consumer or small-server CPU machine running a 10–100B-parameter
MoE at interactive speed, not a 2.78T model on a 228 GiB server at seconds per token. Lessons transfer as mechanisms,
not numbers.

---

## 1. kimi-k3-in-c (the inspiration)

### 1.1 What it is

A dependency-free C inference engine for Kimi K3 (2.78T total parameters, ~104B active; 93 layers; 896 routed experts
per layer, top-16; 2 shared experts; MXFP4 experts). Source: `docs/ARCHITECTURE.md`, `include/k3/k3.h`.

| Component | Size | Residency (from `docs/ARCHITECTURE.md`) |
|---|---:|---|
| Routed experts | 1.45 TB | never resident, streamed per token |
| Dense trunk | 108.81 GB | resident *or* streamed (the "dial") |
| Embeddings + final norm + lm_head | 4.70 GB | always resident |
| Recurrent state | 626 MB | always resident |
| MLA KV cache | 2.37 MB/position | only with `--incremental` |

### 1.2 Techniques implemented

| Technique | Implementation | Source |
|---|---|---|
| Expert streaming | One coalesced `pread` per expert (17.5 MB), split into 1 MiB chunks; O_DIRECT path with aligned windows | `src/io/k3_load.c`, CHANGELOG 1.1.0 |
| Expert cache | LRU with pinning, linear victim scan, slot states incl. in-flight; per-(layer, expert) request histogram | `src/cache/k3_cache.h/.c` |
| Batch prefetch | After routing a layer, all top-16 experts of *that* layer are fetched in parallel (reactive, not predictive across layers or tokens) | `src/cache/k3_cache.c`; `prefetch_reads` counter |
| Trunk streaming | Trunk packed into one file, one `pread` per layer; ring buffer with reader thread; fixed walk order makes prefetch exact; largest-first pinning instead of LRU ("a cyclic scan defeats LRU") | `src/io/k3_trunk.c`, `tools/pack_trunk.py`, CHANGELOG 1.1.0 |
| Offline cache simulation | Request trace (layer, expert) recorded once; LRU and Belady replayed at any capacity | `tools/sim_cache.py`, `docs/data/expert-cache-capacity.txt` |
| Memory admission | Plans checked against MemAvailable capped by the tightest cgroup limit | CHANGELOG 2.0.0 (#84) |
| Speculative decoding | n-gram drafting with batched greedy verification (`--spec N`); int8 self-draft hybrid (built, measured, shelved) | CHANGELOG 1.0.0, `docs/notes/int8-draft-container.md` |
| Compressed trunk | Lossless Huffman of bf16 exponent plane (1.45× ratio); shelved because decode (~0.31 GB/s/core) is slower than SSD | `docs/notes/compressed-trunk.md` |
| Native quantized compute | MXFP4 matmul on packed nibbles, never dequantised | `src/core/k3_ops.c` |

### 1.3 Measured findings (their hardware: EPYC 7763, 124 vCPU, 228 GiB, NVMe 3.2 GB/s O_DIRECT)

From `docs/PERFORMANCE.md` and `docs/data/*.tsv`:

1. **The expert cache did nothing below ~36 GB of arena.** Bytes read per token stayed at exactly 25.83 GB from 28 to
   1,344 slots. Their explanation: K3's router uses Quantile Balancing, which flattens expert usage, so there is no hot
   subset for LRU to keep.
2. **Locality exists, but LRU cannot reach it.** On the recorded trace, Belady-optimal hit rate rises from 39.4% (8 GB)
   to 61.7% (64 GB) while LRU stays flat at 36.2%. The authors flag these as upper bounds: the trace came from
   full-recompute decode, which re-touches experts ~68×.
3. **Allocation beats capacity.** At a fixed 128 GB budget, giving memory to the dense trunk instead of the expert cache
   went from 28.38 to 16.80 s/token (1.69×, single samples). Spearman ρ = −0.886 (128 GB) and −0.714 (32 GB) across two
   sweeps. Direction established, magnitude approximate. The fastest configuration had 0% expert-cache retention.
4. **Noise floor of 33%.** Three identical runs: 14.78, 14.67 and 20.14 s/token. Byte counts and hit counts are
   immune to this; timings are not.
5. **Output byte-identical across all 12 memory budgets.**
6. **Absolute speed:** 10.66–11.79 s/token sustained, 19–33 s/token in 8-token ladder runs.

### 1.4 Verification discipline worth adopting

- Byte-identical output across budgets as a hard gate; an exact tiny model with the same tensor graph.
- Count-based metrics (bytes read, hits, reads owed) checked per layer, not only in aggregate.
- **Enumerate configurations instead of hand-picking fixtures.** Their `t_sweep` caught a 13.7% excess-read bug that
  two adversarial fixtures missed.
- Never count a prefetched read as a hit (their `prefetch_reads` correction).
- Refuse malformed input rather than substituting defaults; a harness must refuse to certify an empty run.

### 1.5 Limitations relevant to us

| Limitation | Evidence | Consequence for Nexus |
|---|---|---|
| Single model, single router family (Quantile Balancing) | ARCHITECTURE.md | Cache conclusions may not hold for routers with more skew. **Open question.** |
| Reactive expert loading only; no cross-layer or cross-token prediction | `k3_cache.c` batch prefetch after routing | Predictive prefetch untested in that engine. |
| LRU only in the live engine; Belady only offline | PERFORMANCE.md | Cost-aware, frequency-aware or learned policies untested. |
| Trunk/expert split chosen by sweep, not online | `--preset auto`, split-sweep | No adaptive controller that reallocates from measured marginal benefit. |
| Regime: seconds per token on a 124-vCPU server | PERFORMANCE.md | Proves feasibility, not usability. |
| Linux cgroups for budgets; no equivalent on Windows | CHANGELOG #84 | Our Windows target needs its own accounting (see §5.4). |
| Expert traces from full-recompute decode inflate reuse | PERFORMANCE.md | Our traces must come from incremental (KV-cached) decode. |

---

## 2. llama.cpp b12774 (our foundation): capabilities verified in the pinned binaries

From `llama-server --help` and `llama-bench --help` of the pinned build:

| Capability | Flag | Notes |
|---|---|---|
| Load modes | `--load-mode auto\|none\|mmap\|mlock\|mmap+mlock\|dio` | **Direct I/O already exists upstream.** `llama-bench -lm` sweeps it. |
| CPU weight repacking | `--repack` (default on) | Runtime repack into CPU-friendly layouts. |
| Per-tensor placement | `-ot/--override-tensor`, `--cpu-moe`, `--n-cpu-moe N` | Places expert tensors per buffer type (designed for CPU+GPU splits). |
| Automatic fit to memory | `--fit`, `--fit-target`, `--fit-ctx` | Adjusts unset parameters to fit device memory. |
| KV cache types | `-ctk/-ctv` | Quantized KV (q8_0, q4_0, …). |
| Host prompt cache | `--cache-ram N` (default 8192 MiB) | **Was unbudgeted in Nexus LLM's worker pool, now fixed.** |
| Prompt/KV reuse | `--cache-reuse`, `--ctx-checkpoints`, slot save/restore | Prefix caching exists. |
| Speculative decoding | `--spec-type` (draft-simple, draft-eagle3, draft-mtp, draft-dflash…, ngram-*), lookup caches | Extensive; CPU benefit unmeasured here. |
| Thread placement | `--cpu-mask/--cpu-range`, `--prio`, `--poll`, separate batch threads | |
| NUMA | `--numa` | |
| Model-level LRU | router mode `--models-dir`, LRU unload until a model fits | **Overlaps Nexus LLM's WorkerPool LRU, which is therefore not original.** |
| Benchmarking | `llama-bench` (`-r` repetitions, `-o json`, `-d` depth, `-pg`), `llama-perplexity` | Baseline tooling exists. |

**Not found in the pinned build's options**, to be confirmed in source during E1: expert-granular residency
management on CPU, an expert cache with an explicit policy, routing-trace export, cross-layer expert prefetch, and an
allocator that splits RAM between dense weights, experts and KV by measured benefit. On CPU-only runs larger than RAM,
llama.cpp relies on mmap plus OS paging and readahead (or `dio`, which reads everything up front).

---

## 3. Other engines (to study in E0 continuation)

| Engine | Relevance | Status here |
|---|---|---|
| PowerInfer / PowerInfer-2 | Hot/cold neuron split, activation-sparsity prediction, phones | **[verify]** not yet read |
| ktransformers | CPU/GPU hybrid MoE serving, expert offload to CPU | **[verify]** not yet read |
| MLC-LLM, ExLlamaV2, vLLM (CPU backend), DeepSpeed ZeRO-Inference | Offloading and scheduling designs | **[verify]** not yet read |

---

## 4. Literature (prior knowledge; every row needs verification against the paper)

| Work **[verify]** | Technique | Relevance |
|---|---|---|
| Eliseev & Mazur, 2023, "Fast Inference of Mixture-of-Experts Language Models with Offloading" | LRU expert cache plus speculative expert prefetch: apply the next layer's gate to the current hidden state | Cheapest known cross-layer predictor, needs no training. **Primary candidate for E6.** |
| Hwang et al., 2024, "Pre-gated MoE" | Router modified to select the next layer's experts | Requires retraining; changes the model. Out of scope unless fine-tuning is allowed. |
| Xue et al., 2024, "MoE-Infinity" | Activation-aware offloading using request-level traces | Trace-driven policy. |
| Yi et al., 2023, "EdgeMoE" | Expert-wise bit-width adaptation, expert preloading on devices | Changes precision, so accuracy must be evaluated separately. |
| Alizadeh et al., 2023, "LLM in a flash" | Flash-resident weights, sparsity prediction, windowing, row-column bundling to enlarge reads | Read-amplification and windowing ideas. |
| Song et al., 2023, "PowerInfer" | Hot/cold neurons by activation locality | Dense-model analogue of expert caching. |
| Sheng et al., 2023, "FlexGen" | Linear-programming policy search over GPU/CPU/disk placement | Closest prior art to an **adaptive allocator**; throughput-oriented, not latency. |
| Kamahori et al., 2024, "Fiddler" | Compute experts where the weights are rather than moving weights | CPU+GPU only. |
| Cao et al., 2024, "MoE-Lightning" | Pipeline scheduling with a hierarchical roofline performance model | Performance-model-driven scheduling. |
| Belady, 1966 | Optimal offline replacement | Upper bound for simulations (E3). |
| Leviathan et al. 2023; Chen et al. 2023 | Speculative decoding (lossless with exact verification) | Exactness-preserving speed lever. |
| Xiao et al., 2023 (StreamingLLM); Zhang et al., 2023 (H2O); Liu et al., 2024 (KIVI) | KV-cache eviction and quantization | Change outputs, so they belong to the accuracy-evaluated track. |
| DeepSeek-V3 (2024) aux-loss-free balancing; Qwen3 report (2025) global-batch load balancing | Router balancing strategies | **Hypothesis:** balancing over a global batch permits more per-sequence skew than per-batch or quantile balancing, so more cacheability. Must be measured (E2), not assumed. |

---

## 5. Synthesis

### 5.1 Existing techniques (well established)

mmap with OS paging; Direct I/O loading; quantized kernels with runtime repacking; KV quantization; prefix caching;
speculative decoding (draft, n-gram, EAGLE, MTP); LRU expert caching; reactive batch expert fetch; trunk streaming with
exact prefetch; offline Belady simulation; LP-based placement search (FlexGen).

### 5.2 Existing implementations

llama.cpp (all of the CPU basics, `dio`, `--n-cpu-moe`, speculative variants, prompt cache); kimi-k3-in-c (expert LRU
with batch prefetch, trunk ring with pinning, trace and simulation, cgroup admission); FlexGen (placement LP).

### 5.3 Known limitations

1. LRU expert caching can be worthless under balanced routers (Kimi, measured).
2. Below the working-set knee, memory given to dense weights helps more than memory given to experts (Kimi, measured,
   magnitude uncertain).
3. Timing noise of tens of percent on streaming workloads makes single-sample speed claims meaningless (Kimi, measured).
4. OS paging is expert-blind: 4 KiB pages, generic readahead, no knowledge of the walk order. (Mechanism; to be
   measured on Windows in E2.)
5. Full-recompute traces overstate reuse (Kimi).

### 5.4 Measurement problems specific to our platform

- A Windows working-set limit does not bound machine-wide memory: mapped file pages leave the working set but stay in
  the standby list. Budgets must be accounted as **process private bytes + resident mapped bytes + growth of the system
  file cache attributable to the model file**, and validated with physical disk reads (if the model "fits", disk
  reads per token approach zero).
- A truly constrained machine needs isolation: a Hyper-V VM (unavailable on Windows 11 Home), Linux with cgroups v2
  `memory.max`, or the i5-12500 server during authorised windows. Workstation results are development evidence only.
- Cold-cache runs on Windows would need the standby list flushed, which is a global system change. **Not performed
  without authorisation.** Alternatives: a fresh copy of the model file per cold run (no cached pages exist for a new
  file), or Direct I/O reads, which bypass the cache by construction.

### 5.5 Unresolved research questions

- **Q1 Routing locality per architecture.** How skewed and how temporally local is expert usage in Qwen3-30B-A3B
  (128 experts, top-8, global-batch balancing) and in other MoEs, during incremental decode, per workload (code,
  reasoning, chat, long context)?
  *Preliminary (OLMoE-1B-7B, 6 workloads × 96 decode tokens, BENCHMARKS E2-1):* strongly local, with 36–48%
  token-to-token reuse (random 12.5%) and the top 10% of experts taking 26–45% of uses, increasing with depth.
- **Q2 Predictability.** How accurately does the next layer's gate applied to the current hidden state predict the next
  layer's top-k on these models, and how far ahead (1, 2, 4 layers)?
  *Preliminary (OLMoE):* 87–89% one layer ahead (68% at layer 1, up to 95% in deep layers). Multi-layer lookahead
  not yet measured.
- **Q3 Marginal value per byte.** For each component (attention weights, shared experts, routed experts by layer,
  embeddings, KV cache, compute buffers), what latency reduction does one more resident GB buy, and does that curve
  change with prompt length, context length and concurrency?
- **Q4 OS paging vs explicit streaming on Windows.** How far is mmap plus paging from an explicit, layer-ordered,
  double-buffered loader at the same budget, in bytes read and in latency?
- **Q5 Read amplification.** How many bytes are read per useful byte under mmap, and does an expert-major repacked
  layout reduce it?
- **Q6 Cost-aware policies.** Does including per-component read cost (size, position in the walk, SSD queue depth)
  beat LRU or LFU, and how close does it get to Belady?
- **Q7 Exactness-preserving speed on CPU.** Which of n-gram, draft-model and self-speculation pay off on CPU, at which
  memory budgets?

### 5.6 Potential original contributions (hypotheses, none yet demonstrated)

| # | Contribution | Why it may be new | How it will be judged |
|---|---|---|---|
| C1 | **Marginal-utility memory controller**: allocate RAM across dense weights, shared experts, per-layer routed experts, KV and buffers by *measured* latency saved per byte, adapting online | Kimi tuned the split by offline sweep; FlexGen solves placement offline for throughput; llama.cpp `--fit` fits rather than optimises | Latency at fixed budget vs best static split and vs llama.cpp mmap/dio, byte-identical output |
| C2 | **Cross-architecture routing-locality study** with released traces and a simulator (LRU, LFU, cost-aware, predictive, Belady) | Kimi studied one router family | Reproducible dataset plus published curves |
| C3 | **Gate-lookahead prefetch on CPU+SSD, with automatic disable** when measured benefit is negative | Prior work targets GPU offload; Kimi is reactive | Prefetch precision/recall, wasted bytes, latency vs reactive baseline |
| C4 | **Windows-native explicit weight streaming** (unbuffered overlapped I/O into bounded pools, double-buffered by walk order) integrated with ggml | Upstream offers mmap or whole-model `dio` loading, not budgeted streaming | Bytes read, latency, machine-wide memory at fixed budget |
| C5 | **Self-calibrating tuner**: per-hardware, per-model profiles found by bounded search over measured configurations | Upstream exposes knobs, not an optimiser | Time-to-good-config; gap to exhaustive search |

Every contribution must clear the strongest relevant baseline, best upstream settings included, by more than the
measured noise. Otherwise it is reported as a negative result.

## 5b. Papers studied in the E2/E3 stage (read 2026-11-28 from arXiv abstract and HTML pages)

Numbers are as the papers state them; none was reproduced here.

| Paper | Setting | Techniques | Reported results | Transferable to CPU + SSD? |
|---|---|---|---|---|
| **[MoE-Infinity](https://arxiv.org/html/2401.14361v3)** (Xue et al., v3 Mar 2025) | One consumer GPU (24–48 GB), all experts in host RAM, batch 1 | Expert Activation Matrices per request; prefetch triggered after layer *i*'s routing using matched historical matrices weighted by layer proximity; eviction priority favouring early layers; on-demand miss fetch | "3.1–16.7× per-token latency improvements" vs vLLM, Ollama, DeepSpeed, BrainStorm | Activation-history matching and layer-weighted eviction: yes. Its GPU-PCIe link becomes our SSD-RAM link, and the CPU computes directly from RAM (no second copy). Its published comparison does not establish performance against our pinned CPU-only baseline. |
| **[SeqMoE](https://arxiv.org/html/2609.12978v1)** (Wang et al., Sep 2026) | GPU offloading from host DRAM (RTX 4090/5090/PRO 6000), batch 1 | Mamba2 seq2seq predictor over full-stack activations; one-step and 8-step rollouts; deadline-aware prefetch selection (EDF / matroid greedy); "probabilistic Belady" eviction from predicted probabilities; slot states (Empty/Used/Fetch/Compute) | Recall 85.81–90.90% when predicting **top-(k+3)**; hit rate 84.56–96.97% vs LRU 60.02–88.50% at 15–45% capacity; ~80% of full-load performance at 45% residency; predictor 3.46% of time, 112–228 MB | Deadline-aware fetch scheduling, probabilistic-Belady eviction and slot states: yes. A learned predictor needs training data and RAM. Its recall metric (top-k+3) is **not comparable** to our top-k recall. |
| **[Bevy](https://arxiv.org/html/2611.04794v1)** (Yu et al., Nov 2026) | Unified-memory SoCs with SSD (Mac mini M6, Jetson Thor), 2–16 concurrent decode requests | No prediction: interleaves concurrent requests so true demand for layer *l+1* is revealed one layer ahead; LFU (chosen over LRU); pinned entries; shared pending fetches; lowest-layer-first scheduling; 8 reader threads | Up to 3.46× decode throughput vs llama.cpp with LRU and no prefetch; prefetching baselines waste 51–64% of prefetches; **adding prefetch to Bevy made it 4.2–5.4% slower** | Highly relevant: SSD-backed and llama.cpp-based. Its finding that prefetch can hurt sets our bar for auto-disabling. Gains need concurrent requests; single-user decode gets no runahead benefit. |

**What these papers settle for Nexus.** Predictive expert prefetching, gate or activation-based lookahead,
Belady-approximating eviction, deadline-aware fetch scheduling, LFU over LRU and layer-weighted priorities are
**existing techniques**. Nexus claims none of them as inventions. Every paper targets GPU memory, with the expert
compute on the accelerator; none evaluates **CPU-computed experts streamed from SSD on Windows**, with OS paging as
the competing baseline. The reviewed techniques motivate the controller experiments below; this review does not establish novelty or the absence of similar controllers elsewhere.

**Potential Nexus contributions, still to be demonstrated:** a measured CPU+SSD adaptation of these techniques
against the strongest llama.cpp configuration; a marginal-utility memory controller spanning all components (C1);
automatic disabling of prediction or caching when measured latency gets worse (C3); Windows-native explicit
streaming compared with mmap paging (C4). They become contributions only if implemented and measured to beat
that baseline.

Bevy also excludes early cache-warmup steps and observed SSD slowdowns from its comparisons (?5.1). Nexus will retain raw trials and report exclusions rather than transfer its headline speedups to CPU inference.

## 6. Model anatomy at consumer scale (computed, not benchmarked)

From tensor tables (`node --import tsx benchmarks/anatomy.mjs <model>`); bytes are the quantized tensor sizes:

| | Qwen3-30B-A3B Q4_K_M | OLMoE-1B-7B Q4_K_M | Kimi K3 (its docs) |
|---|---:|---:|---:|
| Routed experts | 16.35 GB (94.6%) | 3.63 GB (92.6%) | 1.45 TB |
| Dense part (attention, embeddings, lm_head, router, norms) | 0.93 GB | 0.29 GB | 108.81 GB + 4.70 GB |
| One expert, one layer (gate+up+down) | 2.92 MB | 3.89 MB | 17.5 MB |
| Routed bytes touched per token (top-k × MoE layers) | 1.09 GB | 0.49 GB | 25.83 GB |
| KV cache per 1k tokens (f16) | 96 MB | 128 MB | 2.37 GB (MLA) |

**Consequence for the research plan (hypothesis):** Kimi's strongest lever, dense-first allocation, costs under
1 GB at consumer scale, so it is exhausted at any budget ≥ ~3 GB. Between that point and full residency, almost
every additional byte is expert pool, and the payoff depends on (a) routing locality in *these* routers, (b) how far
mmap plus OS paging is from expert-aware residency, and (c) whether reads can overlap compute. With ~1.1 GB of
experts per token, a configuration that misses half of them reads ~0.55 GB per token; at a sustained 3 GB/s that
alone bounds decode near 5 tok/s. So **disk throughput per useful byte** and **hit rate** are the variables to
measure first (E2), before building any policy.
