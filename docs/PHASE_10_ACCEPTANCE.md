# Phase 10 · Integration acceptance

31 December 2026 · Development workstation · Isolated PostgreSQL · Synthetic data

The real experiment ended in rejection. The previous route remained selected. No candidate received production traffic. The following evidence distinguishes actual execution from deliberate test inputs, simulations and owner decisions. See the [release gates](NEXUS_3_RELEASE_READINESS.md) and [test results](NEXUS_3_FINAL_ACCEPTANCE.md).

## Reproduction

Work in an isolated copy. Follow the [installation](NEXUS_3_INSTALLATION.md) and [training](TRAINING_COMPATIBILITY.md) guides. The [training fixture](../benchmarks/training/lab.mjs) expects the b12774 CPU llama.cpp runtime, Qwen2.5 0.5B Instruct Q4_K_M GGUF, verified original weights and the CUDA training runtime under the ignored development roots. Use the exact paths in the fixture. Review licenses and free storage first. A compatible GGUF alone cannot perform this experiment.

Run the offline audit before overwriting any evidence. The optional `--artifacts` flag checks locally retained bytes and requires the originating workstation or an authenticated copy of those files. Reruns create new IDs and replace the named result files. Save older evidence separately. Run from a clean development shell without a live database URL.

```powershell
node --import tsx benchmarks/lifecycle/audit.mjs
npm.cmd run build
node scripts/test-postgres.mjs tests/unit/lifecycle.test.ts tests/integration/lifecycle.test.ts tests/integration/lifecycle.browser.test.ts
node scripts/test-postgres.mjs --script --import tsx benchmarks/lifecycle/golden.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/evolution/governance.mjs --lifecycle
node scripts/test-postgres.mjs --script --import tsx benchmarks/tasks/crash.mjs --lifecycle
node scripts/test-postgres.mjs --script --import tsx benchmarks/tasks/acceptance.mjs --lifecycle
node scripts/test-postgres.mjs --script --import tsx benchmarks/lifecycle/operations.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/lifecycle/performance.mjs
node --import tsx benchmarks/lifecycle/audit.mjs --artifacts
node scripts/test-postgres.mjs --script --import tsx benchmarks/lifecycle/voice.mjs
npm.cmd run nexus:simulate -- --commit HEAD --phase10 --nexus "D:\My Projects\Smart Windows Server Platform" --studio-runtimes ".nxllm-dev/runtime"
```

Each command uses an independent disposable database. Keep the original development model and training files available. The golden script and governance drill share the candidate digest. They have separate tenants and test cases. A resource or runtime failure may leave a partial checkpoint. Inspect the exit status, evidence completeness and audit before interpreting results. The golden fixture asserts rejection for this small development panel. A changed outcome requires separate review.

## Golden trace

Open the [recorded run](../benchmarks/results/phase10-golden.json) and [driver](../benchmarks/lifecycle/golden.mjs). The driver calls real services, advances the manager explicitly and supplies controlled owner approvals for synthetic examples. It took 199,509 ms including 4,218 ms of fixture startup. This is a coordinated exercise, with a separate test of unattended dispatch. It does not demonstrate arbitrary unsupervised self-improvement.

| Steps | Observed execution | Correlation |
| --- | --- | --- |
| 1–4 | The assignment asked whether a fall from 100 to 80 was 25%. Routing selected calculation. The verifier flagged an incorrect premise and returned 20%. This path needed no generative worker. The fixture then supplied independently checkable wrong percentages and corrections to establish recurrence. | Conversation `cnv_01mb6a8b68bb181318jh4t`, verification and execution evidence |
| 5–6 | Saved an authorized notebook preference. Ran the attached transit analysis in 162 ms with a report, source manifest and reproducible calculation. | Memory array and task `task_01mb6a98c09bdvarc0gptr`, three file hashes |
| 7–9 | Nine intentionally incorrect synthetic responses and explicit corrections supported a percentage weakness. The first training readiness check found too few examples. Reactive practice addressed the diagnosis before broader math practice. | Gap `3d0022cb3bb52632de8c87d5`, program `program_01mb6a98v94m8w39btgry1` |
| 10–12 | Six studies generated 20 attempts using real local inference. Each answer received a separate grade. The harness authorized 14 eligible items. Six were ineligible. | `studies` begins at `study_01mb6a99f57a24ncb2fevq`. Each membership references a study and ordinal. |
| 13–14 | Snapshot selection retained six training and two validation records. The service checked consent, diversity, separation, model identity, assets and budget. | Dataset `data_01mb6ab4dv5mc5mbwd37g6`, `trial.manifest` and `examples` |
| 15–16 | CUDA supervised LoRA performed 12 steps. Positive updates, changing adapter fingerprints, stable frozen parameters and a persisted checkpoint were checked. | Run `train_01mb6ab4fs2te147hz2wnd`, `training.metrics` and `checkpoint` |
| 17–19 | After the training worker exited, the adapter loaded into llama.cpp. Preliminary evaluation and an independent 24-pair comparison ran. The audit replays the decision from 48 retained responses. | `link` joins training to `arena_01mb6adpexdssc91n2ehr6` |
| 20–21 | Target accuracy moved from 0/12 to 1/12. Retention moved from 5/12 to 6/12. Each effect was +8.33 percentage points with an interval from −42.70 to +54.36 points. The panel lacked power and the required retention. No recommendation. | `comparison.report`, matched rows and `feedback` |
| 22–24 | Genuine activation was inapplicable. Rejection produced feedback and the default stayed unchanged. A [separate controlled drill](../benchmarks/results/phase10-recovery.json) used artificial qualifying scores, real routing probes, a regression and a missing artifact to exercise promotion and rollback. | Two controlled histories and 15 governance checks |
| 25 | An on-demand daily review reconciled the parameter update and comparison. The archive includes 175 timeline entries and the rejection receipt. | `summary`, `stages` and `feedback` |

