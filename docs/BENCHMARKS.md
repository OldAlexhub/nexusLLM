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

## Pending

| Run | Blocked by |
|---|---|
| Real-prompt server baselines (load modes mmap / none / dio, threads) on the dense model | Quiet period (downloads finishing) |
| Routing traces (decode phase), OLMoE-1B-7B | Model download in progress |
| Qwen3-30B-A3B baseline at full residency | ~19 GB needed; the workstation had ~8 GB available. Needs the i5-12500 server window or a quiet workstation with more free memory |
| Qwen3-30B-A3B under constrained memory (oversized regime) | Requires machine-wide memory isolation (Linux cgroup or VM); see METHODOLOGY §4 |
