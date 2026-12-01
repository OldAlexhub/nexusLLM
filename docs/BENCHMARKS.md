# Benchmarks

Method: [research/METHODOLOGY.md](research/METHODOLOGY.md). Every number here is transcribed from a result file in `benchmarks/results/`. If a table and its file disagree, the file is right.

> **No original Nexus inference speedup has been validated yet.** The results below cover upstream llama.cpp baselines, research instrumentation and offline simulations. Simulated throughput is not measured engine throughput.

## E0-1 Compiler effect on the same source (dense model)

Same commit (llama.cpp b12774, `171527522`), same model (Qwen2.5-0.5B-Instruct Q4_K_M, SHA-256 `74a4da8c…`), `llama-bench -p 512 -n 128 -r 5 -lm mmap -fa auto -ngl 0`, CPU only.

- Official release binary: built with Clang 22.1.8 (`win-cpu-x64` zip).
- Source build: MSVC 19.50 (VS Build Tools 18), `GGML_NATIVE=OFF GGML_BACKEND_DL=ON GGML_CPU_ALL_VARIANTS=ON`.

Hardware: development workstation, Intel Core Ultra 9 285 (24 cores), 32 GB RAM, Windows 11 Home 26300. Conditions: live Nexus Server running; two model downloads in progress; preflight CPU busy 13–14%, available memory 8.0 GB. **Development evidence, not a target-hardware result.**

| Threads | Build | pp512 tok/s (mean ± sd, n=5) | tg128 tok/s (mean ± sd, n=5) |
|---:|----|---:|---:|
| 8 | official Clang | 834.63 ± 17.58 | 98.95 ± 0.49 |
| 8 | source MSVC | 839.12 ± 14.10 | 108.58 ± 1.04 |
| 16 | official Clang | 1035.65 ± 6.86 | 134.98 ± 0.83 |
| 16 | source MSVC | 989.44 ± 5.30 | 123.64 ± 2.43 |

Files: `benchmarks/results/2026-11-28-22-21-20-e0-qwen05-official-clang.json`, `benchmarks/results/2026-11-28-22-21-47-e0-qwen05-source-msvc.json`.

**Reading.** The toolchain alone changes decode throughput by about 10% (MSVC +9.7% at 8 threads, −8.4% at 16 threads), which is larger than many claimed optimisations. Conclusions:

1.  Engine changes are compared against **our own build of the same source with the same compiler**, never against the official binary.
2.  Thread count interacts with the compiler, so thread sweeps are part of every baseline.
3.  These are single-session results with background activity. They must be replicated in a quiet period before being used to support performance claims. The README publishes them as preliminary observations with these conditions.

## E0-2 Load modes with real prompts (dense model, resident)

Same-toolchain build (MSVC, b12774), Qwen2.5-0.5B-Instruct Q4_K_M, `llama-server -t 16 -c 8192 -np 1 --cache-ram 0`, standard workloads, greedy, fixed lengths, prompt cache off, 3 repeats (warm = repeats 2–3). Same machine and conditions as E0-1 (preflight: CPU 19%, 7.8 GB available). File: `benchmarks/results/2026-11-28-22-29-58-e0-qwen05-msvc-loadmodes.json`.

**Correctness:** all six workloads are deterministic within each mode, and their outputs are **byte-identical across `mmap`, `none` and `dio`**.

| Workload            | Prompt tokens | mmap tg (median) | none tg | dio tg |
|---------------------|--------------:|-----------------:|--------:|-------:|
| code-python-lru     |            78 |            121.7 |   122.1 |  121.4 |
| code-review-sql     |            94 |            120.9 |   120.4 |  119.9 |
| reason-trains       |           108 |            120.1 |   120.1 |  119.0 |
| reason-logic        |            90 |            119.6 |   121.0 |  119.6 |
| chat-support        |            98 |            121.4 |   120.8 |  119.9 |
| long-context-doc-qa |          6162 |             82.6 |    82.8 |   79.3 |

Decode tok/s; coefficient of variation ≤ 2.4% everywhere. Decode speed does not depend on load mode once the model is resident.

| Load mode | Load time | Peak working set | Peak private working set | Peak private bytes | System disk reads (run) |
|----|---:|---:|---:|---:|---:|
| mmap | 680 ms | 640 MB | 248 MB | 306 MB | 439 MB |
| none | 777 ms | 695 MB | 683 MB | 741 MB | 20 MB |
| dio | 13,428 ms | 695 MB | 684 MB | 741 MB | 460 MB |

**Reading.**

1.  With `mmap`, about 435 MB of weights are file-backed and shareable instead of private. This supports the design choice of mmap for Nexus's update overlap (two instances can share mapped weights), but the overlap itself was not measured here.
2.  Disk reads show **cache-state order effects**: the first configuration (`mmap`) read the file from disk, and `none` then found it in the file cache. Load-time comparisons are confounded unless cold and warm states are controlled (METHODOLOGY §4).
3.  `dio` loaded \~20× slower here, possibly because two downloads were writing to the same disk. It will be re-measured in a quiet period before any conclusion is drawn.

## E0-3 Upstream CPU weight repacking: memory cost vs speed (MoE model)

Same-toolchain build, OLMoE-1B-7B-0924-Instruct Q4_K_M (SHA-256 `8c310f14…`), `nexus-trace --no-trace -n 96 -t 16 -c 4096`, chat-support prompt (104 tokens), ABAB order (repack on, off, on, off). Preflight: CPU 16%, 10.4 GB available. File: `benchmarks/results/2026-11-28-22-48-46-e0-olmoe-repack-memory.json`.

| Run | Repack | Decode tok/s | Prefill tok/s | Peak private bytes | Peak working set | Machine min. available | Output SHA-256 |
|----|----|---:|---:|---:|---:|---:|----|
| 1 | on | 63.90 | 272 | 3,724 MB | 7,506 MB | 3.2 GB | `02f74512…` |
| 2 | off | 68.19 | 135 | (35 MB)¹ | (33 MB)¹ | 10.4 GB | `360e0743…` |
| 3 | on | 64.55 | 259 | 3,724 MB | 7,506 MB | 3.4 GB | `02f74512…` |
| 4 | off | 64.43 | 147 | 712 MB | 1,984 MB | 10.6 GB | `360e0743…` |

¹ Sampling artefact: a 1 s external sampler missed most of a short run. Excluded; the tool will report its own OS peak counters in its next revision.

**Reading.**

1.  Default repacking adds **\~3.0 GB of private memory** (3,724 vs 712 MB) for this 4.2 GB model and lowered machine-wide available memory by \~7 GB in this state. It bought **\~1.9× prefill** and **no decode gain**.
2.  **Repacking changes the output.** Each setting is deterministic, but the two settings produce different greedy text (different floating-point accumulation order). Byte-identity comparisons are valid only between runs with the same repack setting; this is now a methodology rule.
3.  This is an upstream setting, not a Nexus optimisation. It does define a concrete E5 question: repack per tensor group only where the memory budget can pay for the prefill gain.

## E2-1 Routing traces: OLMoE-1B-7B (first MoE trace dataset)

`npm run trace:collect` with the same-toolchain build: six workloads, prompts rendered with the model's own chat template, 96 greedy decode tokens each, long-context document capped at 3,279 tokens (trained context 4,096), 16 threads, repack on (default). Traces: `.nxllm-dev/traces/e2-olmoe-traces/*.nxtr` (local, not committed); summary: `benchmarks/results/2026-11-28-22-47-59-e2-olmoe-traces.json`.

**Instrumentation does not change output:** for every workload, untraced (twice) and traced runs produced the same generated text (hashes of the actually captured text). Overhead of tracing with lookahead on decode: −20% to +29% across workloads (single samples, noisy machine); treat it as roughly 20%.

Decode phase, per workload (each request alone, cold cache):

