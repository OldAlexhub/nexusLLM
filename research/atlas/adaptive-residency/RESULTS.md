# Results and ablations

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

## Server baselines

All four rows below use 256 MiB and batch 8. Captured drive counters cover all of disk 0. Missing bytes are the size of selected weights absent from the application pool. In M mode those weights were requested through unbuffered handles. L mode accessed mapped views. The OS may satisfy those accesses without device traffic.

| Path | Seconds | Whole-drive GB | Missing GB | Hits / 85,802 | Peak WS MiB | Correct |
|---|---:|---:|---:|---:|---:|---:|
| B fresh direct LRU | 723.24 | 245.885 | 245.612 | 0 | 1,159 | 8 |
| C fresh direct decay | 709.30 | 243.605 | 243.127 | 888 | 1,159 | 8 |
| D persistent direct decay | 697.07 | 240.408 | 239.168 | 2,297 | 2,197 | 8 |
| Persistent mapped decay | 90.54 | 2.099 | 239.689 | 2,112 | 2,276 | 8 |

Device reads divided by tensor size were 13.132 for C and 0.113 for the mapped panel. Correct answers per observed device GB were 0.03284 and 3.812. Ratios near zero drive activity can be arbitrarily large. See device_context.csv for the remaining descriptive ratios. None identifies a causal physical efficiency factor.

## Prompt processing and layouts

The 23-token instruction probe at 512 MiB generated 4,726, 4,091, 3,199, 3,199, 3,199 and 3,199 requests at batch sizes 8, 16, 32, 64, 128 and 256. Batch and microbatch changed together. The chosen answer stayed the same but the logits changed above 8. The native implementation already deduplicates layer IDs, binds each expert once, and delegates routing-weighted execution to the CPU kernel. A whole short prompt in one traversal extends the scope of that grouping.

Fixed-route replay in layout.csv excludes layer 47, which emits only the last row in each recorded prompt microbatch. The other 47 layers required 204.795 GB with groups of 8, versus 107.277 GB with groups of 64. The latter needed up to 104 simultaneous experts, exceeding 87 slots. Offline grouping of 12 requests at width 256 produced a hypothetical 27.074 GB of unique projection slices. This is a trace estimate only. The original single-sequence safety check remains intact.

At width 8, adjacent coalescing could reduce 214,638 original projection operations to 165,801 without reducing payload. Packing all three projections per expert could yield 71,546 operations before any further coalescing. Blind one-expert read-ahead would add 156.654 GB before possible later reuse. I left speculative reads disabled. The 512-byte alignment estimate added no padding. Existing asynchronous dispatch and bounded depth three remained enabled for direct trials.

## Memory and policy selection

Two mapped requests at 512, 1,024, 2,048 and 4,096 MiB and batch 64 produced 55, 190, 394 and 617 hits out of 7,143. Time ranged from 6.85 to 7.55 seconds without monotonic improvement. The 256 MiB probe used batch 16 to fit its live set. The 8 GiB proposal failed admission. The separate direct comparison at batch 8 increased peak working set from 1,414 to 4,999 MiB and saved 9.629 GB across 3,584 additional MiB, or 2.687 decimal MB per allocated MiB over two questions.

The three-question policy screen used a fixed order, 512 MiB, mapped access and batch 64. LRU had zero hits, LFU 147, original decay 113, adaptive decay 175, cost-aware 101, layer-aware 33 and hybrid 132 of 10,247. The first hybrid run missed more OS pages. Its observed drive total is not a fair policy ranking. Adaptive decay advanced on hit count. Only the paired follow-up supports inference about time.

## Paired comparisons and Pareto analysis

Five paired 512 MiB panels at each batch size compared fixed decay with learned decay. At 8, adaptive minus fixed averaged −2.906 s with a 95% paired bootstrap interval of [−9.814, +1.379] and median −0.004 s. Device difference was −0.100 GB [−1.250, +0.770]. At 64, time was −0.260 s [−0.473, −0.064] and device reads −0.00027 GB [−0.01364, +0.01051]. Individual values, variance and p95 are in traffic.csv, paired.csv and statistics.csv.

Among batch-8 arms, the descriptive median frontier in pareto.csv comprises B, C and mapped 512 MiB fixed decay. B and C differ by less than 0.1 MiB of peak working set. Their distinction is below a practical RAM tolerance. Fixed decay narrowly dominates learned decay on median time, observed drive bytes and peak working set. Learned decay has fewer application misses. Changing the objective or cache history can change the frontier. Component screens and full panels are never pooled.

## Holdout and endurance

Both 100-question arms passed 27. Prefix reuse and adaptive retention together shortened the stream from 623.05 to 595.67 seconds. Drive reads rose by 38.48 MB. There was one ordered comparison and no independent confidence interval for this holdout. See categories.csv and equivalence.csv.

A 512 MiB adaptive batch-8 process handled 164 requests in 1,810.60 seconds, including 648 generated tokens. All 164 matched the corresponding C stream. The cycling schedule yielded 109 correct responses. One shrink was observed. Whole-drive reads were 150.790 GB, writes 2.071 GB, minimum available memory 8,135 MiB. The first four five-minute windows completed 14, 16, 14 and 17 requests. The next two completed 49 and 52. The last 10.6 seconds added two. The raw samples document concurrent changes in available RAM. I did not create memory pressure.

The supervised trials charged 1,011,124,981,248 bytes of aggregate device reads and writes to the 1 TiB screen, including background I/O during the windows. No global flush, pagefile adjustment or production change was made.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
