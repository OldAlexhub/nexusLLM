# Storage backed expert inference on a shared Windows server

Mohamed Gad, MSDS

Old Alex Hub, LLC     /     Orlando, Florida, USA

Can a 32 GiB desktop preserve model output when the weights exceed physical memory? I studied this question on a Dell OptiPlex 3000 with an Intel Core i5-12500, a Samsung 860 QVO SSD and Windows 11 Pro. The measurements separate the weight payload, application pool, resident pages and physical device activity.

## Main finding

The 30.53 billion parameter BF16 model ran above physical memory on CPU. It returned 4 for a sum and Sam for a three-person age ordering. Both answers matched across mapped and paced direct access, including all prompt IDs, generated IDs, recorded routes and serialized logits. Both paths share the same CPU backend. There is no independent full-model BF16 reference.

The corrected comparison favored stock mapping on OLMoE. Prefetch increased device reads and latency. A separate service became active during the first block. Available memory fell below stock admission. I preserved the interrupted block and excluded refusals from performance denominators.

## Study design

I used CPU inference with four threads, greedy decoding, one sequence, 512 context tokens and matched batch and microbatch widths. The OLMoE comparison froze five prompts in randomized treatment order within each block. Each arm used the same Q4 K M file and a 12-token ceiling. A separate evaluation used batch 64 and longer generation. The server retained normal services and its existing pagefile.

![Study design](hierarchy.png)

## What fits in memory

Two 16 GiB modules establish the denominator of 34,359,738,368 bytes. Windows exposes 34,033,348,608 bytes. The available subset changes with concurrent Nexus service use. A smaller application cache does not establish a capacity gain.

The two Qwen3 30B A3B BF16 shard headers declare 579 tensors, including three expert projections at each of 48 layers. Eight of 128 experts activate per token per layer. The files total 61,095,803,424 bytes. Tensor payload is 61,089,832,960 bytes (1.778 times installed RAM), including 3,107,774,464 shared bytes. The 512 MiB pool plus 1,536 MiB allowance raises the incremental admission requirement to 5,255,258,112 bytes. File identity and full weight verification are separate from header parsing.

The Q8 file is only 32,483,932,736 bytes. Even before removing its header it misses the threshold. Q4 has 18,550,716,416 tensor bytes (0.540 times installed), above available RAM in some windows. OLMoE has 4,211,730,432 tensor bytes (0.123 times installed).

## Admission and safety

The first gate saw 11,604,881,408 available bytes against 12,061,927,833 required. It refused admission by 457,046,425 bytes. Normal recovery allowed staging. Both shards were verified against the pinned SHA-256 values. Routing visited 48 layers and the backend recorded 65,808 and 101,580 visits per path on the sum and logic tasks respectively. This is sparse access, not a claim that every weight was read.

The first unpaced direct trial was stopped by the 400 MB/s rolling 30-second threshold after about 29 seconds of worker time. The window began before launch. For the two later direct trials a separate native build paced payload issue at 235 MB/s. Neither reached the 780-second timeout. The two rate regimes are not interchangeable.

## Prior work

Flash-aware scheduling [1], trace-based prefetching [2] and learned SSD cache policies [3] precede this study. CPU-only direct reads above RAM capacity [4] and hybrid three-tier inference [5] also have precedent. I make no priority claim.

## Oversized model results

The arithmetic prompt asked for the digit equal to two plus two. The second prompt asked who was youngest given that Kim is older than Sam and Ali is older than Kim. Labels 0 and 1 identify these prompts. L denotes mapped access. M denotes paced explicit reads.

BF16-0L took 147.49 s, with 30.6594 GB of drive reads, 0.23 decode tokens/s and 2998 MiB peak working set.

BF16-0M took 266.34 s, with 53.1983 GB of drive reads, 0.11 decode tokens/s and 3008 MiB peak working set.

BF16-1L took 180.18 s, with 35.6202 GB of drive reads, 0.27 decode tokens/s and 2998 MiB peak working set.

BF16-1M took 403.31 s, with 79.8621 GB of drive reads, 0.11 decode tokens/s and 3007 MiB peak working set.

Every answer contained one content token and one end token. Native decode timing includes both selections and omits prefill. First-token times spanned 137.9 to 385.1 seconds. End-to-end useful speed is one answer divided by wall time. No hour-long oversized run was attempted.

## Windows cache and working set

The first oversized mapped worker peaked at 2.928 GiB. Available physical memory fell from 19.18 GB to a sampled minimum of 15.81 GB before returning to 19.09 GB. The system cache counter started near 19.25 GB. Reclaimed standby pages can be counted as available. The gross change cannot identify total model residency.

Mapped arithmetic requested 51.754 GB of expert payload with zero application hits, yet the device registered 30.659 GB. A view can be partially touched or backed by a resident page. This gap is not a cache-byte estimate. Direct aligned expert reads were 51.762 and 79.786 GB. Whole-drive deltas exceeded those counts by 1.436 and 0.077 GB respectively. No exact per-process hard-fault or cache attribution is available.

