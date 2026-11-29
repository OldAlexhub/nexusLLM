# Benchmark and acceptance report

Updated 29 November 2026. This report separates observed application capability, upstream performance and experimental native-engine work. **An original inference speedup and larger-than-physical-RAM execution remain unproven.** The application is not yet accepted on SERVER-OAH.

## Environment and interpretation

Measurements use the development workstation: Intel Core Ultra 9 285, 31.71 GiB physical RAM, Windows, and an optional RTX 5080 for training. The original model/runtime volume is a Seagate USB HDD; explicit NVMe studies use a verified copy on the internal WD PC SN740. SERVER-OAH is a different i5-12500/32 GB machine. Workstation results must not be presented as server results.

Model revisions, file hashes, binary/configuration hashes, source commits, prompts and answers are retained in raw JSON. Some development reports additionally identify uncommitted source by SHA-256. Repeated runs of the same small question set are correlated; they do not establish broad accuracy or population confidence intervals. The workstation has other active workloads, so latency observations are not isolated hardware specifications. Failures and negative findings remain published.

## CPU inference and storage

| Measurement | Observed result | Interpretation |
|---|---|---|
| Same-source dense CPU baseline, 16 threads, five trials | Official Clang build: 134.98 ± 0.83 decode tokens/s; MSVC build: 123.64 ± 2.43 | Compiler choice alone changes performance. Compare engine changes using the same compiler, source, weights and settings. |
| Real-prompt dense resident inference | Approximately 119.6–122.1 decode tokens/s on short workloads; 79.3–82.8 on the long-context workload | Upstream behavior at 16 threads. Load-mode order and file-cache state confound loading comparisons. |
| Application CPU thread probe | 70.90 tokens/s at four threads, 41.05 at two, 28.11 at one; twelve matching sample outputs | A bounded configuration recommendation, not a native optimization. |
| NVMe unbuffered read calibration | 587.7 ± 16.0 MB/s at 64 KiB; 2,971.4 ± 24.0 at 1.125 MiB; 4,014.0 ± 9.0 at 4 MiB | Three storage trials per size, queue depth one. These are not inference measurements. |
| Native synchronous expert streaming | Earlier two-token OLMoE output/logits matched upstream; approximately 0.066 decode tokens/s | Correctness smoke with strongly negative performance. |
| Latest actual NVMe inference attempt | Refused at 8.3 GiB available against 5.9 GiB estimated work plus a 4 GiB reserve | Guard retained. No inference result was manufactured from calibration or simulation. |

