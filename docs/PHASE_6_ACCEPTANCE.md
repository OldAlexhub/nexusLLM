# Phase 6 acceptance · 31 December 2026

**Local implementation for scoped evidence. Production and Phase 7 remain closed.** The engine measures observed outcomes and proposes work. No changes to model weights or gains in model capability were demonstrated.

## What changed

[The architecture review](EXPERIENCE_INTELLIGENCE.md) describes the existing Phase 1–5 services at `5e487b0`. The [collection matrix](EXPERIENCE_COLLECTION.md) distinguishes direct observations from inferred signals. Before this work, there was no integrated experience index or curriculum, so a cross-source baseline success rate is unavailable. The pre-change selection passed 25 integration tests across four files in 26.65 seconds. The unchanged task laboratory passed 200 cases in 6.173 seconds.

| Location | Delivery |
| --- | --- |
| [Server learning module](../apps/server/src/modules/learning) | Capture worker, source adapters, taxonomy and scoring, checked corrections, diagnostic replay, profile aggregation, review, isolation and dataset projections. |
| [Migration](../apps/server/src/modules/db/migrations/pg_024_learning.sql) and [rollback](../scripts/rollback-phase6.sql) | Queue, settings, experiences, reviews, procedure links, candidates, snapshots, goal revisions and conversation exclusion. Downgrade removes Phase 6 records. Tested migration reapplication with the original conversation retained. |
| [Studio routes](../apps/server/src/http/routes/studio-learning.ts), HTTP registration and context | Authenticated owner actions, scoped inspection, review, validated local export and semantic comparisons. |
| Automation and Task Center | Leader-driven queue processing, resource admission, persistent intervals and briefing readout. |
| [Learning Center](../apps/studio/src/learning-center.tsx), CSS and Studio navigation | Fourteen sections including search, controls, cohort performance, error review, learning goals and privacy. |
| [Benchmarks](../benchmarks/learning), [integration](../tests/integration/learning.test.ts), [browser](../tests/integration/learning-center.browser.test.ts) | Reproducible tests, measurements, screenshots and package scripts. Updated prior migration drills to respect downgrade order. |

## Automated verification

The [forced exit drill](../benchmarks/results/learning-crash.json) recovered after 15.077 seconds including lease expiry. Two outbox attempts left one receipt. The drill then removed Phase 6 and Phase 5 in order, retained the original user and reapplied both migrations.

The [deterministic laboratory](../benchmarks/results/learning-lab.json) passed **300/300** cases. The timed scenario loop took 259 ms excluding environment setup. These are hand-authored assertions using Phase 1's verifier, scripted responses and controlled conditions. They measure the implementation on this fixture, not open-domain accuracy.

| Group | Observed |
| --- | --- |
| Collection | 40/40 expected outcomes or exclusions using real database triggers. |
| Corrections | 35/35 cues and validation decisions. Zero accepted among six explicitly incorrect numeric replacements. Unsupported expressions stayed pending. |
| Failure classification | 35/35 top categories. Micro precision and recall both 100% for this single-label set. |
| Root cause | 30/30 primary cause or remediation selections. The fixtures supply explicit failure signals. |
| Weakness | 15 true positives, 15 true negatives, zero misses or false positives. Precision and recall both 100%. |
| Curriculum | 25/25 scoring, threshold, dependency and target checks. |
| Eligibility | 8 eligible and 17 ineligible correctly identified. |
| Privacy | 25/25 restricted fixtures rejected. This sample measures rejection only. |
| Duplicates | 10 repeats detected, zero false matches among ten distinct inputs. An earlier run merged reversed percentage operands. The revised check preserves operand order. |
| Evaluation isolation | All 12 overlapping cases flagged, all eight unrelated controls allowed. No protected records admitted in these tests. |
| Strategies | Six qualifying cases and nine controls correctly classified. |

The broader non-training regression selection passed **345 tests in 59 files** in 242.20 seconds during development. The final focused run passed **10 tests in two files** in 20.32 seconds, including an additional inherited-exclusion regression. Selections overlap. Type checking and build passed. Vite warned about large chunks and a PostgreSQL client concurrency deprecation appeared during broad testing. No deployment or service installation occurred.

## Acceptance register

The [20 checks](../benchmarks/results/learning-acceptance.json) passed in 10.60 seconds. Check 20 reads a separate real model run. Scripted conditions and live executions are distinguished below.

