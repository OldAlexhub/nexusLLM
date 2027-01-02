import platform,json,statistics,csv
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
def doc(name,title,body):
 Path(name+'.md').write_text('# '+title+'\n\n'+body.strip()+'\n',encoding='utf8')
doc('LATENCY_BREAKDOWN','First content on the archived sum','''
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
''')
doc('BOTTLENECK_ANALYSIS','The cost of the first answer','''
The sum has 20 input tokens. Across 48 layers, the 7,528 recorded expert assignments reduced to 2,670 distinct layer-expert pairs per prompt batch. Each required three 3 MiB projections. The first traversal therefore referenced 25,197,281,280 expert bytes. It had no application slot hits. In the replay the drive read 30.012 GB over the entire turn. The 26 diagnostic PDH observations averaged a queue of 3.15, read latency of 0.755 ms and 3,803 page reads per second. The disk busy metric reached its reporting ceiling. Background services share these counters.

The three most expensive instrument groups were expert matrices, other matrices and expert binding. The first includes demand paging. The controller cannot identify 108.603 s as pure storage wait. CPU-seconds divided by wall time measures occupied cores, and the remaining core capacity includes scheduling, waits and serial dependencies. Request overlap cannot be recovered from those two totals. Persistence alone can only remove the small startup portion unless it also reduces work or bytes. The next useful lever is to reduce repeated expert demand while preserving routing. Compare raw/diagnosis.json, pdh.csv and oracle.csv.
''')
doc('HARDWARE_PERFORMANCE_LIMITS','Conditional physical limits','''
SERVER-OAH is a Dell OptiPlex 3000 with six cores and twelve logical processors, two 16 GiB modules, 34,033,348,608 OS-visible bytes, Windows 11 Pro and a Samsung 860 QVO 1 TB. All evaluators were CPU-only. No thermal history is available. The PDH frequency counter stayed at 3000 MHz in the diagnosis window while processor performance averaged 131.1 percent of nominal. The latter is a dynamic proxy, not a per-core frequency measurement.

The reads used aligned unbuffered handles at queue depth one and a 218 MB/s pacing target outside timed calls. In storage-metrics.csv, 1 MiB sequential calls delivered 465.47 MB/s during service and 168.23 MB/s over the full loop. Random 4 KiB reads delivered 12.18 MB/s during calls. Original expert reads reached 431.84 MB/s, packed reads 511.48 MB/s. Short bursts do not override the 400 MB/s aggregate 30-second guard.

For uncached demand U, service rate B, arithmetic F and compatible throughput C, the ideal overlap time is at least max(U/B, F/C). Sequential dependencies, synchronization and imperfect overlap extend it. For the observed prompt, the expert payload alone would require 54.13 s at the measured sequential rate, 58.35 s at the original projection rate and about 63.0 s at the sustained guard ceiling, conditional on all bytes missing. A sub-60 s cold start would need less than 24 GB of aggregate sustained demand under that simplified ceiling. A sub-15 s start would need less than 6 GB. The guard is windowed, so these are engineering projections, not strict latency proofs. A warm OS cache changes U.

Each full decode step on this model uses 384 selections and 3,623,878,656 logical expert bytes. At 400 MB/s, sustained one-token-per-second service would require at least 89.0 percent reuse or avoided reads before other traffic. Five tokens per second would require 97.8 percent. Under the saved sum trace an empty 139-slot optimal cache would still load 2.822 GB on the next step. At 512 slots it would load 0.491 GB. The latter assumes future knowledge. Warm lower bounds for this one step are then about 7.05 s and 1.23 s under a constant 400 MB/s rate. An entirely resident step would have no compulsory expert I/O. No such residency was shown. The simulator evicts the farthest next-use unpinned experts while retaining each layer's entire current set. It assumes equal-size units and no OS cache. See oracle.csv and profile_analysis.py.

One-way copy medians were 13.16 to 15.92 GB/s in a 128 MiB cached-memory microbenchmark. FP32 GEMM at requested four threads reached 22.25 GFLOP/s for a single row and 183.26 GFLOP/s for 32 rows. Expert-only work per token is 2 times 48 times 8 times 3 times 2048 times 768, about 3.62 GFLOP. At those reference rates that suggests 0.16 s per single row and 0.40 s per 20 input tokens at the wider rate. These shape proxies omit dense work and do not bound actual BF16 kernels. See cpu1.json, cpu2.json, cpu4.json and compute.py.
''')
doc('STORAGE_LAYOUT','A reversible layout probe','''
The original GGUF files stayed read-only. For 12 fixed expert IDs in layer zero I gathered gate, up and down rows into a temporary 108 MiB packed slice, kept the layer and expert order fixed, and compared every projection digest against its original bytes. The original read offset is the shard data start plus tensor offset plus expert index times projection stride. In the slice, the offset is (3 times local expert ordinal plus projection ordinal) times 3 MiB. All rows are 4 KiB aligned. Temporary data was removed after the check. The original offset, copy timing, digest and operation records are in storage.json.

| Layout | Calls | Aligned MB | Drive MB | Service s | Paced loop s | Copy s | p95 call ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| Three projections | 36 | 113.394 | 113.602 | 0.263 | 0.690 | 0.0255 | 8.60 |
| Packed | 12 | 113.246 | 113.246 | 0.221 | 0.627 | 0.0212 | 20.00 |

Process CPU totals inside reads were 31 and 16 ms at coarse granularity. The packed slice used larger requests and occupied different sectors. Creation, hashing and host cache state confound this fixed-order comparison. No direct mapping cost applies to these unbuffered reads. No full-model pack or end-to-end inference speedup is claimed. Doubling storage for this microbenchmark would have had little value.
''')
doc('INDEPENDENT_VALIDATION','What was independently checked','''
Full conventional loading would reserve at least 61.09 GB before context and application headroom, beyond the installed memory and commit limit. The inherited stock admission model conservatively charges model size even for mmap. No oversized stock trial was admitted. Stock results in this study refer to the fitting OLMoE model.

The new BF16 callback checks one output element from the first selected expert per observed projection. It reads the selected row and activation, reconstructs BF16 values with independent scalar code, rounds FP32 inputs to nearest-even BF16 and accumulates a double-precision dot product. The tolerance is 0.00002 times the absolute-product sum plus 0.00001. All 288 sampled outputs passed across 48 layers, three projections and two passes. The maximum observed error was 0.02289 times this tolerance. dots.csv also reports the unrounded-input alternative. The sample shares router inputs, the bound address and tensors with the tested path. It cannot detect a consistently wrong source address or validate every element.

Against archived BPM I compared input IDs, top-k expert identities, output IDs and SHA-256 over every saved logit and output token. The ordered tests on both questions matched. These are regression checks against the same implementation family. The independent scalar calculation does not cover routing probabilities, attention, complete intermediate or layer outputs, or a second end-to-end model. A complete independent oversized reference remains open. See native/velocity.cpp, dots.csv, io.jsonl and receipts.json.
''')
doc('CPU_OPTIMIZATION','CPU execution and fidelity','''
The runtime reported AVX2 and AVX-VNNI and the NumPy probe confirmed FMA3. The i5-12500 supports six physical cores with twelve logical processors. The inherited native launcher enforces a maximum of four inference threads. I did not raise that ceiling, bind processes to physical cores or retry six, eight or twelve threads. I preserved the CPU-only GGML plugin, its compiled SIMD dispatch, contiguous strides and library blocking. No custom arithmetic kernel, fusion or unsupported instruction was introduced. See native/session.cpp, build.json, compute.py and cpu4.json.

| Requested threads | Prompt sum s | Five-request wall s | Post-first content per s | Sampled cores |
|---|---:|---:|---:|---:|
| 1 | 10.462 | 20.306 | 5.59 | 0.93 |
| 2 | 7.048 | 13.956 | 8.01 | 1.91 |
| 4 | 5.497 | 12.690 | 7.81 | 3.43 |

The OLMoE session runs used identical five-question order and fresh context per request. All five digests agree across the three settings. Prompt throughput favored four threads. The two-thread decode point estimate slightly exceeded four. One sequence per arm cannot justify switching pools on every token. The controller pilot therefore chooses one thread count for both phases. No timing claim extends to BF16. See requests.csv and runs.csv.

A matched-kernel rerun reproduced the earlier control at batch eight. With GGML_LLAMAFILE disabled both the ordinary CPU path and address-table hook changed Arabic routing, tokens and numerical results. The control item retained its tokens despite route and logit differences. The enabled bound path matched the stock route, IDs and complete digest on both. The earlier per-value diagnostics in ../beyond-physical-memory/kernel-comparison.csv remain the quantitative source for error magnitudes. These settings are model- and backend-specific.
''')
doc('STOCK_COMPARISON','Matched conventional baseline','''
Each pair used identical prompt IDs, batch and microbatch 8, 12-token maximum, four CPU threads, one sequence, 512-token context and greedy decoding. Arm A used the ordinary direct-from-map stock library with routing observation. Arm L used 256 MiB of bound slots and matching matrix-kernel support. The same five public OLMoE fixtures were repeated twice. Within-block order came from seed 912. In all ten comparisons the input IDs, complete route trace, output token IDs and saved logits agreed. Stock won all ten on elapsed time. These warm measurements use a shared driver with custom instrumentation, without a GPU or default CLI warmup.

Mean worker wall time was 1.740 s for stock and 3.873 s for bound execution. The observed penalty was 2.133 s. Pair-level observations, treatment order, variability and inference details are in pairs.csv, paired.json and STATISTICAL_ANALYSIS.md. Stock Qwen3 BF16 cannot clear the conservative footprint admission. A numerical comparison against an unexecuted oversized stock baseline would be invalid.
''')
doc('STATISTICAL_ANALYSIS','Estimates and uncertainty','''
The same five independent task identities recur twice in the ten randomized OLMoE blocks. Treat the five identities as the inferential units. Stock elapsed seconds had mean 1.740, median 1.664, sample SD 0.241 and nearest-rank p95 2.217. Corresponding bound results were 3.873, 3.552, 0.731 and 5.207. Paired differences were 2.133, 1.899, 0.686 and 3.334. A Student interval on five task means was 1.322 to 2.944 s, conditional on approximate independent Gaussian task effects. The exact two-sided task sign randomization result was 0.0625. Those procedures answer different questions under different assumptions. The exact test lacks resolution below 0.0625. There is no confirmatory 5 percent finding.

The observed SD of the five task effects and a 10 percent practical difference relative to stock yield an illustrative 111 independent tasks under the two-sided normal approximation at 80 percent power. The pilot variance is unstable. A future trial should re-estimate variance and block by server activity and cache state. Do not count repeat tokens, matrices or frames as independent prompts. No multiplicity-adjusted significance is asserted across the exploratory screens.

The two BF16 archived questions are paired descriptively with the new observations. Their denominators are too small for reliable population inference. A repeated list is useful for saturation, with temporal dependence across responses. End-to-end clocks include child lifecycle overhead. Intervals use successive content emissions without end tokens. Nearest-rank p95 on short frames is usually the maximum. Shared disk counters include other activity, so whole-drive bytes are reported alongside worker reads. The archive retains interruptions. Only complete receipts with a digest enter metrics. No cache was flushed or held artificially cold. See analysis.py and derive.py.
''')
doc('ADAPTIVE_PRECISION','Track B  /  projection sensitivity','''
On 18 BF16 projections across layers 0, 23 and 47 and expert IDs 11 and 91 I evaluated original data, FP16 and fixed 64-value blocks compressed with one FP16 scale and signed symmetric 4, 5, 6 or 8 bit levels. These are experimental bit-packed blocks, unrelated to GGUF K-quant block formats. Each sample contains 1,572,864 weights. The script writes and reopens one small temporary block at a time, verifies its bytes, reconstructs FP32 and multiplies by fixed Gaussian vectors. Separate eight-column calibration and validation probes use seed 7031. This is an isolated sensitivity model with synthetic inputs.

Select the least costly representation whose calibration output has relative Frobenius error at most 0.025. Nine projections selected six bits and nine selected eight. The resulting 25,657,344 bytes compare with 56,623,104 BF16 bytes and 29,196,288 uniform eight-bit bytes. The mean held-out error was 1.545 percent. The worst was 2.506 percent, exceeding the target. Uniform eight-bit blocks averaged 0.616 percent error. The sum of Python reconstruction timings was 0.319 s for the mixed sample versus 0.051 s for BF16. The active working buffers include FP32 expansions. These timings cannot be substituted for GGML inference. See precision.csv, precision-summary.csv and precision.py.

The real fitting Qwen Q4 contains 18,550,716,416 tensor bytes, 0.540 times installed RAM. A full mixed model was neither written nor executed, so its memory fit, routing, perplexity and reasoning quality are unknown. The original model occupies 61,089,832,960 bytes and a hypothetical all-FP16 conversion would provide no width reduction for BF16 weights. No model receives a quality-preservation label on these measurements.
''')
titles=json.loads(Path('primary.json').read_text('utf-8-sig'))
prior=[
'Flash storage scheduling and sparse weight access precede this experiment. My comparisons isolate already routed experts on a Windows SSD.',
'Activation traces guide replacement and speculative expert loading. Here the scheduling input is the current layer’s confirmed set.',
'Learned SSD replacement for MoE supplies direct prior art. The present policy uses no predicted future experts.',
'Draft proposals and target verification provide the comparison framework. My pilot uses deterministic suffix matches with no draft network.',
'External expert weights and resident shared weights are established in mobile inference. The host and validation design differ.',
'Out-of-core batching across memory tiers illustrates a throughput objective. My measurements concern one CPU session.',
'Paged KV scheduling improves serving efficiency. The fixed public prefix test reuses exact sequence state in a single worker.',
'Sparse expert routing increases total capacity without invoking every parameter for every token. Qwen3 uses eight selected experts at each layer.',
'Post-training quantization motivates error-aware storage. My block sensitivity probe is much simpler and lacks model-level evaluation.',
'Low-bit representations can reduce memory requirements. I perform no training or fine-tuning.',
'Communication cost depends on available fast memory. I use trace-constrained data movement instead of a general asymptotic bound.',
'Weight-stationary dataflow and locality motivate grouping eligible tokens per expert. No hardware redesign is involved.',
'Lookup-based CPU execution shows why packed width alone does not set performance. My unpack timings use NumPy.',
'Adaptive resource selection needs an exploration cost model. The pilot is a two-choice empirical rule without a regret guarantee.',
'KV compression and prefix restoration solve different problems. The public prefix remains at native precision.']
assert len(titles)==len(prior)
doc('PRIOR_ART','Primary literature and contribution boundary','I checked original author records and abstracts on SERVER-OAH. No paper throughput was imported into the machine-specific bounds. The links below identify technical antecedents.\n\n'+'\n\n'.join(f"{i}. [{x['title'].split('] ',1)[1]}]({x['url']}) by {x['first'].split(',')[0]} and colleagues. {note}" for i,(x,note) in enumerate(zip(titles,prior),1)))
doc('LARGER_MODELS','Track C  /  larger sparse models','''
I checked the public repository revisions, declared Apache-2.0 licenses, model totals and GGUF range headers against the target architecture. Each HTTP response was limited to 16 MiB and checked for range, total length, GGUF version and tensor layout. I did not execute repository code. The sizes here use aligned spans up to the next tensor or end of file. They may include alignment padding. None of these candidates is a verified full local weight set. See headers.json and the three repository manifests.

| Candidate | Parameters, billions | Tensor spans, GB | Shared spans, GB | Decision |
|---|---:|---:|---:|---|
| [Qwen3-Next](https://huggingface.co/unsloth/Qwen3-Next-80B-A3B-Instruct-GGUF), Q4 | 79.67 | 48.50 | 1.69 | Hybrid architecture excluded by current binding check |
| [GPT-OSS](https://huggingface.co/unsloth/gpt-oss-120b-GGUF), Q4 | 116.83 | 62.76 | 1.84 | Expert biases and architecture outside adapter validation |
| [Qwen3](https://huggingface.co/unsloth/Qwen3-235B-A22B-GGUF), Q4 | 235.09 | 142.15 | 4.86 | Architecture match, large I/O commitment |
| Same Qwen3, UD-Q2 | 235.09 | 88.01 | 4.95 | Architecture match, different quality and block risks |

The 235B options share the broad qwen3moe layout. This alone does not prove compatibility. The shard hash, slot geometry, active arithmetic and kernel tolerances need validation. A Q4 copy consumes about 132.4 GiB of the 156 GiB total write ceiling. Q2 consumes about 82 GiB. The earlier acquisition gate requires 350 GiB read headroom before staging in addition to preserving the reserved work. The 30-minute BF16 projection reserved 468 GiB of 814.8 remaining before the prefix and quality controls. I prioritized the existing-model study. Neither a tiny preview of a file nor a theoretical footprint establishes that a larger model ran. There is no matched larger-model reasoning score.
''')
doc('STUDIO_HANDOFF','Offline Studio integration candidate','''
## Decision

Keep current stock defaults for ordinary users. Expose research metrics only to an offline reviewer. The single-lane method merits further BF16 investigation. It is still much slower than the interactive objective and lacks an independent end-to-end reference. No precision downgrade, speculation, model override, thread change or user-prefix persistence is eligible for Studio. Neither the diagnostics nor the demonstration sends data or connects to a running server.

## Two isolated entry points

1. stream.mjs exports observe(snapshot, enabled). Call only after authorization, separately per request, and pass existing Studio delta and done envelopes with monotonically increasing local elapsed milliseconds. It reads the first nonempty delta, done.stats.ttftMs and latencyMs. It returns aggregate clocks and no message, tenant, conversation or model text. A delta can represent many tokens. Only a validated sidecar with a request-local scope and pinned model digest enables content count, first native time, p95 interval, average subsequent rate and worker-start classification. Missing, cross-request or malformed token data cannot be used as a throughput estimate. Even when quality is checked, the backend remains stock. The default is disabled.
2. studio.mjs exports reviewer(), a separate fixed public arithmetic replay decision. The native trial caches only the first 32 verified public header tokens in process memory. Each question creates a new context. No answer is cached. The model and settings are fixed inside that process. The adapter invalidates on identity, user, tenant, conversation, parameters or eligibility change. It recognizes a narrow synthetic grammar. User-defined prefixes are ineligible.

## Tests and fallback

Run node studio-test.mjs from this directory with Node 24. The test extracts the actual POST handler for /api/studio/conversations/:id/messages from apps/server/src/http/routes/studio-chat.ts. TypeScript annotations are stripped. Offline doubles provide schema parsing, authentication, conversation retrieval, transport and the downstream studioSend implementation. Thirty checks cover default off, separate scopes, changed settings and model, resource failure and rollback. This tests handler wiring. It cannot establish authorization or service readiness.

Run node stream-test.mjs with public-traces.json generated by analysis.py. The test verifies the stream contract in apps/server/src/modules/chat/index.ts and replays measured numeric traces through synthetic envelopes. It exercises multiple task types, missing or mismatched native timing, low headroom, unknown models, cross-request isolation and duplicate completion. apps/studio/src/api.ts consumes the SSE stream. No production file imports either module. A future review could tap the existing event loop after authorization and before serialization while preserving every original event.

The adapter snapshot must come from an independently verified trusted runtime with a live watchdog, healthy disk, pinned model and headroom after the dynamic OS and commit reserves. It does not itself authorize execution. If any input is uncertain, keep stock and report no experimental rate. Rollback consists of removing the offline import or disabling the flag. A production candidate still needs an independent reference, held-out quality parity, replicated latency improvement, authenticated telemetry review, hour-long guarded operation and operator approval.
''')

