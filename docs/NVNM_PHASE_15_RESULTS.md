# NVNM 1.5 experimental report

**Direct placement worked. It did not make SSD equivalent to RAM.** For the same 256 MiB expert limit, M improved median CPU decode from 4.65 to 5.38 tokens/s with bit-identical logits. Read-only mapped views were faster at 7.05 in this warm working set. These are comparisons of research paths on MOHAMEDGAD. Upstream sparse A and B could not be admitted, the designated server was unavailable, and no local model exceeded RAM.

[Archived raw runs, statistical JSON, CSV and fingerprints](../benchmarks/results/nvnm-phase15/MOHAMEDGAD/) · [Baseline audit](NVNM_PHASE_15_BASELINE.md) · [Test matrix](NVNM_PHASE_15_ACCEPTANCE.md)

![Eight-token medians](../benchmarks/results/nvnm-phase15/MOHAMEDGAD/throughput.svg)

## Protocol and baseline

Windows 11 Home build 26300, Alienware Aurora ACT1250, Intel Core Ultra 9 285, 24 physical/logical cores, AVX2 and AVX-VNNI. 32 GiB installed. Drive 0 is a PC SN740 NVMe WD 1 TB on C, NTFS with 512-byte sectors. GGUF inputs were fingerprinted on C, separate from the D checkout. The real model was OLMoE Instruct Q4_K_M, 4,016.62 MiB total and 3,720 MiB eligible. Four CPU threads, no GPU, greedy, context 512, batch and microbatch 32, 16 prompt tokens for “Say hello.”, eight generated tokens. All trials use a fresh worker. Cache eviction at OS level was neither forced nor assumed. Background work remained active.

Single unmodified reproductions gave sparse C/D/E/F of 4.21, 2.88, 4.82 and 4.17 tokens/s. The five-run Phase 1 medians were 4.17, 2.84, 4.72 and 4.09. Dense Qwen2.5 A/B/D/E/F gave 84.36, 80.73, 6.80, 7.41 and 6.96 against 81.33, 85.39, 6.75, 7.24 and 6.85. The ordinary mapped and private baselines are the relevant dense winners. The strongest sparse control we actually measured here is the experimental mapped path L. It is not equivalent to upstream A. Direct E with timing disabled and enabled gave 4.80 and 4.76 in single trials, insufficient to estimate precise timer overhead.

## Primary and independent confirmation

The archive contains 154 successful inference requests. Of these, 15 establish references, 123 match those references and 16 early wrong-kernel trials diverge. Seventeen failed or refused attempts and a deliberate cancellation are recorded separately. Only eligible completed matches and their C controls enter the comparisons. The subsequent exploratory screen selected K depth 3 for direct M and unhinted L for the mapped comparator. Five randomized blocks per comparison, seeds 1507 + repetition and 1527 + repetition. The independent arithmetic prompt was held out from tuning, with C establishing its reference before the rest of the first block. Interrupted cells were resumed by identifier. The primary C is the existing Nexus expert streamer. E is the original asynchronous algorithm with split timers. I, G, H and M use the same tagged table. See [binding](NVNM_TENSOR_REBINDING.md), [persistence](NVNM_PREALLOCATED_POOL.md), [direct reads](NVNM_DIRECT_READS.md), [pages](NVNM_PAGE_MANAGEMENT.md), [pipeline](NVNM_BUFFER_PIPELINE.md) and [aligned layout](NVNM_WEIGHT_LAYOUT.md).

| Path | Primary decode | Holdout decode | Primary output / process wall second | Primary device MiB/output |
|---|---:|---:|---:|---:|
| C stream | 4.166 | 4.215 | 2.573 | 709.42 |
| E asynchronous | 4.652 | 4.737 | 2.876 | 709.91 |
| I transient staged | 4.311 | — | 2.667 | 709.20 |
| G persistent staged | 4.867 | — | 2.977 | 709.43 |
| H persistent direct | 5.188 | — | 3.048 | 709.20 |
| M direct pipeline | 5.383 | 5.383 | 3.181 | 709.29 |
| L read-only views | 7.054 | 7.100 | 4.164 | 0.18 |

Whole-device traffic includes startup, prompt, verification writes and other programs. L had one run with nearly a GB of device reads and other runs with very little. The same 256 MiB application cap cannot impose equal Windows cache usage. L demonstrates an advantage when the file is already largely cached. An equal-total-resource winner is unresolved.

