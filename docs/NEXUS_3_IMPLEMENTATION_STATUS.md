# NEXUS 3.0 implementation status

## Phase 10 audit · 31 December 2026

Phase 9 base revision `18758eb` was inspected before extending the database. A 688-test pre-change baseline passed. The Phase 8 local evidence audit rechecked 17 runs, 314 optimizer steps and two cycles. The independent Phase 9 audit recalculated the genuine rejection and inspected 15 controlled checks. The new work adds migration 028, explicit owner control, event delivery, campaign scheduling, candidate links, health, reporting and isolated backup restoration. Full acceptance is open.

| Phase | Implemented and independently verified in the development environment | Limited, incomplete or awaiting acceptance |
| --- | --- | --- |
| [1](PHASE_1_ACCEPTANCE.md) | Local evaluation, scoring and protected content checks. Existing Laboratory and paired analysis retained. | Full fresh 1,000-case benchmark on each target model and owner-reviewed representativeness pending. |
| [2](PHASE_2_ACCEPTANCE.md) | Routing, scoped tools, explicit override, worker admission and branch evidence. Corrected explicit R routing. | Routing optimality for new installed models requires representative comparisons. |
| [3](PHASE_3_ACCEPTANCE.md) | Controlled premise correction, independent calculation, verified exports, source conflicts and task validation. | General fact checking and arbitrary reasoning remain bounded by tools and model behavior. |
| [4](PHASE_4_ACCEPTANCE.md) | Preferences, cross-thread recall, historical decisions, corrections, revocation, semantic recall and scoped deletion tests. | Long-term real-user accuracy, multilingual entity disambiguation and backup erasure need review. |
| [5](PHASE_5_ACCEPTANCE.md) | Durable tasks, real interruption, approval boundaries, reported artifacts and local test repair. | External side-effect reconciliation and device-only continuity require the client. |
| [6](PHASE_6_ACCEPTANCE.md) | Authorized event capture, supported synthetic errors, root-cause classification and priority evidence. | Observations are not causal proof. Owner must review real data and retention. |
| [7](PHASE_7_ACCEPTANCE.md) | Six real practice sessions, independent grading, targeted weakness and approved example export. | Finite subject library and controlled evidence. Open-ended autonomous research remains partial. |
| [8](PHASE_8_ACCEPTANCE.md) | Real CPU and CUDA LoRA, checkpoint and adapter verification, signed-off example controls, continuation and experimental packed INT4 evidence. | CPU training of Qwen3 4B and standard NF4 are unsupported. Unavailable original weights block untested model variants. |
| [9](PHASE_9_ACCEPTANCE.md) | Real paired comparison, rejected candidate, retention, controlled deployment and rollback probes. | No qualified new general champion. Live rollout and large independent panels need owner acceptance. |
| [10](PHASE_10_ACCEPTANCE.md) | An opt-in cross-service manager, owner UI, multilingual controls, scheduling, honest outcomes, durable stops and isolated restoration. | [Operational gaps](NEXUS_3_KNOWN_LIMITATIONS.md) and [release decisions](NEXUS_3_RELEASE_READINESS.md) apply. |

See [architecture](NEXUS_3_ARCHITECTURE.md), [evidence](NEXUS_3_FINAL_ACCEPTANCE.md) and [outstanding acceptance](NEXUS_3_RELEASE_READINESS.md). Earlier sections below are historical records.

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

Phase 1 ended at `ab700bb`. It left automatic routing unchanged.

## Phase 2 implementation record · 30 December 2026

The pre-change audit verified 40 Quick responses, 100 Standard responses, six Custom responses, 40 adapter responses, Comprehensive aggregates and the recorded workflow and advisory checks. Fifteen pre-change regression tests passed. These historical files do not count as new live evidence. The runtime identity field required for configuration-sensitive comparisons was missing and is now collected on new observations.

| Area | Audited behavior and change |
| --- | --- |
| Legacy selection | `workspaceChoice` used active capacity, warmth and a narrow legacy pairwise check. The new per-request service ranks models after policy and resource admission. Explicit evaluation routes remain separate. |
| Database | `pg_021_orchestration.sql` appends personal policies and tenant-scoped decisions with cascading ownership and conversation references. No changes to old observations or model weights. |
| Server | `context.ts`, `modules/orchestration/`, `modules/chat/index.ts`, `modules/agents/index.ts`, `modules/skills/index.ts`, `modules/engine/workers.ts` and `modules/evaluation/measure.ts` connect routing to the existing engine, skills, memory, knowledge, sandbox and evidence. |
| HTTP | `http/routes/routing.ts`, `studio-chat.ts` and `gateway.ts` support policies, inspection, replay, feedback, optional routing modes and final execution summaries. |
| Studio | `routing.tsx`, `main.tsx`, `projects.tsx` and `workspace.css` add mode and preference controls, profile inspection and a project allowlist. |
| Desktop and VS Code | The shared `conversation.cjs`, client controllers, HTML and renderers carry mode preferences and summaries. Server publication remains separate. |
| Verification | See [acceptance](PHASE_2_ACCEPTANCE.md) and [benchmarks](ROUTING_EVALUATION.md). Phase 3 progress appears below. |