[Baseline methods and raw links](BENCHMARKS.md#e0-1-compiler-effect-on-the-same-source-dense-model), [CPU probe](../benchmarks/results/2026-11-29T18-05-55-140Z-cpu-tuning.json), [NVMe reads](../benchmarks/results/2026-11-29-e4-nvme-io.json), [latest refusal](../benchmarks/results/2026-11-29T21-13-21-789Z-e4-stream-smoke.json).

Physical memory and storage reads are reported where actually sampled. One early short repacking run missed its peak and is explicitly excluded from memory conclusions. Expert-cache commitment is not total process memory. Startup weight mapping/prefetch, dense weights, repacking, KV, compute buffers and OS caching still prevent a validated total-memory or larger-than-RAM claim. Offline trace simulation remains separately labeled in [BENCHMARKS.md](BENCHMARKS.md).

A separate [lazy expert startup build](research/STARTUP_RESIDENCY.md) marks the three expert tensors in the two pinned MoE architectures for upstream lazy mapping without modifying the original checkout. It compiles and passes native storage fixtures; model-level startup savings and inference comparisons remain pending. All existing resource preflights remain enforced.

Streamed first-token latency and concurrent engine-lease results are being measured separately; prompt-processing time must not be relabeled as time to first streamed token.

## Coding, reasoning and memory

| Study | Result | Limit |
|---|---|---|
| Coding: three cases, two repeats each | 0.5B: 0/6; Qwen3 4B: 6/6 after memory-admission repair | Synthetic arithmetic, whitespace normalization and a two-file fix; separate public/held-out tests. Not arbitrary repository competence. |
| Earlier 4B coding attempts | 0/6 at 4 GiB; 4/6 at 6 GiB before idle-worker reclamation | The failed trials were memory admission refusals, not incorrect-answer scores. |
| Earlier measured-routing acceptance | One eligible 0.5B model: 4/4 calibration, 2/4 held-out strict-format answers | Verifies routing execution; cannot demonstrate a multi-model quality gain. |
| Embedding memory candidates | Held-out precision and recall 87.5%; seven true candidates, one false candidate | Twelve hand-authored pairs; candidate retrieval is distinct from contradiction detection. |
| Earlier contradiction cues | 1/4 actual contradictions flagged; one equivalent pair incorrectly warned | Insufficient general contradiction detection. |

[Coding evidence and all operational failures](BENCHMARKS.md#larger-model-coding-and-memory-admission-29-november-2026), [earlier routing](../benchmarks/results/2026-11-29T17-50-21-600Z-evaluation-routing.json), [memory candidates](../benchmarks/results/2026-11-29T17-31-23-092Z-memory-semantic.json).

Two further fixed studies are prepared: two-model routing over disjoint calibration/final questions, and advisory memory classification over 24 new pairs in both source orders. Their actual results remain pending. Exact source excerpts and human approval prevent an AI comparison from automatically becoming trusted memory; neither mechanism proves the judgment correct.

## Training and retention

Real CPU 0.5B checkpoint recovery and approved adapter inference are tested. A retained checkpoint from Transformers 4.57.6 resumed under the pinned 5.24.1 runtime and exported an adapter. A successful optimizer run or reduced validation loss does not establish useful answer quality.

Six 0.5B GPU trials compared domain-only training and replay plus frozen-base KL over three paired seeds. The base scored 0/16 domain questions and 16/16 controls. Retrieval scored 11/16 and 16/16. Domain-only adapters scored 3–6/16 domain and 3–10/16 controls; replay adapters scored 0–8/16 and 0–14/16. None preserved all controls. All remained private and unapproved. [Complete trials, sample dispersion and limits](BENCHMARKS.md#gpu-replay-and-retention-study-29-november-2026).

The same paired protocol is running on the Apache-licensed Qwen3 4B Instruct 2507 base. Original weights and the separate GGUF are checksum-verified. Initial actual CUDA training and exported CPU adapter inference work; aggregate quality acceptance is pending all six trials. This synthetic policy fixture is not a substitute for representative, authorized customer data.

## Agent and release acceptance

Live GitHub import/publication, approved HTTPS/MCP reads, scoped PostgreSQL lookup and browser agent execution have individual acceptance evidence. A real CPU database task returned company A's stock of 17 while company B's 42 remained outside its fixed filter; repeated tool use reused the recorded observation. These narrow workflows are not a general multi-agent success rate. Write tools and arbitrary host execution remain unsupported.

The full regression checkpoint passed 196 tests across 36 files. Subsequent advisory-memory and aggregate-reservation changes have focused checks; the final full regression rerun is pending. The compiled release at `2d2ffe6` passed **54/54** checks, including restricted PostgreSQL migrations, rejected missing database configuration, source/test execution, overlapping release ownership, restart, database backup and isolated restore. Restored database tools retained encrypted credentials and scope; coding tests retained their source revision and results. [Raw release report](../benchmarks/results/2026-11-29-nexus-release-2d2ffe6.json).

The production npm dependency audit returned zero known vulnerabilities. All 46 pinned CPU/GPU Python dependency versions had no matches in the latest recorded OSV lookup; both installed runtimes passed `pip check`. This is bounded advisory evidence, not a security certification. [Python audit](../benchmarks/results/2026-11-29T20-38-58-758Z-training-advisories.json).

## Remaining acceptance

The [acceptance matrix](ACCEPTANCE_MATRIX.md) records each requirement without conflating code, tests and deployment. [Open items](OPEN_ITEMS.md) distinguish current hardware/access constraints from unfinished engineering and unmet quality criteria. The owner must execute the [SERVER-OAH acceptance checklist](PRODUCTION_ACCEPTANCE.md), including actual Nexus database environment injection, runtime model access, HTTPS, authenticated inference, persistence and restore. No local rehearsal closes those production checks.
