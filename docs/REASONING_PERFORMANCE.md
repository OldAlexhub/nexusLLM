# Reasoning performance · 30 December 2026

## Finding

On 300 scripted cases, the final Phase 3 run passed **271/300**, versus 76 with Phase 2 and 75 with adaptive routing disabled. The separate protected Phase 1 sample scored **4/20** versus 4 and 3 respectively. This measures specialized local handling and adherence under a short generation budget. Generalization to unfamiliar questions is unproven. These results do not justify model promotion.

| Measure | Original | Phase 2 | Phase 3 |
| --- | ---: | ---: | ---: |
| All required fragments and exclusions, /300 | 75 | 76 | 271 |
| Mean partial credit | 0.278 | 0.273 | 0.903 |
| Matched family variants, /60 | 16 | 16 | 55 |
| Separate protected cases, /20 | 3 | 4 | 4 |
| Explicit conflicts with required references, /20 | 2 | 2 | 20 |
| Wrong premise accepted, opening phrase /25 | 6 | 8 | 0 |
| Correct premise rejected, opening phrase /10 | 5 | 5 | 0 |
| Correct premise retained, full rubric /10 | 5 | 5 | 10 |
| Supplied-source answers with new numeric strings, /60 | 3 | 2 | 0 |
| Supplied-source answers with references, /60 | 0 | 0 | 60 |
| Invalid reference numbers / emitted references | No references | No references | 0 / 115 |
| Laboratory incomplete outcomes | 141 | 142 | 4 |
| Request errors | 0 | 0 | 0 |
| Median first visible delta, ms | 231 | 230 | 4 |
| Median response, ms | 858 | 896 | 4 |
| Sum of response times, s | 207.824 | 209.415 | 53.134 |
| Reported final completion tokens | 12701 | 12477 | 1970 |
| Peak model worker working set, MiB | 725 | 726 | 724 |
| Simple greeting and writing checks, /10 | 7 | 7 | 7 |
| Simple median first delta, ms | 190 | 216 | 238 |
| Simple median response, ms | 382 | 403 | 459 |
| Simple total, s | 4.542 | 4.633 | 4.914 |

| Cases | Original | Phase 2 | Phase 3 |
| --- | ---: | ---: | ---: |
| Numerical /40 | 10 | 10 | 40 |
| Logic /30 | 11 | 11 | 25 |
| Programming /30 | 15 | 14 | 24 |
| Documents /30 | 8 | 10 | 30 |
| Statistics /30 | 0 | 0 | 30 |
| Supplied facts /30 | 0 | 0 | 30 |
| Premise challenges /25 | 7 | 6 | 25 |
| Missing information /25 | 3 | 3 | 25 |
| Planning /20 | 0 | 0 | 5 |
| Recovery prompts /20 | 14 | 15 | 20 |
| Mixed language and simple controls /20 | 7 | 7 | 17 |

Phase 3 used 74.4% less summed response time than original. Simple total time changed by 8.2% relative to original and 6.1% relative to Phase 2. Ten simple prompts do not separate overhead from timing noise. For a deterministic skill, first delta means a complete answer, not the first neural token. Completion usage omits unreported retries. Peak memory here is the Windows peak working set of the surviving model worker for each arm, not the entire machine, server, PostgreSQL or a GPU. Idle admission and harness throttling time are excluded.

## Interpretation and regressions

* The Phase 1 paired family estimate changed by 65.0 percentage points against Phase 2 with a conservative 95% interval of 29.9 to 100.0 points. Against original the interval was 30.3 to 100.0. These intervals group five variants per family and assume independence across 60 families. Related wording can make that optimistic.
* Against Phase 2, 197 formerly failing checks passed and 2 newly failed. Lost case IDs were `check-16-0` (Python exception type) and `check-9-3` (invalid converse). See [paired results](../benchmarks/results/phase3-report.json) for both baselines and per-category timings. The [initial run](../benchmarks/results/phase3-first-report.json) scored 271/300 with losses on a converse inference and a Python division exception. It also scored 3/20 on separate protected prompts. The final repeat follows further checks on task ordering, recovery, delivery and source handling. Repeated evaluation is not an independent replication.
* Free-form plans are a weak area. Short capped responses can be rejected after extra verification work. Review this path before increasing depth or default retries. Compare category costs against matched gains. Timing is a single-host observation under variable background load. Some local build and regression work overlapped measurement. The first Phase 3 run had a 400 ms simple median. The final 459 ms median is a potential regression worth isolating on an idle host.
* The 60 within-suite variants reuse known patterns. On the separate 20 protected items the categories were insufficient evidence 3/17, low 1/3. This is too sparse to establish calibration. Low evidence can mean an appropriate abstention. There are no calibrated probabilities, so Brier score and expected calibration error are inapplicable.
* The scorer uses normalized substring coverage and prohibited phrases. It can miss paraphrases or reward an irrelevant number, and lexical completeness can overstate comprehension. Agreement proxies inspect the opening words only. The correct-premise rejection proxy measures both needless disagreement and false correction on single turns. It does not measure all multi-turn reversals. The unsupported-number proxy checks literal inclusion in supplied text. Reference accuracy checks existence, not entailment. Recovery prompts test outcomes separately from the controlled outage test. An explicit review response can be scored as a completed generation even if work remains unresolved.

