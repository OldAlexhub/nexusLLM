# Can SSD-backed memory expand NEXUS inference?

**Yes for a bounded subset of model weights. No demonstrated increase in intelligence or installed-RAM capacity.** On MOHAMEDGAD a real OLMoE model with 4,016.6 MiB of weights generated correct outputs with 256 MiB committed to the expert pool. The asynchronous implementation reached a median 4.72 tokens/s. The experiment did not run a model larger than physical RAM, establish an advantage over Windows paging under equivalent pressure, or verify a result on SERVER-OAH.

**Keep the production default.** Use ordinary mapped inference when weights fit. Sparse expert loading is the strongest candidate for further testing under constrained memory. For a dense model, repeated SSD traffic consumed much of the time saved by lowering the process working set. Neither model justifies buying hardware or changing the page file on this evidence.

[Measured appendix](../benchmarks/results/nvnm/measurements.md) · [Raw observations](../benchmarks/results/nvnm/raw.json.gz) · [Acceptance](NVNM_PHASE_1_ACCEPTANCE.md) · [Reproduction](NVNM_REPRODUCIBILITY.md)

![Median primary decode rates](../benchmarks/results/nvnm/throughput.svg)

## What ran

The workstation was an Alienware Aurora ACT1250 running Windows 11 Home 26300 with a 24-core Core Ultra 9 285, 32 GiB installed and 31.71 GiB usable. The test volume was a WD SN740 NVMe, independent of the repository's USB drive. Windows managed its own 24 GiB page file. [Hardware](NVNM_HARDWARE_BASELINE.md) and [preimplementation audit](NVNM_PHASE_1.md) distinguish this system from the intended server and earlier historical trials.

The earlier E4 code already provided correct bounded expert reads. Phase 1 reused its aligned reader, sparse routing hook design, existing cache and pinned llama.cpp rather than modifying production inference. New files under research/nvnm include native/memory.hpp for read-only regions, native/calibrate.cpp and native/infer.cpp for measurement and binding, safety.py for admission, campaign.py for schedules, inference.py for fidelity and report.py for reduction. Package scripts, an owner-only Studio route and the Studio research view expose experiments separately. See [integration](NVNM_INFERENCE_INTEGRATION.md), [accounting](NVNM_MEMORY_ARCHITECTURE.md) and [experimental design](NVNM_EXPERIMENT_DESIGN.md).

Four-thread sequential RAM reads measured 58.29 GB/s. Repeated sequential SSD reads at depth four reached 5.20 GB/s. A 32 MiB trace replay delivered 2.18 GB/s of useful requests. Single random 4 KiB direct reads measured 51.6 µs median. The [calibration report](NVNM_STORAGE_CALIBRATION.md) includes copies, writes, latency tails and cache caveats.

## Dense Qwen2.5

The runtime counted 630,167,424 parameters and 462.96 MiB of weights. For 8 generated IDs, context 512 and 4 threads, each primary mode has five completed observations.

| Mode | Median tokens/s | First token ms | Peak working set MiB | Peak private MiB |
|---|---:|---:|---:|---:|
| Mapped A | 81.33 | 230 | 460 | 147 |
| Windows private B | 85.39 | 297 | 549 | 610 |
| Demand D | 6.75 | 377 | 384 | 283 |
| Async E | 7.24 | 362 | 385 | 291 |
| Hybrid F | 6.85 | 364 | 385 | 291 |

B had the highest short-run median and a slower first token. A and B mean intervals overlap. The 32-token JavaScript prompt reversed their order, 84.14 versus 77.85 tokens/s. Ordinary private allocations were eligible for paging. Low device reads and large private working sets are compatible with in-memory execution. There was no forced paging and no way to isolate page-file reads. This comparison says little about an overloaded page file.

At 128 MiB, E saved about 75 MiB of peak process residency versus A but increased peak private commitment by 144 MiB, and cost about 91% of decode throughput. This is **not a measured saving in machine-wide RAM**. E requested roughly 206 MiB per decode and measured 232.4 MiB of device input per generated ID including startup and prompt. LRU had no ordinary byte hits. E's median exposed wait fell to 397 ms from D's 537 ms, but copying and protecting pages still took 547 ms. The dense predictor used almost all its speculative bytes. High prefetch precision could not remove the transfer itself.

The cache sweep isolates the working-set threshold. The redirected feed-forward matrices total 206.12 MiB. Moving from 192 to 208 MiB raised measured E throughput from 7.32 to 83.44 tokens/s. The larger budget allowed these weights to stay resident. This single sweep is evidence of a cache-fit threshold, not of sustained high-rate SSD inference. The 32-token E trial at the smaller 128 MiB budget remained at 7.34 tokens/s.