| Workload | Category | Overlap with previous token | Top-10% experts' share | Gate-lookahead recall | LRU \@ 25% | Belady \@ 25% |
|----|----|---:|---:|---:|---:|---:|
| code-python-lru | coding | 47.8% | 44.9% | 87.0% | 64.2% | 82.1% |
| code-review-sql | coding | 46.0% | 37.6% | 89.4% | 56.1% | 75.8% |
| reason-trains | reasoning | 41.4% | 34.5% | 88.0% | 50.9% | 75.0% |
| reason-logic | reasoning | 35.7% | 25.9% | 87.0% | 43.8% | 68.2% |
| chat-support | conversation | 39.4% | 29.4% | 89.0% | 50.4% | 71.2% |
| long-context-doc-qa | long context | 40.9% | 33.7% | 87.3% | 52.6% | 72.5% |

Random-routing references: overlap 12.5% (8 of 64); top-10% share 10%.

Server replay: the six requests back to back, cache persisting (`node benchmarks/trace/cross-request.mjs`; `benchmarks/results/2026-11-28-e2-olmoe-cross-request.json`), 73,728 decode accesses:

| Cache (share of 1,024 experts) | LRU | LFU | Static (learned on the other 5 workloads) | Belady |
|---:|---:|---:|---:|---:|
| 10% (102) | **0.0%** | 26.1% | 23.6% | 52.5% |
| 25% (256) | 53.4% | 46.4% | 40.9% | 75.4% |
| 50% (512) | 78.1% | 73.2% | 68.5% | 90.8% |
| 75% (768) | 93.0% | 91.1% | 88.1% | 97.1% |

Gate-lookahead recall by layer (mean over workloads): L1 68%, L2 79%, L3–L5 82–87%, L6–L15 89–95%.

**Reading.**

1.  **OLMoE routing has strong, exploitable locality**, unlike Kimi K3's balanced router: 3–4× random reuse between consecutive tokens, and a 13–53 point gap between LRU and Belady.
2.  **LRU collapses to 0% below the per-token working set** (16 layers × 8 = 128 experts \> 102 slots): the layer-by-layer sweep evicts every expert before its reuse. This is the same mechanism Kimi describes, measured here on a different router.
3.  **The next layer's experts are 87–89% predictable one layer ahead** from the current layer's output, and more predictable deeper in the network. A prefetcher would be right most of the time, and wrong mostly in early layers.
4.  **Limits:** one small model; 96 decode tokens per request; hit rates are in expert units (these earlier count metrics omit layer-specific sizes; corrected in E2-2); no I/O timing. These are upper bounds, not engine speedups. Qwen3-30B-A3B traces are needed before any generalisation.

### Corrections to earlier statements in this session

- A smoke test reported an "11× instrumentation overhead". It was a **cold-cache order effect** (the traced run went first and paged the model in), not instrumentation. Runs now go untraced, traced, untraced.
- The first trace collection reported "output identical" while comparing **empty strings**: the Windows stderr `\r\n` broke text capture. Fixed; a failed capture now yields no hash and identity is not claimed. The identity results above come from the fixed run.

## Pending

| Run | Blocked by |
|----|----|
| Replication of E0-1…E0-3 in a quiet period (no downloads, ≥ 5 repeats) | Quiet period |
| Longer decode traces (≥ 1,000 tokens per request) and multi-turn sessions | Next E2 run |
| Qwen3-30B-A3B baseline at full residency | \~19 GB needed; the workstation had \~8 GB available. Needs the i5-12500 server window or a quiet workstation with more free memory |
| Qwen3-30B-A3B under constrained memory (oversized regime) | Requires machine-wide memory isolation (Linux cgroup or VM); see METHODOLOGY §4 |

<!-- e2v3-validation-start -->

## E2-2 and E3-1 Audited research checkpoint

Completed on **2026-11-28, America/New_York**. Result filenames use UTC, so collection filenames begin `2026-11-29`. This is an instrumentation and simulation milestone. **No original inference speedup has been validated, and no native expert cache or streaming optimization is claimed.**

### Implemented and tested

- Native NXTR v3: ranked P1/P2/P3 predictions, prediction-completion timestamps, routing-only hook, explicit CPU execution, and optional full-logit/token artifacts. Predictions never replace the router's actual output.
- Strict trace parsing, accurate microbatch/pruned-row token IDs, complete-generation checks, and token/logit comparisons. Collection checkpoints after each trial and resumes only with matching model, binary, settings, prompts and trace hashes. Nonempty text is mandatory.
- Byte-budgeted simulation: no explicit cache, LRU, LFU, equal layer quotas, trained frequency, GDSF-style cost, predicted-access and adaptive frequency/recency/layer-pressure policies. Pending reads cannot be evicted; staging, metadata and predictor memory are reserved; CPU prediction cost, queue contention, deadlines and end-of-run waste are charged. Useful-at-target, useful-later, late and never-used prefetch bytes are separate.
- A classical Belady reference with sizes relaxed to the smallest actual entry. This is an optimistic serial miss-count reference, not a variable-size or latency optimum. Exhaustive tests compare its results with brute force on all 729 length-six traces over three objects at capacities one and two.
- Bounded Windows unbuffered I/O calibration, with preflight/watchdog, size/queue/duration limits and checked completion lengths. The core simulator has hand-computed timing, in-flight ownership, byte-conservation, deadline, variable-size and prediction-disable tests. Prediction tests cover causal history and short lists.

Validation: **59 tests pass**, including all 13 real-engine API integration tests; TypeScript typecheck, server build, native CPU build, and all 13 Nexus analyzer checks pass. Native invalid-input checks and the offline reproduction command also pass. A process-abort regression verifies that no subsequent inference arm starts after an aborted or incomplete run.

### Controlled OLMoE repetition

Weights: `olmoe-1b-7b-0924-instruct-q4_k_m.gguf`, 4,213,512,672 bytes, SHA-256 `8c310f1435a1222338fd2d3d974975be9cd908180b644bab0c2a94da1ac32f3f`. Upstream source is clean at `171527522610996f5f0acf12334e185156ca8f44`; CPU-only MSVC build. Six original tuning prompts, three repeats each, 32 greedy tokens, four threads, context 4096, repack **off**; document text capped at 6000 characters. Each repeat runs untraced/traced/untraced with identical full-logit capture. SHA verification warms the file cache; these are shared-workstation development measurements, not cold-device or strongest-upstream benchmark claims. Short decode and a single bounded long prompt do not establish long-session or cross-architecture generalization.

All **18 triplets** produced nonempty, identical token streams. Every traced-versus-untraced comparison checked 50,304 logits per generated token: **28,975,104 logit values**, maximum absolute error **0**, byte-identical verification artifacts. The second untraced run also agrees. This verifies numerical preservation under these settings; it does not independently score coding/reasoning quality. Full three-predictor instrumentation adds a median **36.97%** decode time (range **15.76?43.49%**). Timing uncertainty and both raw untraced arms are retained.

| Prompt | Prompt tokens | Untraced median tok/s | Traced median tok/s | Untraced mean ? sample SD | P1 recall at m=8 |
|----|---:|---:|---:|---:|---:|
| chat-support | 104 | 25.57 | 18.77 | 25.62 ? 0.20 | 89.04% |
| code-python-lru | 66 | 25.53 | 18.90 | 25.49 ? 0.24 | 88.67% |
| code-review-sql | 88 | 24.97 | 18.27 | 25.00 ? 0.19 | 89.14% |
| long-context-doc-qa | 1866 | 20.74 | 15.94 | 20.08 ? 1.53 | 88.12% |
| reason-logic | 78 | 25.65 | 18.68 | 25.68 ? 0.23 | 88.10% |
| reason-trains | 87 | 25.65 | 18.48 | 25.68 ? 0.13 | 88.75% |

