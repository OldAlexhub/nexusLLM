# Phase 1 acceptance register

Development workstation, 30 December 2026 local time. Artifacts use UTC, which falls on 31 December. Testing used disposable PostgreSQL clusters, isolated tenants and local weights. No production server or shared model preferences were changed.

## Measured results

The final core library SHA-256 is `f590eaa418b834e7229a3dc433c348b30f56d5ff2fec9dde140d47f8784fd2a0`. The comparison uses the revised evidence partitioning. A preliminary Quick Check on a different snapshot scored 4/20 and 10/20. Do not use the preliminary values to infer an improvement.

| Profile | Mode and model | Full credit | Mean credit | Mean / median / P95 ms | First token ms | Generation tok/s | Prompt tok/s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Quick Check](../benchmarks/results/phase1-quick.json) | Raw Qwen2.5 0.5B | 5/20 | 25.0% | 405 / 296 / 1,015 | 149 | 94.0 | 634.5 |
| Quick Check | Raw Qwen3 4B Instruct 2507 | 10/20 | 55.8% | 2,355 / 1,533 / 6,063 | 634 | 16.1 | 139.1 |
| [Standard](../benchmarks/results/phase1-standard.json) | Raw Qwen2.5 0.5B | 20/100 | 21.1% | 369 / 296 / 1,076 | 83 | 93.1 | 582.4 |
| [Custom](../benchmarks/results/phase1-custom.json) | Assisted Qwen2.5 0.5B | 1/3 | 33.3% | 181 / 131 / 328 | 112 | 91.0 | 623.2 |
| Custom | System routed to Qwen3 4B | 1/3 | 33.3% | 3,728 / 2,656 / 7,095 | 2,353 | 14.5 | 138.3 |
| [Adapter Quick Check](../benchmarks/results/phase1-adapter.json) | Raw Qwen2.5 base | 5/20 | 25.0% | 523 / 385 / 1,381 | 195 | 73.8 | 484.0 |
| Adapter Quick Check | Raw Qwen2.5 + Harbor Desk LoRA | 2/20 | 12.5% | 242 / 155 / 399 | 198 | 70.2 | 474.7 |

The first five rows used Q4_K_M, CPU llama.cpp b12774, six threads, a requested 6,144 MiB engine budget, temperature 0, top P 1, seed 42 and 96 output tokens. All 186 observations in the table were scoreable. Quick Check cold loads were 733 and 2,266 ms. Sampled peak host RAM was 24,342 and 31,202 MiB and sampled peak first-GPU memory was 2,214 and 2,287 MiB. Mean host CPU was 33.7% and 33.8%. Other processes, including regression tests, were present. GPU activity is host telemetry during CPU inference. The timings are observations under that load.

The last two rows used four threads, 3,072 MiB and a 2,048-token context. The test restored the original [Harbor Desk training experiment](../benchmarks/results/2026-11-29T18-17-10-737Z-domain-training.json) in disposable storage, verified base and adapter checksums, and confirmed the adapter remained private. Its observed change of −15 percentage points has a 95% interval of −75.7 to +45.7 points. Insufficient evidence for a regression. The test did not train or approve a candidate.

The paired Quick Check effect is +25 percentage points for the larger model across 20 families. The conservative 95% interval is −35.7 to +85.7 points. **Insufficient evidence** for superiority. The three custom items exercise two execution paths and cannot establish a cross-mode gain. The Standard and Quick samples overlap. No aggregate intelligence score is inferred.

## Sustained full-library run

[Comprehensive evidence](../benchmarks/results/phase1-comprehensive.json) covers all 1,000 unique cases in 237.07 seconds on Qwen2.5 0.5B Q4_K_M. The CPU run used six threads, two concurrent cases, a 3,072 MiB worker budget, a 4,096-token context and 96 output tokens. All 1,000 attempts were scored with zero timeouts and zero infrastructure failures. There were 109 correct answers, 42 appropriate abstentions, 14 partial scores, 566 incorrect answers, 128 incomplete responses, 125 unsupported outcomes and 16 inappropriate abstentions.