## Sparse OLMoE

The 4,213,512,672-byte GGUF contained 6,919,161,856 reported parameters and 4,211,730,432 weight bytes. Of these, 3,900,702,720 bytes belonged to redirected experts. A 256 MiB cap covers 1/14.53 of eligible expert bytes. E used at most about 256 MiB of pool commitment and a further 4 MiB of bounce buffers. Its median peak process working set was 603 MiB, with roughly 403 MiB private commitment. A 64 MiB pool also worked after reducing the prompt batch to one, at 4.54 tokens/s and 3.52 s to first token. Holding four tokens' routed sets at that size had failed. This demonstrates a constraint on the **simultaneous active set**, independent of virtual address space.

Each decode selected eight of 64 experts in each of 16 layers. This touches 465 MiB of eligible matrices per token. Counting all shared weights as active would give an upper proxy of about 1.28 billion parameters with this architecture. Actual routed bytes were measured, and precise shared parameter touches were not. The eight-token trace contained 1,024 layer-expert selections, 478 distinct pairs and 35.6% of selections in the most frequent 64 pairs. Despite reuse, a complete scan of each intervening layer overwhelmed a 256 MiB LRU. F retained some frequently accessed data and reduced whole-device input from 709 to 664 MiB/token but lost speed.

At the same 256 MiB budget and context 512, the existing C implementation reached 4.17 tokens/s. D reached 2.84, E 4.72 and F 4.09. E's five-run mean was 4.71 with approximate 95% interval 4.61–4.80. C's interval was 4.14–4.22. These are distinct processes on a shared workstation. E had a shorter first-token latency, 1.01 s versus C's 1.11 s. Their device input was nearly identical at about 709 MiB/token. E spent 167 ms in completion waits and 1.52 s copying and protecting pages over the request. Queue parallelism and faster retirement explain more of the difference than traffic avoidance. There is no isolated measurement of CPU idle time or compute overlap.

At the historical 512 MiB, context 4096 settings, C reproduced 4.28 tokens/s synchronous and 6.13 at depth two, compared with 3.94 and 5.58 in the original Q4 summary. LFU at depth two measured 5.80. Depth four reached 6.37. These new cells are single runs, sensitive to warm pages, binary builds and competing workload. The current Q2 model file was unavailable. In the separate 512-context E sweep, changing 256 to 512 MiB reduced physical input from 709 to 539 MiB/token and raised decode from 4.81 to 5.87. These short tests cross the 2 and 5 tokens/s targets. No sparse 10 tokens/s result is established.

## System pressure and responsiveness

All nine primary cells reached five completions. Trials shared the machine with ordinary workloads. Admission failed frequently as free RAM fell. The ordinary mapped dense worker also completed 128 generated IDs at 84.65 tokens/s and an inventory prompt of over 1,000 tokens in a 4,096-token context at 70.07 tokens/s. The long prefill pushed time to first token above four seconds. In a separate 512-context, 32-output JavaScript request C reached 4.16 tokens/s and E reached 4.78. Time to first token was 1.41 and 1.31 s respectively. All 1,609,728 logits, IDs and the selected expert sequences were identical. The dense 128-output E requests repeatedly tripped the memory guard. A matched 128-token claim is unsupported. These exploratory cells cannot establish continuous interactive rates.

Disabling periodic process sampling gave median 6.77 tokens/s for dense D over five runs, against 6.75 with sampling. The difference is small relative to variation. Both kept safety checks, timing and verification active. This does not measure the cost of all instrumentation. The three in-memory SQL plus JSON probes during D showed median latencies of 0.10–0.12 ms and p95 around 0.20 ms. Idle medians were about 0.12 ms with p95 of 0.22–0.26 ms. No obvious degradation was detected for this narrow probe. The ordering, low query cost and background contention preclude a responsiveness improvement claim. No production query was sent.

## Correctness and limits

The retained November upstream NXLG for Q4 was recovered outside Git. The model fingerprint and prompt agree. Direct comparison against the new 4096-context reference covers 402,432 scores and eight token IDs. Maximum and mean absolute differences were zero, top-five overlap was 100%, and the streams were byte identical. The 512-context output also matched that artifact. Only the former reproduces the original context. Current sparse D/E/F are checked against C when available. A fresh sparse upstream speed comparison was refused for insufficient headroom. The historical file cannot substitute for one.

The tuned CPU repacking path changed float scores even when the generated IDs remained the same. Maximum absolute difference was about 0.906, mean absolute difference 0.128 and top-five overlap 92.5%. Repacking also changes load settings, so no individual kernel is identified as the cause. Keep this comparison outside the exact storage claims. Full error and route checks are in the compressed records.

