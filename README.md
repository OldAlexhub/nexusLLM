# Nexus LLM

## NEXUS 3.0 · local development milestone

Run a local assistant, keep approved memory across conversations, work with scoped project knowledge and schedule assignments with reviewable deliverables. The **Control Center** connects optional experience analysis, graded Academy practice, approved dataset preparation, local adapter training, independent comparison and reversible model routing. The platform owner can inspect the evidence, stop background work and verify a backup. Autopilot starts off.

[Install](docs/NEXUS_3_INSTALLATION.md) · [Upgrade](docs/NEXUS_3_UPGRADE.md) · [User guide](docs/NEXUS_3_USER_GUIDE.md) · [Administration](docs/NEXUS_3_ADMINISTRATION.md) · [Architecture](docs/NEXUS_3_ARCHITECTURE.md) · [Privacy](docs/PRIVACY_AND_GOVERNANCE.md) · [Recovery](docs/BACKUP_AND_RESTORE.md)

The [end-to-end experiment](docs/PHASE_10_ACCEPTANCE.md) produced a real adapter. The independent comparison rejected it, leaving the original model in place. The activation exercise used explicitly controlled scores. See the [ten-phase audit](docs/NEXUS_3_IMPLEMENTATION_STATUS.md), [engineering report](docs/NEXUS_3_FINAL_ACCEPTANCE.md), [release gates](docs/NEXUS_3_RELEASE_READINESS.md) and [known limitations](docs/NEXUS_3_KNOWN_LIMITATIONS.md). This development milestone is not an official release.

## Inference research

### Project ATLAS on SERVER-OAH

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

[Research report](research/atlas/adaptive-residency/RESEARCH_REPORT.md) · [Workstation study](research/atlas/README.md) · [Papers and evidence](researchPaperwork/README.md)

The CPU-only experiment runs Qwen3-30B-A3B with a bounded pool of expert weights.
The model router still chooses every expert. The retention policy decides which
weights to keep between requests. This code runs in an isolated research checkout.

```mermaid
flowchart TD
    A["Prompt tokens or next generated token"] --> B["CPU inference worker"]
    B --> C["Router selects experts for the layer"]
    C --> D{"Expert already in the pool?"}
    D -->|Hit| E["Reuse the resident weights"]
    D -->|Miss| F["Reserve a slot and protect active experts"]
    C -.-> G["Update per-expert usage statistics"]
    G -.->|Rank eviction candidates| F
    H["RAM and commit limits"] -.->|Constrain pool size| F
    F --> I{"Weight access mode"}
    I -->|Explicit reads| J["Read aligned blocks from the SSD"]
    I -->|Mapped views| K{"Pages already in Windows memory?"}
    K -->|Yes| L["Use cached pages"]
    K -->|No| M["Fault missing pages from storage"]
    J --> N["Bind gate, up and down weights"]
    L --> N
    M --> N
    E --> O["Run the selected experts on the CPU"]
    N --> O
    O -->|Next layer| C
    O -->|Last layer| P["Compute logits and select a token"]
    P -->|Continue| A
    P -->|Stop| Q["Compare token sequences, logit hashes and grades"]
```

**How to read the results.** The pool and Windows file cache are separate.
A pool miss can use a page already in RAM. The pool limits below exclude
Windows file cache, model buffers and other process memory. Whole-drive counters
include other activity on the server.

| Comparison | Measured outcome | Interpretation |
| --- | --- | --- |
| Persistent explicit reads (D) and warm mapping (map8), 256 MiB pool | 240.41 to 2.10 GB of drive reads and 697.07 to 90.54 seconds on 12 prompts | All 12 token sequences matched. Available file cache matters. |
| Adaptive retention and frequency decay at batch size 8, 512 MiB pool | 1,193 additional hits on average per 12-prompt run over five pairs | All 60 outputs matched. Median elapsed time fell by 0.004 seconds. Drive reads varied in both directions. |

