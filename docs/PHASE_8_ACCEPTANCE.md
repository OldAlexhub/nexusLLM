# Phase 8 acceptance register

31 December 2026 · Branch `dev/nexus-3-phase-8-training` · Windows x64 development environment

**Technical lifecycle demonstrated. Scientific and operational sign-off open.** Seventeen completed local runs covered 314 actual optimizer steps. Two scheduled Academy cycles reached independent inference and evaluation. Neither cycle qualified for competition. Both were subsequently quarantined to test withdrawal. No deployed model, active adapter, user application or production database was changed.

## What changed

| Area | Implementation |
| --- | --- |
| Orchestration | [Architecture audit](TRAINING_ARCHITECTURE.md), `context.ts`, automation leader, `modules/training/continuous.ts` and `plan.ts`. Six execution modes use existing durable Jobs. |
| Persistence | `pg_026_continuous.sql` adds program, snapshot, membership, trial, archive and transfer records. [Rollback](../scripts/rollback-phase8.sql) protects against exposing research runs to legacy approval. Earlier migration drills include the new dependency. |
| Execution | Training service, `training-worker.py`, contamination checks and `integrity.ts`. [Supported hosts and dependencies](TRAINING_COMPATIBILITY.md). |
| Evaluation | `assessment.ts`, held-out loss, strict paired answers and separate loss-of-capability checks. [Results](TRAINING_EXPERIMENTS.md). |
| Controls | Studio training routes, `continuous.tsx`, `continuous.css` and main Training Center. [Operator guide](CONTINUOUS_TRAINING.md). |
| Test and evidence | [Training scripts](../benchmarks/training), [shared synthetic fixtures](../benchmarks/reasoning/retention-cases.mjs), [unit](../tests/unit/continuous.test.ts), [database](../tests/integration/continuous.test.ts) and [browser](../tests/integration/continuous.browser.test.ts) checks. |

## Reproducible technical demonstration

