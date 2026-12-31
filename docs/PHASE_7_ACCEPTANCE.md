# Phase 7 acceptance register

31 December 2026 · Development checkout based on `3530dc8` · **Bounded implementation, sign-off open**

[Architecture, file map and schema](AUTONOMOUS_LEARNING.md) · [Operating guide](LEARNING_ACADEMY.md) · [Roadmap](NEXUS_3_ROADMAP.md)

## Findings

The owner can approve a scoped plan, leave Studio, return to real submissions and review a synthetic export. The existing model registry, research and document services, protected-content filter, Automation leader, Jobs workers, resource holds and Phase 6 evidence remain authoritative. The migration is `pg_025_academy.sql`. The [downgrade](../scripts/rollback-phase7.sql) and reapplication ran in an isolated database. The previous seven-suite baseline was 60/60.

### Local inference

Two initial runs and two follow-ups used the installed llama.cpp CPU server, one chat slot, four threads, a 2,048-token context, fresh messages and temperature zero. Numbers below count exact task successes. Some incorrect submissions contained the correct number plus disallowed prose. Only the five percentage cases, three Python tasks and three document tasks in each run are included. The restart drill and validator controls are separate.

| Run and evidence | Percentage | Python | Reading and contract | Total submissions correct | Inference and preparation | Active study time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Qwen2.5 0.5B initial](../benchmarks/results/academy-live.json) | 2/5 | 1/3 | 0/3 | 3/11 | 4.55 s | 36.33 s |
| [Qwen3 4B initial](../benchmarks/results/academy-4b.json) | 4/5 | 3/3 | 0/3 | 7/11 | 15.87 s | 61.48 s |
| [Qwen2.5 0.5B follow-up](../benchmarks/results/academy-checked-live.json) | 1/5 | 1/3 | 1/3 | 3/11 | 4.99 s | 40.03 s |
| [Qwen3 4B follow-up](../benchmarks/results/academy-checked-4b.json) | 4/5 | 3/3 | 2/3 | 9/11 | 19.92 s | 67.43 s |

Every listed session reached its planned practice count, 44 submissions in 44 planned slots. The generated examples differed across sessions. The follow-ups also used a clearer definition question and verified model-file identity. The document task changed after both initial models copied whole sentences. The earlier artifacts retain their contemporaneous labels. In particular, a supplied second definition counted as closed in older runs. The current engine labels every supplied excerpt guided. Do not use that observation as unaided recall. These development observations do not constitute a paired model comparison or evidence of learning between runs.

The 4B follow-up passed 4/4 guided, 1/1 calculator-assisted, 3/3 closed and 1/3 transfer tasks. It returned a worked computation ending in the correct transit result where a single number was required. It gave the wrong amended fee on a fictional contract. Both models passed only the Python transfer task in each trial. No elapsed-day retention score exists. Tool-exam mode did not receive a separate live score. No case justifies expertise.

The follow-up 4B runtime snapshots recorded 138–190 MiB Node RSS and 1,511–3,156 MiB free host RAM. These exclude separate model and sandbox process RSS. The worker deferred Python practice when a memory reservation was unavailable. Three Python assignments consumed 51.2 active seconds including isolated validation. Five percentage tasks took 12.15 seconds. Capacity depends on the model, runtime and queue. CPU-only evidence on this host does not validate SERVER-OAH or GPU throughput. Across all four runs training-run count remained zero. Model file sizes and modification times stayed unchanged.

### Exercise and export quality

[1,000 reference-bearing exercises](../benchmarks/results/academy-practice.jsonl) · [Timing and counts](../benchmarks/results/academy-collection.json) · [Procedure](EXERCISE_GENERATION.md)

| Measure | Observation |
| --- | --- |
| Distribution | 100 unique prompts in each of ten labs, 13 families |
| Generation | 22 duplicate proposals discarded out of 1,022, about 2.15% |
| Reference and grading controls | 1,000/1,000 reference checks passed, zero positive rejections and zero negative full-credit acceptances on selected controls |
| Independent evidence boundary | 900 cases used the submission grader. The 100 statistical controls used a batched Python comparison. Literal slots and some structured keys share authored premises with the generator. No blind review of the corpus |
| Held-out screening | Zero flagged matches in the retained corpus. Two deliberately introduced exact and near protected source fixtures blocked. One additional instruction fixture blocked |
| Throughput | 232.997 seconds, 4.29 validated cases/s. JavaScript took 178.34 s and SQL 43.26 s. Peak benchmark process RSS 328,424 KiB |
| Source verification | Two original chapter spans present and checked per trial. Independent external publisher corroboration 0. No live remote source coverage claimed |
| Export | In each trial four reviewed math entries yielded one JSONL example after three near-duplicate removals, 75% excluded. No owner rejections in this synthetic fixture. One lesson digest and one family per manifest. Repeated export samples are not a combined balanced dataset |

The checked 4B sample assigns 23% of 10,700. Its approved preferred answer is 2,461. The [artifact](../benchmarks/results/academy-checked-4b.json) contains the exact JSONL, source digest, exercise ID, manifest and verifier version. No production data is included.

## Mandatory scenarios

