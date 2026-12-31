# Phase 9 acceptance register

**31 December 2026 · local development only.** The genuine adapter was rejected. No production deployment, live traffic change, asset replacement or Phase 10 implementation took place.

## Starting point and implementation

The [architecture assessment](MODEL_EVOLUTION.md) describes the handoff at `7776061`. Before changes, 341 baseline tests passed and the Phase 8 artifact auditor verified 17 training runs covering 314 steps. The earlier trials included target gains, negative transfer and failed generalization. Approval of experimental adapters remained blocked. Existing assets and historical measurements were preserved.

| Area | Implementation and evidence |
|---|---|
| Database | [Migration](../apps/server/src/modules/db/migrations/pg_027_evolution.sql) and [guarded downgrade](../scripts/rollback-phase9.sql), updated prior rollback drills |
| Server | [Evolution modules](../apps/server/src/modules/evolution), [Studio API](../apps/server/src/http/routes/studio-evolution.ts), application context, automation, chat, routing, training exclusion, learning and briefing integration |
| Studio | [Evolution Center](../apps/studio/src/evolution.tsx), [styles](../apps/studio/src/evolution.css), owner navigation and Training Center entry |
| Evidence | [Live run](../benchmarks/results/phase9-competition.json), [controlled governance](../benchmarks/results/phase9-governance.json), [independent R reference](../benchmarks/results/phase9-reference.json) |
| Verification | [Unit scenarios](../tests/unit/evolution.test.ts), [database checks](../tests/integration/evolution.test.ts), [browser checks](../tests/integration/evolution.browser.test.ts), [reproduction scripts](../benchmarks/evolution) |

## Genuine experiment

A synthetic verified correction drove Academy practice and an approved eight-example dataset with six train and two validation records. Local rank-4 supervised fine-tuning completed twelve steps and 676 tokens on an RTX 5080. The training worker measured 3.89 seconds, 2,337,779,712 peak host bytes and 1,549,795,328 peak VRAM bytes. The GGUF adapter was 1,087,936 bytes. Frozen weights stayed unchanged. Validation loss fell from 2.514 to 1.019. The small held-out training split is unsuitable for a deployment decision.

The deployment-equivalent comparison used Qwen2.5 0.5B Instruct Q4_K_M, llama.cpp b12774 CPU, four threads, one slot, 2,048 context, 64 generated tokens, seed 42 and temperature zero. The development computer has a Core Ultra 9 285, 32 GB RAM and an RTX 5080. Independent development prompts and answer traces are preserved in the live result. The comparison paused after three responses and resumed to 48 unique responses across 24 matched families in 24.744 seconds, about 1.94 responses per second including interruption overhead.

| Observed metric | Foundation | Trained challenger |
|---|---:|---:|
| Mathematics | 0/12 | 1/12 |
| Retention | 5/12 | 6/12 |
| Incomplete answers | 8 | 1 |
| Median first token | 83 ms | 90 ms |
| Median completion | 378 ms | 128 ms |
| P95 completion | 1,102 ms | 1,066 ms |
| Mean generation throughput | 64.89 tokens/s | 63.96 tokens/s |
| Sampled peak host RAM | 28,250 MB | 27,249 MB |
| Sampled peak host VRAM | 2,155 MB | 2,154 MB |

Each stratum had one win, zero losses and eleven ties. Both adjusted p-values were 1.0. Each estimated gain of 8.33 percentage points had a conservative simultaneous interval from −42.70 to +54.36 points. The challenger missed the 75% primary floor. Preservation and meaningful improvement remained unresolved. Development cases cannot authorize deployment. The shorter answers offer no evidence of faster token generation. The host readings include other workloads. No energy meter was available.

## Mandatory acceptance checklist

| # | Check | Observed result |
|---:|---|---|
| 1 | Genuine competition | Trained and loaded a fresh adapter and graded both arms. Rejected |
| 2 | Statistically supported software improvement | Constructed 60 wins per 100 families, lower gain bound 39.68 points and adjusted p ≈ 8.67 × 10⁻¹⁸. Qualified only in the disposable fixture |
| 3 | Small uncertain improvement | One gain on eight families required more evidence |
| 4 | Catastrophic forgetting | Controlled retention losses vetoed large primary gains |
| 5 | Specialist | Math and coding qualifications had distinct scoped pointers. Unrelated requests stayed on ordinary routing |
| 6 | Efficiency | Synthetic 0.60 time ratio with preserved accuracy qualified. A 0.96 ratio did not |
| 7 | Contamination | Protected input rejected by training and learning checks. Exposed panel could not be reused |
| 8 | Shadow | Two synthetic shadow gates each passed four held-out cases. Separately, real offline replay graded four public development answers correctly and left chat count and slot unchanged |
| 9 | Staged rollout | Controlled 25% cohort expanded to 100% after two completions. Existing control conversations stayed pinned |
| 10 | Automatic rollback | Three wrong outcomes within five verified math responses restored its baseline. Coding stayed active |
| 11 | Model loading failure | Temporarily moved the disposable adapter copy. Loading failed, coding recovered and the original remained untouched |
| 12 | Interrupted promotion | Child server exited with code 75 after committing checking. A fresh process recovered the canary. The fixture aged the pending timestamp by 121 seconds |
| 13 | Concurrent promotion | Two simultaneous prepare calls yielded exactly one provisional generation |
| 14 | Historical regression | A 4-point adjacent loss masked a 14-point anchored decline. The original reference blocked promotion |
| 15 | Routing integration | Actual Phase 2 preparation and local generation used separately approved math and coding slots |
| 16 | Manual override | Explicit base selection bypassed the champion |
| 17 | Revocation | Downgrading the owner before activation blocked promotion |
| 18 | Monitoring | Stage-specific completed requests and independently labeled fixture outcomes triggered the verified quality window |
| 19 | History | Both generation records, two recovery events and monitoring aggregates survived rollback |
| 20 | Complete cycle | Real correction → Academy → training → evaluation → rejection → feedback. Separate synthetic qualification exercised the remaining deployment states |

