# NEXUS 3.0 implementation status

## Pre-change audit · eab7534 · 30 December 2026

- PostgreSQL migrations through pg_019 applied by checksum. pg_007 stores owner-scoped suites as JSON text plus SHA-256 and runs as target and result arrays. A partial unique index permits one active run per owner. Preserve these tables, IDs, foreign keys and role boundaries.
- Evaluation in apps/server/src/modules/evaluation and the Studio evaluation routes both limit a suite to 20 cases and a comparison to two targets. The runner uses the resumable Jobs service, saves after each answer, skips existing target/case pairs and stops on any exception or a 600 s whole-run timeout. No pause, trials, per-case failure taxonomy or evidence intervals. Inference is seeded at 42 with a requested 512 tokens and zero temperature. Even base models use chat preparation.
- Legacy scoring has binary contains, whitespace/case-normalized exact, finite numeric with fixed tolerance, and canonical JSON equality. The Evaluation page in main.tsx supports JSON creation, models, LoRA, specialist drafts, cancellation, results and JSON download. It is also embedded in project pages.
- Existing workspaceChoice and selectMeasuredModel depend on legacy 4–20 case checks, unique base models, checksum validation, complete answers and RAM admission. Training Center adapter comparisons also read those arrays. New evidence must stay out of both paths. The model registry, verifiedIdentity, training.evaluationModel and worker pool already enforce model identities, adapter ownership and admission. Training JSONL previously checked duplicate prompts only inside the upload.
- Local llama.cpp streaming exposes token usage, timings and worker identity. The pool reports context, queue and cold load times. Existing chat preparation handles authorized memory and retrieval. The reasoning module has bounded arithmetic. The coding module runs JS/TS tests in QuickJS.
- Existing experiments include benchmarks/reasoning/evaluate-routing.mjs, paired-routing, CPU tuning, adapter review, retention and workspace auto selection. The 2026-11-29 routing report explicitly used one eligible model. Other dated results cover different workloads. None are a baseline score for a new library.
- Regression anchors include tests/unit/evaluation.test.ts, evaluation-routing.test.ts and tests/integration/evaluation-routing.browser.test.ts. Development assets include CPU llama.cpp b12774, Qwen2.5 0.5B, Qwen3 4B and OLMoE GGUF files. Presence alone is not acceptance evidence.

Implementation and outstanding verification are tracked in [the roadmap](NEXUS_3_ROADMAP.md) and [acceptance log](PHASE_1_ACCEPTANCE.md).

## Phase 1 implementation record

| Area | Changes |
| --- | --- |
| Database | pg_020 adds pack and revision metadata to evaluation_suites, configuration and summaries to evaluation_runs, a paused state, uniquely keyed observations and append-only attributed rubric reviews. Existing columns and IDs are retained. |
| Execution | The existing Evaluation service registers the laboratory in Jobs. Engine, model identity checks, adapter authorization, specialist policies, direct replies, memory and knowledge preparation, streaming and QuickJS are reused. A distinct worker identity supports explicit evaluation context lengths. |
| Measurement | evaluation/definition.ts, library.ts, protocol.ts, measure.ts, verify.ts, sql-worker.mjs, statistics.ts, weaknesses.ts, lab.ts and contamination.ts implement the protocol. scripts/build.mjs includes the SQL worker in local builds. |
| Isolation | Legacy evaluation, measured-routing and Training Center evidence queries exclude lab snapshots. Job listings and cancellation check ownership. Training checks protected overlap at three points. No approved adapter, model preference or project is modified by an evaluation. |
| Studio | studio-evaluation.ts adds authenticated administrator endpoints. main.tsx exposes laboratory.tsx and laboratory.css through Workspace tools. The browser shares the pure statistics and weakness calculations with the server. |
| Acceptance | tests/unit/laboratory.test.ts, tests/integration/laboratory.browser.test.ts and the lab scripts under benchmarks/reasoning exercise the implementation. Adapter checks share a retained, checksum-verified fixture with adapter-review.mjs. Data and screenshots are under benchmarks/results/phase1-*. |

No Phase 2 routing changes, automated learning, distributed execution or production rollout are included.