## Phase 3 implementation record · 30 December 2026

| Area | Local evidence |
| --- | --- |
| Reasoning | The [controller and execution graph](ADVANCED_REASONING.md) extend adaptive routes, skill scopes and existing owner policies. No database migration or new inference service. |
| Independent checks | [Calculation, code, data and comparison methods](VERIFICATION_ENGINE.md), [source handling](CLAIM_EVIDENCE_MANAGEMENT.md) and [bounded recovery](SELF_CORRECTION.md). |
| Experience | Studio, eligible editor/API streams, Desktop and VS Code receive summary metadata. Saved decisions respect routing history. Personal data stays outside automatic training. |
| Evaluation | [Paired CPU workloads](REASONING_PERFORMANCE.md) and [required scenarios](PHASE_3_ACCEPTANCE.md). Broad generalization and unrestricted task completion remain unproven. |
| Release gate | Local validation only. No deployment, weights, installer release or progression to Phase 4. |

## Phase 4 implementation record · 31 December 2026

| Area | Evidence |
| --- | --- |
| Before | Existing pg_021 owner scopes, full text, local vector search, approval and semantic review. The [baseline](MEMORY_BENCHMARKS.md) recorded poor contextual precision and no general effective-time model. |
| Storage | [Architecture and rollback](MEMORY_ARCHITECTURE.md) cover pg_022_memory, revision tracking, temporal relationships, origins, grants, owner schedules and a separate opt-in candidate interface. |
| Product | The [Memory Center](PERSONAL_INTELLIGENCE.md) includes 13 sections. Studio supports saved preferences, corrections, goals, temporary chat and optional local proposals. Editor and desktop clients share scoped local notebook behavior. |
| Evidence | [Acceptance register](PHASE_4_ACCEPTANCE.md) covers 20 scenarios, benchmark comparisons, local CPU inference, browser captures, restart and offline migration. |
| Release gate | Local validation only. Packaged-client and independent-history validation, extended schedule testing and destination machine acceptance remain open. No weight updates or production deployment in that phase. |

## Phase 5 · 31 December 2026

[Autonomous execution](AUTONOMOUS_EXECUTION.md) extends the existing Automation and Jobs services with versioned graphs, a Task Center, owner policies, explicit client links, scheduled work, recovery, and checked deliverables. The reversible migration is `pg_023_assignments`. See [measured acceptance](PHASE_5_ACCEPTANCE.md) for the 200-case laboratory, runtime trials, process termination drill and remaining release gates. Local implementation only.

## Phase 6 · 31 December 2026

[Experience intelligence](EXPERIENCE_INTELLIGENCE.md) adds opt-in event collection, correction checks, evidence profiles, diagnostic review, curriculum proposals and restricted local candidate preparation. The reversible migration is `pg_024_learning`. The [acceptance register](PHASE_6_ACCEPTANCE.md) records the laboratory, local inference, data-volume trials, browser checks and limitations. No training or production deployment occurred. Phase 7 was outside that change.

## Phase 7 · 31 December 2026

[Autonomous learning](AUTONOMOUS_LEARNING.md) adds an approval-based Learning Academy in Studio. It reuses existing scheduling, knowledge, evaluation, memory consent and isolated execution. See the [acceptance register](PHASE_7_ACCEPTANCE.md) for the migration, 1,000 exercise controls, genuine CPU attempts, negative outcomes, restart drill and limitations. Phase 7 is a local development implementation with open acceptance gates. Phase 8 was outside that change.

## Phase 8 · 31 December 2026

[Continuous training](CONTINUOUS_TRAINING.md) links approved personal Academy examples to persistent local PyTorch training, private GGUF export, isolated inference and independent answer comparisons. [The acceptance register](PHASE_8_ACCEPTANCE.md) records 17 completed runs, 314 optimizer steps, two scheduled cycles, regression and withdrawal evidence. Changes include PostgreSQL migration `pg_026_continuous`. No candidate has sufficient evidence for promotion. The branch is local development work with open gates. Phase 9 follows below.

## Phase 9 · 31 December 2026

[Model evolution](MODEL_EVOLUTION.md) adds PostgreSQL migration `pg_027_evolution`, an owner-only Studio center, resumable comparisons, paired evidence, shadow review, staged routing, generation history and automatic recovery. The genuine Qwen2.5 test adapter failed its primary floor. The [acceptance register](PHASE_9_ACCEPTANCE.md) separates this outcome from synthetic software qualification and real local deployment probes. The controlled tests recovered both a missing adapter and verified quality degradation. No live changes were deployed. Production approval remains open.