The untraced median uses the three per-repeat bracket averages in `untraced.decode_tps`; the traced median uses the three `traced.decode_tps` values. Values are rounded to two decimal places.

Complete collection: `benchmarks/results/2026-11-29-00-38-12-e2v3-fixed-tune.json`. Earlier CPU refusal and completed trials: `2026-11-29-00-32-21-e2v3-fixed-tune.json`; the resumed report preserves that interruption. Raw first-repeat routing and rendered prompts are committed under `benchmarks/fixtures/olmoe-e2v3/tune/`, with SHA-256 manifests and model tensor metadata in `model.json`. Full logits remain local; the reports retain numerical comparisons. The recorded executable hash is in each report. Subsequent native changes only tighten invalid-input checks; they were rebuilt and negative-path tested. The original recorded executable remains local as `nexus-trace-e2v3-recorded.exe` for exact resumption.

### What the predictability percentage means

For every evaluated token/layer, let A contain the 8 actually activated experts and P contain the first m ranked predictions. Precision = intersection / actual predicted count; recall = intersection / 8. P1 covers layers 1?15, so its coverage is 93.75% of decode layer events. These numbers use one repeat per prompt, not repeated runs as independent observations. The earlier 87?89% figure is consistent with **88.64% precision and recall at m=8** on this shorter, no-repack tuning set; it is not a general performance or held-out accuracy claim.

| Predicted m | Precision | Recall | False positives per layer/token | Potential wasted payload share |
|---:|---:|---:|---:|---:|
| 8 | 88.64% | 88.64% | 0.909 | 11.42% |
| 10 | 75.52% | 94.41% | 2.448 | 24.53% |
| 12 | 64.34% | 96.51% | 4.279 | 35.70% |
| 16 | 49.01% | 98.03% | 8.158 | 51.02% |

The tuning-only rule selected **m=12** to exceed 95% recall. This trades precision for coverage: about 35.7% of predicted payload is unnecessary at that prediction target before cache filtering. Actual cache-filtered I/O waste is a separate simulator metric. P1 median completion-to-routing lead time is **471 microseconds** (p10 425, p90 1144); median timed prediction work is **64 microseconds**. P2/P3 medians are 1388/1817 microseconds of lead and 72/72 microseconds of timed work. Lead times include interference from all research callbacks. Per-record prediction work excludes initial scratch allocation and the trailing timing-record write; aggregate native `pred_us_total` includes them. A production P1-only window/cost still needs measurement.

Predictor report: `benchmarks/results/2026-11-28-e2v3-predictability.json`. Selection was recorded before held-out collection in `2026-11-28-e2v3-selection.json`. Previous-token and past-frequency baselines update only after prediction; P1/P2/P3 use already-computed tensors and static gate/norm weights, never future routing.

### Simulation results and negative findings

The two **hypothetical SSD** scenarios use 1000 or 3000 MB/s, 0.1 ms latency per tensor slice, one FIFO device, 25 resident tokens/s, f16 KV at context 4096 and a 300 MB buffer reserve. Compute is split by dense/active-expert bytes, not measured layer kernels. Static frequency profiles are trained on the full tuning split, so their tuning results are resubstitution estimates and must not be treated as validation. All ten selected configurations **disable prediction** after charging its cost and speculative reads.

| Budget (decimal GB) | Tuning-selected policy | Prefetch count | Estimated tok/s at 1 GB/s | Estimated tok/s at 3 GB/s |
|---:|----|---:|---:|---:|
| 1.25 | layer | 0 | 1.874 | 4.378 |
| 1.5 | hybrid | 0 | 2.391 | 5.424 |
| 2 | hybrid | 0 | 3.316 | 7.151 |
| 3 | hybrid | 0 | 5.711 | 10.923 |
| 4.5 | frequency | 0 | 14.472 | 19.566 |

Full policy curves, byte totals, queue stalls, modeled overlap and waste are in `2026-11-28-e3-v2-tuning-1000.json` and `2026-11-28-e3-v2-tuning-3000.json`. These are **not native speedups**. No-cache simulation is not the OS-managed llama.cpp mmap baseline, and the memory budgets are modeled, not physically enforced. Native computation/I/O overlap remains unmeasured because streaming is not implemented.

Read-only calibration of the model's current volume (three one-second trials per read size, QD=1) returned median bandwidth **3.4, 23.2 and 28.5 MB/s** for 64 KiB, 1.125 MiB and 4 MiB reads respectively. This does not support substituting the hypothetical SSD rates for this volume. The service-time fit is recorded with residuals in `2026-11-28-e2v3-io-calibration.json`; it includes tool/device effects. No system cache was flushed.

### What failed and remains unverified

- A strict parser caught duplicated prefill token IDs caused by internal microbatch splitting. Explicit microbatch submission and last-row mapping fixed it; all three long-prompt repetitions pass. The earlier v1 long-prompt **prefill** records should not be trusted for per-token causality. Decode is single-token and unaffected by that particular bug, but only the audited v3 dataset is used here.
- The earlier statement that all experts in this OLMoE GGUF have equal sizes was wrong. Payload is **3,538,944 or 4,079,616 bytes** per expert depending on the layer; aligned reads are 3,551,232 or 4,091,904 bytes. The new simulator uses the actual tensor offsets and sizes, so expert-count hits are not mistaken for byte savings.
- Interrupted-work artifact `2026-11-28-e3-sim-olmoe-nvme.json` is superseded: it omitted prediction cost, allowed pending reads to be evicted and missed residual prefetch waste. Its ARC accounting was not a valid byte-budgeted ARC implementation. It is preserved as historical data, not used as evidence. The two earlier I/O JSONL files lack complete provenance and are not the calibration for the new results.
- Held-out evaluation completed only **two repeats of ho-long-prior-art**, with identical tokens/logits and 86.6% P1 recall at m=8, before available memory fell to 8.4 GiB and the guard refused further inference. A subsequent check also failed memory and CPU thresholds. The partial report is `2026-11-29-00-42-03-e2v3-fixed-heldout.json`. It is excluded from tuning and from generalization claims. The remaining coding, reasoning, conversation and long-context held-out trials must run unchanged when the guard passes. The final preflight is recorded in `2026-11-28-e2v3-resume-preflight.json`; it still refused the unchanged memory requirement. The reserve was not lowered and existing Nexus services were not stopped.
- No Qwen3 execution, additional model download, production deployment, physical-memory isolation or upstream thread/load-mode sweep was performed. E4's first validated optimization remains open.

### What is original, reused and improved

Original project work in this checkpoint is the implementation of auditable Windows/ggml instrumentation, resumable validation, trace packaging and the explicit accounting experiments. **No new caching invention or validated original inference optimization is claimed.** llama.cpp/ggml, established cache policies, gate lookahead, prefetching and Belady references are reused techniques; the reviewed papers are linked in PRIOR_ART. Improvement is in measurement correctness and reproducibility. Prediction's apparent accuracy did not establish an inference latency benefit, and the simulator currently recommends leaving it disabled.

### Reproduce and continue

`npm ci` followed by `npm run research:reproduce` reruns all completed offline analyses from the committed bundle, without loading model weights, using a GPU or downloading models. Output goes to `.nxllm-dev/reproduced-e2v3/`. Until a complete held-out bundle exists it explicitly reports tuning-only results.

Resume the native held-out collection on this workstation only when its existing preflight passes:

``` powershell
node benchmarks/trace/collect.mjs --bin .nxllm-dev/build/engine-msvc/bin --trace-exe .nxllm-dev/build/engine-msvc/bin/nexus-trace-e2v3-recorded.exe --model .nxllm-dev/models/olmoe-1b-7b-0924-instruct-q4_k_m.gguf --workloads benchmarks/workloads/heldout.json --label e2v3-fixed-heldout --gen 32 --threads 4 --ctx 4096 --context-chars 6000 --repack 0 --repeats 3 --model-sha256 8c310f1435a1222338fd2d3d974975be9cd908180b644bab0c2a94da1ac32f3f --resume-report benchmarks/results/2026-11-29-00-42-03-e2v3-fixed-heldout.json
```