doc('STORAGE_SCHEDULING','Track A  /  demand and reuse','''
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
''')
doc('COMPUTATIONAL_REUSE','Verified work per drive byte','''
For fixed accuracy and latency gates I use completed, reference-matched content tokens divided by whole-drive bytes during their request. This ratio is undefined at zero reads. A second metric counts routed expert assignments per requested unique expert byte. Neither gives credit to discarded speculative proposals, stop tokens or changed model semantics. Require a fresh admitted memory budget, model fingerprint and correct output before considering a candidate. Impose latency and quality constraints before ranking any remaining candidates by useful work per byte. Device counters include background services, so report the numerator, byte count and time alongside the ratio.

For the instrumented sum, 7,528 recorded top-k assignments consumed 2,670 distinct prompt expert blocks or 2.82 assignments per retrieval unit. One answer token per 30.012 GB corresponds to 0.0333 content tokens/GB. Ordering moved the same answer to 0.0399 per GB. The public prefix second turn reached 0.0459 per GB compared with 0.0186 fresh, excluding construction. No comparison crosses model tracks.

The OLMoE online pilot gated on numerical agreement in the initial five-task CPU screen, chose between two and four threads, and used randomized order against a frozen four-thread control on seven additional fixtures. I maintained the same model, pool, projection order and batch. The dynamic arm started with two threads and selected four on the final fixture. The compact persistent policy.json contains only ratios and thread counts. Repeated comparisons use the matching control as feedback, which prevents a deployment claim. All paired digests matched. Accuracy was not established by digest equality.

Online took 29.000 s versus 52.904 s frozen overall. The first frozen call took 30.565 s and observed 3.963 GB of reads after earlier BF16 activity. For sensitivity, the remaining six took 25.555 s online versus 22.340 s frozen. The reversal leaves no reliable adaptation advantage. Both sets remain reported. The BF16 and precision gates were too weak to justify training a joint live policy across width, representation, depth and order. See runs.csv and controller.py.
''')
doc('SPECULATIVE_DECODING','Target-verified suffix lookup','''
The deterministic pilot uses a two- to six-token suffix match in the public prompt and current output, up to three proposed continuations and a single greedy target. It requests every verification logit and accepts a proposal only if it equals the corresponding target argmax. A mismatch removes all unaccepted KV positions. No stochastic decoding, unverified draft, self-speculative layer omission or shared private history was used.

On the fitting OLMoE copy exercise the target accepted eight of 18 proposals in six verification batches. Ten proposed positions were unused. The mean acceptance was 1.33 tokens per verification. The target's saved logit stream and final tokens matched. The raw route traces differ because verification visits extra positions. Off took 3.418 s versus 3.599 s on. Whole-drive reads were 57.99 and 4.13 MB respectively, in fixed order on a resident workload. Device differences are confounded by warmth. The list prompt had no eligible proposals and took 3.326 s enabled versus 3.445 s off. No verification saving can be claimed for that case. The first-content phase precedes speculation.

speculation.csv provides proposal-construction times for nonempty drafts, verification times, peak working sets and first sampling. lookup.inc implements the acceptance and rollback rule. The matched slowdown and absent proposals did not qualify this arm for a costly oversized trial. These observations leave the benefit of a compatible external draft on BF16 unresolved.
''')
doc('INTELLIGENCE_EVALUATION','Track B  /  held-out tasks','''
The historical 110-item sets remain untouched. OLMoE scored 0/110 with 104 capped outputs and Qwen3 Q4 32/110 with 46 capped outputs. Their archived templates and ceilings differ from this follow-up. See ../beyond-physical-memory/INTELLIGENCE_EVALUATION.md. A zero strict score can include explanations, echoes or a missing terminator.

The new fixtures were frozen in protocol.json before trials. Both fitting models received the same task wording through the respective historical chat wrapper. The 13 short tasks span arithmetic, logic, multi-step reasoning, Python, SQL, debugging, data, business, English, Arabic, Egyptian Arabic, instruction following and document comprehension. There is one task per category. Require an end marker and exact trimmed text, preserving case. Allow at most 48 predictions per short answer and 192 for the essay. The models use different tokenizers. No substring match earns credit.

| Outcome | OLMoE | Qwen3 Q4 |
|---|---:|---:|
| Exact short response | 0 | 7 |
| Unfinished at short limit | 9 | 3 |
| Completed, extra wording around the right result | 2 | 2 |
| Other completed wrong response | 2 | 1 |

The manual review supplements grades.csv, which uses a narrower punctuation test. OLMoE included a correct product and past tense inside longer responses, misvocalized the Jordanian capital and failed the reversal. Q4 added explanatory text on logic and debugging, and returned an incorrect count of distinct Python values. The remaining unfinished outputs cannot be treated as completed answers. There were no parser or model-load failures on these 28 records. Cross-model accuracy cannot diagnose numerical divergence. See quality-review.csv and raw/grade-*.json.

The essay requested 70 to 100 words about floating ice and aquatic life. Q4 stopped naturally at 92 words, covered density and insulation, but conflated cooling with freezing. OLMoE reached its token limit at 171 whitespace-delimited words, exceeded the range and stopped mid-sentence. Its discussion of neighboring molecules was unreliable. Neither receives an exact-match essay score. No external judge or perplexity evaluator was used. This is descriptive evidence from two fitting models. The original BF16 sum and age checks cannot establish broader superiority. No 235B model was evaluated.
''')
doc('NEGATIVE_FINDINGS','Failures and decisions','''
1. Routing and numerical fidelity are sensitive to CPU build options. The Arabic divergence returned when the matrix kernel was disabled. All paired enabled controls passed.
2. Bound OLMoE execution cost more time than stock on every matched pair. The single-lane speed observations on a larger model use a different control.
3. The second lane did not beat the single-lane observation on the sum. Decoding remains bandwidth-sensitive. No performance objective is validated by one warm observation.
4. The prompt-lookup copy case accepted proposals but slowed down. The list yielded no proposals on the fitting target.
5. The mixed projection selection exceeded its validation error threshold on at least one projection. It has no end-to-end quality evidence.
6. An online thread policy benefited from a slow first control in the raw totals. Removing that pair as a disclosed sensitivity check reverses the ordering.
7. A mutex timeout terminated the first continuous session after 669.55 seconds. Its successor stopped at a projected deadline after 674.61 seconds. Neither reached 15 minutes. OVERSIZED_ENDURANCE.md records the separate follow-up.
8. Larger-model acquisition, full stock BF16 validation and hour-long continuous inference were not admitted. These are missing results. The report retains those distinctions.
''')
doc('SCIENTIFIC_CONTRIBUTION','Contribution boundary','''
The main contribution is a reproducible single-host measurement. A traced arithmetic prompt spent nearly all time before its first token evaluating the prompt. Grouping known expert demand by projection coincided with a shorter observed first-token interval for both original questions without a change in serialized logits. One public-prefix case eliminated exactly 12,040 recorded expert selections and preserved the reconstructed routing sequence. A bounded target-verification and CPU-control study illustrates how cold state, rejected proposals and kernel build flags can mislead performance comparisons.

This is an application of established storage and batching ideas. The evidence does not support priority for out-of-core inference, a new general-purpose algorithm, an independent model certification or a statistically established end-user acceleration. See PRIOR_ART.md and STATISTICAL_ANALYSIS.md.
''')
doc('LIMITATIONS','Remaining limitations','''
One machine, an evolving file cache, other services, no randomized BF16 replications, two historical questions, one repeated list and one public prefix restrict external validity. The first natural screen was scheduled close to a native compilation. Device deltas can include background work. Working sets exclude portions of the standby cache. The PDH and process samplers do not expose thermal history, all copy paths, precise idle time or exclusive disk stall time. The two-lane order and single-lane policy differ at decode as well as prefill.

The instrument records engine timing and validation output. It does not measure actual network arrival, browser rendering or production concurrency. Native matrices share client descriptors with the scalar sample. Numeric router weights were not exposed. No complete independent BF16 output, repeatable quality parity, unconstrained generation, long-document evaluation, 30- or 60-minute saturation claim or larger-model comparison is available. The first interrupted session's incomplete fourth frame is excluded from throughput. No uninterrupted performance metric combines separate workers.
''')
doc('PUBLICATION_READINESS','Research draft','''
Do not submit yet. Replicate both matched oversized cases in randomized cache blocks, reproduce on another eligible host under separate authorization, acquire an independent numerical reference, audit quality scoring and run a sufficiently funded continuous session. Share only a reviewed, anonymized package. The sole author and principal investigator is Mohamed Gad, MSDS, Old Alex Hub, LLC, Orlando, Florida, USA.

Codex assisted with implementation, execution, analysis, visualization, drafting and validation. Review the full text and original evidence. The prescribed disclosure immediately precedes References. Check whether the chosen venue requires a more specific account of generated text or code and ensure the author approves all claims before submission. No public release was made.
''')