## Acceptance matrix

A pass applies to the named workload. Partial means a narrower component or controlled drill ran. External dependencies and deployment remain subject to owner review.

| Test | Result and evidence |
| --- | --- |
| 1 · Fresh install | [Clean Git installation](../benchmarks/results/phase10-installation.json), disposable PostgreSQL, schema, startup, chat and [local GGUF inference](../benchmarks/results/phase10-performance.json) exercised. Clean hardware installation remains open. |
| 2 · Upgrade | [Tested](../tests/integration/lifecycle.test.ts) by removing 028, populating representative prior records, applying migration and comparing records. Repeat against a scrubbed copy of the actual installation. |
| 3 · Interactive | Calculation, premise correction, routed tools, controlled technical tests and actual model chat. See the regression results for browser exceptions. |
| 4 · Personalization | Cross-thread preference and correction paths in companion and memory continuity tests. |
| 5 · Historical project | Current versus superseded records and scope tests in [memory continuity](../tests/integration/memory-continuity.test.ts). Real project review outstanding. |
| 6 · Languages | [Four submitted assignments](../benchmarks/results/phase10-operations.json) independently produced 72 for 504 divided by 7. English, Arabic, Egyptian and mixed phrasing. The retrieval test used multilingual text. General comprehension remains ungraded. |
| 7 · Analysis | [Transit fixture](../benchmarks/results/phase10-acceptance.json) exercised actual calculations, validation and generated artifacts including spreadsheet output. |
| 8 · Development | Partial. Disposable code repair, unchanged tests and review archive passed in the task fixture. General workstation development and external builds need owner review. |
| 9 · Documents | Conflicting rates, amendments and cited discrepancies in the controlled task exercise. |
| 10 · Background work | The Task Center browser closed and reconnected to deliverables. The managed queue also ran four tasks without a connected client. |
| 11 · Interruption | [Controlled process exit](../benchmarks/results/phase10-crash.json) between destination write and acknowledgement. Two attempts, one durable receipt. |
| 12 · Experience | Synthetic outcomes, corrections and capture settings checked in the golden and privacy tests. |
| 13 · Weakness | Arithmetic recurrence was induced and independently checkable. It does not estimate the natural error frequency. |
| 14 · Curriculum | Reactive objective followed by authorized subject campaigns. Priorities and allocation limits tested. |
| 15 · Study | Six sessions and real attempts. Transfer beyond the exercises was inconclusive. |
| 16 · Dataset | Traceable split, eligible ordinals, digests and checked contamination boundaries. |
| 17 · Training | Real CUDA parameter changes, reload and inference. See the [engineering measurements](NEXUS_3_FINAL_ACCEPTANCE.md). |
| 18 · Competition | Rejection preserved with original rows, including length stops. |
| 19 · Promotion | Controlled qualification only. Real serialized promotion, cohort and owner checks. |
| 20 · Rollback | Verified regression and missing artifact restored previous routes in the controlled environment. |
| 21 · Preservation | Retention requirements blocked advancement. A specialist regression did not replace the general route. |
| 22 · Isolation | Protected math and coding prompts refused in the training preparation drill. Applies to supported matching rules. |
| 23 · Contention | [Three overlapping CPU turns](../benchmarks/results/phase10-performance.json), assignment completion, admission tests and a [failed early workbook run](../benchmarks/results/phase10-contention.json). Sustained peak pressure remains open. |
| 24 · Privacy | Tested tenants, other owners, disabled projects, personal context, archive authorization and training boundaries. No independent organizational privacy certification. |
| 25 · Revocation | Role changes, owner checks, scoped job and training revocation, stale settings and opt-out tests. External actions already submitted may need reconciliation. |
| 26 · Backup | Verified actual dump, restore to a separate local database, fences and tamper detection. Full host recovery remains open. |
| 27 · Stop | Two cancellable workers, queued work, persistent refusal across restart and explicit release. |
| 28 · Briefing | Partial. Shortened overnight window, daily reconciliation and five periodic reviews. No eight-hour overnight observation. |
| 29 · Health | Controlled stale lease recovered once. Exhausted attempts held for review. Real process interruption tested separately. |
| 30 · Autopilot | Real scheduled admission, service checks, policy transitions and controlled lifecycle. See [endurance limits](ENDURANCE_TESTING.md). |

The [offline audit](../benchmarks/lifecycle/audit.mjs) verifies recorded results and can recheck private artifact hashes. It cannot replace a fresh training and evaluation run on different hardware.