Next gate: complete held-out evaluation and light-hook overhead calibration; freeze the promising non-predictive policies; then implement bounded reactive expert streaming with pinned demand entries and checked byte-identical loads. Compare against the strongest pinned unmodified llama.cpp configuration under an actually isolated memory budget, with at least five paired trials and full correctness checks. Keep prediction off until measured native latency justifies it. Qwen3 remains deferred until its independent physical-memory requirement is met. <!-- e2v3-validation-end -->

## E2-3 / E3-2: completed held-out validation (29 November 2026)

The unchanged held-out collection completed **24 triplets across eight unseen prompts**: two coding, two reasoning, two conversation and two long-context workloads. Each prompt has three untraced/traced/untraced repetitions with 32 greedy tokens, four CPU threads, context 4096 and repacking disabled. The final report retains the two original completed repetitions and their historical memory refusal, then resumes the missing trials. The resumed run paused only our model-transfer process, kept the existing four-GiB reserve and CPU guard, and made no changes to Nexus services. It remains a shared workstation, not an isolated benchmark machine.

All 24 triplets have nonempty, identical generated output and byte-identical token/logit artifacts in both bracket comparisons. Traced-versus-first-untraced comparison covers **38,633,472 logit values**, maximum absolute difference **zero**. Raw report: [completed collection](../benchmarks/results/2026-11-29-06-08-46-e2v3-fixed-heldout.json). The earlier partial report is retained as historical evidence.

The portable bundle includes **first-repeat traces only**, matching the original tuning analysis: eight held-out traces versus six tuning traces. The remaining repetitions validate reproducibility and timing; they are not counted as independent prompts. Prompt/trace checksums and split separation pass the bundle validator. No predictor or policy was retuned using the held-out set.

| P1 predicted experts | Precision | Recall | False positives | Potential useful bytes | Potential wasted bytes |
|---:|---:|---:|---:|---:|---:|
| 8 | 88.45% | 88.45% | 3,549 | 102,943,703,040 | 13,523,730,432 |
| 12 (chosen on tuning) | 64.34% | 96.52% | 16,430 | 112,334,733,312 | 62,366,416,896 |

These counts cover 3,840 decode token/layer prediction points: 15 of 16 layers, eight prompts and 32 tokens. The byte figures sum actual expert tensor sizes for hypothetical predicted reads, without cache reuse; they are **not physical disk traffic**. At m=8, held-out P1 recall is 89.0% for coding, 88.9% reasoning, 88.8% conversation and 87.1% long context. The first MoE layer has no preceding-layer prediction and remains excluded from P1's precision/recall.

Measured within traced runs, P1 prediction cost has median **64 microseconds** and p90 **73 microseconds**. Available lead time has p10/median/p90 **419 / 473 / 1,175 microseconds**. Instrumented timing is not an uninstrumented overlap measurement. Full definitions, P2/P3, historical baselines and layer-level values are in the [predictor analysis](../benchmarks/results/2026-11-29-e2v3-heldout-predictability.json).

| Simulated total budget (decimal GB) | Frozen policy | Prefetch | Held-out estimated tok/s at 1 GB/s | At 3 GB/s |
|---:|----|---:|---:|---:|
| 1.25 | layer | 0 | 1.877 | 4.383 |
| 1.5 | hybrid | 0 | 2.376 | 5.393 |
| 2 | hybrid | 0 | 3.298 | 7.118 |
| 3 | hybrid | 0 | 5.951 | 11.252 |
| 4.5 | frequency | 0 | 14.494 | 19.579 |

These remain **simulation estimates**, including the hypothetical storage rates and 25 tok/s resident compute model. All ten tuning-selected configurations keep prediction off. Results do not establish that caching beats OS-managed mmap or that the current storage reaches either bandwidth. Raw policy comparisons: [1 GB/s](../benchmarks/results/2026-11-29-e3-heldout-1000.json), [3 GB/s](../benchmarks/results/2026-11-29-e3-heldout-3000.json).

`npm run research:reproduce` now reproduces tuning **and held-out** analysis from the committed bundles without model loading or downloads. Earlier text describing held-out work as incomplete records the previous checkpoint.

This milestone improves evidence for OLMoE routing generalization and numerical preservation. The techniques remain established predictors and cache policies; it demonstrates no original native optimization. The next gates are lightweight-hook overhead and correctness/latency/memory validation of actual demand streaming against the strongest pinned upstream configuration. Qwen3 execution remains deferred until its separate physical-memory requirement is met.

## E4-1: native demand-streaming correctness smoke (29 November 2026)

The Windows `nexus-stream` prototype replaces routed expert tensor storage with reserved virtual addresses. Actual router selections commit and load read-only expert pages; unpinned LRU/LFU entries are decommitted. It preserves upstream kernels and routing. Synthetic native tests cover exact reads, duplicate demands, eviction/reload, cache bounds, invalid requests and restoration of upstream tensor pointers.

The first real OLMoE run used a 512 MiB expert cache, LRU, four CPU threads, repacking off, a 4096-token context and two greedy generated tokens from a 16-token greeting prompt. Both the hook-free initializer and the streaming arm matched the pinned upstream's tokens and all 100,608 sampled logit values exactly.

| Measurement | Pinned upstream | Same initializer, no cache | Explicit expert cache |
|----|---:|---:|---:|
| Prefill (ms) | 451.370 | 463.274 | 77,510.311 |
| Decode (tok/s) | 21.879 | 22.350 | **0.066** |
| Peak process working set (bytes) | 2,986,831,872 | 2,986,962,944 | 1,368,985,600 |
| Peak private bytes | 618,381,312 | 618,168,320 | 1,159,315,456 |

The cache committed at most **536,838,144 bytes**, below its 536,870,912-byte limit, plus a separately counted 1,724,416-byte staging buffer. It performed 2,220 reads totaling 2,825,256,960 aligned bytes, spent 106,441 ms inside reads and recorded 53 hits, 740 misses and 600 evictions. Available machine memory stayed above 9,528,270,848 bytes in the sampler. Short reference runs have too few samples for reliable sampled process peaks, so the table uses each native process's own peak counters.

**This is a negative performance result and a narrow correctness checkpoint, not an optimization win.** The two-token, single-prompt run is insufficient for comparative performance claims. Startup prefetch still runs in the upstream loader; its mapped pages and OS cache remain outside the explicit cache bound. Dense weights, KV, compute buffers and metadata are also outside that bound. Lower process working set therefore does not establish lower total physical RAM or operation beyond available RAM.

Raw evidence: [`2026-11-29T06-25-13-282Z-e4-stream-smoke.json`](../benchmarks/results/2026-11-29T06-25-13-282Z-e4-stream-smoke.json). Model SHA-256, executable/DLL hashes, per-run resource checks and full-logit comparisons are recorded there.

A subsequent optional `--read-order file` sorts demanded slices by file offset and merges adjacent payloads within an 8 MiB staging buffer (or one larger slice if required). This reuses standard I/O techniques and is not an originality claim. Native LRU/LFU tests pass for both read orders, including refusal to merge across unrequested experts. A real-model paired run was refused before inference when available RAM fell below the unchanged model + cache + overhead + 4 GiB reserve gate; see [`2026-11-29T06-33-35-280Z-e4-stream-smoke.json`](../benchmarks/results/2026-11-29T06-33-35-280Z-e4-stream-smoke.json). File-order inference correctness and latency remain unverified at this checkpoint.

Reproduce on an adequately provisioned Windows workstation with the pinned local OLMoE file:

``` powershell
npm run engine:fetch
npm run engine:build
& .nxllm-dev/build/engine-msvc/bin/nexus-stream-test.exe
# Preserve the audited upstream comparator from the same pinned build:
Copy-Item .nxllm-dev/build/engine-msvc/bin/nexus-trace.exe .nxllm-dev/build/engine-msvc/bin/nexus-trace-e2v3-recorded.exe
node benchmarks/stream/validate.mjs --compare-order --repeats 2
```

The harness verifies the model hash, checks resources before every arm, records full logits, enforces a run deadline and watches available memory. Paired repetitions alternate expert/file order. It never downloads weights, flushes system caches or starts production services. More prompts and longer generations, loader prefetch control and physically isolated memory comparisons remain required.

## E4-2: measured NVMe calibration and policy selection (29 November 2026)

The previous E4-1 model file was on **D:, exFAT, Seagate Expansion HDD, USB**. Its negative streaming result remains valid for that setup; it is not an SSD streaming benchmark. Windows reports that device's media type as unspecified, while its device model identifies it as an HDD. C: reports **NTFS, NVMe, SSD, WD PC SN740 1TB**. New benchmark reports record the model volume's filesystem, bus, device model and reported media type, without publishing serial numbers or user paths. A failed probe records unavailable information rather than guessing.

An additional local OLMoE copy on C: was fully SHA-256 verified against `8c310f1435a1222338fd2d3d974975be9cd908180b644bab0c2a94da1ac32f3f`; the original was preserved. The calibration used nine bounded trials: three one-second random unbuffered reads at each size, QD1, seeds 1234/1235/1236. Only our model-transfer worker was briefly suspended during calibration and resumed afterward. No production service was stopped. Model copying and hashing warmed device caches; no cache was flushed. Unbuffered reads bypass the Windows file cache, but this is not a cold-device or sustained-load study.

| Read size | Mean MB/s ± sample SD | Median read latency (ms), median across trials |
|---:|---:|---:|
| 64 KiB | 587.67 ± 16.01 | 0.109 |
| 1.125 MiB | 2971.37 ± 24.00 | 0.386 |
| 4 MiB | 4013.97 ± 9.00 | 1.021 |

The QD1 service fit is **0.11215 ms fixed cost + bytes / 4,469.68 MB/s**. This fitted slope is not the achieved throughput at every read size. Fit residuals are -0.01524, +0.02088 and -0.00563 ms. Trials were too short for reliable sampled process-I/O totals; timing/byte counts come from the native tool. See [the full report](../benchmarks/results/2026-11-29-e4-nvme-io.json), including model/binary hashes and resource checks.

The timing simulator can now consume this report with `--storage-calibration`. It refuses incomplete or invalid fits, a mismatched model checksum, and conflicting explicit bandwidth/latency assumptions. Policy selection still uses only the six tuning prompts; the previously published eight held-out prompts are reused for evaluation.

| Simulated total budget (decimal GB) | Tuning-selected policy | Predictions | Held-out estimated tok/s |
|---:|----|---:|---:|
| 1.25 | layer | 0 | 5.481 |
| 1.5 | hybrid | 0 | 6.664 |
| 2 | hybrid | 0 | 8.617 |
| 3 | hybrid | 8 | 13.396 |
| 4.5 | frequency | 0 | 20.667 |

At 3 GB, the same hybrid policy without prediction estimates 12.990 tok/s on held-out traces. Prediction reduces estimated time by **3.66% on tuning and 3.03% on held-out traces** after charging the recorded P1 predictor cost. It remains disabled at the other four budgets. Unlike the earlier hypothetical 1/3 GB/s fits, the measured NVMe fit exposes one small simulated benefit. This is a candidate for native testing, not an original optimization win. The simulator still assumes 25 tok/s resident compute, a single FIFO device, no coalescing and no OS cache, CPU/I/O contention or hard physical-memory enforcement. Startup and prefill are excluded. The prospective benefit is small enough that these limitations may reverse it.

[Raw simulation and paired prediction-off result](../benchmarks/results/2026-11-29-e4-nvme-simulation.json). `npm run research:reproduce` includes this offline run. To rerun only the measured-storage simulation:

``` powershell
node --import tsx benchmarks/sim/simulate.mjs --layout benchmarks/fixtures/olmoe-e2v3/model.json --traces benchmarks/fixtures/olmoe-e2v3/tune --heldout benchmarks/fixtures/olmoe-e2v3/heldout --resident-tps 25 --storage-calibration benchmarks/results/2026-11-29-e4-nvme-io.json --json .nxllm-dev/nvme-simulation.json
```

To recalibrate the verified model copy on an adequately provisioned workstation:

``` powershell
$researchModel = Join-Path $env:LOCALAPPDATA 'NexusLLMResearch/models/olmoe-1b-7b-0924-instruct-q4_k_m.gguf'
node benchmarks/io-calibrate.mjs --file $researchModel --sha256 8c310f1435a1222338fd2d3d974975be9cd908180b644bab0c2a94da1ac32f3f --bin .nxllm-dev/build/engine-msvc/bin/nexus-iobench.exe --seconds 1 --repeats 3 --json .nxllm-dev/nvme-calibration.json
```

The calibration script verifies and records its source-file and native executable SHA-256 hashes. Native inference on the SSD remains subject to the unchanged physical-memory guard; storage speed does not relax that guard.

## E4-3: bounded asynchronous reads and adaptive expert commitment (29 November 2026)

The research reader now supports synchronous I/O (`--io-depth 0`) and Windows overlapped reads at depths 1, 2 or 4. Each slot owns an aligned buffer and completion event. FIFO retirement permits other reads to proceed while completed slices are copied and protected. Adjacent demanded slices can still be coalesced in file order; no unrequested expert payload is merged across a gap. Total staging allocation is separately reported and capped at 128 MiB. This uses standard Windows I/O techniques, not a claimed original optimization.

Cancellation requests are followed by completion draining before buffers/events are reused or freed, including exceptions and destruction. Each completion has a 30-second deadline; cancellation draining can still wait on the device driver. The outer inference harness retains its eight-minute process deadline.

Optional `--adaptive-reserve-mib 4096` measures available physical RAM between routed layers and shrinks or regrows the expert cache under the explicit `--cache-mib` ceiling. Shrinking decommits unpinned pages; a demand that no longer fits is refused. Growth uses hysteresis. This reacts to observed system headroom but cannot reserve RAM against other processes, cap dense/KV/compute allocations, or establish a hard total-RAM bound. The default remains a fixed cache. Neither this option nor asynchronous reads relaxes the model-start guard.

All 16 LRU/LFU ? expert/file ? synchronous/depth 1/2/4 fixture combinations preserve the demanded weight bytes. They cover coalescing without gaps, cache hits/eviction, page protection, staging/queue bounds, adaptive shrink/refusal/regrowth, and tensor restoration after failed attachment. Forty real queued read/cancel/EOF cycles also exercise destructor draining and show no file/event handle leaks. Memory-pressure values in these fixtures are injected; no pressure was deliberately induced on this shared workstation. [Raw validation output and source/binary hashes](../benchmarks/results/2026-11-29-e4-async-storage-validation.json).

The paired NVMe inference attempt was **refused before loading**: 8,539,893,760 bytes (7.95 GiB) available, versus 10,655,963,616 bytes (9.92 GiB) required for the model, 512 MiB cache, overhead and reserve. CPU was 15.70% busy. [Raw refusal](../benchmarks/results/2026-11-29T14-42-59-427Z-e4-stream-smoke.json). No asynchronous model-inference correctness, faster inference, compute/I/O overlap, or operation beyond physical RAM is established by these fixture results. The original acceptance milestone remains open.

Reproduce the fixture after the pinned native build, then run the paired model check only when preflight permits:

``` powershell
& .nxllm-dev/build/engine-msvc/bin/nexus-stream-test.exe
$researchModel = Join-Path $env:LOCALAPPDATA 'NexusLLMResearch/models/olmoe-1b-7b-0924-instruct-q4_k_m.gguf'
node benchmarks/stream/validate.mjs --model $researchModel --read-order file --compare-async --io-depth 2 --repeats 2
# Independently evaluate the adaptive cache, retaining the same startup guard:
node benchmarks/stream/validate.mjs --model $researchModel --read-order file --io-depth 2 --adaptive-reserve-mib 4096
```

`read_ms` sums issue-to-observed-completion durations (including retirement delay for overlapped requests); these durations overlap and must not be interpreted as elapsed I/O time. `wait_ms` measures completion waits; `io_wall_ms` measures the elapsed read/copy/protection section, excluding page commitment and model computation. `peak_outstanding_reads` counts issued operations not yet retired, rather than device-internal queue occupancy. Reports record `budget_bytes`, `budget_changes`, total staging bytes and the requested I/O depth. The paired harness alternates configuration order, verifies full logits against the pinned upstream comparator, and retains per-arm guards and resource sampling. Larger and longer controlled inference trials are still necessary.

The 2026-11-29 11:26 EST retry on the existing NVMe copy was also refused, with 6.2 GiB available against the unchanged 5.9 GiB requirement plus 4 GiB reserve. No inference process started. [Raw retry](../benchmarks/results/2026-11-29T16-26-57-332Z-e4-stream-smoke.json). Platform development continued while this hardware gate remained closed.

## Application integration acceptance (29 November 2026)

These are application checks, not native inference speedups. Live GitHub publication imported 251 files, created one approved receipt on the existing main branch, and verified its remote blob and local baseline in 7.117 seconds ([raw report](../benchmarks/results/2026-11-29T17-01-16-509Z-github-publication-acceptance.json)).

Live public MCP discovery found three supported Microsoft Learn tools and performed an approved documentation search in 3.024 seconds ([raw report](../benchmarks/results/2026-11-29T17-10-27-622Z-mcp-smoke.json)). The report records code hashes, definitions, query, response hash/length, links and truncation. It omits provider text. This is one network-dependent acceptance run, not a latency distribution or intelligence benchmark. Protocol tests separately use real TLS and the official MCP server; a real Qwen2.5 0.5B CPU browser task reads and reports its result.

All 147 regression tests across 24 files pass. Clean release `ec61ba4` passes 40/40 lifecycle and separate-database restore checks ([raw report](../benchmarks/results/2026-11-29-nexus-release-ec61ba4.json)). SERVER-OAH acceptance remains unverified.

## Semantic memory fixture (29 November 2026)

Real Nomic Embed Text v1.5 Q4_K_M CPU embeddings processed 36 statements in 555 ms (one run including worker acquisition, file cache warm). The fixed 18-pair hand-authored dataset separates six development from twelve held-out cases. The cosine threshold was fixed at 0.8 before measurement. On held-out cases, related-memory candidate retrieval has 7 true positives, 1 false positive and 1 false negative: 87.5% precision/recall. Exact duplicate matching retrieves none of the eight positive pairs. Conflict-warning cues identify only 1 of 4 contradictions and incorrectly warn on 1 equivalent pair. This is candidate selection for human review, not a validated general contradiction classifier or a model-training improvement.

[Raw per-case data and source/model/dataset hashes](../benchmarks/results/2026-11-29T17-31-23-092Z-memory-semantic.json). See [the workflow and reproduction instructions](MEMORY.md). No native inference improvement or SERVER-OAH result is inferred from this fixture.

## Measured chat routing acceptance (29 November 2026)

Qwen2.5 0.5B Q4_K_M passed 4/4 selection questions through the real evaluation worker, then 2/4 disjoint strict numeric checks through measured Studio chat routing. Two answers included correct arithmetic values but extra text, so their format checks failed. Only one model was eligible; this establishes the selection/history workflow, not a comparative quality improvement. Selection used seed 42/temperature 0; chat used existing fast-profile sampling. [Raw answers, decisions and hashes](../benchmarks/results/2026-11-29T17-50-21-600Z-evaluation-routing.json). [Method and reproduction](EVALUATION.md).

## Measured CPU thread tuning (29 November 2026)

The application's bounded CPU probe completed twelve paired samples on Qwen2.5 0.5B with upstream llama.cpp b12774: 70.90 decode tokens/s at four threads, 41.05 at two and 28.11 at one. Output text hashes and token counts matched across repeats/thread counts. It recommends keeping the current four-thread setting; no improvement over that setting or original engine contribution is claimed. The application reserved 929,183,436 bytes and observed a maximum process working set of 540,868,608 bytes; at least 8,251,527,168 bytes of system RAM remained available. Settings stayed unchanged and the reservation was released. A separate real browser run applied the reviewed setting and undid it. [Raw samples](../benchmarks/results/2026-11-29T18-05-55-140Z-cpu-tuning.json); [protocol, limits and reproduction](CPU_TUNING.md).

## Domain training quality and regression (29 November 2026)