| # | Evidence and disposition |
| --- | --- |
| 1 | Owner-directed Python plan, prerequisite, three genuine attempts per trial, hidden-vector execution, reports and synthetic decisions recorded. |
| 2 | Nine intentionally wrong synthetic conversations produced a supported Phase 6 percentage gap. The Academy selected it, ran fresh prompts and recorded tool and unaided outcomes. |
| 3 | Original handbook split into Vehicles and Duties chapters. The 4B follow-up extracted both definitions correctly. A separate integration test indexed and then unlinked a project document. |
| 4 | Unit cases altered answer keys. Null verification prevented promotion. |
| 5 | Correct and incorrect linear programs tested in isolated Python and QuickJS. Hidden vectors include zero and negative values. |
| 6 | Python and R calculated statistics on synthetic values and rejected a wrong result. This tests the execution path, not autonomous construction of an analysis program. |
| 7 | Disposable SQLite join and aggregate graded against an independent fold on two row variants. |
| 8 | Synthetic superseding clauses, exception and variable tier checked. Both models failed the final contract in both trials. |
| 9 | Egyptian Arabic and English authored slot controls ran. Subjective translation remains pending. Independent qualified linguistic review is outstanding. |
| 10 | Controlled outcomes at five starting levels tested evidence thresholds, advancement and regression. |
| 11 | [Recovery run](../benchmarks/results/academy-recovery.json) advanced queue time and issued a fresh fifth exercise. No long-term retention claim. |
| 12 | Retail-to-transit transfer used new numbers and wording. Raw outcomes are separate from assisted practice. Cross-family evidence remains limited. |
| 13 | Revalidation, sampling, local manifest, export, schema and digest reload succeeded. |
| 14 | The isolated protected pack rejected direct and similar content. Only reason, digest and time are logged. |
| 15 | Project lookup through personal scope and project export were denied. Revoking consent withdrew pending examples. |
| 16 | Closed and recreated application services against the same database after attempt one. Five unique ordinals and fingerprints remained. Abrupt power loss inside inference is untested. |
| 17 | A real interactive generation held the model slot. The next study step yielded without adding a submission. No mid-token preemption claim. |
| 18 | Controlled failure streaks caused simplification and a pause at five misses. Runtime retries and repeated prompt generation have finite limits. |
| 19 | Short UTC test windows exercised overnight admission and reading, practice, checks and reporting. The restarted study reached the real Task Center briefing. No unattended overnight endurance run. |
| 20 | The reactive sessions exercised selection, lesson acquisition, model submissions, verification, corrections, new prompts, transfer, owner-fixture review, export and reporting. The failed transfer results remain in the evidence. |

## Reproduction

Use Node 24, the repository dependencies, disposable PostgreSQL harness, installed Edge and the existing isolated science and CPU model assets. The scripts create temporary schemas and produce test evidence under `benchmarks/results`. Live prompts depend on study IDs. Replay individual cases using the recorded generator inputs. The collection uses deterministic seeds.

```powershell
npm.cmd run typecheck
npm.cmd run build
$env:NEXUS_CAPTURE = "1"
node scripts/test-postgres.mjs tests/unit/academy.test.ts tests/integration/academy.test.ts tests/integration/academy.browser.test.ts
node scripts/test-postgres.mjs --script --import tsx benchmarks/academy/collection.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/academy/recovery.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/academy/live.mjs
$env:NEXUS_LEARNING_MODEL = "Qwen3-4B-Instruct-2507-Q4_K_M.gguf"
node scripts/test-postgres.mjs --script --import tsx benchmarks/academy/live.mjs
```

The 312 Academy unit cases include 30 planning, 30 acquisition, 30 reconciliation, 40 generation, 40 grading, 25 difficulty, 20 remediation, 20 review, 20 transfer, 20 dataset, 15 contamination and 10 resource cases plus 12 additional topics and controls. The [Edge test](../tests/integration/academy.browser.test.ts) exercised authenticated plan creation, approval, pause, resume, Arabic revision, list and mobile layout. Screenshots cover [curriculum](images/academy/curriculum.png), [objective](images/academy/objective.png) and [mobile](images/academy/mobile.png).

### Regression evidence

The first broad development pass ran during model benchmarks. Two legacy diagnostic model-admission tests and one new format check failed. A focused rerun passed after freeing the model slot and fixing the format check. The subsequent broad run passed 658/659 checks across 61 files in 255.65 seconds. The existing workspace search assertion still saw four rows instead of one after rename within its polling deadline. The rebuilt focused run passed 339/339 in seven files, including the original rename assertion, all diagnostic tests, both Studio learning browser flows, scope isolation, learning integration and all Academy unit cases. The selections overlap. A completely green single-pass broad regression remains open. Type checking and build passed. Vite flagged a large Studio bundle.

```powershell
node scripts/test-postgres.mjs tests/unit tests/integration/orchestration.browser.test.ts tests/integration/evaluation-routing.browser.test.ts tests/integration/laboratory.browser.test.ts tests/integration/companion.test.ts tests/integration/workspace.browser.test.ts tests/integration/project-chat-layout.browser.test.ts tests/integration/vscode-sidebar.test.ts tests/integration/desktop-download.test.ts tests/integration/memory-center.browser.test.ts tests/integration/memory-continuity.test.ts tests/integration/memory-semantic.browser.test.ts tests/integration/task-center.browser.test.ts tests/integration/assignments.test.ts tests/integration/learning.test.ts tests/integration/learning-center.browser.test.ts tests/integration/academy.browser.test.ts
```

## Release checklist

- [x] Existing architecture audit, local implementation, isolated execution, durable checkpoints and reversible schema.
- [x] Exercise corpus, two genuine local model families, independent runtime fixtures, reviewed sample serialization and browser evidence.
- [ ] Broader applied curricula and independently authored hidden tests, expert Arabic evaluation, calibrated source credibility and live approved research.
- [ ] Real delayed retention, multi-week operation, progression calibration, workload contention under sustained load, second host and GPU validation.
- [ ] Cross-study semantic deduplication, representative replay mix, downstream revocation and independent validation of the [future importer contract](SYNTHETIC_TRAINING_DATA.md).

**Phase 8 is not ready to start.** Existing exports are for inspection. No training, promotion, production deployment or desktop update occurred.
