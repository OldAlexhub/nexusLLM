# Autonomous learning in NEXUS 3.0

Phase 7 adds bounded local study under explicit owner authorization. [Acceptance evidence and open work](PHASE_7_ACCEPTANCE.md) describe the tested envelope. No parameter update, promotion, remote publication, paid inference, distributed service or production deployment is part of this phase.

## Integration audit

At `3530dc8` the seven selected Phase 1–6 suites passed 60 checks in 38.57 seconds. They covered laboratory verification, routing, advanced reasoning, memory continuity, assignments, learning and Studio review. Phase 6 already supplied owner scopes, statistical profiles and numeric correction candidates. It lacked an executable study loop. Phase 5 already had time windows, model admission and restartable jobs. The existing knowledge index and research skill already had permission boundaries. Training Center is intentionally idle.

```mermaid
flowchart TD
 A[Learning Center or /study] --> B[Scope and source checks]
 W[Phase 6 profiles] --> B
 B --> C[Versioned curriculum draft]
 C -->|owner approval| D[Automation leader and Jobs]
 D --> E[Assignment rules and resource holds]
 E --> F[Approved readings or original study cards]
 F --> G[New exercise]
 G --> H[Fresh local chat lease]
 H --> I[Independent verifier]
 I --> J[Atomic attempt and Phase 6 evidence]
 J -->|next case or delayed review| D
 J --> K[Studio and morning briefing]
 J --> L[Human review and private export]
```

## Data structures

Apply `pg_025_academy` through the standard server migration runner. No older migration checksum changes. `academy_studies` references the exact learning settings key of tenant, user and project or personal scope. Its JSONB checkpoint contains plan lineage, model ID and digest, budget counters, stage, reading, difficulty and review index. SQL columns hold the current job, due time and status. `academy_attempts` has unique study/ordinal and study/prompt digest constraints. Its JSONB records both submission and checked result. `learning_events.study_id` ties operational observations to study deletion. `academy_screenings` stores rejected source digests and reasons for up to 30 days. `academy_manifests` stores export metadata. The consent trigger withdraws candidate decisions and clears manifests. Stop writers and back up before `scripts/rollback-phase7.sql`. It deliberately removes Academy records. Older downgrade drills run it first.

## Implementation map

Server changes live in `apps/server/src/modules/academy`, the new migration, `context.ts`, HTTP registration and Studio routes, Automation, Jobs, evaluation SQL worker and Learning. Studio extends `learning-center.tsx`, `main.tsx` and `task-center.tsx` with `academy.tsx` and `academy.css`. Tests and measured output are in `tests/unit/academy.test.ts`, `tests/integration/academy.browser.test.ts` and `benchmarks/academy` plus `benchmarks/results/academy-*`. Phase 5/6 benchmark rollback sequences include the new migration. The Git commit is the complete file inventory.

## Operating guide

See [Academy](LEARNING_ACADEMY.md), [curriculum](CURRICULUM_ENGINE.md), [reading](KNOWLEDGE_ACQUISITION.md), [research](AUTONOMOUS_RESEARCH.md), [generation](EXERCISE_GENERATION.md), [labs](PRACTICE_LABORATORIES.md), [grading](INDEPENDENT_GRADING.md), [review intervals](RETENTION_AND_TRANSFER.md), [export contract](SYNTHETIC_TRAINING_DATA.md), [scheduling](LEARNING_SCHEDULER.md) and [guardrails](LEARNING_GUARDRAILS.md).