A fixed synthetic support-policy experiment trained rank-8 Qwen2.5 0.5B CPU LoRA for 240 steps on 48 questions, with 8 validation questions and 16 disjoint test questions. Held-out exact domain answers improved from 0/16 to 12/16, but unrelated controls fell from 8/8 to 2/8. Validation loss improved from 1.993192 to 0.027914; training took 164.406 seconds. The adapter is unsuitable as a general replacement. This demonstrates narrow domain adaptation and substantial regression, not overall intelligence improvement or support for larger architectures. [Raw answers, losses and hashes](../benchmarks/results/2026-11-29T18-17-10-737Z-domain-training.json); [protocol and reproduction](TRAINING.md#domain-adaptation-experiment-29-november-2026).

The retained adapter subsequently ran through the application's new private pre-approval evaluation. Its eight general controls again fell from 8/8 to 2/8 using the application prompt and 512-token cap. The approval gate refused unacknowledged regressions and left the adapter unapproved. This verifies the review workflow with real inference, not a new training experiment or quality gain. [Raw answers and gate results](../benchmarks/results/2026-11-29T18-35-05-018Z-adapter-review.json).

## GPU replay and retention study (29 November 2026)

Actual Qwen2.5 0.5B training used the workstation RTX 5080, pinned CUDA PyTorch 2.14.0/Transformers 5.24.1, BF16 frozen base and float32 rank-8 query/value adapters. Three paired seeds (42/43/44) used 48 domain training questions and eight validation questions. Domain-only training ran 240 updates; replay plus KL ran 480, alternating the same domain examples with 48 approved general examples and retention weight 1. Both used learning rate 0.0002. This holds domain exposures constant, not compute, and does not isolate the effect of KL. Final inference used actual CPU Q4_K_M GGUF plus each private adapter.

| Method | Domain exact answers /16 | General controls /16 |
|----|---:|---:|
| Base | 0 | 16 |
| Base plus lexical policy retrieval | 11 | 16 |
| Domain-only, seeds 42 / 43 / 44 | 5 / 3 / 6 | 3 / 10 / 8 |
| Replay plus KL, seeds 42 / 43 / 44 | 0 / 8 / 7 | 0 / 12 / 14 |

Domain-only mean domain accuracy was 29.17% (sample SD 9.55 percentage points); replay plus KL was 31.25% (SD 27.24 points). General-control accuracy was 43.75% (SD 22.53) and 54.17% (SD 47.32), respectively. None preserved all base-passing controls, and the large seed variation prevents a reliable retention-improvement claim. Every adapter remained private and unapproved. Retrieval was the strongest tested domain option in this small fixture. Sixteen convenience controls cannot establish general intelligence, and some were previously published; the study is not a broad independent capability benchmark. Background verified model downloads occurred during some trials, so wall times are not isolated GPU speed measurements.

[All prompts, answers, hashes, losses, memory observations and paired trials](../benchmarks/results/2026-11-29T21-03-27-551Z-retention-training.json). Reproduce with `node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/retention-training.mjs --base-0.5b`. No final test answers were used by the training worker.

## Isolated coding task study (29 November 2026)

The six-task Qwen2.5 0.5B CPU study (three synthetic cases, each repeated twice) completed **0/6** tasks within the existing two-generation budget. Cases covered arithmetic, whitespace normalization and a two-file percentage/total change. Public verification was available to correction; separate held-out tests were excluded from the model's source selection. Failed proposals were never applied. The same platform separately passed a simpler real-model browser fix, showing why a workflow acceptance test cannot stand in for general coding quality.

[Raw tasks and failures](../benchmarks/results/2026-11-29T21-11-19-107Z-verified-debugging.json). Reproduce with `node scripts/test-postgres.mjs --script --import tsx benchmarks/coding/verified-debugging.mjs`. A later diagnostic improvement retains the last unapproved draft and failed verification details; it does not retroactively supply missing draft text in this first report. The runner executes real JavaScript/TypeScript inside QuickJS WebAssembly; its unit cases also cover blocked host APIs, loops, allocation bounds, cancellation and failed assertions. This is not arbitrary host project execution or evidence of broad autonomous debugging.

## Larger-model coding and memory admission (29 November 2026)

The same three coding cases, each repeated twice, passed **6/6 with Qwen3 4B Instruct 2507 Q4_K_M** on actual CPU inference. Each candidate passed its public verification and three separate held-out tests, including the two-file percentage/total change. All successful drafts used the first generation. End-to-end task times ranged from 4.07 to 11.39 seconds. Configuration: pinned llama.cpp b12774 CPU, four threads, temperature 0, 2,048 output-token ceiling and a 6 GiB application memory budget. These six correlated observations cover only three handcrafted cases; they do not estimate broad coding accuracy or prove repeatable performance on arbitrary projects.

Earlier runs are retained: [0/6 at a 4 GiB budget](../benchmarks/results/2026-11-29T21-26-20-383Z-verified-debugging.json) failed memory admission, and [4/6 at 6 GiB](../benchmarks/results/2026-11-29T21-28-07-535Z-verified-debugging.json) included two verification-resource refusals. These are operational failures, not six or two incorrect model answers. The final run follows an admission fix: a background memory reservation can evict an idle inference worker, with acquisition, pending requests and active leases serialized against eviction. The 1.5 GiB system reserve and job budgets remain enforced. This improves application resource coordination; it is not a native weight-streaming or larger-than-physical-RAM result.

[Final tasks, drafts, patches, tests and elapsed times](../benchmarks/results/2026-11-29T21-32-55-782Z-verified-debugging.json). Reproduce with `node scripts/test-postgres.mjs --script --import tsx benchmarks/coding/verified-debugging.mjs --base-qwen3-4b`. Reports retain their source commit and measured source hashes; these development runs include uncommitted source identified by those hashes.

## Larger-model training and retention (29 November 2026)

Six actual **Qwen3 4B Instruct 2507** CUDA trials completed the same fixed paired protocol as the 0.5B study. The original Apache-2.0 base is pinned at `cdbee75f17c01a7cc42f958dc650907174af0554`; the separate Q4_K_M inference base has SHA-256 `3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597`. Each exported private GGUF adapter was evaluated through real CPU inference, not inferred from training loss.

| Method | Domain exact answers /16 | General controls /16 |
|----|---:|---:|
| Base | 0 | 16 |
| Base plus lexical policy retrieval | 15 | 16 |
| Domain-only, seeds 42 / 43 / 44 | 14 / 16 / 16 | 15 / 16 / 16 |
| Replay plus KL, seeds 42 / 43 / 44 | 16 / 16 / 16 | 16 / 16 / 16 |

Domain-only mean domain accuracy was **95.83%** (sample SD 7.22 percentage points), with **97.92%** general-control accuracy (SD 3.61 points). Replay plus KL scored 100% on both sets in all three seeds (observed SD zero). The domain-only seed 42 lost the triangle-side control. All three replay candidates passed the predeclared narrow requirement of improving domain answers without losing a base-passing control. **No candidate was automatically approved or published.**

Configuration: RTX 5080; PyTorch 2.14.0+cu130, Transformers 5.24.1; BF16 frozen base with activation checkpointing; 2,949,120 float32 rank-8 query/value parameters; learning rate 0.0002 and 128-token sequences. Domain-only uses 48 training/eight validation examples and 240 updates. Replay alternates those domain examples with 48 approved general examples, adds four general validation examples, uses retention weight 1 and 480 updates. The host/VRAM budgets were 6/10 GiB with unchanged 1.5/2 GiB reserves. Maximum recorded step-sampled host RSS was **2.14 GiB** and PyTorch's peak reserved VRAM **7.82 GiB**. End-to-end training-job times ranged from 429.3 to 704.9 seconds, including weight verification, runtime imports and shared-HDD loading; these are not isolated GPU throughput estimates.

This demonstrates useful adaptation on the fixed synthetic support-policy fixture, not general retention or customer-domain acceptance. The 16 domain prompts rephrase eight trained policy facts; the 16 convenience controls include eight previously published questions. Three seeds over the same questions do not create independent task samples. No test answers or best-seed selection were used for training. Replay changes compute as well as data and KL, so this is not an isolated causal test of regularization. Retrieval already answered 15/16 domain questions without changing weights; the one-answer difference does not establish a general advantage for training. Representative authorized customer data and broader new final tests remain necessary.

[All six trials, actual answers, losses, hashes and memory observations](../benchmarks/results/2026-11-29T21-42-58-633Z-retention-training.json). Reproduce with `node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/retention-training.mjs --base-qwen3-4b` after installing the pinned original weights, CPU GGUF and isolated CUDA runtime.

## Advisory memory classification (29 November 2026)

Qwen3 4B Instruct 2507 Q4_K_M made 48 actual CPU comparisons over 24 fixed synthetic pairs in both source orders. Four-class agreement was **34/48 (70.83%)**. Conflict judgments had **12 true positives, 11 false positives and no false negatives**: **52.17% precision and 100% recall**. This is six unique labeled conflicts, not twelve independent cases. Equivalent and compatible cases each scored 11/12; all 12 uncertain judgments failed. Labels for missing context and subjective terms are author judgments, not independently adjudicated ground truth. Orders agreed for 22/24 pairs.

All responses satisfied structured-output and exact-quotation checks, and sources remained unchanged. Those safeguards establish provenance and prevent automatic mutation; they do not validate the reasoning. The model overcalled ambiguous statements and once treated different sealed/opened-product refund conditions as conflicting. The earlier embedding/cue fixture uses different statements, so its 1/4 contradiction result is not a paired accuracy baseline for this experiment. General contradiction detection remains unaccepted.

Configuration: four CPU threads, 6 GiB application budget, 4,096-token context, one slot, temperature 0, seed 42 and 512 output tokens. The fixture, prompt and scoring were fixed before execution; no failing answer was discarded or used to tune the prompt. [All predictions, explanations, excerpts, timings, hashes and summary](../benchmarks/results/2026-11-29T22-51-51-200Z-memory-comparison.json). [Workflow and reproduction](MEMORY.md#optional-comparison-of-meaning).

## Paired measured model routing (29 November 2026)

Both Qwen2.5 0.5B and Qwen3 4B passed identity/resource eligibility. Twelve calibration questions scored **2/12** versus **7/12**; the accuracy-first router selected 4B despite its higher recorded median latency (1,264 ms versus 157.5 ms). On twelve disjoint final questions, 4B scored **7/12 in both fixed-seed trials**, compared with **2/12 in both** for 0.5B. All 48 final requests executed successfully. The 4B failures all included correct arithmetic values plus unwanted explanation; these remain strict-format failures. The 0.5B failures also include incorrect arithmetic/logic.

This is a narrow comparative selection gain, not broad task-routing or verified reasoning competence. Both models used matching prompts, a 512-token cap, temperature 0, four threads, 6 GiB budget, 4,096-token context and one slot. Model order reverses in the second trial. Repeated greedy answers are correlated; no held-out answer influenced selection. Shared-host timings are descriptive. [Calibration, decisions, final answers and hashes](../benchmarks/results/2026-11-29T23-00-07-952Z-paired-routing.json); [workflow and reproduction](EVALUATION.md#two-model-paired-study-29-november-2026).

## Streamed latency and concurrency (29 November 2026)

Actual application engine leases completed **21/21 requests** over three rounds at concurrency 1, 2 and 4. The pinned Qwen2.5 0.5B Q4_K_M used four CPU threads, a 2 GiB admission budget, two slots, 4,096 tokens per slot, greedy seed 42 and a 128-token output cap. One unscored warm-up preceded repeated prompts; round two reversed concurrency order.

| Concurrent requests | Requests | TTFT, mean / median (ms) | Aggregate output tokens/s, mean +/- sample SD |
|---:|---:|---:|---:|
| 1 | 3 | 17.40 / 17.68 | 67.52 +/- 0.60 |
| 2 | 6 | 49.17 / 19.15 | 121.80 +/- 3.49 |
| 4 | 12 | 1,049.48 / 1,043.50 | 124.92 +/- 2.15 |

Time to first token starts before lease acquisition and ends at the first nonempty streamed delta, so it includes queue wait. Four requests queue behind two slots; increased latency is not hidden by reporting decode throughput alone. Aggregate throughput divides total generated tokens by each batch's wall time; the dispersion uses three batches. TTFT sample SD was 0.97, 48.00 and 1,072.57 ms, respectively.

Peak **sampled** worker working set was 627,777,536 bytes (598.70 MiB); minimum sampled available system RAM was 10,618,912,768 bytes (9.89 GiB). Sampling can miss the true peak. These are warm, repeated prompts with the application's host prompt cache enabled on a shared workstation, not cold NVMe reads, an HTTP load test or a native engine improvement. All responses reached their fixed token cap; completion does not establish answer quality. Output hashes varied under concurrency despite greedy sampling and a fixed seed (one, three and two unique outputs at concurrency 1, 2 and 4).

[Raw requests, timing counters, configuration and hashes](../benchmarks/results/2026-11-29T23-08-49-735Z-concurrent-inference.json). The [earlier low-memory refusal](../benchmarks/results/2026-11-29T22-08-55-000Z-concurrent-inference.json) remains published. Reproduce: `node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/concurrent-inference.mjs`.

## E4-4: actual NVMe expert inference (29 November 2026)

The separate lazy-expert MSVC build now performs real OLMoE Q2_K and Q4_K_M inference on the internal WD PC SN740 NVMe. Each comparison uses identical model bytes on both sides, four CPU threads, 4,096 context, 32-token batch/microbatch, no repacking, greedy generation, a 16-token prompt and eight generated tokens. Synchronous and depth-two overlapped reads alternate order across repetitions. These are short correctness/performance observations, not representative long-session benchmarks or intelligence tests.

| Model | Cache / policy | Reader depth | Complete trials | Decode tokens/s, mean +/- sample SD | Mean lifetime peak working set (MiB) | Mean lifetime peak private bytes (MiB) | Aligned expert MiB read per generated token |
|----|----|---:|---:|---:|---:|---:|---:|
| Q2_K | 512 MiB LRU | 0 | 3 | 5.728 +/- 0.496 | 1,255.1 | 1,107.9 | 138.28 |
| Q2_K | 512 MiB LRU | 2 | 3 | 7.810 +/- 0.034 | 1,262.7 | 1,116.0 | 138.28 |
| Q2_K | 256 MiB LRU | 0 | 3 | 3.465 +/- 0.017 | 998.8 | 850.7 | 278.17 |
| Q2_K | 256 MiB LRU | 2 | 3 | 4.664 +/- 0.044 | 1,006.6 | 858.6 | 278.17 |
| Q2_K | 256 MiB LFU | 2 | 3 | 5.898 +/- 0.055 | 1,006.5 | 858.5 | 202.38 |
| Q4_K_M | 512 MiB LRU | 0 | 2 of 3 planned | 3.940 +/- 0.072 | 1,312.0 | 1,112.2 | 294.94 |
| Q4_K_M | 512 MiB LRU | 2 | 2 of 3 planned | 5.583 +/- 0.023 | 1,319.9 | 1,120.3 | 294.94 |

The unchanged upstream observations in these series were **23.45-26.00 tokens/s for Q2** and **19.19 for Q4**. Upstream peak working set was about 2,297 MiB for Q2 and 3,484 MiB for Q4; private memory was about 587/590 MiB. These baselines are single observations per series, not a strongest-settings sweep. The prototype remains substantially slower than upstream. Lower process working set comes with higher private commitment, and does not establish lower total machine memory or equal-speed efficiency.

All **19 completed streaming runs** in these four series matched their baseline's eight tokens and full-vocabulary logits byte-for-byte: **7,646,208 logit values, maximum absolute difference zero**. This does not establish correctness across architectures or arbitrary prompts. Q2 uses stronger quantization than Q4; its speed is not a like-quality comparison with Q4.

At 256 MiB, LRU had zero hits in 1,561 expert requests, while LFU had 279 hits and reduced decode aligned bytes by about 27.2%. The LFU check was selected after observing LRU misses: it is tuning evidence, not independent policy-selection validation. At 512 MiB Q2 LRU had 515 hits. Cache commitment stayed below each explicit limit. Depth two uses two 8 MiB staging buffers versus one for synchronous reads. The I/O slots overlap storage requests and copying; useful overlap with model computation has not been established.

The same 4 GiB reserve, full-file startup estimate and 1.5 GiB running memory floor remained enforced. Q4's third synchronous trial passed the outer preflight but was refused by the native startup check after free RAM changed; no guard was bypassed and the series remains incomplete. Earlier CPU/RAM refusals and partial series are retained. `--ready-wait-seconds 60` waits within a fixed window for the unchanged guard and records every attempted preflight. Available RAM was never artificially freed by terminating other programs. The adaptive cache budget did not change during successful runs, so response to real dynamic pressure is still unproven.

Memory values use Windows lifetime process counters because one-second sampling can miss these short runs. Sampled system/physical disk counters are retained where available, but may include unrelated activity. Expert aligned-read counters reflect actual unbuffered requests; they do not establish cold NAND traffic. Full-file SHA-256 verification warms the OS cache, dense weights still use ordinary mapping/prefetch, and other workstation workloads remained active. No total-memory controller, physical-RAM-constrained run, larger-than-RAM execution or original upstream speedup is claimed.

[Aggregate data and input hashes](../benchmarks/results/2026-11-29-nvme-inference-summary.json), [Q2 512 MiB paired runs](../benchmarks/results/2026-11-29T23-21-46-733Z-e4-stream-smoke.json), [Q2 256 MiB paired runs](../benchmarks/results/2026-11-29T23-23-40-938Z-e4-stream-smoke.json), [Q2 LFU follow-up](../benchmarks/results/2026-11-29T23-27-03-273Z-e4-stream-smoke.json), [Q4 partial series and native refusal](../benchmarks/results/2026-11-29T23-25-20-539Z-e4-stream-smoke.json). Reproduce the commands in [startup residency](research/STARTUP_RESIDENCY.md), adding `--gen 8 --repeats 3 --ready-wait-seconds 60`; use `--cache-mib 256` for the smaller budget, and replace `--compare-async` with `--policy lfu` for the depth-two-only LFU follow-up.
