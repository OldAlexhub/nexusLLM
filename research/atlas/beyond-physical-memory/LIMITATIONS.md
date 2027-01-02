# Limitations

Capacity was demonstrated under two prompts. Performance did not exceed stock on the smaller model. Process-specific SSD attribution and an independent BF16 reference remain open. One machine, repeated templates, shared service activity and nonrandom cache history limit inference. No claim of leak freedom or thermal safety beyond observed counters. SSD and CPU temperature histories are unavailable.

Disk 0 counts include OS and concurrent services. Under nonnegative additive attribution the device contribution of a process lies between zero and the entire observed window. Delayed I/O can cross the boundary. A quiet baseline cannot identify the amount of Windows caching during inference.

Native views can map the same physical page more than once. Process virtual pages, standby memory, application slots and whole-drive bytes cannot be added. Logical reads omit mapped faults. Hard and soft fault counts were not isolated by process. No cache flush, ETW kernel session or artificial load was used.

probe-small sampled 470.61 MiB of resident GGUF virtual pages at request end, a subset of 470.98 MiB mapped. This excludes unresolvable names.

The first oversized mapped worker peaked at 2.928 GiB. Available physical memory fell from 19.18 GB to a sampled minimum of 15.81 GB before returning to 19.09 GB. The system cache counter started near 19.25 GB. Reclaimed standby pages can be counted as available. The gross change cannot identify total model residency.

Mapped arithmetic requested 51.754 GB of expert payload with zero application hits, yet the device registered 30.659 GB. A view can be partially touched or backed by a resident page. This gap is not a cache-byte estimate. Direct aligned expert reads were 51.762 and 79.786 GB. Whole-drive deltas exceeded those counts by 1.436 and 0.077 GB respectively. No exact per-process hard-fault or cache attribution is available.