The controlled fixture copies a real trained adapter into an isolated tenant and verifies the dataset digest. It injects known scores only inside that benchmark instance. The live run never uses that scorer. Replay, artifact validation, health probes, routing, PostgreSQL transactions and recovered inference use real local services. The restored base reproduced the memo answer “no” correctly. It returned an incorrect explanation on the separate instruction to output only 7. Both outcomes are retained. Recovery verifies service availability independently of answer quality.

## Automated and browser checks

The deterministic suite contains 305 scenarios covering all thirteen requested groups. Thirty-one independent R comparisons agreed within 4.22 × 10⁻¹⁵. The first broad pass had five failures in 973 tests. Four involved concurrent memory pressure and one waited for an updated Studio measurement control. The 4B semantic memory and companion tests passed separately under the original RAM checks. The sandbox checks passed on retry. The clean regression run passed 967 tests in 64 files. The two Evolution integration tests, one semantic memory test and three companion tests passed separately. That gives 973 distinct passing tests across 68 files. A final focused rerun passed 307/307 including the 305 software scenarios. Type checking and the release build passed. Vite still warns about the size of the Studio JavaScript bundle.

Signed-in Edge used a disposable database and the archived development result. It opened the center, selected math, inspected the analysis and resource results, opened blinded examples, visited approval, rollout and history views, saved a new manual policy and checked a 390-pixel mobile layout. Screenshots show [overview](images/evolution/overview.png), [arena](images/evolution/arena.png), [analysis](images/evolution/analysis.png) and [mobile](images/evolution/mobile.png).

## Reproduction

Use a local checkout with repository dependencies, PostgreSQL binaries and Microsoft Edge for browser checks. Reproducing the machine-learning run also needs the local Phase 8 training assets, Python worker environment, supported CUDA stack for this configuration, llama.cpp b12774 CPU runtime and Qwen GGUF in the paths used by [the lab helper](../benchmarks/training/lab.mjs). No paid provider or cloud service is required. The disposable launcher supplies the database and test schema. Never point a test at a live database.

```powershell
npm.cmd run typecheck
npm.cmd run build
node scripts/test-postgres.mjs tests/unit/evolution.test.ts tests/integration/evolution.test.ts tests/integration/evolution.browser.test.ts
node --import tsx benchmarks/evolution/reference.mjs
node --import tsx benchmarks/evolution/audit.mjs
```

The R command regenerates the reference fixture. The audit reads checked-in evidence without needing a model. For fresh measurements, preserve any previous result files first. The following commands replace local Phase 9 reports and create private laboratory artifacts. Run them in order on a host with sufficient free memory.

```powershell
node scripts/test-postgres.mjs --script --import tsx benchmarks/training/cycle.mjs --competition
node scripts/test-postgres.mjs --script --import tsx benchmarks/evolution/governance.mjs
node --import tsx benchmarks/evolution/audit.mjs
```

## Open gates and Phase 10 handoff

- Repeat on SERVER-OAH, including realistic CPU-only queue pressure and storage budgets. The current results cover only the development PC. No distributed execution was used.
- Obtain larger independently curated, representative final panels, multiple genuinely distinct eligible artifacts and enough power for each retention category. This experiment demonstrated no production-grade improvement.
- The new sealed path uses deterministic independent grading. Phase 1 human review and advisory judging remain separate. Calibrated reversal and verbosity-bias studies, unrestricted tool tasks and live traffic mirroring are outside the validated path.
- Conduct extended endurance, actual workload-mix monitoring, multi-generation parent fallback, authorized erasure and privacy review, and more severe interruption drills before production. Test windows used controlled observations. No 30-day live trial was performed.
- Phase 10 should consume versioned aggregates, uncertainty, resource metadata, generation IDs and explicit unavailable measurements. Keep protected questions and answers out of optimization inputs. Production sign-off is pending. See the subsequent [Phase 10 evidence](PHASE_10_ACCEPTANCE.md).
