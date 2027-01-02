# A reversible layout probe

The original GGUF files stayed read-only. For 12 fixed expert IDs in layer zero I gathered gate, up and down rows into a temporary 108 MiB packed slice, kept the layer and expert order fixed, and compared every projection digest against its original bytes. The original read offset is the shard data start plus tensor offset plus expert index times projection stride. In the slice, the offset is (3 times local expert ordinal plus projection ordinal) times 3 MiB. All rows are 4 KiB aligned. Temporary data was removed after the check. The original offset, copy timing, digest and operation records are in storage.json.

| Layout | Calls | Aligned MB | Drive MB | Service s | Paced loop s | Copy s | p95 call ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| Three projections | 36 | 113.394 | 113.602 | 0.263 | 0.690 | 0.0255 | 8.60 |
| Packed | 12 | 113.246 | 113.246 | 0.221 | 0.627 | 0.0212 | 20.00 |

Process CPU totals inside reads were 31 and 16 ms at coarse granularity. The packed slice used larger requests and occupied different sectors. Creation, hashing and host cache state confound this fixed-order comparison. No direct mapping cost applies to these unbuffered reads. No full-model pack or end-to-end inference speedup is claimed. Doubling storage for this microbenchmark would have had little value.