The optimistic S/B limit was 21.33 tokens/s for dense E and 6.99 for sparse E. Dense ideal overlap overpredicted actual throughput by 194%. Sparse E lacks a current matched A compute proxy. These are mixed workloads. Device bandwidth, queueing, page faults, memory copies, protection changes and scheduling all matter. There is little reason to improve the predictor before measuring copy and page-management costs. Peak device traffic was not isolated to the worker.

The measured endurance scenarios appear in the appendix. For example the sparse E whole-drive write rate extrapolates to 2.79, 22.35, 67.06 and 2,012 GiB over one hour, eight hours, 24 hours and 30 continuous days. These short validation runs wrote logit streams and shared the drive with other processes. This is a sensitivity calculation, not incremental NEXUS traffic, write amplification or predicted SSD lifetime.

The [offline projection](../benchmarks/results/nvnm/simulation.csv) covers 135 footprint and budget combinations. With 128 GiB of equal-sized experts and 24 GiB of cache it predicts 10.88 GiB of logical demand per token on this trace. A 5.20 GB/s device serving each of those bytes once would be limited to roughly 0.45 tokens/s before computation. No 128 GiB model was loaded.

## Quality, pressure and unsuccessful trials

All 12 frozen assignments ran on both systems. Dense A passed 2/12 in 7.11 worker seconds. Sparse E passed 0/12 in 61.73 s. Those short requests imply about 1,013 versus zero exact completions/hour if repeated without admission delays. This is not an hourly load test. No evidence supports higher practical intelligence. The small item set, different architectures and templates, strict formatting rules and 16-token ceiling limit interpretation. For example, a response naming “Warehouse A” failed a letter-only task, and some responses started explanations but never produced the requested value. Neither model passed the Arabic cases. This test measures constrained answer completion, not comprehensive competence, coding ability or the effect of increasing RAM.

The campaign recorded 106 successful inference requests, including 45 primary trials and 24 scored outputs. All 70 comparable pairs matched token IDs, 68 matched complete NXLG bytes, and both exceptions were CPU repack trials. All 43 primary comparisons matched exactly, with two other primary runs supplying the within-cohort references. All 27 available route comparisons matched. The main journal records 71 unsuccessful attempts including retries. There were 69 physical reserve decisions, one intentionally interrupted worker and one active-set failure. Pilots and the SQL probe have separate records.

Across completed inference samples, minimum available memory was 5.98 GiB and peak system commit was 43.50 GiB of roughly 55.7 GiB. Sampled page-file usage ranged from 2.79 to 3.12 GiB. These are machine-wide extrema rather than costs attributable to a single model. The brief dip below the 6 GiB target demonstrates sampling and concurrent-workload limitations.

## Files and limitations

* [Trial-level CSV](../benchmarks/results/nvnm/trials.csv) and [summary JSON](../benchmarks/results/nvnm/study.json) include per-cell statistics, repetitions, failure reasons and study provenance. The raw archive contains logs reduced to numeric samples, run metadata, case outputs and expert traces. Pilot observations are separate from primary cells.
* The initial 4096-context C and D pilots crossed the physical reserve. Lowering context reduced KV and runtime demand. The 2048-context long sparse requests encountered the same limit, so the 512-context follow-up forms a separate cohort. The 1024 MiB sparse sweep, sparse repack tuning and full private or mapped sparse baselines did not clear admission. No threshold was relaxed.
* Neither a large model file nor virtual reservation implies that inference will succeed. The software can represent regions much larger than the committed pool. The hardware experiment establishes only completed runs. Page-file traffic, ambient cache effects, short validation windows, limited sensor access, background pressure, and unavailable server or oversized assets constrain generalization.

## Decision

The maximum demonstrated model was the 3.92 GiB OLMoE file. It was usable for short interactions at a 512 MiB expert budget. The maximum practical footprint beyond this test and the maximum above physical RAM remain unknown. Increasing the mapped address space by itself establishes neither. This is technical feasibility for bounded weights and successful exact output, without level 3 physical expansion, a general competitive win or a breakthrough.

Repeat on SERVER-OAH with a comparable upstream reference and enough idle headroom. Investigate reducing page commitment, copies and protection transitions in sparse reads. Advance to Phase 2 only after repeated, sustained matched tests show a useful reduction in total physical pressure at acceptable first-token latency and generation speed. A stronger intelligence claim additionally requires a genuinely larger eligible model and more correct tasks per unit time on independent cases. No Phase 2 implementation was started.