Earlier Qwen Q4 trials on this server took 709.30 seconds with fresh direct reads and 90.54 seconds with persistent mapped access. Whole-drive reads were 243.605 and 2.099 GB. All 12 generated sequences matched. That comparison changed process lifetime and access mode together [8].

## Matched OLMoE comparison

B uses stock nonmapped loading. H uses a mapped hybrid worker for one request. M uses explicit unbuffered reads with decay. A denotes stock mmap and L mapped decay. All five use a new process per block item, including the H session wrapper. The driver disables warmup and repacking. No production default comparison is implied.

![Matched OLMoE comparison](comparison.png)

Mapped ATLAS averaged 3.984 seconds versus 1.657 for stock mmap. The five-pair difference was +2.327 seconds (paired t interval +1.535 to +3.118). Excluding interrupted block zero left +2.257 seconds across four uninterrupted blocks. All differences favored stock. Exact two-sided p was 0.0625. The mean drive difference was +1.59 MB, with an interval from -2.00 to +5.18 MB.

Stock A and B had identical output IDs and logits in five blocks. L, M and H agreed with one another. L and A matched IDs on four of five and logits on none. The Arabic sequence first diverged at generated token eight. These elapsed times do not establish fidelity-matched superiority.

On the first prompt, adding the stock routing callback changed no logits. The ATLAS maximum absolute difference from stock was 2.25943. Swapping only the CPU plugin into the stock stack reproduced the ATLAS logits for both the first and Arabic prompts. On those prompts the independent byte check compared 21.50 and 29.11 GB of bound expert data, including repeated checks, without a mismatch. This isolates a build difference, not its exact numerical cause.

## Statistical boundary

Randomization unit is the prompt block. For L minus A use mean within-block differences and a paired Student interval with four degrees of freedom only when five are complete. Enumerate all sign flips for a two-sided test. With five nonzero differences the smallest attainable two-sided p is 0.0625. Secondary comparisons are exploratory. Shared machine state and carryover limit exchangeability.

## Kernel control

I rebuilt the same Alder Lake backend in four configurations, independently switching the llamafile matrix kernel and the ATLAS address lookup patch on or off. I compared active expert binding with a route observer on stock weights. With GGML_LLAMAFILE enabled, both test prompts matched the original stock logits, expert order and IDs in every configuration. With it disabled, both reproduced the old differences even without the patch.

With the kernel off, the first logit row differed in both prompts. Peak absolute differences were 2.259 and 3.076 up to and including the first divergent token. Both traces first changed expert order at router group eight and changed the top-eight set at flattened position 100. Each file supplied the same 4,211,730,432 tensor bytes. These results identify the build switch for this CPU and model. They do not identify a faulty arithmetic instruction.

After matching kernels, all ten pairs agreed on full logits. At batch 8, stock averaged 1.873 s and ATLAS 3.791 s. At batch 64 they averaged 1.555 and 2.682 s. The wider batch was quicker within ATLAS. It did not beat stock. These follow-ups were exploratory and ordered by batch.

## Live predictive reads

The live test used one asynchronous expert slot within a 256 MiB direct pool. At batch 32 the same worker ran five randomized blocks with forecasting disabled, frozen after training or updated online. All 15 streams matched reference prompt IDs, outputs, routes and logits. The staged weights were used only when demanded by the unmodified router.

Across five requests, off took 119.609 s and read 37.332 GB from the drive. Frozen took 123.380 s and 38.708 GB. Online took 124.085 s and 38.713 GB. Both predictors used 561 of 929 selections. Online wasted 1.399 GB aligned and used 2.125 GB. Mean online overhead was 0.895 s per prompt (95 percent paired t interval 0.470 to 1.320). Every pair favored off. The exact two-sided p was 0.0625.

Sampled process reads were 37.297, 38.698 and 38.720 GB for off, frozen and online. Explicit aligned reads were 37.303, 38.701 and 38.702 GB. Observing a prediction hit does not imply a transfer saved. Keep the predictor disabled. No oversized prefetch inference is claimed.

## Answer quality

On the frozen OLMoE set, 0 of 110 completed requests matched after trimming and case folding. 0 matched case exactly. 104 reached the token ceiling. 30 included the expected string as a separate span. Echoes and intermediate values can inflate that last count.

The set reuses 100 archival prompts and adds five casing and five multi-step items. Several share templates. The denominators count prompts, not statistically independent reasoning skills. SQL, programming and multi-step outputs received 64 tokens and other tasks 32. The warehouse items test retrieval within a 512-token context. This is not a long-window stress test.

The archived Qwen run scored 27/100 at 12 tokens. It has a different stopping budget. No causal model ranking follows. Numerical equivalence, exact formatting, reasoning and system throughput are separate outcomes.

A separate 160-token diagnostic added a final-answer instruction to one item per category. Four of 12 marked answers matched. Three responses reached the limit. Geese with a trailing period was a formatting miss. The logic answer named Ava instead of Dan. A correct count of two was justified with the wrong values. Longer output alone cannot establish reasoning quality.

Under the same new tasks and ceilings, Qwen Q4 scored 32/110 with 46 at the ceiling. Different tokenizers and chat conventions remain. These observations do not compare BF16 reasoning.

