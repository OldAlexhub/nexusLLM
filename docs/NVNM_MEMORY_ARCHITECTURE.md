# Neural memory accounting

| Quantity | Measurement and limits |
|---|---|
| Installed, usable, available, used | DIMM inventory, GetPerformanceInfo physical pages and available pages, difference. GlobalMemoryStatusEx at admission and adaptive boundaries. File cache and standby can be reclaimable |
| Virtual address space | Reserved region size follows GGUF tensor length. Page-aligned MEM_RESERVE holds addresses. No process-wide address-space census |
| Process residency | GetProcessMemoryInfo peak and current working set. Private working set sampled via psutil USS where accessible. Shared pages are not added again |
| Private commitment | Windows PrivateUsage and peak commit charge reported as PeakPagefileUsage. Private commitment includes eligible page-file-backed allocations. It does not identify swapped bytes |
| System | GetPerformanceInfo committed pages and limit, cache pages and process counts. Memory performance counters at inventory report cache and three standby lists separately. Never sum these overlapping counters |
| Mapping | Original immutable GGUF mappings remain owned by the model. Unredirected tensors use the normal runtime. Exact per-mapping physical residency is unavailable. No subtraction of private from total to attribute model bytes |
| Weights | GGUF file length, llama model tensor bytes and parameter count separately. Managed bytes count only redirected data. Block commitment excludes page tables and I/O staging |
| KV and scratch | Kept in the runtime. Any available buffer log lines are captured. No individual attribution where loader diagnostics are absent. Native load, after prefill and final peaks cover runtime, buffers and transient allocations together |
| Traffic | Aligned requests, demand payload, hit bytes, process logical I/O, device counters and page faults are different scopes. Page faults include soft faults. System PagesInput/sec cannot separate paging from mapped-file input. No privileged ETW tracing or process-specific hard-fault attribution |
| Time | Wall clock, process user + kernel execution across threads, inter-token distribution, and blocking read service or overlapped retirement wait. No inference of idle time by subtracting parallel CPU time |

## Ownership

An immutable region inherits file identity, alignment and size from its reader. Each logical block owns a fixed virtual range, offset, valid byte count, page charge, protected state, references, pins, pending slot, history and copy cost. Regions must be registered before concurrent access. Failed metadata validation and invalid bounds fail closed. Source SHA-256 is checked before a campaign. Read length and completion are verified before publishing pages. There is no mutable backing store or dirty writeback.

The pool serializes decisions, acquires before handing out pointers, refuses eviction of held or in-flight blocks and decommits clean pages. An aligned reusable bounce buffer per slot is outside the cache budget. Shutdown cancels pending I/O and frees the pool. A failed graph callback exits the isolated process before a kernel can access missing pages. Windows reclaims worker-owned handles and virtual allocations on forced termination. The native test checks handle counts in-process.

The managed ratio is eligible tensor bytes divided by configured pool bytes. Whole-model bytes divided by peak process working set is a descriptive process ratio only. The unredirected mapped weights, process-private state and system cache preclude a verified hard cap on **all** physical model pages. No whole-machine expansion factor is claimed.
