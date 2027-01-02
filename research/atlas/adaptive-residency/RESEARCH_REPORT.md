# Project ATLAS | SERVER-OAH research report

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

**Decision.** Retain mapped expert views as a research option for warm Windows service. Keep direct reads for experiments requiring explicit storage accounting. There is insufficient evidence to replace the production path or claim a measured reduction in attributable physical reads from adaptive retention.

## Executive findings

1. **What caused 240.36 GB?** Archived worker windows contained 240.360629 GB of device reads. Explicit expert reads accounted for 237.293679 GB of requests. Of those, 206.132281 GB were prompt reads. Eight-token traversals revisited layers after substantial turnover. The 87-slot policy recorded no prompt hits. Replaying the exact policy reproduced every hit count. No specific source is assigned to the remaining 3.067 GB of drive activity.
2. **What was the server baseline?** Fresh direct decay C used 243.127 GB of expert reads and 709.30 seconds. It scored 8/12, generating 47 tokens from 384. The server answered the Arabic arithmetic question with an equation where the rubric required a bare integer. The older workstation scored 9/12. I did not change grading.
3. **How much was eliminated?** The same-batch 256 MiB mapped stream had 2.099 GB of device reads against 243.605 GB in C, an observed 99.14% difference. This includes cache history and background activity. The exact process-attributable saving is unresolved. A more tightly bounded two-prompt direct comparison saved 9.629 GB of explicit requests with a larger application pool.
4. **What helped most?** The transition from direct reads to mapped access. The original ATLAS implementation already included mapped views. This study combined them with persistent execution. Persistence alone reduced aligned reads by only 1.63% relative to C.
5. **How much memory?** The 256 MiB mapped run reached 2,276 MiB peak working set and 249 MiB private memory. It also used Windows file caching. A 512 MiB mapped pool passed endurance with a 2,499 MiB peak working set. These pool numbers cannot describe the full physical footprint.
6. **Was it faster?** The 12-question time fell from 709.30 to 90.54 seconds for the initial mapped run. Five subsequent 512 MiB batch-8 adaptive panels had a median of 71.99 seconds. These are observed warm-host comparisons.
7. **Was accuracy preserved?** At batch 8 the mapped run and all five adaptive panels matched C at token and logit-file level. Batch 64 changed three token streams and scored 9/12. Both batch-64 holdout arms produced identical streams and scored 27/100.
8. **Did adaptation improve?** Batch-8 hits rose from 6,155 to 6,165 across restarts and plateaued. Adaptive decay averaged 1,193 more hits than fixed decay. No statistically persuasive incremental device-read or time benefit emerged at batch 8. This is systems learning only.
9. **Did it beat stock llama.cpp?** Unknown. The original stock Qwen guard rejected the run. A smaller OLMoE smoke test established stock binary functionality. It cannot answer the Qwen comparison.
10. **Can it exceed physical RAM?** Unproven. The tensor payload exceeded available memory during endurance, but remained below installed RAM. The direct tests bounded expert residency independently of the file cache. No larger-than-installed model was tested.
11. **What is novel?** No priority claim. The reproducible trace diagnosis and divergent behavior of application and device counters on this shared host are the strongest empirical observations.
12. **Ready for publication?** No. The draft needs matched stock controls, isolation of physical I/O, broader tasks, independent replication and additional prior-art review.

See [the paper and version notes](../../../researchPaperwork/README.md), [measurements](RESULTS.md), [design](EXPERIMENTAL_DESIGN.md), [limitations](LIMITATIONS.md), [prior work](SCIENTIFIC_CONTRIBUTION.md), [reproduction](REPRODUCIBILITY.md) and [next questions](NEXT_RESEARCH_QUESTIONS.md).

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