| # | Evidence |
| --- | --- |
| 1 | Captured 13% of 450 with a wrong original answer. Linked 58.5, verified independently, classified arithmetic failure and created a pending candidate. |
| 2 | Retained a correct answer of 130 and excluded the replacement 139. |
| 3 | Nine failures in 16 distinct percentage opportunities, 56.25% with a Wilson interval of 33.2–76.9%. Confirmed under test settings. |
| 4 | One new dialect failure remained insufficient evidence. |
| 5 | Supplied superseded contract and available signed source. Frozen replay selected retrieval remediation. |
| 6 | Ten scripted incorrect entailment answers with matching source context triggered a potential reasoning gap. This is a controlled diagnosis, independent of the live arithmetic workload. |
| 7 | A controlled zero-memory budget and timed admission wait produced infrastructure attribution. The test did not exhaust physical RAM or time out a live inference kernel. |
| 8 | Seven actual checked transit assignments on varied synthetic inputs produced a proposed analytical procedure. |
| 9 | A real Studio preference command saved an R preference through Phase 4. No general candidate was created. |
| 10 | A synthetic credential and health-related content were excluded. No marker in stored evidence. Worker warnings use metadata only. |
| 11 | Only the opted-in project retained examples. Personal and other project lookups were denied. Separate integration checks exercised a second user. |
| 12 | Temporary conversation generated no queued learning record. |
| 13 | Four repeated corrections retained one representative and three duplicate classifications. |
| 14 | The protected calculation was quarantined and approval denied. A validation paraphrase was flagged. Separate integration tests covered the real Phase 1 library and development-only observation import. |
| 15 | Generated [two ranked objectives](../benchmarks/results/learning-curriculum.json) with baselines, evidence, checks and targets. |
| 16 | Egyptian Arabic correction with Arabic digits matched its source and verified 96. |
| 17 | Injected an invalid service delivery value during a real analysis and applied the independent transit check. The failed analysis operation was identified while the input check stayed valid. |
| 18 | Approved and exported one correction locally. Deleting the source learning event removed its child, review, candidate and matching reports. A second export was denied. |
| 19 | Two competing scheduled analyses at a controlled nightly boundary produced one report, curriculum and briefing. No processed events replayed. |
| 20 | Local model inference, independent arithmetic verification, scripted corrections, durable capture, scoring, diagnosis and a proposed objective. Zero training runs. |

## Actual model and browser runs

[Qwen2.5 0.5B Q4_K_M](../benchmarks/results/learning-live.json) ran locally under llama.cpp CPU b12774 with four threads, one slot and a 2,048-token context. The harness requested a single integer for each of 12 four-digit multiplication problems and recorded the actual responses in a disposable Studio conversation. It deliberately used direct inference without calculator assistance. All 12 were wrong. BigInt supplied synthetic corrections. The two application parsers validated every replacement. In 2.601 seconds including 291 ms for processing, NEXUS preserved 12 failures and 12 separate feedback records. All 12 corrected examples were pending review. Sample quality was 1.0 evidence and 0.9 usefulness. No label was added to the system's own count of verified model successes.

The measured failure interval was 75.75–100%. The resulting recommendation was to check arithmetic with the calculator. This small adversarial slice says nothing about the overall performance of the default NEXUS model. The direct-inference experiment does not show that the deployed router bypassed an available tool.

[Local Nomic comparison](../benchmarks/results/learning-semantic.json) paired the two related retrieval groups at cosine 0.972 and kept a different cause separate. The authenticated route took 258 ms with embeddings and 38 ms using the taxonomy fallback. One three-group fixture cannot demonstrate clustering accuracy across domains.

The Edge test enabled collection, analyzed evidence, inspected a weakness, approved a candidate, downloaded a scoped JSON export, added an Egyptian Arabic learning objective and checked horizontal fit at 390 pixels. [Overview screenshot](images/learning/overview.png) and [weakness screenshot](images/learning/weakness.png) use a separate synthetic 14-question set.

## Throughput and storage

The [volume run](../benchmarks/results/learning-volume.json) compared 60 message pairs per condition on disposable PostgreSQL. Mean pair insertion was 0.475 ms before migration, 0.429 ms with collection disabled and 0.547 ms enabled. The enabled worker subsequently handled 120 references in 241.6 ms. The measured increase versus the original schema was about 0.072 ms per pair. This does not measure complete chat latency.