[Experiment design](research/atlas/adaptive-residency/EXPERIMENTAL_DESIGN.md) · [Reproduction instructions](research/atlas/adaptive-residency/REPRODUCIBILITY.md) · [Arm totals](research/atlas/adaptive-residency/summary.csv) · [Paired differences](research/atlas/adaptive-residency/paired.csv) · [Output comparisons](research/atlas/adaptive-residency/equivalence.csv) · [Memory over time](research/atlas/adaptive-residency/endurance.csv)

#### AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.

### Earlier inference experiments

[Virtual Neural Memory Phase 1](docs/NVNM_PHASE_1_RESULTS.md) measures bounded SSD-backed inference on a Windows workstation. The experimental loader and Studio controls are opt-in. See [reproduction steps](docs/NVNM_REPRODUCIBILITY.md), [operating limits](docs/NVNM_SAFETY_LIMITS.md) and [acceptance evidence](docs/NVNM_PHASE_1_ACCEPTANCE.md).

**Open-source research and infrastructure for running capable LLMs on ordinary consumer hardware — CPU-first,
memory-aware, and fully self-hosted.**

The core of the project is the **Nexus Adaptive Inference Engine** (in development): research into how to manage the
whole inference workload across CPU, RAM and SSD — dense weights, routed experts, KV cache and buffers — so that
models remain usable on limited hardware without changing their outputs. Everything is measured against the
strongest unmodified upstream baseline (llama.cpp) before any improvement is claimed.

On top of the engine, Nexus LLM provides persistent memory, company knowledge, specialists, an OpenAI-compatible API
and Nexus LLM Studio, deployable on [Nexus Server](docs/NEXUS_COMPATIBILITY.md).

[Set up the personal companion](docs/COMPANION.md) for click-to-talk voice,
cross-thread memory, local web research and project skills in VS Code.

Studio now groups everyday work into **AI Workspace, My Projects, Automations,
Skills & Integrations, and Administration**. **Create AI Project** connects purpose,
sources, boundaries, learning, testing and publication in one guided flow. Existing
specialists and tools remain available under **Workspace tools**.
[Unified experience, practical skills and acceptance evidence](docs/UNIFIED_EXPERIENCE.md).

Open **Workspace tools → Intelligence Laboratory** as a workspace administrator
to run a 20-case Quick Check, a 100-case Standard run or the full 1,000-case
library. Compare local GGUF models, adapters and read-only NEXUS workflows,
inspect answers and timings, and create versioned JSON or JSONL packs.
Results stay separate from legacy model selection and training approval.
[Run the laboratory](docs/INTELLIGENCE_LABORATORY.md) ·
[Scoring and uncertainty](docs/EVALUATION_METHODOLOGY.md) ·
[Acceptance evidence](docs/PHASE_1_ACCEPTANCE.md) ·
[NEXUS 3.0 roadmap](docs/NEXUS_3_ROADMAP.md)

In **AI Workspace**, create a project in the chat sidebar, drag in existing
chats and pin the projects or conversations you use most. Use **⋯ → Move to
project** on mobile or with the keyboard. The Windows app organizes its local
chat history separately from Studio.
[Workspace guide](docs/WORKSPACE_GUIDE.md).

