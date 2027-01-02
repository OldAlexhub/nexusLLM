# First content on the archived sum

The six original records were rehashed against the inherited allowlist. The best archived first sample was 122.950 s for the age question. Its companion sum took 123.815 s. A new graph-instrumented replay of the sum reproduced the earlier input IDs, routing trace, generated IDs and full logit digest. Its first sample was 122.119 s. This profile diagnoses the mechanism on that replay. It cannot retrospectively partition the exact 122.950 s on the other question.

| Interval | Seconds | Interpretation |
|---|---:|---|
| Model initialization | 0.149 | Library metadata, descriptors and associated allocations together |
| Weight attachment | 0.024 | Indexing and binding setup |
| Context initialization | 0.020 | KV and scratch setup together |
| Prompt evaluation | 121.922 | Inclusive parent interval |
| Expert matrix segments | 108.603 | Child of evaluation, including memory faults and scheduling |
| Other matrix segments | 7.151 | Includes output and attention projections with generic names |
| Expert selection and binding | 3.261 | Includes release, eviction, mapping and rebinding |
| Named Q, K, V and flash attention segments | 2.897 | Partial attention accounting |

The last four rows partition observed, disjoint graph segments. Do not add the parent to the children. Timed graph callbacks change where the executor synchronizes. Ask-to-completion intervals include pending graph nodes, memory stalls and CPU execution. Counters in raw/diagnosis.json include cumulative graph, eviction, lookup, mapping, publication, tokenization, sampling, serialization and CPU observations. The worker clock starts before library model initialization but after common argument setup. The outer process clock wraps process creation through exit. Wave traces add pipe-received frame start and content markers. Processing after context creation is a third, narrower clock. None measures the display latency of an actual UI. The harness returns the full JSON frame at completion.

The one-time, two-shard paced checksum operation took 272.773 s. The next locked-identity comparison took 0.011 s. These are outside inference. Metadata, allocation and KV substeps are not individually identifiable inside upstream calls. BF16 never invokes a quantized weight decoder. Sub-kernel dequantization on the fitting models, thread idle time and copy bandwidth inside GGML are not measured separately. Logical maps have no explicit read timer. Fault counts include soft faults. See segments.csv, PER_LAYER_PROFILE.csv, PER_EXPERT_PROFILE.csv, LATENCY_WATERFALL.svg, requests.csv and runs.csv. Per-expert bytes are logical. The trace does not apportion a batched kernel's elapsed time to individual experts.