| Experiences | DB size MiB | Bulk events/s | Bulk projection ms | Aggregate ms | Dashboard ms | Discovery ms | Lookup ms | Peak Node MiB | System CPU |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 2.13 | 89,639 | 14 | 2.29 | 23.65 | 8.79 | 0.127 | 156 | 16.5% |
| 10,000 | 17.05 | 76,703 | 140 | 9.98 | 5.92 | 63.93 | 0.206 | 158 | 20.8% |
| 100,000 | 166.26 | 79,252 | 1,601 | 147 | 13.53 | 814 | 0.127 | 164 | 23.9% |
| 1,000,000 | 1,659.25 | 78,128 | 15,378 | 2,610 | 271.81 | 9,034 | 0.119 | 165 | 19.8% |

Large fixtures bulk-inserted structured rows and references in 5,000-row SQL batches. Throughput and projection describe the increment since the prior size. They exclude inference, parsing, consent checks per message, and model calls. Database size includes the two core relations and their indexes. Dashboard timing includes a local authenticated Fastify request with a saved analysis. Lookup is the mean of 50 indexed fingerprint probes. CPU covers the machine, RSS covers the Node process. Disposable PostgreSQL runs with fsync disabled. These are single runs on the development computer with other tests active. Production capacity, wide cohorts, sustained concurrency and server-hardware performance are unknown.

## Reproduce

Use a development checkout with dependencies installed, Edge, and local PostgreSQL binaries. Set `NXLLM_TEST_PG_BIN` when necessary. Use disposable databases only. Results and screenshots are overwritten by their harnesses.

```powershell
npm.cmd run typecheck
npm.cmd run build
$env:NEXUS_CAPTURE="1"
npm.cmd run test:learning
npm.cmd run bench:learning
foreach ($run in "semantic","live","acceptance","volume") {
  node scripts/test-postgres.mjs --script --import tsx "benchmarks/learning/$run.mjs"
  if ($LASTEXITCODE) { throw "Failed $run" }
}
```

Live scripts expect `.nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe` and `.nxllm-dev/models` with `qwen2.5-0.5b-instruct-q4_k_m.gguf` and `nomic-embed-text-v1.5.Q4_K_M.gguf`. The acceptance script requires the live result file. The million-row trial needs spare RAM and several GiB of scratch space. The broad selection used the command below. Counts will change with additional tests.

```powershell
node scripts/test-postgres.mjs tests/unit tests/integration/orchestration.browser.test.ts tests/integration/evaluation-routing.browser.test.ts tests/integration/laboratory.browser.test.ts tests/integration/companion.test.ts tests/integration/workspace.browser.test.ts tests/integration/project-chat-layout.browser.test.ts tests/integration/vscode-sidebar.test.ts tests/integration/desktop-download.test.ts tests/integration/memory-center.browser.test.ts tests/integration/memory-continuity.test.ts tests/integration/memory-semantic.browser.test.ts tests/integration/task-center.browser.test.ts tests/integration/assignments.test.ts tests/integration/learning.test.ts tests/integration/learning-center.browser.test.ts
```

## Phase 6 checklist and readiness decision

- [x] Transactional opt-in capture, retries, source deletion, scoped analysis, scheduled reports and 14 Studio sections.
- [x] Rule-based diagnosis, matched rates, intervals, local semantic comparison, review, priority and curriculum proposals.
- [x] Restricted verified candidate preparation, owner export, withdrawal and laboratory partition checks.
- [x] Controlled laboratory, real CPU workload, browser and database validation with recorded measurements.
- [ ] Validate on SERVER-OAH, including restoration, sustained load, clock changes and extended retention. GPU behavior remains unmeasured.
- [ ] Obtain independently labeled multilingual cases, long-context correction links, external privacy review and adversarial paraphrase evaluation. Calibrate severity, quality and causal attribution on held-out outcomes.
- [ ] Expand independently verified source domains. Free-form factual answers, program patches, legal interpretations and arbitrary conversations cannot currently become exportable labels. Organization sharing, public pools and automated diversity sampling remain disabled.
- [ ] Validate long-horizon trend detection, archival policies, calibrated review workflows and broad project usage. Scheduled analysis uses interval snapshots and bounded grouping. It does not continuously retrain a model.

**Phase 7 readiness remains open.** Review the [curriculum requirements](LEARNING_CURRICULUM.md), [privacy limits](LEARNING_PRIVACY.md) and [evaluation controls](LEARNING_CONTAMINATION_PREVENTION.md) before authorizing any practice. No autonomous practice, unrestricted research, training, distributed processing or deployment was initiated.