| Paired contrast | Mean Δ tokens/s | Approximate 95% interval | Mean relative Δ |
|---|---:|---:|---:|
| G minus I, persistence | 0.611 | 0.470 to 0.752 | 14.3% |
| H minus G, direct placement | 0.291 | 0.154 to 0.428 | 6.0% |
| M minus H, scheduling and queue depth | 0.193 | 0.106 to 0.280 | 3.7% |
| M minus E, combined | 0.715 | 0.650 to 0.780 | 15.3% |
| M minus C | 1.243 | 1.178 to 1.308 | 30.0% |
| L minus M | 1.555 | 0.968 to 2.142 | 28.8% |
| Holdout M minus E | 0.631 | 0.550 to 0.712 | 13.3% |
| Holdout M minus C | 1.171 | 1.076 to 1.266 | 27.9% |
| Holdout L minus M | 1.774 | 1.609 to 1.939 | 33.1% |

Intervals use the sample SD of paired differences and Student's t with four degrees of freedom. Small-sample, single-host exploratory estimates assume independent blocks, with no multiple-testing correction. They cannot remove shared background or cache bias. Means, medians, extrema, SD and mean intervals are in study.json. P95 is limited to at least 20 observations. Sparse arithmetic is a fidelity test, not a test of answer quality.

## Where time went

[Cost definitions and measured microseconds](NVNM_MEMORY_COST_ANALYSIS.md) distinguish setup, nested operations, decode deltas and accumulated work. E's original whole-request copy/protection median of 1,523.56 ms reproduced at 1,531.76 ms. M incurred no second application copy of eligible read bytes, and 115.22 ms of protection including reopening. That reduces the corresponding measured category by 92.5% against fresh E and 92.4% against archived E. Commits and discards after initialization fell to zero. No protection was removed from a published slice.

Total native request time fell from 2,704 to 2,434 ms. The net saving was only 270 ms, roughly 19% of the 1,417 ms counter difference. This is a ratio of median changes, not isolated causal attribution. M spent about 107 ms loading and 955 ms reaching the first token versus 80 and 984 for E. The single-threaded scheduler exposed more read time when it stopped copying. E retired reads while other memory work kept the pipeline busy. Direct placement also made submission more expensive.

| Median ms/generated token | E | G | H | M |
|---|---:|---:|---:|---:|
| Decode elapsed | 214.94 | 205.47 | 192.74 | 185.78 |
| Graph excluding callback | 22.71 | 22.81 | 19.22 | 19.75 |
| Copy, protection, commit, decommit and explicit touch | 162.34 | 126.70 | 9.48 | 9.66 |
| Read submission | 12.96 | 9.66 | 52.25 | 52.66 |
| Exposed retirement | 12.05 | 42.74 | 110.60 | 101.42 |
| Remainder | 3.02 | 1.45 | 1.42 | 1.47 |

M recorded median 178 completion signals during graph segments across 787 pending observations in about 95 ms of eligible segment windows. These are overlapping events. The largest exposed cost now lies in the storage path, including OS submission and waiting. CPU execution alone is not dominant on M. L instead incurs mapped faults during graph execution. Its graph interval includes those stalls.

![Mean decode timing](../benchmarks/results/nvnm-phase15/MOHAMEDGAD/time.svg)

### Device and system observations

At 256 MiB the primary M median minimum available RAM was 7.13 GiB and median peak system commitment was 44.69 GiB. E recorded 7.55 and 44.02 GiB. L recorded 7.85 and 43.81 GiB. These reflect unrelated processes too. M and L reached median process peak working sets of 598 and 586 MiB. Their private peaks differed considerably at 395 and 141 MiB. Device writes during M were about 1.86 MB per short request including instrumentation. No measurement identifies Windows cache residency for every other process. The available RAM guard frequently delayed or interrupted workers. Do not discard failed attempts or interpret successful admission as an idle machine.

A separate intrusive profile forced callback boundaries around every graph node. Across eight M decode steps the expert matrix kernels took about 109 ms over 384 nodes, other matrix operations 39 ms, final logits 16 ms, attention-labelled work 2 ms, other routing-labelled work 3.5 ms and remaining work 10 ms. These mutually exclusive labels prioritize kernel type and use graph names for the remainder. The attention bin omits projections counted as matrix operations. Dequantization inside fused kernels, worker synchronization and scheduler overhead are not independently timed. Profiling perturbs scheduling and was excluded from the primary sample.

### Reuse, sustained runs and responsiveness

