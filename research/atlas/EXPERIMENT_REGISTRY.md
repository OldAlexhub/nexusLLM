# Master plan and evidence ledger

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

The study proceeds from historical verification through physical inventory, trace screening, private native execution, cross-architecture transfer, reuse, scored tasks, isolated chat and publication. The work is closed at the evidence levels below. No target automatically authorizes a larger download or a fourth optimization pass.

## Prespecified boundaries

The [protocol](METHODOLOGY.md) preceded the primary trials. The [extension](experiments/EXTENSION.md) followed the first capacity checks. All new live comparisons used the workstation CPU and local SSD. All directions have a maximum of three substantive optimization iterations after initial implementation, with no iterative answer tuning. Admission retries and build corrections do not add measurements to a complete block. A preliminary block uses three independent workers where specified. The maximum per worker is 180 s. The runner stops dispatching at 30 minutes per short campaign. This investigation used multiple separate bounded campaigns and offline reductions.

|ID and expected benefit|Mechanism, control and budget|Outcome, evidence and disposition|
|---|---|---|
|A0 Preserve a comparable baseline|Revalidate archived Phase 1 and 1.5 on disk, once per archive|106 completed with 70 comparisons, then 154 completed with 123 matched, 15 reference and 16 divergent records. 17 unsuccessful attempts in the latter archive. **Demonstrated** for audit, without new trials.|
|H1 Reduce aligned reads by ≥10%|Age per-key frequency at layer zero, cap 256 MiB. Two prompts, five randomized three-path blocks per prompt, eight outputs each.|18.45% and 11.94%. **Demonstrated** for the declared endpoints in [paired.csv](tables/MOHAMEDGAD/paired.csv). No evidence for 50%.|
|H1b Improve retention across layers|Divide frequency by one plus occupied slots in each layer. Compare with ten alternatives on 12 traces at 65, 131 and 262 slots.|3,083 versus 2,727 decay hits in one 128-token 65-slot replay. At 131 slots LRU outperformed both. **Partially demonstrated** in [simulation](tables/cache.csv), no live gain established.|
|H2 Hide wait with early guesses|Prior token, running count and conditional co-occurrence, two guesses per layer maximum. Compare against actual routes and 5% waste bound.|All failed waste gate. **Rejected by evidence** for live promotion. [Predictions](tables/predict.csv) contain no physical prefetch results.|
|H3 Avoid repeated prompt computation|Stock dense execution versus save and restore. Five triplets at each admitted context with eight outputs, up to 512 MiB state. Bound amortization at five reuses.|Initial three contexts matched, with a single profitable reuse. **Demonstrated** for identical prefixes in [reuse.csv](tables/MOHAMEDGAD/reuse.csv). Selective KV paging remains **deferred for future work**.|
|H4 Execute on a second architecture|Dynamic projection descriptors and binding tables, paired mapped and direct worker at each admitted cap. Two outputs per cell before task transfer.|Six Qwen3 workers matched across 1,024, 512 and 256 MiB. **Demonstrated** for execution, **inconclusive** for upstream parity. [Receipts](results/MOHAMEDGAD) preserve full routes.|
|H4b Cross 32 GiB with genuine payload|Measure distinct validated weights and check actual execution. File length alone cannot pass.|Largest payload 17.28 GiB. 40–128 GiB cases **blocked by missing model assets**. See [acquisition](manifests/ACQUISITION.md).|
|H5 Increase correct completions|Answer key, 12 prompts per configuration, 12 generated tokens maximum, 120 cumulative worker seconds. Original pair then exploratory transfer.|0 OLMoE versus 4 dense. Qwen3 passed 8 in time and 9 overall. **Partially demonstrated** for these configurations. [Answers](tables/MOHAMEDGAD/quality.csv) cannot identify an SSD causal effect.|
|H6 Save low-order information|2,048 Q4_K blocks and a packed bit plane. Full and truncated controls plus four selectors on deterministic probes.|Exact reconstruction, no smaller actual base allocation. **Partially demonstrated** in [precision.json](results/MOHAMEDGAD/precision.json). Live adaptive precision **unsupported by current architecture**.|
|H7 Reduce exposed storage time|One trace token, 384 physical reads, 16 synthetic 1 ms windows, two thread placements and five matched pairs.|Median 122.93 to 107.12 ms. **Partially demonstrated** in [issue.csv](tables/MOHAMEDGAD/issue.csv). No causal inference latency result.|
|A1 Compare unmodified upstream|OLMoE stock map requires 4,850 MiB above reserve. Five three-worker blocks planned.|Admission blocked the comparison. **Inconclusive**. Historical and mapped-view evidence kept separate.|
|A2 Integrate and recover|One development fixture with temporary PostgreSQL, two response paths, rejection tests. Real split, interrupted native request and restarted request.|[Chat](results/MOHAMEDGAD/integration.json) and [fault checks](results/MOHAMEDGAD/validation.json) passed. **Partially demonstrated**. Browser and production behavior remain unverified.|
|A3 Sustain safe operation|15-minute dense probes every 20 s when free. Longer 60, 240, 480 and 1,440 minute profiles require explicit selection.|6.094 s with no probes, then 489.062 s with 5 completed and 19 busy intervals. **Inconclusive**. No long-run clearance.|
|A4 Transfer to the intended host|Separate hardware verification, identical runner, independent result tree.|**Blocked by missing hardware** in this session. SERVER-OAH has no measurements.|

## Evidence provenance

Code in research/nvnm and research/nvnm/phase15 supplies the older worker, aligned reader, dynamic CPU patch baseline, preallocation and mapped-view machinery. ATLAS adds the versioned dynamic binding interface, shard index, frequency experiment, persistent sequence test, trace and precision analyses, opt-in chat path and reductions. These are engineering contributions in this repository. Caching, asynchronous I/O, prefix reuse, offloading and cross-precision retrieval all have published precedents. The testable observation here is where an ordinary replacement rule fails and how its repair behaves at a fixed capacity.

Check [the prior-work comparison](bibliography/PRIOR_WORK.md) for related systems. The new layer-occupancy normalization remains a research candidate. Its comparison with offline replacement and simple LRU already limits the claim to particular slot counts.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
