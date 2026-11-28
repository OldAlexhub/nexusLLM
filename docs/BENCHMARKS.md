# Benchmarks

Method: [research/METHODOLOGY.md](research/METHODOLOGY.md). Every number here is transcribed from a result file in
`benchmarks/results/`. If a table and its file disagree, the file is right.

> **No Nexus engine optimisation has been benchmarked yet**, because none exists yet. The tables below are E0
> baseline measurements of upstream llama.cpp, recorded to calibrate the methodology.

## E0-1 Compiler effect on the same source (dense model)

Same commit (llama.cpp b12774, `171527522`), same model (Qwen2.5-0.5B-Instruct Q4_K_M,
SHA-256 `74a4da8c…`), `llama-bench -p 512 -n 128 -r 5 -lm mmap -fa auto -ngl 0`, CPU only.

* Official release binary: built with Clang 22.1.8 (`win-cpu-x64` zip).
* Source build: MSVC 19.50 (VS Build Tools 18), `GGML_NATIVE=OFF GGML_BACKEND_DL=ON GGML_CPU_ALL_VARIANTS=ON`.

Hardware: development workstation, Intel Core Ultra 9 285 (24 cores), 32 GB RAM, Windows 11 Home 26300.
Conditions: live Nexus Server running; two model downloads in progress; preflight CPU busy 13–14%, available
memory 8.0 GB. **Development evidence, not a target-hardware result.**

| Threads | Build | pp512 tok/s (mean ± sd, n=5) | tg128 tok/s (mean ± sd, n=5) |
|---:|---|---:|---:|
| 8 | official Clang | 834.63 ± 17.58 | 98.95 ± 0.49 |
| 8 | source MSVC | 839.12 ± 14.10 | 108.58 ± 1.04 |
| 16 | official Clang | 1035.65 ± 6.86 | 134.98 ± 0.83 |
| 16 | source MSVC | 989.44 ± 5.30 | 123.64 ± 2.43 |

Files: `benchmarks/results/2026-11-28-22-21-20-e0-qwen05-official-clang.json`,
`benchmarks/results/2026-11-28-22-21-47-e0-qwen05-source-msvc.json`.

**Reading.** The toolchain alone changes decode throughput by about 10% (MSVC +9.7% at 8 threads, −8.4% at
16 threads), which is larger than many claimed optimisations. Conclusions:

1. Engine changes are compared against **our own build of the same source with the same compiler**, never against
   the official binary.
2. Thread count interacts with the compiler, so thread sweeps are part of every baseline.
3. These are single-session results with background activity. They must be replicated in a quiet period before being
   quoted.

## E0-2 Load modes with real prompts (dense model, resident)

Same-toolchain build (MSVC, b12774), Qwen2.5-0.5B-Instruct Q4_K_M, `llama-server -t 16 -c 8192 -np 1
--cache-ram 0`, standard workloads, greedy, fixed lengths, prompt cache off, 3 repeats (warm = repeats 2–3).
Same machine and conditions as E0-1 (preflight: CPU 19%, 7.8 GB available).
File: `benchmarks/results/2026-11-28-22-29-58-e0-qwen05-msvc-loadmodes.json`.

**Correctness:** all six workloads are deterministic within each mode, and their outputs are **byte-identical
across `mmap`, `none` and `dio`**.

| Workload | Prompt tokens | mmap tg (median) | none tg | dio tg |
|---|---:|---:|---:|---:|
| code-python-lru | 78 | 121.7 | 122.1 | 121.4 |
| code-review-sql | 94 | 120.9 | 120.4 | 119.9 |
| reason-trains | 108 | 120.1 | 120.1 | 119.0 |
| reason-logic | 90 | 119.6 | 121.0 | 119.6 |
| chat-support | 98 | 121.4 | 120.8 | 119.9 |
| long-context-doc-qa | 6162 | 82.6 | 82.8 | 79.3 |

Decode tok/s; coefficient of variation ≤ 2.4% everywhere. Decode speed does not depend on load mode once the
model is resident.

| Load mode | Load time | Peak working set | Peak private working set | Peak private bytes | System disk reads (run) |
|---|---:|---:|---:|---:|---:|
| mmap | 680 ms | 640 MB | 248 MB | 306 MB | 439 MB |
| none | 777 ms | 695 MB | 683 MB | 741 MB | 20 MB |
| dio | 13,428 ms | 695 MB | 684 MB | 741 MB | 460 MB |

**Reading.**

1. With `mmap`, about 435 MB of weights are file-backed and shareable instead of private. This supports the design
   choice of mmap for Nexus's update overlap (two instances can share mapped weights), but the overlap itself was
   not measured here.
2. Disk reads show **cache-state order effects**: the first configuration (`mmap`) read the file from disk, and
   `none` then found it in the file cache. Load-time comparisons are confounded unless cold and warm states are
   controlled (METHODOLOGY §4).
3. `dio` loaded ~20× slower here, possibly because two downloads were writing to the same disk. It will be
   re-measured in a quiet period before any conclusion is drawn.

## E0-3 Upstream CPU weight repacking: memory cost vs speed (MoE model)

Same-toolchain build, OLMoE-1B-7B-0924-Instruct Q4_K_M (SHA-256 `8c310f14…`), `nexus-trace --no-trace -n 96 -t 16
-c 4096`, chat-support prompt (104 tokens), ABAB order (repack on, off, on, off). Preflight: CPU 16%, 10.4 GB
available. File: `benchmarks/results/2026-11-28-22-48-46-e0-olmoe-repack-memory.json`.