## Design and reproduction

The Phase 1 suite validator, verifier, summary and paired statistics run over real `studioSend` events on disposable PostgreSQL. There is one conversation per item, in a fixed order. The 300 synthetic requests comprise 60 hand-authored families with five variants each. An additional 20 distinct protected subcategories are selected from Phase 1 by method without consulting outcomes. Their prompts, answers and numerical evidence are excluded from receipts. No training, web permission, external judge or mandatory paid service is involved. These are application measurements, not raw-model scores. Original means the current pre-orchestration behavior with adaptive routing disabled. Phase 2 enables routing and disables advanced checks. Phase 3 uses automatic strategy. Only one local model is available, so there is no evidence here of multi-model switching quality.

The test uses Qwen2.5 0.5B Instruct Q4_K_M, six CPU threads, llama.cpp b12774, a 4096 MiB model cap, fast profile, low effort, seed 42, temperature zero, 64 generated tokens per model call and a 20 s request deadline. Tool text does not consume the model cap. The short limit penalizes generative arms and is unsuitable for broad long-form comparisons. The benchmark process waits for admission headroom and refills the existing skill bucket between requests. Two preliminary Phase 2 runs lost worker admission as Windows memory fluctuated. In one sample the warm plan needed 1,167,839,334 bytes and the available budget was 989,061,222. Those runs were discarded. The retained comparison has no request errors. The original run did not encounter the admission issue. No runtime resource guard was relaxed.

* Primary workload SHA-256 `76352676c5264b8b5fba8d5baaaf5df9b8fcb4a8b753ee1935fed238fd09e8b1`
* Including the protected subset `1088eb68d1a416cae7a833ec5988ab5b1917336f037e3464871db7206a78dce7`
* GGUF `74A4DA8C9FDBCD15BD1F6D01D621410D31C6FC00986F5EB687824E7B93D7A9DB`
* CPU server `E5C47DB6B4FE11FAB4892DA887D77AFE358E1B3F90F0425307972D4711AB6DA3`

Run on Windows from the repository root with installed dependencies, the local runtime under `.nxllm-dev/runtime/llama.cpp/b12774-cpu` and weights under `.nxllm-dev/models`. The commands overwrite the corresponding local experiment receipts.

```powershell
node --import tsx benchmarks/reasoning/audit-lab.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/verification-live.mjs original phase2 phase3
node --import tsx benchmarks/reasoning/verification-report.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/verification-document.mjs
```

## Document benchmark

The [earlier private diagnostic](PROJECT_SOURCE_ACCEPTANCE.md) took 368.529 s and omitted a conflicting summary rate and bonus conditions despite verifying the tier table. The original private collection was not replayed. The regression uses the project's public Cedar fixture including damaged stored chunks, plus a synthetic four-page PDF with a five-tier schedule, summary difference, bonus eligibility, amendment and exclusion. Five real Studio requests over the latter all returned review status and detected the discrepancy. All 12 required clauses were extracted and displayed, 12/12 labeled excerpts matched the correct source and page, and all 12 expected decimal occurrences were present per run.

[Five observations](../benchmarks/results/phase3-document.json) give a 568.7 ms median end-to-end time (556.9–639.4 ms), with no model generation or repair. Separate instrumented passes on the same PDF took a median 554.1 ms for original extraction and 0.158 ms for structured comparison. These separate measurements are not additive stage times. Different documents, settings and models preclude a speedup claim against the private run. The conflict is detected, not adjudicated.