**My Projects** includes project deletion with confirmation. New built-in
projects use helpful replies by default; **Use helpful settings** removes the
automatic topic gate from an existing draft. Source checks and authorized tool
access remain in place. [Project controls](docs/WORKSPACE_GUIDE.md#project-chat-and-testing).

Project knowledge now accepts large file selections through an individual upload
queue, with progress, pause, retry and administrator-controlled file sizes. Local
acceptance uploaded and indexed 32 documents in one selection and a 54 MB
image-heavy PDF. **224/224 selected regression checks** passed; these are upload
and workflow measurements, not model-training quality results.
[Evidence and deployment limits](docs/KNOWLEDGE_UPLOAD_ACCEPTANCE.md).

Project scope checks now consult uploaded source context, including terminology
found only in filenames. PDF indexing preserves multiline text and decimal
values, and existing saved originals are automatically queued for reindexing
after this update. [Source retrieval correction and validation](docs/PROJECT_SOURCE_ACCEPTANCE.md).

Explicit document-name questions now read the stored original and use quotation
checks in general and hybrid chat as well as semantic strict mode. This keeps
similarly named schedules separate and rejects quotes that truncate a decimal
rate. Unverified explanations can show labelled original excerpts with a
**Check sources** status. These checks do not establish complete contract-analysis
accuracy. [Named-document correction and limits](docs/PROJECT_SOURCE_ACCEPTANCE.md#named-document-follow-ups).

Studio 2.0 adds guided local SearXNG installation, isolated Python/R analysis,
English/Arabic OCR, speech, image understanding and semantic specialist restrictions.
Use the [browser guide](docs/STUDIO_2_GUIDE.md) to install and run these capabilities.
[Measured results and remaining limits](docs/STUDIO_2_ACCEPTANCE.md) include a
**10/11 held-out scope score**, actual sandbox tests and limited vision quality.
SERVER-OAH installation and production backup/redeployment remain owner acceptance;
the optional scientific runtime also retains upstream Pillow advisories.
Studio 2.0 checkpoint: **241/241 regression tests**, all seven new browser/API workflows,
the production build and **72/72 local release/restore checks** pass.

> **Development status (v0.2, 2026-11-29):** React Studio, PostgreSQL migrations, company specialists,
> knowledge, memory and real browser CPU inference are implemented and tested locally. Production deployment
> and server verification are performed by the owner. CPU LoRA training, checkpoint recovery, approved adapter inference, bounded agent tasks, schedules and repeatable evaluations have local tests. Six actual Qwen3 4B CUDA trials and CPU candidate evaluations are reported below; broad reasoning, agent and memory quality remain open acceptance work. Development now uses `main` at the owner's request. The inference runtime remains unmodified llama.cpp b12774; no native speedup is claimed.
> [Coding Workspace](docs/CODING.md) supports verified GitHub imports, repository context selection, isolated JavaScript/TypeScript tests, verified correction, reviewed patches, Git patch export and approved publication to an existing GitHub branch. [Memory](docs/MEMORY.md) supports project facts, approved conversation suggestions and reviewed semantic consolidation with archived source history.
> Agents can use [approved PostgreSQL lookups](docs/DATABASE_TOOLS.md) and [approved HTTPS API tools](docs/API_TOOLS.md) with private credentials and bounded requests. System Settings includes a [local administrative assistant](docs/ADMIN_ASSISTANT.md); Training Center supports [reviewed conversation and document examples](docs/TRAINING.md).
> [MCP read tools](docs/MCP.md) support reviewed discovery and task-specific access. A live documentation search and a real CPU browser agent over MCP/TLS pass. The shared skill framework adds configured SearXNG search and bounded public HTTPS page reading; a working search provider is required. MCP write tools and arbitrary private-network browsing remain unavailable.
> See [development status](docs/DEVELOPMENT_STATUS.md), [deployment guide](docs/DEPLOYMENT_GUIDE.md),
> [Nexus compatibility](docs/NEXUS_COMPATIBILITY.md), [acceptance matrix](docs/ACCEPTANCE_MATRIX.md), [open items](docs/OPEN_ITEMS.md), [production checklist](docs/PRODUCTION_ACCEPTANCE.md), and [research roadmap](docs/ROADMAP.md).

## Benchmark results

Studio 2.0 measurements (30 November): Python cleaned 32 synthetic input rows to
30 and measured **0.0098753 held-out regression MSE**. Local English/Arabic OCR
recognized the fixture text and invoice amount. CPU/Vulkan image inference ran
in **2.655 / 10.003 seconds** in one trial, but both omitted the requested shapes;
no GPU speedup or broad vision accuracy is claimed. Self-hosted live search
answered news/weather questions with actual retrieved sources.
[Raw receipts and methodology](docs/STUDIO_2_ACCEPTANCE.md).

Practical skills follow-up (29 November, America/New_York): a real four-row CSV
produced one exact duplicate, a revenue sum of **40**, and a downloadable SVG chart
in **6 ms** without loading a model. Actual PDF, Word, Excel, CSV and PowerPoint
exports completed in **60–1,029 ms** in this single local run. Two live public
documentation pages were retrieved in **7.721 s**; the tested public SearXNG search
endpoint returned **HTTP 429** in that earlier trial. The later self-hosted
SearXNG measurements above supersede that provider blocker.
These are application measurements, not inference speedups or model intelligence
scores. [Raw results and reproduction command](benchmarks/results/2026-11-30T04-29-17-253Z-practical-skills.json),
[method and limitations](docs/UNIFIED_EXPERIENCE.md).

Recorded **28-29 November 2026 (America/New_York)** on the development workstation: **Intel Core Ultra 9 285
(24 cores), 32 GB RAM and Windows 11 Home 26300**. Inference measurements use CPU; the separately labeled training studies use an RTX 5080. Report filenames use UTC timestamps.
These are upstream baselines and research measurements; **no Nexus engine speedup has been validated yet**. Actual NVMe streaming now preserves tokens/logits across short Q2/Q4 OLMoE runs. Q2 asynchronous reads reached **7.81 tokens/s** at a 512 MiB cache, versus **5.73** synchronously and **26.00** in that upstream observation. At 256 MiB, frequency-based caching reduced reads and improved on LRU, but remained slower than upstream. Lower process working set is not a total-RAM guarantee. [All trials, cache budgets, memory trade-offs and refusals](docs/BENCHMARKS.md#e4-4-actual-nvme-expert-inference-29-november-2026). The new Windows expert-streaming prototype preserves tokens/logits in a two-token OLMoE smoke, but is much slower (0.066 tok/s); its explicit cache bound is not a total-RAM bound. See [the measured result and limitations](docs/BENCHMARKS.md#e4-1-native-demand-streaming-correctness-smoke-29-november-2026).
That smoke test covered the workstation only. The separate [ATLAS study](research/atlas/adaptive-residency/RESEARCH_REPORT.md) reports server measurements.

CSV attachment follow-up: exact file summaries and clearer prompt placement improve grounding on a synthetic paired CPU trial, but the 0.5B model still invents details and the 4B model still makes an interpretive error. [Complete answers, corrected smoke-check interpretation and limitations](docs/BENCHMARK_REPORT.md#attachment-analysis-follow-up-29-november-2026-americanew_york).

Assistant identity follow-up: the general chat now receives its Nexus identity, selected model and application capabilities. Qwen3 4B answers the three diagnostic questions correctly; 0.5B names itself and its model but still confuses the application developer with the model creator. [Raw answers, development iterations and limits](docs/BENCHMARK_REPORT.md#assistant-identity-follow-up-29-november-2026-americanew_york).

### Dense model: Qwen2.5-0.5B-Instruct Q4_K_M

Both builds use llama.cpp **b12774**, source commit `171527522610996f5f0acf12334e185156ca8f44`.
The official binary uses Clang 22.1.8; the local source build uses MSVC 19.50. Each result is the mean
± sample standard deviation of five runs, in tokens per second (higher is faster).

| CPU threads | Build | Prompt processing (512 tokens) | Generation (128 tokens) |
|---:|---|---:|---:|
| 8 | Official Clang | 834.63 ± 17.58 | 98.95 ± 0.49 |
| 8 | Source MSVC | 839.12 ± 14.10 | 108.58 ± 1.04 |
| 16 | Official Clang | 1035.65 ± 6.86 | 134.98 ± 0.83 |
| 16 | Source MSVC | 989.44 ± 5.30 | 123.64 ± 2.43 |

Command: `llama-bench -p 512 -n 128 -r 5 -lm mmap -fa auto -ngl 0`.
**Preliminary:** these single-session runs had background Nexus activity and two model downloads;
quiet-system replication is pending. Compiler and thread-count effects are not Nexus algorithm improvements.
Raw results: [official Clang](benchmarks/results/2026-11-28-22-21-20-e0-qwen05-official-clang.json),
[source MSVC](benchmarks/results/2026-11-28-22-21-47-e0-qwen05-source-msvc.json).

### MoE model: OLMoE-1B-7B-0924-Instruct Q4_K_M

Same upstream source, CPU MSVC build, **4 threads, 4096-token context, weight repacking off, 32 greedy
generated tokens**. Each prompt has three untraced/traced/untraced repetitions. Untraced throughput is the
median of the three bracket averages; traced throughput is the median of the three instrumented runs.

| Prompt | Untraced generation (tok/s) | With research tracing (tok/s) |
|---|---:|---:|
| Chat support | 25.57 | 18.77 |
| Python LRU coding | 25.53 | 18.90 |
| SQL code review | 24.97 | 18.27 |
| Long-context document Q&A | 20.74 | 15.94 |
| Logic reasoning | 25.65 | 18.68 |
| Train-speed reasoning | 25.65 | 18.48 |

All **18 repetitions** produced identical nonempty token streams. Traced-versus-untraced comparisons checked
**28,975,104 logit values with zero maximum absolute difference**. Full three-predictor instrumentation added
**36.97% median decode time**. This checks numerical preservation; it does not score answer quality.
Model verification warmed the file cache, and the workstation was shared. These short runs do not establish
cold-start, long-session or production performance.
[Raw timing and correctness report](benchmarks/results/2026-11-29-00-38-12-e2v3-fixed-tune.json).

### Prediction and simulation findings

On the tuning trace set, the P1 expert predictor achieved **88.64% precision and recall** when predicting
8 experts, and **96.51% recall / 64.34% precision** when predicting 12. It covers 15 of 16 layers.
After charging prediction and I/O costs, **all ten tuning-selected simulation configurations disabled
prediction**. High routing recall has not established a throughput benefit. The simulations assume hypothetical
1 GB/s and 3 GB/s SSDs; they are estimates. Held-out validation is now complete for eight unseen OLMoE prompts.
On the held-out set, P1 reaches **88.45% precision/recall at 8 predictions** and **96.52% recall / 64.34% precision at 12**. All 24 held-out repetitions preserve tokens and full-vocabulary logits exactly (**38,633,472 traced-versus-untraced values**). The tuning-selected policies still disable prediction. This validates these short OLMoE workloads, not other architectures or a native speedup.
[Held-out correctness report](benchmarks/results/2026-11-29-06-08-46-e2v3-fixed-heldout.json), [held-out predictor metrics](benchmarks/results/2026-11-29-e2v3-heldout-predictability.json).

See the [predictor report](benchmarks/results/2026-11-28-e2v3-predictability.json),
[1 GB/s simulation](benchmarks/results/2026-11-28-e3-v2-tuning-1000.json), and
[3 GB/s simulation](benchmarks/results/2026-11-28-e3-v2-tuning-3000.json).

After `npm ci`, reproduce the offline prediction and simulation analyses from the committed traces:

```bash
npm run research:reproduce
```

This requires no model download or GPU; it does not rerun native inference timing.
See the [acceptance benchmark report](docs/BENCHMARK_REPORT.md), [all benchmark results and limitations](docs/BENCHMARKS.md), and the
[measurement methodology](docs/research/METHODOLOGY.md) for model hashes, settings and reproduction details.

### Storage calibration

The original model volume is a Seagate USB HDD (`D:`, exFAT). A SHA-256-verified copy of OLMoE on the workstation's
WD PC SN740 NVMe SSD (`C:`, NTFS) was measured separately with random unbuffered reads, queue depth one and
three one-second trials per size. These are **storage throughput measurements, not inference speedups**.

| Read size | NVMe throughput (MB/s, mean ± sample SD) |
|---:|---:|
| 64 KiB | 587.7 ± 16.0 |
| 1.125 MiB | 2971.4 ± 24.0 |
| 4 MiB | 4014.0 ± 9.0 |

[Raw calibration](benchmarks/results/2026-11-29-e4-nvme-io.json). Using its fitted read timings, the simulator
selects prediction only at the 3 GB budget and estimates a 3.03% held-out time reduction versus the same policy
with prediction off. That small estimated benefit still needs native verification; see
[methodology and limits](docs/BENCHMARKS.md#e4-2-measured-nvme-calibration-and-policy-selection-29-november-2026).

### Application validation

The November 2026 local regression passed **206 tests across 37 files, with no skips**, including real PostgreSQL, CPU inference, browser coding with implementation/test context and LoRA checkpoint recovery. [Full validation evidence](benchmarks/results/2026-11-29-final-validation.json). The clean release at `b44716d` passed **54/54** local lifecycle and backup/restore checks using installed Nexus code, including restored scoped database access and revision-bound isolated test history ([raw report](benchmarks/results/2026-11-29-nexus-release-b44716d.json)).

A live GitHub run imported **251 files**, published one approved validation receipt to `main`, and verified its remote bytes in **7.117 seconds** ([raw report](benchmarks/results/2026-11-29T17-01-16-509Z-github-publication-acceptance.json)). A live approved MCP documentation search completed in **3.024 seconds** ([raw report](benchmarks/results/2026-11-29T17-10-27-622Z-mcp-smoke.json)); a separate real CPU browser planner also passed against an MCP server over TLS. These application checks do not establish native inference improvements or production acceptance on SERVER-OAH.

Memory candidate retrieval on a fixed **12-pair held-out fixture** measured **87.5% precision/recall** (7 true candidates, 1 false candidate). Conflict cues caught only **1 of 4** contradictions, so broader contradiction detection remains incomplete. [Raw scores and limits](benchmarks/results/2026-11-29T17-31-23-092Z-memory-semantic.json).

[Measured model selection](docs/EVALUATION.md) uses private completed checks and resource eligibility. In a paired two-model study, calibration selected 4B; on twelve separate final questions it scored **7/12 versus 2/12** for 0.5B in both trials. Five 4B answers contained correct arithmetic but violated the numeric-only format and remain failures. These small repeated fixtures do not establish broad reasoning reliability. [Raw selection and answers](benchmarks/results/2026-11-29T23-00-07-952Z-paired-routing.json).

[Measured CPU tuning](docs/CPU_TUNING.md) now compares real thread-count performance in System Settings, with reviewed apply and undo. The Qwen2.5 0.5B probe measured 70.90 tokens/s at four threads, 41.05 at two, and 28.11 at one, recommending the current four-thread setting. All twelve sample outputs matched. These are upstream tuning measurements, not an original engine speedup. [Raw data](benchmarks/results/2026-11-29T18-05-55-140Z-cpu-tuning.json).

Domain fine-tuning on a fixed synthetic support-policy fixture improved held-out exact answers from **0/16 to 12/16**, while general controls regressed from **8/8 to 2/8**. This adapter is unsuitable as a general replacement. [Raw answers and losses](benchmarks/results/2026-11-29T18-17-10-737Z-domain-training.json); [method and limits](docs/TRAINING.md#domain-adaptation-experiment-29-november-2026).

[Private adapter evaluation](docs/TRAINING.md#private-candidates-and-approval-evidence) now compares trained candidates before approval and shows individual regressions. Re-evaluating the retained adapter reproduced six lost general checks; approval without acknowledgment was refused, and the candidate remained unapproved. [Raw evidence](benchmarks/results/2026-11-29T18-35-05-018Z-adapter-review.json).

### Latency, concurrency and advisory memory

With two CPU worker slots and a warm repeated prompt, **21/21 requests** completed over three rounds. Mean first-token latency was **17.4 ms, 49.2 ms and 1,049.5 ms** at concurrency 1, 2 and 4; aggregate output throughput was **67.5, 121.8 and 124.9 tokens/s**. First-token latency includes queue wait. These are application/upstream observations on a shared workstation, not an HTTP load test or an original engine improvement. [Raw requests](benchmarks/results/2026-11-29T23-08-49-735Z-concurrent-inference.json); [method, dispersion and memory](docs/BENCHMARKS.md#streamed-latency-and-concurrency-29-november-2026).

A separate 4B advisory memory study matched **34/48** four-class labels, with **52.17% conflict precision** and **100% recall** on six unique conflicts tested in both orders. Ambiguous-context cases caused false alarms. All original memories remained unchanged; comparison requires human review and does not automatically create trusted facts. General contradiction detection remains incomplete. [Every comparison and error](benchmarks/results/2026-11-29T22-51-51-200Z-memory-comparison.json).

The composed agent studies remain a negative result: the original inventory/pricing study and a separate targeted follow-up each scored **0/6** verified tasks. Database access and specialist calls worked in the follow-up, but final reasoning, arithmetic evidence and formatting still failed. The coordinator now preserves complete evidence, respects published specialist limits and identifies truncated replies. These safeguards do not establish general autonomous reliability. [Both studies and scoring correction](docs/EVALUATION.md#bounded-specialist-delegation).

### GPU training and coding quality

Six actual Qwen2.5 0.5B CUDA training trials on the RTX 5080 compared domain-only adapters with replay plus frozen-base KL retention. Across three seeds, domain-only scored **3-6/16** domain answers and **3-10/16** general controls; replay scored **0-8/16** and **0-14/16**. The base scored **0/16** and **16/16**; actual policy retrieval scored **11/16** and **16/16**. None of the adapters preserved all controls, so none was published. [All trials and negative results](benchmarks/results/2026-11-29T21-03-27-551Z-retention-training.json); [protocol and uncertainty](docs/BENCHMARKS.md#gpu-replay-and-retention-study-29-november-2026).

The same six-trial study now completes real **Qwen3 4B Instruct 2507** training and CPU adapter inference. Replay plus KL scored **16/16 domain answers and 16/16 general controls in all three seeds**. Domain-only scored 14/16, 16/16 and 16/16, losing one control in the first seed. The base scored 0/16 domain; retrieval scored 15/16 while preserving all controls. This is useful adaptation on a small synthetic policy fixture, not proof of general retention. Every candidate remains private and unapproved. [All six trials](benchmarks/results/2026-11-29T21-42-58-633Z-retention-training.json); [settings, memory, dispersion and limits](docs/BENCHMARKS.md#larger-model-training-and-retention-29-november-2026).

The six-task CPU coding study scored **0/6 with Qwen2.5 0.5B** and **6/6 with Qwen3 4B Instruct 2507**, including a two-file change and separate held-out tests. Earlier 4B runs exposed memory admission failures; idle-worker reclamation resolved them while preserving active requests and memory reserves. This is a small synthetic fixture, not broad coding acceptance. [0.5B results](benchmarks/results/2026-11-29T21-11-19-107Z-verified-debugging.json); [4B results](benchmarks/results/2026-11-29T21-32-55-782Z-verified-debugging.json); [protocol and earlier failures](docs/BENCHMARKS.md#larger-model-coding-and-memory-admission-29-november-2026).

## Develop

Requirements: Node.js >=22.13, PostgreSQL binaries (18 used in tests), and Microsoft Edge for browser tests.
Set `NXLLM_TEST_PG_BIN` if PostgreSQL is installed outside `C:/Program Files/PostgreSQL/18/bin`.
Tests create a disposable cluster and never use a production DATABASE_URL.

```bash
npm ci
npm run build
npm test
npm run nexus:preflight
npm run dev
```

On the development workstation, `npm run dev` creates a private PostgreSQL cluster and complete ignored
configuration with generated credentials. If `.env` already exists it is preserved and the development
configuration is written to `.env.development.local`. It never installs a service on SERVER-OAH.
Open http://127.0.0.1:8787 and use the setup code in the local application logs. Model weights remain outside Git.
Production consumes Nexus-injected environment variables; local configuration is not a production substitute.

## Licence

Apache License 2.0. Free for personal and commercial use. Models and the inference engine binaries are downloaded
separately and keep their own licences (see [LICENSE_REGISTRY](docs/LICENSE_REGISTRY.md)).