Full-credit accuracy was **151/1,000 (15.1%)** with a conservative 95% interval of 5.5–24.7%. Mean credit was 15.725%. Mean / median / P95 response times were 460 / 327 / 1,317 ms. Mean first token was 94 ms, generation 73.2 tokens/s and prompt processing 526.4 tokens/s. Peak sampled host RAM was 29,334 MiB. The report retains aggregate metrics only. The protected split scored 11/200. Development and validation scored 125/600 and 15/200. Differences in the tasks assigned to each partition preclude a direct generalization estimate.

Accuracy and uncertainty scored 48/100. Mathematics and source grounding both scored 0/100. Treat these as end-to-end results under the specified format and output limits. For example, the independent Standard response to nx-02-06-4 derived the correct value of 19 but included multiple lines of working despite an explicit single-value requirement. Longer responses were also cut off. These scores combine format, completion, citation and reasoning failures. Inspect development examples and test larger output budgets before attributing them to a specific underlying weakness.

## Checks

| Check | Result and evidence |
| --- | --- |
| Existing regression tests | See the regression log below. |
| Migration and preservation | Migrated an isolated pg_019 schema with populated owner, tenant, suite and run rows. Compared legacy columns before and after. No production migration performed. |
| Library | [Validation](../benchmarks/results/phase1-library-validation.json) passed for 1,000 distinct core pairs and 18 domain examples. Ten categories each have 25/35/25/15 difficulty counts. |
| Key validation | Executed 55 JavaScript traces, 26 program references and 21 independent SQL queries. Remaining checks include deterministic formula and source validation and reference self-consistency. No independent human sign-off on every answer or difficulty classification. |
| Actual Quick, Standard and Comprehensive | Real local inference, including all protected items in the aggregate-only full run. |
| Multiple models and modes | Two actual GGUF models. A [three-target workflow run](../benchmarks/results/phase1-workflows.json) additionally exercised concurrent cases, 2,048-token context, direct calculator execution and human-review handling. |
| Judge | The independent adviser agreed with six of six rubric anchors on a controlled one-word item. No numeric score was assigned by the judge. A scripted review tested persistence only and is excluded from model metrics. |
| Pause and resume | Paused after at least two real Quick Check observations, confirmed paused state and resumed through all 40 unique pairs. |
| Process interruption | [Recovery evidence](../benchmarks/results/phase1-recovery.json) captured abrupt child exit 23 after two persisted admission failures. A new queue leader recovered all 40 pairs and trials. Retry created 80 total attempts with unchanged originals. Cancellation also passed. This test intentionally did not stream tokens. |
| Historical evidence | Archived a custom rubric after evaluation, retained the original run definition and validated old and new pack revisions. The audit regrades stored real responses and checks summaries, IDs, hashes, first-attempt pairings and seeds. |
| Dashboard and browser | [Configuration](../benchmarks/results/phase1-configure.png) and [overview](../benchmarks/results/phase1-overview.png) from an independent real browser run. Edge checked rendered accuracy against PostgreSQL, radar axes, category drill-down, pack edits and mobile width. Browser timings use a separate four-thread fixture. |
| Statistical calculations | Synthetic unit inputs verify paired direction, matched definitions, null-score exclusions, equal family weighting, repeat invariance, retries and nearest-rank P95. These inputs are not benchmark measurements. |
| Protected separation | Owner and permission tests, exact and near overlap rejected by Training Center, archived keys retained and legacy suite queries isolated. Public source access remains possible. |
| Resource limits | A 1 MiB admission cap yielded zero workers and zero scored observations. Neither model was charged for infrastructure failures. |
| Import and export | Tested serialized JSON and JSONL round trips, malformed data, duplicates, changed versions and archived cases. |
| Hardware | Workstation CPU inference verified. The separate Dell i5-12500 host and GPU inference were not tested. |

## Reproduce locally

Use the [setup steps](INTELLIGENCE_LABORATORY.md). Run one workload at a time, with enough free RAM. The benchmark scripts require the named local GGUF files under `.nxllm-dev/models` and the CPU binary under `.nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe`. They write the corresponding phase1 files, so use a clean worktree or preserve prior evidence first. The offline audit uses just the checked-in reports and dependencies.