| Run | Repack | Decode tok/s | Prefill tok/s | Peak private bytes | Peak working set | Machine min. available | Output SHA-256 |
|---|---|---:|---:|---:|---:|---:|---|
| 1 | on | 63.90 | 272 | 3,724 MB | 7,506 MB | 3.2 GB | `02f74512…` |
| 2 | off | 68.19 | 135 | (35 MB)¹ | (33 MB)¹ | 10.4 GB | `360e0743…` |
| 3 | on | 64.55 | 259 | 3,724 MB | 7,506 MB | 3.4 GB | `02f74512…` |
| 4 | off | 64.43 | 147 | 712 MB | 1,984 MB | 10.6 GB | `360e0743…` |

¹ Sampling artefact: a 1 s external sampler missed most of a short run. Excluded; the tool will report its own OS
peak counters in its next revision.

**Reading.**

1. Default repacking adds **~3.0 GB of private memory** (3,724 vs 712 MB) for this 4.2 GB model and lowered
   machine-wide available memory by ~7 GB in this state. It bought **~1.9× prefill** and **no decode gain**.
2. **Repacking changes the output.** Each setting is deterministic, but the two settings produce different greedy
   text (different floating-point accumulation order). Byte-identity comparisons are valid only between runs with
   the same repack setting; this is now a methodology rule.
3. This is an upstream setting, not a Nexus optimisation. It does define a concrete E5 question: repack per tensor
   group only where the memory budget can pay for the prefill gain.

## E2-1 Routing traces: OLMoE-1B-7B (first MoE trace dataset)

`npm run trace:collect` with the same-toolchain build: six workloads, prompts rendered with the model's own chat
template, 96 greedy decode tokens each, long-context document capped at 3,279 tokens (trained context 4,096),
16 threads, repack on (default). Traces: `.nxllm-dev/traces/e2-olmoe-traces/*.nxtr` (local, not committed);
summary: `benchmarks/results/2026-11-28-22-47-59-e2-olmoe-traces.json`.

**Instrumentation does not change output:** for every workload, untraced (twice) and traced runs produced the
same generated text (hashes of the actually captured text). Overhead of tracing with lookahead on decode:
−20% to +29% across workloads (single samples, noisy machine); treat it as roughly 20%.

Decode phase, per workload (each request alone, cold cache):

| Workload | Category | Overlap with previous token | Top-10% experts' share | Gate-lookahead recall | LRU @ 25% | Belady @ 25% |
|---|---|---:|---:|---:|---:|---:|
| code-python-lru | coding | 47.8% | 44.9% | 87.0% | 64.2% | 82.1% |
| code-review-sql | coding | 46.0% | 37.6% | 89.4% | 56.1% | 75.8% |
| reason-trains | reasoning | 41.4% | 34.5% | 88.0% | 50.9% | 75.0% |
| reason-logic | reasoning | 35.7% | 25.9% | 87.0% | 43.8% | 68.2% |
| chat-support | conversation | 39.4% | 29.4% | 89.0% | 50.4% | 71.2% |
| long-context-doc-qa | long context | 40.9% | 33.7% | 87.3% | 52.6% | 72.5% |

Random-routing references: overlap 12.5% (8 of 64); top-10% share 10%.

Server replay: the six requests back to back, cache persisting (`node benchmarks/trace/cross-request.mjs`;
`benchmarks/results/2026-11-28-e2-olmoe-cross-request.json`), 73,728 decode accesses:

| Cache (share of 1,024 experts) | LRU | LFU | Static (learned on the other 5 workloads) | Belady |
|---:|---:|---:|---:|---:|
| 10% (102) | **0.0%** | 26.1% | 23.6% | 52.5% |
| 25% (256) | 53.4% | 46.4% | 40.9% | 75.4% |
| 50% (512) | 78.1% | 73.2% | 68.5% | 90.8% |
| 75% (768) | 93.0% | 91.1% | 88.1% | 97.1% |

Gate-lookahead recall by layer (mean over workloads): L1 68%, L2 79%, L3–L5 82–87%, L6–L15 89–95%.

**Reading.**

1. **OLMoE routing has strong, exploitable locality**, unlike Kimi K3's balanced router: 3–4× random reuse
   between consecutive tokens, and a 13–53 point gap between LRU and Belady.
2. **LRU collapses to 0% below the per-token working set** (16 layers × 8 = 128 experts > 102 slots): the
   layer-by-layer sweep evicts every expert before its reuse. This is the same mechanism Kimi describes, measured
   here on a different router.
3. **The next layer's experts are 87–89% predictable one layer ahead** from the current layer's output, and more
   predictable deeper in the network. A prefetcher would be right most of the time, and wrong mostly in early
   layers.
4. **Limits:** one small model; 96 decode tokens per request; hit rates are in expert units (all OLMoE experts
   are the same size); no I/O timing. These are upper bounds, not engine speedups. Qwen3-30B-A3B traces are
   needed before any generalisation.

### Corrections to earlier statements in this session

* A smoke test reported an "11× instrumentation overhead". It was a **cold-cache order effect** (the traced run
  went first and paged the model in), not instrumentation. Runs now go untraced, traced, untraced.
* The first trace collection reported "output identical" while comparing **empty strings**: the Windows stderr
  `\r\n` broke text capture. Fixed; a failed capture now yields no hash and identity is not claimed. The
  identity results above come from the fixed run.

## Pending

| Run | Blocked by |
|---|---|
| Replication of E0-1…E0-3 in a quiet period (no downloads, ≥ 5 repeats) | Quiet period |
| Longer decode traces (≥ 1,000 tokens per request) and multi-turn sessions | Next E2 run |
| Qwen3-30B-A3B baseline at full residency | ~19 GB needed; the workstation had ~8 GB available. Needs the i5-12500 server window or a quiet workstation with more free memory |
| Qwen3-30B-A3B under constrained memory (oversized regime) | Requires machine-wide memory isolation (Linux cgroup or VM); see METHODOLOGY §4 |