The [second scheduled run](../benchmarks/results/phase8-cycle-repeat.json) contains a complete synthetic trace including the checkpoint manifest, source membership, exact configuration, losses and inference outputs. The [first cycle](../benchmarks/results/phase8-cycle.json) records the earlier negative result. [A–I](../benchmarks/results/phase8-experiments.json) provides additional controlled trials. See [reproduction instructions](TRAINING_EXPERIMENTS.md#reproduction) for commands and local artifact paths.

| Field | Second cycle |
| --- | --- |
| Run / job | `train_01mb674cgr6qpsa1wsjkwr` / `job_01mb674cj4gx334wv7m0ss` |
| Original | Qwen2.5 0.5B Instruct revision `c89bee90d9f811437d9735454613c35b4a3c4dc8` |
| Inference deployment | Q4_K_M SHA-256 `74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db` |
| Dataset SHA-256 | `61de36f367e06467d2f85702497b9464d2c1ce16d782eaf2abe7f2cd045343e2` |
| Method | CUDA BF16 + FP32 LoRA, query and value rank 4, alpha 8, seed 42, AdamW at .0003. Six training and two validation examples. |
| Trainable parameters | 270,336, or 0.05472% of 494,032,768 base parameters |
| Initial / final | `21a99e3f0c62aa7136bc3b4e7e2287e0b011be6d625b184f2585ba34bbd324d7` → `be10dce3a4427beef1a043588a12f003b0e7ab7c140bfcfee3ff4a11551f4401` |
| Frozen parameters | Unchanged before and after, `3c21f2815ec1054e8036d7491429a921249eb60aabd2b1510ae7379e06af849f` |
| Learning | 12 updates, total endpoint L2 change 0.95092, 708 training tokens. First and last training loss 2.59457 and 0.57896. Validation 0.68969 → 0.34138. |
| Resources | 2.55 seconds measured loop, about 2,234 MiB process RSS peak and 1,472 MiB PyTorch reserved VRAM. Includes neither scheduling delay nor full process startup. |
| Checkpoint SHA-256 | `0be9c7261c221efa25920854d6dfdec125562a40c9ba72e3ebc62bafc9bfb535` at step 12 |
| GGUF SHA-256 | `3980699135e551d1be8babeedf134368c7f5d5ad1fead27b11931ebc0f2b045e` |
| Clean inference | 16 paired cases, target 0 → 1 of 4, transfer 0 → 0 of 4, retention 6 → 7 of 8. Preliminary only. |

The worker's hash and version are recorded per run. The [local audit](../benchmarks/training/audit.mjs) independently reread all 17 private dataset files, adapter files, checkpoints, optimizer snapshots and measured histories. Large binaries remain outside Git. Disposable database IDs in these reports are evidence from isolated tests.

## Acceptance checks

| # | Result and evidence |
| --- | --- |
| 1 | Passed. Fingerprints changed, every recorded update was nonzero and frozen digests matched. |
| 2 | Passed. Python exited before independent llama.cpp loading. Artifact bytes were checked again in the audit. |
| 3 | Passed. NEXUS owner-scoped evaluation paired the base and each candidate with deterministic prompts. |
| 4 | Passed. Interrupted A resumed from step 2 and finished at step 8. The repeated GGUF and final tensor fingerprints matched. |
| 5 | Passed. Empty responses and nonalternating chat histories fail ingestion. |
| 6 | Passed. Protected laboratory prompts failed in the prompt, rejection and previous-turn fields. |
| 7 | Passed for detection. B and I lost previously passing controls. The automated gate rejects any lost check. Stored candidate results never activate a model. |
| 8 | Passed controlled planner tests for incompatible CPU, INT4 and inference-only combinations. Actual constrained jobs also waited for memory. |
| 9 | Passed. [Fault injection](../benchmarks/results/phase8-instability.json) stopped at update 3 and verified both files from step 2. |
| 10 | Passed. Patience 2, interval 2 and deliberately large minimum delta stopped at step 6. Export restored step 2. |
| 11 | Passed. The authorized program initially had insufficient evidence. After Academy approval it admitted a snapshot automatically. |
| 12 | Mixed. Cold interactive admission refused once under pressure. [Warm interactive probes](../benchmarks/results/phase8-search.json) answered correctly in 455 and 284 ms while each training run was still running. |
| 13 | Passed personal scope. Cross-owner dataset and adapter access failed. No shared or project adapter rollout. |
| 14 | Passed. The snapshot points to each study and reviewed ordinal, training config, deployment hash and original revision. E also matched its parent fingerprint. |
| 15 | Passed for reviewed source withdrawal. Both J drills invalidated an approved source and confirmed reuse was forbidden. The database test also checks inherited quarantine. |
| 16 | Passed within this environment. A matched its deterministic repeat, and [H repeated](../benchmarks/results/phase8-verification.json) with identical adapter bytes. Across-device determinism is unverified. |
| 17 | Passed measurement. B and G show different domain behavior. E is an interesting follow-up, with limited sample size and no independent replication of the domain effect. |
| 18 | Passed two shortened UTC window drills. No overnight endurance claim. |
| 19 | Passed locally. Default chat identity remained unchanged and no approved adapter appeared. Service and database both refused research activation. |
| 20 | Passed the technical path twice, from nine synthetic corrections to diagnosis, independently graded practice, reviewed snapshot, real training, checkpoint, reload, paired tests, registry and factual report. The fixture explicitly approved practice. No broad intelligence improvement was demonstrated. |

## Engineering checks

- Baseline before changes passed 330 tests. The wider regression command ran the unit directory and selected Studio, Academy, memory, evaluation, automation, desktop and VS Code integration tests. **666 tests in 65 files passed**. The final focused UI, planner and database run passed all six tests, including the additional quarantine assertions. These counts overlap.
- `npm.cmd run typecheck` and `npm.cmd run build` passed. Vite warned that the main Studio bundle exceeded its default 500 kB chunk warning threshold.
- The authenticated Edge test rendered desktop and narrow layouts. See [overview](images/training/overview.png), [experiment setup](images/training/experiment.png) and [mobile](images/training/mobile.png). These are from an isolated account. The automated UI test did not launch an optimizer from the browser.

## Open gates and Phase 9 boundary

No candidate is recommended for promotion. The strongest follow-up is E, whose single controlled run retained 15/16 general checks while scoring 4/16 on policy and 7/8 on math. The sample is small, the policies are synthetic and the two scheduled snapshots had narrow validation coverage. Use more seeds, compare retrieval, evaluate unseen tasks and require sustained retention. For arithmetic prefer deterministic tools.

The handoff consists of an owned run ID, adapter and foundation hashes, dataset ancestry, optimizer settings, evaluation partitions, per-answer regressions, costs and withdrawal state. Any future competition must revalidate scope, permissions, artifact integrity and independent assessments. This branch introduces no competition service or promotion path.

Remaining validation includes full-night endurance, a second physical host, newly trained larger bases, multilingual and programming studies, broader multi-user authorization, safe cross-host execution, exact storage accounting, sustained contention, scheduled interruption and more extensive search. Current programs automate personal synthetic examples only. Imports remain quarantined. The reports cover recent history and preliminary comparisons. There is no formal statistically powered ranking, universal protection against semantic overlap, or evidence of human-level general improvement.
