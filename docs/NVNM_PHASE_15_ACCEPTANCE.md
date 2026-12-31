# Phase 1.5 acceptance record

Use the [measurement archive](../benchmarks/results/nvnm-phase15/MOHAMEDGAD/) and [offline validator](../research/nvnm/phase15/validate15.py). These are lab findings, not a deployment approval.

| Test | Disposition and evidence |
|---|---|
| 1. Reproduction | Nine archived medians recomputed from five runs each. New controls reproduced the broad ordering. Sparse upstream A/B failed admission. |
| 2. Cost decomposition | Per-operation native timers, prefill snapshot and externally measured process wall time. System faults counted without exact kernel fault attribution. |
| 3. Reusable pool | G/H/M decoded with no new slot commits or discards. Synthetic cycles checked reuse and original bytes. |
| 4. Direct reads | H and N shadow reads checked every live projection at publication and release. Prefix, invalid alignment, end-of-file, padding and corruption checks executed. |
| 5. Binding | Tagged CPU lookup consumed the checked projection table. Atomic visits, end restoration and matched route streams required. No repacking or GPU coverage. |
| 6. Out-of-order completion | Four outstanding real reads retired in order 3, 1, 2, 0. Separate completion test gated delivery independently, rejected 32 of 32 premature reads and held the handle count at 52. Physical controller order is unobservable. |
| 7. Concurrent readers | 20,000 protected lease acquisitions across 20 pool lifetimes. Eviction and generation violations rejected. |
| 8. Pressure | 64–1,024 MiB campaign. Smallest two caps use reduced batches. Failures and automatic terminations retained. |
| 9. Cancellation | Native cancellation drains the OVERLAPPED completion. Test interruption at 750 ms exited at 828 ms including polling, exit and cleanup. The difference is not pure cancellation latency. |
| 10. Reload | Fresh worker per request, process exit verified. Synthetic native stress held 52 handles before and after. Private usage rose 106,496 bytes over the short test. Extended same-process model reload leakage remains untested. |
| 11. Fidelity | All primary and holdout slot comparisons matched C IDs, full logits and routes. Sixteen pre-fix divergences remain visible. |
| 12. Extended requests | Completed 32 and 128 token comparisons. Longer 256–1,024 runs are selectable. No sustained claim at those lengths under the observed pressure. |
| 13. Ablation | I/G/H/J/K/L, depths, staging, page handling, direct versus mapped and buffered reads. Binding-only effect cannot be separated from the required dispatch and scheduling changes. |
| 14. Physical traffic | Device counters before/after and during inference. Logical GGUF requests, process reads and device reads are distinct. No process-exclusive physical attribution. |
| 15. Resident capacity | Same real 3.922 GiB model at each admitted cap. End slot residency measured separately from overall pressure and physical RAM. |
| 16. Exceeds RAM | Blocked by missing compatible oversized weights. See [staged plan](NVNM_PHYSICAL_CAPACITY.md). |
| 17. SERVER-OAH | No accessible server runtime. [Reproduction instructions](NVNM_SERVER_OAH_VALIDATION.md) preserve a separate host cohort. |
| 18. Responsiveness | See the isolated workload and caveats in [results](NVNM_PHASE_15_RESULTS.md). No live service or production DB targeted. |
| 19. Storage layout | Verified 384 reconstructed slices, pack fingerprint and inference. Subset experiment only. |
| 20. Independent confirmation | Five matched arithmetic runs each for C/E/L/M. No sparse upstream result under current reserve. No claim of overall dominance. |

## Exploratory targets

The E copy/protection category fell by more than 80%, direct-read coverage exceeded 90%, and post-init slot commits fell to zero. The selected direct path exceeded 5 tokens/s at 256 MiB. The 7 and 10 targets depend on cache and working-set conditions. Exact semantics were recovered after rejecting the initial plugin. A smaller expert pool and full model capacity beyond RAM are distinct tests. SERVER-OAH, actual expansion and an equal-total-resource advantage are open.
