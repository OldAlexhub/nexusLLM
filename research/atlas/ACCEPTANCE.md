# Project ATLAS • Final acceptance report

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

**Scope.** Local review draft, 1 January 2027. The workstation evidence supports bounded expert execution on two sparse architectures, useful retention and exact reuse. Above-RAM execution and deployment readiness remain unverified. The [experiment registry](EXPERIMENT_REGISTRY.md) classifies each capability. Commands are in [REPRODUCIBILITY.md](REPRODUCIBILITY.md).

|#|Question|Evidence-based determination|
|---|---|---|
|1|Can an ordinary SSD supplement RAM?|Yes for loading selected weights into a small explicit pool and reading saved sequence state. SSD storage does not execute the matrix products.|
|2|Which architectures benefit?|The validated sparse layouts are OLMoE and Qwen3 MoE with three expert projections and eight selections. Dense Qwen2.5 benefited from exact repeated state. The study cannot rank all architectures.|
|3|How much physical memory was conserved?|A causal total is unknown. The 256 MiB Qwen3 direct pool held at most 1.53% of routed weight bytes. Peak worker set was 1,180.97 MiB with 17.28 GiB of weights. Kernel cache pages remain outside this accounting.|
|4|Largest genuine execution?|Qwen3-30B-A3B Q4_K_M. The descriptor counted 30,532,122,624 stored scalar positions and 18,550,716,416 weight bytes. Six probes and twelve scored tasks ran.|
|5|Largest on SERVER-OAH?|No measured run. Hardware specifications supplied for planning do not establish an observation.|
|6|Did distinct weights exceed installed RAM?|No. The largest payload was below the installed 34,359,738,368 bytes.|
|7|Cost of crossing RAM?|Unknown. At 256 MiB the two-token Qwen3 direct probe decoded at 1.87 tokens/s with 3.70 s to first token. The mapped probe reached 2.82 and 2.72 s. Neither measures a crossing.|
|8|Best memory strategy?|Bounded mapped views gave the highest median OLMoE rates, 6.496 and 6.456 tokens/s under uncontrolled Windows caching. Direct read placement makes explicit resident budgets easier to interpret.|
|9|Best cache policy?|Among the two live direct policies at 65 slots, decay won both prompts. Layer-adjusted frequency won the online simulation on the 128-token small-pool trace. LRU beat decay at 131 slots. No universal winner emerged.|
|10|Did predictive loading help?|No live improvement established. The conditional replay wasted 9.86% of baseline demand. All three rules failed the prespecified waste gate, so no speculative worker was promoted.|
|11|SSD traffic avoided?|Direct decay versus direct LRU reduced median paired drive reads by 12.02% and 6.61%. Aligned decode demand fell 18.45% and 11.94%. Those measures use different windows. The 50% objective was missed.|
|12|Repeated CPU work avoided?|Median worker preparation CPU time fell 76.07%, 93.21% and 97.97% with 160, 672 and 1,376 tokens restored. External verification CPU and non-prompt work are excluded.|
|13|Practical state reuse?|Yes. The largest complete initial prefix saved 4.01 s median preparation including state validation. A single repeat repaid serialization cost. No gain in maximum context was shown.|
|14|Better verified answers from the larger model?|Yes on this answer key. Qwen3 passed 9/12, Qwen2.5 passed 4/12, OLMoE passed 0/12. This is automatic format-sensitive grading with a single prompt per domain.|
|15|Practical gain on unchanged hardware?|Qwen3 solved eight by 120 worker seconds, four more than Qwen2.5. The smaller model needed only 1.37 s per correct response over its full panel versus 13.40 s. No causal intelligence gain from offloading alone was established.|
|16|Comparison to the strongest upstream baseline?|Inconclusive. A stock mapped sparse arm failed admission. New OLMoE endpoints matched archived digests. The two Qwen3 paths shared code. No superiority claim over the full upstream engine is supported.|
|17|Physical constraints?|Throughput depends on mandatory bytes, queueing, cache residency and available CPU work. Nonexpert tensors, live batches, KV, staging, commit and other applications consume headroom beyond the pool.|
|18|Rejected hypotheses?|These three predictor settings failed the waste bound. The original OLMoE panel failed the extra-answer criterion. A universal advantage of frequency weighting is contradicted by trace replay. Incomplete capacity and endurance tests remain unresolved.|
|19|Possible original contribution?|The Windows-specific, full-stream demonstration of a cyclic LRU failure and its repair across controlled endpoints, plus a trace comparison with layer occupancy. The constituent systems ideas have prior art. No first-in-field claim.|
|20|Defensible conclusion?|Explicit small pools can serve genuine sparse models. Frequency retention can reduce direct I/O. Validated state avoids repeat computation. A larger model scored better in one bounded test. The upper physical capacity is unknown.|
|21|Usable integration?|Yes as an opt-in local development demonstration for the pinned OLMoE. Registered chat preparation, completion, buffered streaming and rejection tests passed. No browser, production or service-level certification.|
|22|Ready for manuscript review?|Yes for independent review as a bounded systems case study. Author verification, venue-specific preparation, rights and disclosure review remain open. No submission or peer review occurred.|
|23|Unverified experiments?|Target server, larger unique weights, independent Qwen3 reference, long sparse generation, live speculative prefetch, selective KV, end-to-end precision changes, ordinary UI and sustained stability.|
|24|Subsequent papers?|Independent replication and above-RAM capacity first. Separately test long context, activation-guided refinement and larger bilingual capability queues. See [future work](FUTURE_WORK.md).|

## Traceability by claim

- Questions 1–9 use [descriptors](results/MOHAMEDGAD/models.json), [worker measurements](tables/MOHAMEDGAD/trials.csv), [cache simulations](tables/cache.csv), [native transformations](native.py) and [the dynamic shard reader](shards.hpp).
- Questions 10–13 use [prediction results](tables/predict.csv), [paired estimates](tables/MOHAMEDGAD/paired.csv), [reuse rows](tables/MOHAMEDGAD/reuse.csv) and [the state implementation](prefix.hpp).
- Questions 14–18 use [fixed keys](experiments/panel.json), [scored outputs](tables/MOHAMEDGAD/quality.csv), [attempt history](results/MOHAMEDGAD/failures.jsonl) and [physical I/O](tables/MOHAMEDGAD/issue.csv).
- Questions 19–24 use [prior art](bibliography/PRIOR_WORK.md), [application evidence](results/MOHAMEDGAD/integration.json), [validation](results/MOHAMEDGAD/validation.json) and [readiness](supplementary/READINESS.md).

## Target accounting

A and H were demonstrated within their endpoint checks. B reached 1,024, 512 and 256 MiB. C was blocked. D has a documented candidate only. E has historical OLMoE screens over 5 tokens/s at 128 outputs and a short 1 GiB result above 10. Sustained 10, 15 and 20 tokens/s are unverified. F was missed. G holds for retained internal exact pairs, with independent parity incomplete. I was supported only for an exploratory configuration comparison. J remains partial.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