At the same batch and prompt, a five-trial M sweep at 512 MiB and 1,024 MiB yielded medians of 7.96 and 10.27 tokens/s. Whole-request hit fractions were 24.0% and 34.7%. Decode requests dropped from 487.78 MB/token at 256 MiB to 310.81 and 231.33 MB/token. On the independent prompt the corresponding larger-pool medians were 7.84 and 9.76 with 320.61 and 247.19 MB/token. The primary 1 GiB mean was 10.07 with a 95% interval of 9.55 to 10.59. Ten tokens/s is not a reliable minimum. These runs deliberately spend more memory and cannot establish superiority at 256 MiB.

At 32 tokens the measured C/E/M/L rates at 256 MiB were 4.19/4.59/5.39/6.60. With 1 GiB, M delivered 9.68 at 32 tokens and 9.56 at 128, using 34.47 GB of whole-device reads for the latter versus C's 64.53 GB at 256 MiB. The longer M request hit 7,895 of 16,921 whole-request expert lookups. Its peak worker working set was 1.335 GiB. At 128 tokens and 256 MiB, C reached 4.19, M reached 5.29 with 64.55 GB of physical drive reads, and L achieved 6.86 with 0.77 GB. The final M retry waited for an extra 2,550 MiB of free memory over the reserve before launch. Longer lengths were screened once, with interrupted attempts inventoried. The 128-token M comparison matched 6,438,912 scores, token IDs and expert routes. All eight additional language/task pairs were exact, including Arabic, Egyptian Arabic, JavaScript, SQL, Python, data analysis, document retrieval and dialogue.

The separate local response probe used a temporary PostgreSQL cluster and table, a loopback HTTP query returning 32 threads and an event-loop timer. Before/during/after sample counts were 55/230/55. During is estimated from periodic worker heartbeats and can include a short boundary interval. Startup and admission samples are separate. The SELECT 1 median was 0.505/0.425/0.460 ms, HTTP p95 was 2.468/1.433/1.590 ms, and timer overshoot p95 was 5.439/5.162/5.658 ms. The probe M run produced 5.325 tokens/s. Peak sampled system CPU was 54.7%, minimum available memory 9.02 GiB and peak system commitment 42.92 GiB. The current drive queue was 0–2 across 64 readings. A single local probe cannot establish a service-level guarantee, a responsiveness gain or actual desktop UI latency.

## Limits and projections

With zero expert hits at 256 MiB, M read 487,587,840 useful bytes per decode token across 384 projections. Its 487,784,448 aligned bytes (about 0.04% overhead) are a decode traffic proxy. Independent physical device counters gave 709.29 MiB per output for the whole short request including prefill. The 32-token trial measured 17.686 GB for 17.655 GB of aligned requests. Whole-device counts cannot identify per-request physical transfers exactly.

At depth two the two stride tests sustained 4.242 and 4.615 GB/s. At queue depth four a random 128 MiB fixture sustained median 4.745 and 4.962 decimal GB/s at the two observed strides. This is an optimistic proxy S for the three-lane mixed workload. For B = 0.48778 GB the projected I/O-only ceiling S/B is 9.73–10.17 tokens/s. Using the full short-request device B instead gives 6.38–6.67 outputs/s before computation and other overhead. Graph time C alone gives about 50.6 tokens/s. The observed M path has 9.66 ms memory cost and 1.47 ms residual Q, which includes sampling, bookkeeping and synchronization. With perfect overlap of C and storage, max(C, B/S) + memory + Q projects about 107–114 ms, or 8.8–9.3 tokens/s. This favorable scenario assumes the submission path can sustain fixture bandwidth. It omits no separately measured wait by adding it twice. Actual 185.78 ms leaves a large scheduling and service gap.

Amdahl's fixed-cost calculation on E would remove about 125.93 ms of decode copy plus protection per token and predict 11.23 tokens/s. Measured M disproves the fixed-cost assumption. Removing all remaining 9.66 ms on M while holding other work constant projects just 5.68 tokens/s.

| Target t/s | Required GB/s at current traffic | Interpretation |
|---:|---:|---|
| 5 | 2.44 | Achieved by direct methods |
| 7 | 3.41 | Bandwidth plausible with improved overlap or cache hits |
| 10 | 4.88 | Marginal even for fixture I/O alone, reduce traffic |
| 15 | 7.32 | At least 32% fewer bytes at 4.96 GB/s before overhead |
| 20 | 9.76 | At least 49% fewer bytes before overhead |

The strongest remaining opportunity is reducing bytes fetched per generated token through locality and cache retention, followed by less expensive submission. [Capacity and model selection](NVNM_PHYSICAL_CAPACITY.md) distinguish this from demonstrated physical expansion. There is no evidence yet for an intelligence improvement, a speed advantage over upstream sparse mmap or a server deployment.