```powershell
npm.cmd run build
node --import tsx benchmarks/reasoning/validate-lab.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/lab.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/lab-recovery.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/lab-adapter.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/lab-comprehensive.mjs
node --import tsx benchmarks/reasoning/audit-lab.mjs
$env:NX_LAB_SHOTS="1"
node scripts/test-postgres.mjs tests/unit/laboratory.test.ts tests/integration/laboratory.browser.test.ts
Remove-Item Env:NX_LAB_SHOTS
npm.cmd test
```

The adapter test additionally requires the retained November domain-training folder with its original metrics and matching adapter checksum. The full suite has additional prerequisites for speech, vision, research and training. No paid API is required.

## Regression log

The original full run discovered 332 existing tests in 60 files before the new lab tests were added. It took 1,576.78 seconds. 326 passed and six failed. Some development workloads overlapped. The existing CPU training regression trained and resumed a disposable test adapter. Laboratory jobs themselves never trigger training.

| Verification | Observed outcome |
| --- | --- |
| Initial Studio 2 tests | Search and spreadsheet work hit the memory admission guard. Vision returned an error. Hands-free voice had insufficient free memory. Restart depended on the missing spreadsheet artifact. |
| Serial rerun of the two affected files | Seven of nine passed, including search, Python and R spreadsheet exports, OCR, vision and restart. Voice returned two correct answers but did not retain the same model worker. Desktop download again timed out. |
| Isolated hands-free voice | Passed both audio turns with the same worker and no stored audio. This does not resolve sensitivity to host memory pressure. |
| Desktop download | Instrumentation located the timeout at server shutdown after the installer hash assertions. Closing idle sockets alone did not help. Explicitly closing the disposable HTTP server's connections during teardown passed in 1.28 seconds. No download validation or application behavior was relaxed. |
| Focused lab tests | Five unit/integration checks and one real-model Edge test passed together in 18.27 seconds. |
| Final combined check | 257 tests passed in 44 files in 134.93 seconds. This included the full unit suite, new laboratory browser acceptance, the original routing browser test and desktop installer verification. |
| Offline evidence | Reproduced scoring for all 186 saved observations, summaries, sample fingerprints and paired decisions. Confirmed workflow and historical evidence. |

Reproduce the narrower checks with `node scripts/test-postgres.mjs tests/integration/studio2.browser.test.ts tests/integration/desktop-download.test.ts` and `node scripts/test-postgres.mjs tests/integration/studio2.browser.test.ts -t "handles two hands-free"`. Every initially failing test has passed in a subsequent run. A clean single-pass full-suite result has not been established.

Reproduce the final combined check with `node scripts/test-postgres.mjs tests/unit tests/integration/evaluation-routing.browser.test.ts tests/integration/laboratory.browser.test.ts tests/integration/desktop-download.test.ts`. These runs overlap. Their counts must not be added together.

## Completion checklist and readiness

- [x] Baseline, scope, ten-phase roadmap, compatibility and database migration
- [x] Versioned core library and domain packs, import/export, verification, reviews and isolation
- [x] Raw, assisted and read-only system execution, installed models and retained adapter
- [x] Durable execution, retries, cancellation, recovery and memory admission
- [x] Measurement, matched comparisons, uncertainty and weakness analysis
- [x] Studio navigation, nine sections, interactive drill-down and saved screenshots
- [x] Local build, regression execution, real Quick and Standard inference, offline regrading and documentation
- [ ] Independent editorial review of natural-language keys, alternate answers and intended difficulty
- [x] Full 1,000-case inference run under sustained load on the workstation
- [ ] Cross-machine validation on the separate Dell host
- [ ] Repeat the entire regression suite in one pass on a machine with sufficient free memory

**Readiness**. The implementation can collect local baseline evidence. Keep formal Phase 1 sign-off open for these validation items. The small, controlled comparisons do not justify a model switch or a general intelligence claim. Live web actions, external writes and unrestricted computer control are excluded from the evaluation harness. Phase 2 was not started.
