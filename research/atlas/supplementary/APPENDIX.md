# Technical appendix

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

## A. Baselines and memory

The Phase 1 validator checks 106 successful observations and 70 comparisons. The Phase 1.5 validator checks 154 completed requests, consisting of 15 references, 123 matching endpoints and 16 early divergent ones. Seventeen failed or refused records remain separate. See benchmarks/results/nvnm-phase15/MOHAMEDGAD in the overlay.

|Phase 1.5 path|Budget MiB|Median tokens/s|
|---|---:|---:|
|Asynchronous E|256|4.65|
|Direct M|256|5.38|
|Bounded mapped L|256|7.05|
|Direct M|512|7.96|
|Direct M|1024|10.27|

Original copy and protection medians decreased from 1,531.76 to 115.22 ms, about 92.5%. Native total request time changed far less, from about 2,704 to 2,434 ms. The original 487,784,448 aligned bytes per output are the sum of 384 projection requests. Physical traffic varies with prefill, background processes and Windows caching. The historical storage calibration used a 128 MiB file, repeated random reads and depths two and four. ATLAS direct reading uses three lanes.

Dynamic binding ABI 41 replaces the old fixed row and visit arrays. File offsets remain shard-local. The 256 MiB direct pool holds 65 OLMoE slots and 87 Qwen3 slots. An expert occupies three projections. Slot rounding uses worst projection lengths and alignment allowances. Mapped views require larger alignment allowances. Slot capacity bounds current expert storage only. A multi-shard dense file was actually split, reopened and checked for complete tensor count and length. No sparse multi-shard kernel execution occurred.

## B. Policy definitions

All replay policies see identical, ordered, unique groups. A required group is protected before victim selection. Counters increase by 32 per selected key. Decay, cost, hybrid and adaptive multiply by 7/8 and truncate once per layer-zero group. Ties prefer older entries for eviction. Statistics exclude the prefill groups but retain their state.

|Label|Rule|
|---|---|
|lru|Evict the oldest slot.|
|lfu|Retain larger cumulative counts.|
|slru|Protect counts of at least 64, then use recency. This is a two-class approximation.|
|layer|Evict from the most represented layer first.|
|adaptive|Rank by decayed count divided by one plus layer occupancy.|
|decay|Rank by aged count, then recency.|
|bypass|Give single-touch keys low retention after use. Required keys still occupy a slot.|
|reuse|Evict the largest prior reuse interval plus elapsed interval.|
|cost|Multiply aged count by aligned projection bytes.|
|hybrid|Rank by four times aged count minus elapsed groups.|
|offline|Evict farthest next use with perfect foresight. Equal slots minimize misses, with no claim to optimal weighted bytes.|

A previous-token forecast uses the first two sorted expert IDs in the preceding visit to the same layer. The frequency forecast uses two historical leaders. Conditional scores accumulate observed transitions from the previous layer and make no layer-zero forecast. Recall is the fraction of required experts guessed. Precision is useful guesses divided by issued guesses. The replay does not model queue conflicts or CPU stalls. No live prediction speedup is claimed.

## C. Timing and files

- Each JSON array is one complete block or one scored question. The owner, host name, order, seeds, configuration, binary digests, prompt token IDs, output IDs, logit digest, router choices, read counters, sampled resources and shutdown state support audit. A receipt records an observation, not independent replication.
- Paired difference equals direct decay minus direct LRU. Relative speed is the mean of 100 times the per-block rate ratio minus 100. Traffic savings use the paired reduction. R computes the standard deviation of paired differences and a two-sided Student interval with four degrees of freedom. Standardized paired changes of 9.74 and 8.11 reflect little within-prompt variation and cannot quantify population effects.
- Prefill CPU uses worker process CPU time. Restore wall cost adds parent-side digest verification. Prefix save includes the worker write and the parent's sealing time. Delayed flushes can remain cached. The artifact is private scratch state with no cross-user reuse. Full state invalidation checks bind the prompt, not a shorter matching substring.
- The combined worker clock excludes the parent process's model hash, waiting, application database and registry checks. The early end-token exit in the quality worker can skip the final forward step. Compare those timings only as complete request workloads. Fixed-length probes always advance each token.
- A duplicate parent-stage event may refer to a worker already logged. The analysis takes completed nondivergent groups only. Raw outcomes, partial blocks and earlier historical incompatible-kernel results are kept for audit.

## D. Safety and integration boundaries

Admission uses 6 GiB available RAM above the forecast, an 89% system commit ceiling and a 32 GiB free floor. The supervisor polls private and resident memory, swap where available, CPU, disk and worker exit. A threshold can be crossed briefly between samples. The native test closes the interrupted worker and compares a fresh digest. Windows removed disposable artifacts after exit. This does not constitute comprehensive handle-leak testing.

The fixture created a real chat lease for a pinned local OLMoE. It produced a 522-token formatted prompt and matched the text of two 16-token responses. The worker communicated over standard streams and used isolated temporary files. The HTTP application was neither deployed nor tested at scale. Loading and streaming are not incremental in this adapter. The dashboard is an aggregate review view, not continuous telemetry. No private messages were exported.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
