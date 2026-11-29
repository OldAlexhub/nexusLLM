# Nexus LLM Roadmap

**Priority:** recover PostgreSQL and a usable Studio, verify production inference, then complete intelligence capabilities and native optimization.
The native **Nexus Adaptive Inference Engine** is the foundation; everything else is built on it.

Status words follow [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md): *Planned · In progress · Implemented ·
Tested · Experimental · Blocked*.

## Track R — Native inference research (foundation)

Research question and success criteria: [research/METHODOLOGY.md](research/METHODOLOGY.md).
Prior art: [research/PRIOR_ART.md](research/PRIOR_ART.md).

| Stage | Goal | Exit criterion | Status |
|---|---|---|---|
| **E0** Prior art & baseline | Literature and repository review; reproducible benchmark tooling; strongest-upstream baselines | PRIOR_ART published; harness with preflight and abort; baselines for a dense model and Qwen3-30B-A3B across load modes, threads and budgets | In progress |
| **E1** Native runtime | Build llama.cpp/ggml from pinned source; native Nexus worker exposing internals; same platform API; isolated process | Our build passes upstream output equality with the same-toolchain baseline; platform e2e tests pass on the native worker | In progress (source build) |
| **E2** Instrumentation | Expert routing traces, tensor access order, per-layer compute time, disk access, residency, KV use, CPU and I/O stalls; instrumentation overhead measured separately | Trace datasets for ≥ 2 MoE architectures × 4 workloads; bottleneck report stating where time goes at 3 budgets | In progress (OLMoE v3 instrumentation; second architecture and constrained runs pending) |
| **E3** Offline simulation | Replay traces through LRU, LFU, frequency/recency/cost-aware, predictive, layer-aware, dense-first and hybrid policies; Belady upper bound | Simulator with tests; curves per model/workload; explicit decision of which policies are worth building | In progress (tested timing simulator; frozen policies validated on eight unseen OLMoE prompts) |
| **E4** Explicit weight streaming | Aligned unbuffered reads, async I/O, double buffering, bounded pools, tensor-level residency, compute/I-O overlap | Byte-identical output; fewer bytes read and/or lower latency than mmap and `dio` at the same budget | Experimental: bounded sync/async native demand cache and adaptive commitment; fixture validation passes; two-token synchronous OLMoE smoke; NVMe inference blocked by RAM, no upstream win |
| **E5** Adaptive memory controller | Allocate RAM across dense, attention, shared and routed experts, embeddings, KV and buffers by measured latency saved per byte | Beats the best static split at ≥ 2 budgets by more than noise | Experimental expert-cache headroom adjustment; full allocation and performance validation remain open |
| **E6** Predictive prefetch | Only where E2/E3 show predictability (e.g. next-layer gate lookahead); routing untouched; auto-disable when harmful | Measured precision/recall, useful vs wasted bytes, net latency gain | Experimental prediction evaluation; native prefetch gain unverified |
| **E7** Further optimisation | Expert-major layout, repacking, read amplification, adaptive KV, CPU speculative decoding, prompt processing, batching, prefix cache, thread allocation — **ordered by measured bottleneck** | Each item: a measured result, positive or negative | Planned |
| **E8** Autonomous tuning | Calibrate per hardware and model; store validated profiles; recommend settings automatically | Tuner finds a configuration within 5% of exhaustive search at a fraction of its cost | Planned |

Model plan: methodology on small models first (Qwen2.5-0.5B dense; a small MoE if needed for fast iteration),
then **Qwen3-30B-A3B Q4_K_M** (approved 2026-11-28; download and SHA-256 status in DEVELOPMENT_STATUS). gpt-oss-120b is **not** to be
downloaded until the owner approves it after the smaller-model results.

## Track I — AI intelligence capabilities

| Capability | Today | Next |
|---|---|---|
| Knowledge (RAG) | Tested e2e: PostgreSQL full-text + local vectors, citations, versioning, tenant isolation | PDF/DOCX/XLSX parsing and bounded private attachments tested; reranking and retrieval evaluation pending |
| Long-term memory | Private scopes, exact consolidation, opt-in reviewed suggestions and contradiction replacement tested | General semantic consolidation and retrieval quality evaluation |
| Reasoning | Profiles, budgets, bounded task planning and deterministic arithmetic tool | Broader verification and measured reasoning quality |
| Coding | Private source snapshots, JS/TS/JSON syntax and symbol/import indexing, bounded AI correction, explicit patch review and real Git patch validation | Sandboxed project test execution and remote Git integration |
| Training | Tested CPU LoRA on pinned Qwen2.5 0.5B: real parameter updates, held-out loss, checkpoint recovery and approved GGUF adapter inference | Broader supported architectures, GPU/QLoRA workers and domain-quality studies |
| Evaluation | Saved expected-answer suites, two-target comparisons, persisted pass/fail evidence and browser-tested real inference | Semantic grading, broader task suites and controlled quality studies |
| Agents | Bounded tasks, selected private HTTPS read APIs, approval gates, schedules and checkpoint recovery tested | MCP, direct database integrations, broader collaboration and retrieval/verification quality evaluation |
| Intelligent model selection | Default = largest model that fits | Route by measured task accuracy × speed from Evaluation |

## Track U — Product usability

React Studio now connects setup, chat, models, projects, knowledge, memory, specialists, keys, clients, activity
and diagnostics to the backend. Browser tests exercise setup, document indexing, publication and real streamed CPU
inference. Agents and automations have a working builder and local CPU/tool execution tests. Training and Evaluation now have working browser screens; CPU LoRA, checkpoint recovery, approved adapter inference and real answer evaluation have local tests.
The administrative assistant provides measured checks and local AI explanations in System Settings. Coding and private attachments have browser acceptance tests. Reviewed CPU configuration and undo now work through the browser. Next: measured automatic tuning, richer source workflows and production validation.

## Track N — Nexus compatibility

| Item | Status |
|---|---|
| Source-level compatibility report | Done ([NEXUS_COMPATIBILITY.md](NEXUS_COMPATIBILITY.md)) |
| Nexus's own analyzer on this repository | **Tested: 15/15 checks pass** (`npm run nexus:preflight`) |
| Release simulation (copy rules, `npm ci --include=dev`, build, isolated env, health, forced kill, overlap, rollback) | 31/31 passed at eb45949 with PostgreSQL, Studio, coding snapshots, encrypted API configuration, guided resource settings/undo and a separate-database restore; earlier SQLite evidence remains historical |
| Deploy from clean checkout only (Nexus copies `.nxllm-dev/` otherwise) | Tested: preflight warns |
| Native engine distribution (prebuilt, checksum-pinned, like the llama.cpp releases) | Planned with E1 |
| Live deployment on a Nexus host | Owner will deploy from `main` after implementation and validation |

## Track S — Security & reliability

Done and tested: scrypt, TOTP, sessions with CSRF header, API-key lifecycle, tenant isolation (unit and e2e),
hash-chained audit, rate limits, login throttling, private-by-default management surface. Next: security test
suite (cross-tenant fuzzing of every route), dependency vulnerability scan, untrusted-code sandbox (required before
coding agents execute anything), backup/restore drill through Nexus.

## Explicitly deferred

* Large-model downloads beyond Qwen3-30B-A3B (owner approval required).
* Any modification of Smart Windows Server Platform or its services.
* Production deployment and server administration are handled by the owner.