## Prediction under replay

Replay uses the first 30 public requests for training and the remaining ordered requests for evaluation. The predictor conditions on layer and the minimum expert ID of the preceding layer. At most one absent expert among the top nine is suggested. The comparison uses layer frequency alone. State is keyed by model checksum and routing layout. No private text is stored in the learned state.

Online over 80 requests yielded 32,910/47,456 useful transition suggestions (69.35%), with 14,546 misses. Frequency yielded 25,820/47,490 (54.37%).

Within each observed router group, deduplication reduced 816,728 selections to 460,868 distinct layer experts. Coalescing adjacent IDs would leave 371,272 runs per projection. A simulated 125-slot LRU counted 100,064 hits. These counts exclude the training period.

Frozen over 80 requests yielded 32,102/47,394 useful transition suggestions (67.73%), with 15,292 misses. Frequency yielded 25,562/47,490 (53.83%).

Suggestions are scored before updates. The cache is unchanged by forecasts. In replay alone, no speculative I/O took place, so the measured speculative bytes are zero and the counterfactual net SSD effect is unknown. Keep prefetch disabled. For a candidate with hit probability p, value a saved wait at T and a wasted read at W. Schedule only if pT exceeds (1-p)W plus eviction and dispatch costs. An accurate prediction can still have negative value on a warm host.

## Prompt grouping

Prompt 0 at batch 32 took 134.04 s versus 147.49 s at batch 4. Drive reads were 29.779 versus 30.659 GB. Requested expert payload was 28.821 versus 51.754 GB. IDs matched and logits matched.

Prompt 1 at batch 32 took 134.18 s versus 180.18 s at batch 4. Drive reads were 30.856 versus 35.620 GB. Requested expert payload was 32.077 versus 79.886 GB. IDs matched and logits matched.

The wider run also increased pool capacity to 1280 MiB so all experts could fit within one layer. This was one later observation per prompt under uncontrolled file cache state. It cannot isolate a batch effect.

## Endurance on OLMoE

One worker per stage serves a repeating three-request pattern with fresh contexts at eight-second intervals. The paced interval includes idle time. Active time sums native request timers. No inference about continuous saturation follows.

450 responses in 3600.5 s, 935.8 s active. Peak working set 4357.0 MiB. Private memory changed from 132.5 to 133.6 MiB. Whole-drive read/write 0.878/3.342 GB.

113 responses in 900.6 s, 229.1 s active. Peak working set 4355.3 MiB. Private memory changed from 132.5 to 133.1 MiB. Whole-drive read/write 1.102/0.720 GB.

paced-endurance-3600 first versus last 10 median worker seconds 2.93 vs 1.98, median private MiB 132.93 vs 133.87. Available physical memory bottomed at 13709 MiB.

paced-endurance-900 first versus last 10 median worker seconds 3.03 vs 1.86, median private MiB 132.81 vs 133.06. Available physical memory bottomed at 13654 MiB.

All 113 and 450 token sequences matched their short-run controls. No worker reset occurred within a stage. The first worker rose from about 0.6 to 4.57 GB resident while private memory changed by under 1 MB. A separate below-normal, single-job build occurred during minutes 14 to 17 of the hour and contributed to drive activity. No concurrent inference campaign was running. No longer stage was justified by this repeated two-prompt load.

## Evidence boundaries

Disk 0 counts include OS and concurrent services. Under nonnegative additive attribution the device contribution of a process lies between zero and the entire observed window. Delayed I/O can cross the boundary. A quiet baseline cannot identify the amount of Windows caching during inference.

Native views can map the same physical page more than once. Process virtual pages, standby memory, application slots and whole-drive bytes cannot be added. Logical reads omit mapped faults. Hard and soft fault counts were not isolated by process. No cache flush, ETW kernel session or artificial load was used.

The stock guard counts nearly the full file toward physical and committed memory. File mappings may be clean and discardable. A conservative overestimate is plausible, but a lower safe bound for Qwen has not been validated. No guard was loosened.

## Conclusion

Capacity was demonstrated under two prompts. Performance did not exceed stock on the smaller model. Process-specific SSD attribution and an independent BF16 reference remain open. One machine, repeated templates, shared service activity and nonrandom cache history limit inference. No claim of leak freedom or thermal safety beyond observed counters. SSD and CPU temperature histories are unavailable.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.

## References

[1] Alizadeh et al. LLM in a flash. arXiv 2312.11514.

[2] Xue et al. MoE-Infinity. arXiv 2401.14361.

[3] Kim et al. FlashMoE. arXiv 2601.17063.

[4] Suram. Capacity-Law Serving of a 235B Mixture-of-Experts Model. arXiv 2612.15529.

[5] Liang et al. SSD-LLaMA. arXiv 2609.18110.

[6] ggml-org. llama.cpp b12774. Commit 171527522610996f5f0acf12334e185156ca8f44.

[7] Unsloth. Qwen3-30B-A3B-GGUF. Hugging Face revision d5b1d57bd0b504ac62ae6c725904e96ef228dc74.

[8] Gad M. Project ATLAS adaptive residency. NexusLLM research archive, 2027.