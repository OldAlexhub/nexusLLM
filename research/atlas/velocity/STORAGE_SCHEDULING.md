# Track A  /  demand and reuse

## Confirmed routes

Preserve causal order across tokens and layers. At one router callback, collect all top-k IDs, deduplicate by layer and expert and keep hits pinned. The existing decay score and age select unbound victims. Each projection has a direct offset per expert. The baseline maps views and lets first touch trigger page-in. The new single lane prepares gate, up and down groups in projection order and stages only known demand using PrefetchVirtualMemory. It paces requested bytes at 310 MB/s. That API is a hint and device traffic can differ. The two-lane version submits two groups of ranges at a time, up to twelve rows in aggregate, joins them before use and budgets 305 MB/s. It leaves one-token decode to ordinary mapping. Windows decides which pages to keep. No predicted future ID changes the computation.

At BF16 batch 32 the 139 slots cover all 128 possible experts in a layer. Demand preparation is bounded by those slots and the worker keeps the file mappings open. Order and buffering changed together. The code does not pipeline across unknown routes, change the causal mask, implement an alternative expert GEMM or attribute all improvements to thread concurrency. See order.inc, wave.inc, native/ordered.hpp and native/waves.hpp.

| Question | Earlier first sample s | Ordered s | Earlier wall s | Ordered wall s | Earlier drive GB | Ordered drive GB |
|---|---:|---:|---:|---:|---:|---:|
| Sum | 123.815 | 95.343 | 134.045 | 109.259 | 29.779 | 25.079 |
| Age | 122.950 | 108.230 | 134.183 | 122.107 | 30.856 | 30.939 |

Both observations match saved logits, IDs and routes. The two-lane sum took 103.161 s to native content, 104.345 s from external launch to signal and 114.506 s to exit. A fresh instrumented ordinary-mapping sum reached first content in 122.119 s. The first two rows pair new observations with historical, non-randomized controls. The age test improved time despite slightly more whole-drive reads. See raw/demand.json, raw/ageDemand.json, raw/wave.json, raw/diagnosis.json and the historical wide receipts.

## Persistent worker and public prefix

The shared model, descriptors, open mappings and binding pool persist, with a new llama context and KV per question. Context-local execution graphs, scratch and CPU pools are not guaranteed to survive. Only one hardcoded public instruction is eligible. The prefix builder computed its first 32 tokens in 145.449 s, saved 3,147,296 bytes in memory and completed the first question in 283.721 s. A different question restored those tokens in 1.334 ms and completed in 119.868 s. A fresh worker took 288.705 s for that same question. The two native first samples took 113.212 and 274.696 s respectively. The restored interval saw 21.770 GB of device reads compared with 53.700 GB for the fresh process. The cold process comparison includes 411.2 ms of model initialization and 25.7 ms of attachment. Warm resource state, order and other disk activity remain uncontrolled. Prefix restoration is expected to help only for an exact shared header. The unrelated age control performed a full new evaluation and matched its archived answer and logit digest.

The unadjusted trace test in io.jsonl reports false because the restored question executed only 96 groups against 144 fresh. The skipped 48 were already evaluated on the identical 32 token IDs of the first question. In the last layer llama.cpp applies inp_out_ids before the expert calculation, so only the last requested position is recorded in that layer. I reconstructed positions, layer and top-k rank for all 18,824 selections. The 12,040 skipped and 6,784 remaining selections have zero mismatches. Numerical router probabilities were unavailable. See prefix-audit.json, prefix_audit.py, raw/prefix.json and raw/fresh.json.
