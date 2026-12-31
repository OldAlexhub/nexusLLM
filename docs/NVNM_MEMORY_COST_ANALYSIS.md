# Memory costs and time accounting

The unmodified Phase 1 E accumulator spans the memcpy into newly committed pages and the subsequent read-only VirtualProtect. It includes their faults and wall-clock delays. It excludes the preceding commit, the producer, retirement and the subsequent eviction. It includes prompt processing. The original 167 ms completion counter is exposed retirement only. Neither interval measures total physical transfer time.

The generator instruments a private copy of the existing worker. The timers use steady_clock in milliseconds on the scheduler thread. Compare full-request medians with full-request medians. For decode, subtract the beforeDecode snapshot then divide by the number of generated tokens. The Phase 1 loop processes each generated token, including the last. It also samples greedily, writes every vocabulary score, tokenizes output and emits progress. Independent counter medians need not add exactly.

## Primary 8-token OLMoE measurements

| Method | Reserve | Commit | First touch | Decommit | Copy | Protection | Binding setup | Fault count |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| E | 0.032 | 13.15 | inside copy | 405.75 | 1464.43 | 66.33 | fixed | 1551198 |
| I | 0.025 | 5.18 | 0.80 | 388.55 | 1460.35 | 66.55 | 9.07 | 1559281 |
| G | 0.051 | 0.22 | 27.43 | 0 | 1387.12 | 115.76 | 36.20 | 159104 |
| H | 0.047 | 0.21 | 26.62 | 0 | 0 | 112.87 | 35.52 | 157008 |
| M | 0.051 | 0.22 | 26.81 | 0 | 0 | 115.22 | 35.35 | 157196 |

Setup includes pool initialization. Publication includes read-only protection. Eviction includes discard or reopening. Graph contains callbacks, and callbacks contain route extraction, selection, waits and much of the remaining work. Never add these parents to their children. The storage lifetime sum spans simultaneous requests. The console serialization timer ends after forming the JSON. External verification runs after worker exit. Counters declared for future use without a timed call site are unmeasured. Legacy C internals are opaque.

Explicit E page touching in a separate screening trial moved about 653 ms ahead of a roughly 602 ms copy. This intervention changes locality and overlap. It cannot identify pure fault service time. The light timer control and the untouched original test instrumentation sensitivity. Windows process fault counts include soft faults. No kernel event attribution or exact hard-fault duration was available.

## Microbenchmarks

See micro.csv for 13 block sizes, 14 operations and five process repetitions. For 1,179,648 B the median time per operation in microseconds was 5.04 for reserve/commit/release, 3.81 for commit/discard, 190.44 when touching each page, 4.91 for re-touch, 9.22 for a protection pair, 10.51 for four subranges, 17.89 for aligned copy, 13.85 for shifted copy, 472.74 for a direct read and 545.19 with a bounce copy. Buffered reads reused hot pages. Binding 1,024 pointer stores took 0.219 µs in isolation. That loop omits synchronization and scheduling. Only copy and transfer operations have a straightforward byte bandwidth interpretation. Latency percentiles within a cell describe loop calls. Statistical summaries use independent worker repetitions.
