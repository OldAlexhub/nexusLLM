# Phase 1 acceptance · MOHAMEDGAD

See [scientific report](NVNM_PHASE_1_RESULTS.md), [trial appendix](../benchmarks/results/nvnm/measurements.md), [source audit](NVNM_PHASE_1.md) and [safety limits](NVNM_SAFETY_LIMITS.md). A completed experiment does not imply its hypothesis won.

| # | Experiment | Evidence and disposition |
|---|---|---|
| 1 | Inventory | Completed on the workstation. SERVER-OAH validation remains open |
| 2 | RAM vs SSD | Completed 615 randomized calibration cells, including 5 repetitions per configuration |
| 3 | Controlled extension | Physical trace replay over a 128 MiB file with 8/32/64 MiB pools. Deterministic native tests verified 2,400 unaligned reads, pinned ownership, 49 rejected inputs or invalid operations, 12 cancellation cycles and 46 handles before and after |
| 4 | OS comparison | Dense A and B complete. No induced paging, isolated hard-page attribution or validated above-RAM behavior |
| 5 | Existing C | Q4 legacy workload reproduced at 4096 context and 512 MiB. Historical complete logit file checked. Q2 unavailable |
| 6 | Asynchronous transfer | Matched D/E comparisons completed. Wait, copy and issued bytes measured. Hardware overlap with computation not directly traced |
| 7 | Budget sweep | Dense 64–1,024 MiB and sparse through 512 MiB. Four-token sparse prompt group failed at 64 MiB, one-token grouping completed. 1,024 MiB sparse admission refused |
| 8 | Real models | Both ran through D/E/F. Managed expert pool 256 MiB for 3,720 MiB of routed weights. Whole-process and system pressure reported separately |
| 9 | Longer generation | Dense 32-token comparisons and 128-token mapped control. Sparse 32-token follow-up. See reported completions and refusals. No long-session inference claim |
| 10 | Oversized weights | Unverified. No eligible asset larger than 32 GiB. 135 offline projections and a separate physical replay only |
| 11 | Responsiveness | Watchdog latency plus a bounded local SQL and serialization probe. No claims about production service latency |
| 12 | Interruption | A 128-token D worker was terminated about 0.81 s into execution, PID absent, followed by a successful A request. In-process native tests separately cover cancellation and reclamation |
| 13 | Repetition | Five completions in each of nine primary cells, separate exploratory requests and all unsuccessful admissions retained. No cache flush. No evidence of continuous service stability from short-lived workers |
| 14 | Fidelity | Full output comparison on matched trials. CPU repacking changes logits. No equivalence claim for that path. Existing router outputs included where observed |
| 15 | Intelligence | Frozen constrained-answer comparison. Both assets fit installed RAM. No causal test of improved intelligence from extra capacity |

## Proposed levels

1. Basic technical feasibility demonstrated within two validated layouts.
2. Demonstrated for a bounded resident **subset** of the weights. Physical residency of every shared mapped page is not bounded by the pool.
3. Above-installed-RAM capacity remains unverified.
4. Short-run 2 and 5 tokens/s targets observed for sparse inference in selected conditions. 10 tokens/s was observed on dense in-memory paths only.
5. E improved throughput relative to C and D at equal expert budgets. No demonstrated win over the strongest upstream baseline under equal total constraints.
6. No intelligence breakthrough or novelty claim.

## Validation boundaries

The compressed raw file stores individual timings, process samples, device observations, manifests, generated IDs, exactness digests, router arrays, interruption outcomes and exploratory pilots. The hardware calibration and main campaign have different timing windows. Check the standalone [offline reducer consistency test](../research/nvnm/validate.py). The runner does not provide per-victim event tracing, a privileged ETW page-source breakdown, hardware thermal telemetry, an exhaustive language or coding benchmark, learned placement, persistent service soak tests or evidence of SSD lifespan.
