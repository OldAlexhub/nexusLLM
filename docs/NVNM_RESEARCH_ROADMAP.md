# NEXUS 4.0 research sequence

1. Measure SSD-backed virtual memory feasibility. This is the only implemented phase.
2. Advanced application-managed memory architecture, conditional on reproducible evidence under a fixed total memory envelope.
3. Predictive rotation and compute overlap.
4. Adaptive expert caching and learned placement.
5. SSD-backed KV state and longer contexts.
6. Answer-sensitive precision restoration.
7. Reusable computational representations.
8. Storage-native neural architecture.

The first decision point is overhead per useful byte. Repeat Phase 1 on SERVER-OAH before designing a larger memory runtime. Preserve a matched, tuned mmap baseline and force neither host into paging. A qualified result would need equivalent tokens and logits, comparable limits, lower measured memory pressure, tolerable request latency and an independent repeat. Any claim about better intelligence also needs an eligible larger model and a held-out assessment with a fixed time budget. See [results](NVNM_PHASE_1_RESULTS.md).

## Phase 1.5 decision

The [direct placement study](NVNM_PHASE_15_RESULTS.md) recovered most of the copy/protection timer. The gain in throughput was much smaller because storage wait became visible. Warm mapped views won the 256 MiB comparison. The next experiment should quantify traffic saved per additional MiB of cache under fixed total physical pressure. Repeat on SERVER-OAH and obtain upstream and oversized-model controls before claiming expansion. No Phase 2 implementation or production rollout is authorized by this result.
