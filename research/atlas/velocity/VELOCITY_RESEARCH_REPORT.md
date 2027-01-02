# ATLAS Velocity on SERVER-OAH

**Mohamed Gad, MSDS**  
Old Alex Hub, LLC · Orlando, Florida, USA

The 56.89 GiB BF16 model ran on 32 GiB of installed RAM. Ordering confirmed expert demand shortened first content on both archived questions. The fastest was 95.34 seconds. Practical conversational speed remains out of reach on these tests. The best measured use of shared public state applies to one fixed header. All production changes remain disabled.

## Before and after

| BF16 test | Earlier first s | New first s | Earlier wall s | New wall s | Earlier drive GB | New drive GB |
|---|---:|---:|---:|---:|---:|---:|
| Sum, mapped to ordered | 123.81 | 95.34 | 134.04 | 109.26 | 29.78 | 25.08 |
| Age, mapped to ordered | 122.95 | 108.23 | 134.18 | 122.11 | 30.86 | 30.94 |
| Same second sum, fresh to restored | 274.70 | 113.21 | 288.70 | 119.87 | 53.70 | 21.77 |

Earlier results are historical, except the fresh prefix control. First time uses the native clock. Wall includes process exit for isolated runs and a frame interval for the reused worker. Whole-drive reads include other services. Prefix creation cost 145.45 s on the first request. Shared warmth and order are confounded. The fresh and restored route traces differ in length. Reconstructing the 48 skipped groups yielded zero mismatches in 18,824 ordered selections. Probabilities were unavailable.

[Worker measurements](runs.csv) · [Request timings](requests.csv) · [Progressive generation](generation.csv) · [64-token session](long-generation.csv) · [Checkpoints](long-checkpoints.csv) · [Prefix audit](prefix-audit.json) · [Short-answer evidence](quality-review.csv) · [Offline Studio review](Studio-Review.html) · [Full paper](VELOCITY.pdf)

Evidence paths below refer to the research/atlas/velocity directory of the evidence archive. Historical wide receipts are in its sibling beyond-physical-memory/raw directory.

## Twenty executive findings

1. The archived sum replay used 121.922 s for prompt evaluation including 108.603 s in expert matrix segments. Mapped page waits, CPU work and synchronization overlap there. The exact partition of the earlier age run is unavailable. See LATENCY_BREAKDOWN.md.

2. Sequential active reads reached 465.47 MB/s, original expert reads 431.84 MB/s. At the sustained 400 MB/s guard, 25.20 GB of uncached expert rows imply about 63 s. One decode traversal references 3.624 GB before reuse. See HARDWARE_PERFORMANCE_LIMITS.md.

3. The fastest verified archived-question result was the ordered sum, 95.34 s to native first content and 109.26 s to exit. No BF16 interactive target was reached. See raw/demand.json.

4. The highest observed post-first average was 0.307 content tokens/s on a 64-token answer. That request averaged 0.193 tokens/s including prompt work. Latest pooled post-first rate 0.208, whole session 0.094. See OVERSIZED_ENDURANCE.md.

5. The latest worker observed 204.27 GB of whole-drive reads, or 2.128 GB per useful token including prompts. The peak process working set was 3.66 GiB. Shared cache pages prevent assigning the full device total to that process. See runs.csv and generation.csv.

6. The fixed public prefix showed the largest observed first-content reduction, 161.48 s. Across unrelated original tasks single-lane projection staging improved both observations. Neither estimate is causal. See STORAGE_SCHEDULING.md.

7. No reliable benefit. The verified OLMoE copy pilot took 3.599 s enabled and 3.418 s disabled. Oversized speculation is unresolved. See speculation.csv.

8. Unproven. The worst held-out projection error exceeded the 2.5 percent target. No mixed model was qualified. See ADAPTIVE_PRECISION.md.

9. No. Stock OLMoE averaged 1.740 s, bound 3.873 s. All ten pairs matched, with no eligible stock BF16 reference. See paired.json.

10. Partially. All 288 sampled scalar projections passed. Independent end-to-end BF16 validation remains open. See dots.csv.

11. No hour was demonstrated. The latest run recorded 5 complete requests and 96 content tokens over 1016.91 s (16.95 min). The session passed 15 minutes. See OVERSIZED_ENDURANCE.md.

12. No defensible advantage. The raw online lead reversed without the first slow frozen request. See COMPUTATIONAL_REUSE.md and policy.json.

13. Unresolved. Public GGUF headers were verified for three larger families. Architecture and acquisition gates prevented execution. See LARGER_MODELS.md.

14. No larger-model comparison exists. Fitting Q4 matched 7/13 and OLMoE 0/13. See quality-review.csv.

15. Keep current stock routing. Use offline timing diagnostics with validated traces. No live model change qualifies. See STUDIO_HANDOFF.md.

16. For exact research use the verified BF16 files, batch 32, 1280 MiB, four CPU threads, bounded confirmed-demand staging and all original reserves. Keep ordinary mapping and fresh-worker controls. See REPRODUCIBILITY.md.

17. A reproducible single-host case study of demand grouping, public-prefix reuse and negative controls. No first-in-field claim. See PRIOR_ART.md.

18. No. Replication, independent validation and author review remain necessary. See PUBLICATION_READINESS.md.

19. Cache attribution, generalization, per-kernel waits, model-level quality parity, thermal history and longer stability remain open. See LIMITATIONS.md.

20. Prioritize independent layer outputs and randomized warm-state controls. Then measure repeated useful work per retrieved byte with a lossless packed slice and held-out multi-token tasks. See SCIENTIFIC_CONTRIBUTION.md.

## Continuous generation

| Worker | Cap | Content | First from frame s | Second s | Frame s | After first tok/s | Median tok/s | p95 gap s | GB/token | CPU s/token |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Progressive | 8 | 8 | 132.376 | 148.692 | 197.942 | 0.107 | 0.105 | 16.315 | 5.287 | 12.557 |
| Progressive | 16 | 16 | 117.455 | 131.700 | 219.422 | 0.147 | 0.164 | 14.245 | 3.029 | 8.052 |
| Progressive | 32 | 32 | 117.297 | 131.434 | 256.590 | 0.223 | 0.346 | 10.067 | 1.496 | 6.101 |
| 64 first | 64 | 64 | 124.531 | 139.711 | 330.945 | 0.307 | 0.443 | 9.462 | 0.894 | 4.987 |
| 64 first | 8 | 8 | 114.248 | 127.879 | 171.250 | 0.123 | 0.118 | 13.631 | 4.654 | 12.086 |
| 64 first | 8 | 8 | 113.642 | 127.249 | 172.940 | 0.118 | 0.109 | 13.608 | 4.542 | 11.742 |
| 64 first | 8 | 8 | 112.730 | 125.343 | 170.042 | 0.122 | 0.114 | 12.612 | 4.599 | 11.842 |
| 64 first | 8 | 8 | 112.037 | 125.175 | 171.188 | 0.119 | 0.112 | 13.138 | 4.587 | 11.758 |

Full timings and matching controls are in OVERSIZED_ENDURANCE.md. Raw process measurements are in raw/. This is a research draft.
