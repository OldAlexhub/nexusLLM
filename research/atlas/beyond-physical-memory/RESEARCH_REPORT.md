# Project ATLAS results on SERVER-OAH

**Mohamed Gad, MSDS**  
Old Alex Hub, LLC  
Orlando, Florida, USA

## Capacity demonstrated on two questions

A 30.53 billion parameter Qwen3 BF16 model produced correct answers on a 32 GiB CPU-only PC. Its 61,089,832,960 tensor bytes equal **1.777948 times installed RAM**. I confirmed both shard checksums, observed all 48 layers, and verified agreement between two storage methods. The practical boundary was latency. Even the quickest attempt took more than two minutes to return one content token and an end token.

## Six successful runs with the oversized model

| Request and evidence | Wall s | First token s | Decode tokens/s | Peak WS GiB | Private peak MiB | Drive GB read | Drive GB written |
|---|---:|---:|---:|---:|---:|---:|---:|
| [Sum, mapped](raw/BF16-0L.json) | 147.49 | 137.87 | 0.230 | 2.928 | 343.5 | 30.659 | 0.055 |
| [Sum, paced direct](raw/BF16-0M-retry.json) | 266.34 | 247.53 | 0.109 | 2.937 | 848.2 | 53.198 | 0.103 |
| [Age ordering, mapped](raw/BF16-1L.json) | 180.18 | 172.36 | 0.274 | 2.928 | 343.5 | 35.620 | 0.073 |
| [Age ordering, paced direct](raw/BF16-1M.json) | 403.31 | 385.08 | 0.113 | 2.937 | 848.1 | 79.862 | 0.155 |
| [Sum, wider mapped](raw/wide-0.json) | 134.04 | 123.81 | 0.209 | 3.670 | 362.5 | 29.779 | 0.053 |
| [Age ordering, wider mapped](raw/wide-1.json) | 134.18 | 122.95 | 0.194 | 3.671 | 362.8 | 30.856 | 0.054 |

A seventh attempt, [unpaced direct](raw/BF16-0M.json), stopped at the sustained disk threshold. It contributed no answer or performance estimate. The table includes all successful trials. The 780-second timeout was not reached. Mapped and direct use batch 4 and 512 MiB. Wider uses batch 32 and 1280 MiB. The order was fixed and caches were left intact.

## Answers to the research questions

1. Yes. Genuine sparse execution exceeded installed memory, including the 1.5 times stretch threshold. This is a capacity finding on this server.

2. Qwen3 30B A3B BF16 was the largest successful model. Both files together occupy 61,095,803,424 bytes. The [manifest](candidate.json) separates the payload from file metadata.

3. The ratio is 1.777948 using two 17,179,869,184-byte modules. The smaller Q4 payload gives 0.540. Windows reports 34,033,348,608 usable bytes. See [hardware](hardware.json).

4. The table gives worker peaks. On the first run, system available memory fell from 19.18 to 15.81 GB. Reclaimable file pages, overlapping views and other processes preclude a single exact model-only physical footprint.

5. The first mapped sum observed 30.659 GB of device reads and direct observed 53.198 GB. Across the six successes the whole drive read 259.975 GB. Whole-drive bytes cannot be assigned exclusively to the model.

6. The first mapped sum requested 51.754 GB of logical expert payload and recorded no application cache hits. The difference from drive reads is consistent with file reuse and partial access. Windows cache contribution is not identifiable exactly. See [cache accounting](FILE_CACHE_ISOLATION.md).

7. Stock was faster on OLMoE. On OLMoE with matched kernels, stock mmap averaged 1.873 versus 3.791 seconds at batch 8 and 1.555 versus 2.682 at 64. All ten pairs matched logits. There was no admissible stock BF16 baseline. See [paired speeds](matched-speed.csv).

8. No. Online prefetch increased whole-drive reads by 1.381 GB across five prompts and wasted 1.399 GB of aligned speculative I/O. All fifteen reference checks passed. See [live results](live.csv).

9. No live benefit. Online and frozen both used 561 of 929 speculative fetches. Online took 124.085 seconds, frozen 123.380 and disabled 119.609. Keep prefetch off.

10. Decode rates are in the table. Their two-token numerator includes the stop token. The entire turn delivered fewer than 0.008 content tokens/s. No practical one-token-per-second BF16 result.

11. Qwen3 Q4 matched 32 of 110 graded prompts, while OLMoE matched zero on the same 110 prompts. Two correct BF16 answers do not establish broader reasoning ability. The [diagnostic](diagnostics.csv) separates selected format, reasoning and generation-limit failures.

12. Limits include storage bandwidth, shared RAM, file-cache turnover and the CPU kernel. Changing the kernel switch alone changed the Arabic sequence. The original exposure, corrected controls and byte audit appear in [kernel evidence](kernel-comparison.csv).

13. The verified tensor count, observed execution and exact comparisons are direct measurements. Five pairs permit a smallest two-sided exact sign-flip p of 0.0625. No statistically established acceleration. The first block was interrupted. The four remaining original pairs still favored stock by 2.257 seconds on average. See [statistics](statistics.csv) and [follow-up](follow-statistics.csv).

14. A defensible contribution is a Windows replication with a negative predictive-read result and a controlled kernel-fidelity diagnosis. The [prior-art review](PRIOR_ART.md) precludes a claim of first SSD-backed inference.

15. No. This is a research draft. Independent BF16 correctness, true cache attribution, more prompts and replications are needed. See [readiness](PUBLICATION_READINESS.md).

16. Open questions include sustained oversized use, cold-state latency, independent reference outputs, thermal telemetry, cross-host replication and reliable quality grading. The 113- and 450-request [endurance runs](ENDURANCE.md) used OLMoE, with eight-second spacing and two repeated inputs. Neither validates hour-long BF16 operation.

## Integration decision

Keep the stock Studio backend. Use the [offline reviewer](Studio-Review.html) to inspect the evidence. The matched build corrects arithmetic in the tested OLMoE cases. The two faster BF16 follow-ups changed pool size, cache conditions and batching. No inference feature qualifies for production. See [integration notes](STUDIO_INTEGRATION.md).

## Evidence map

[Run-level table](metrics.csv) · [Guard and interruption record](failures.csv) · [Experimental design](EXPERIMENTAL_DESIGN.md) · [Reproduction instructions](REPRODUCIBILITY.md) · [Manuscript](ATLAS.md) · [Oversized model](PHYSICAL_MEMORY_BARRIER.md) · [Live policy](LIVE_PREFETCH.md) · [Scoring](INTELLIGENCE_EVALUATION.md)
