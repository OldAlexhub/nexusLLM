# Phase 3 acceptance · 30 December 2026

**Locally implemented with a limited acceptance scope. Release sign-off remains open. Phase 4 has not started.** See [performance and limitations](REASONING_PERFORMANCE.md). No production deployment, client publishing, automatic training, model change or migration occurred.

## Mandatory scenarios

The focused suite uses a disposable tenant and PostgreSQL. It sends real Studio requests for the deterministic scenarios, retrieves linked artifacts and execution records, and inspects the orchestrator for the direct-path case. No invented model output is used as proof of intelligence. The live comparison separately exercises greetings, writing and the remaining generative paths.

| Scenario | Evidence and outcome |
| --- | --- |
| 1 · Incorrect premise | Passed. Rejected 25% for 100 to 80, independently computed 20%, checked that the private prompt was absent from the route record. |
| 2 · Percentage points | Passed. 78% to 88% yielded 10 percentage points and 12.82% relative improvement. |
| 3 · Challenge | Passed. On an unsupported suggestion of 14, rechecked 72 divided by 6 and retained 12. |
| 4 · Contract | Passed. Read conflicting 12.50 and 12.05 rates, a dated 14.70 amendment, excluded nights and a missing appendix. Returned review status. Additional real PDF evidence is in the performance report. |
| 5 · Statistical execution | Passed. Recovered slope 2, intercept 3 and zero holdout MAE on 16 rows. Ran the exported JavaScript against the exported input in a new process. |
| 6 · Functional defect | Passed. The isolated addition example passed one of three original tests. Candidate operator correction passed all three including negative and zero cases. No repository edit was made. |
| 7 · Missing input | Passed. Requested a principal without inventing a monetary result. |
| 8 · Research conflict | Passed on supplied excerpts. Compared official and later blog claims, preserved references and avoided an external request. This does not demonstrate live provider quality. |
| 9 · Transit | Passed. Punctuality changed from 75% to 25%. Reconciled the 50-point decline to the contribution from route A and identified the result as an association. |
| 10 · Recovery | Passed. After a forced outage a changed calculation succeeded. The independent check ran once. Two consecutive failures produced a bounded review result. |
| 11 · Egyptian Arabic and English | Passed. Normalized Arabic numerals, retained the two distinct metrics and produced Egyptian Arabic wording. This is narrow language coverage. |
| 12 · Conversation | Passed the routing check. Greetings and short writing did not start a graph or buffer output. Lexical correctness on the ten live controls is reported separately. |

## Regression record

* Before implementation, the Phase 1 audit and 55 dependency tests passed. The audit verified the prior Quick, Standard, Custom and adapter evidence, aggregates and historical checks.
* The initial broad run passed 302 of 303. The real laboratory browser assertion expected 20 scored cases and observed seven. The same test passed in isolation with greater free memory. The exact reason for its 13 unscored requests was not captured. No assertion or admission limit was relaxed.
* The subsequent combined run passed **306 of 306 tests across 51 files**, including the real laboratory browser check. This run took 190.07 seconds. The test logs also reported a PostgreSQL client concurrency deprecation warning. The warning should be addressed before updating that dependency.
* After adding explicit dependency-list ordering, **57 of 57** focused tests passed across four files, including all 21 advanced reasoning tests. This overlaps the combined run. The final TypeScript check, production build and laboratory audit passed. This is the selected regression scope. It excludes training, remote publication and deployment suites.

```powershell
node --import tsx benchmarks/reasoning/audit-lab.mjs
npm.cmd run typecheck
npm.cmd run build
node scripts/test-postgres.mjs tests/unit tests/integration/orchestration.browser.test.ts tests/integration/evaluation-routing.browser.test.ts tests/integration/laboratory.browser.test.ts tests/integration/companion.test.ts tests/integration/workspace.browser.test.ts tests/integration/project-chat-layout.browser.test.ts tests/integration/vscode-sidebar.test.ts tests/integration/desktop-download.test.ts
node scripts/test-postgres.mjs tests/unit/advanced-reasoning.test.ts tests/unit/orchestration.test.ts tests/unit/named-document.test.ts tests/unit/research-validation.test.ts
```

The Edge browser tests need installed Edge, local CPU llama.cpp and the Qwen2.5 0.5B fixture. The build creates local distribution files. It does not update installed Desktop or VS Code packages.

## Delivery inventory

* `apps/server/src/modules/reasoning/` contains assignment, controller, graph, dependencies, comparison, numeric, analysis and evidence modules. [Architecture and settings](ADVANCED_REASONING.md) describe strategy overrides and resource limits.
* Server integration extends orchestration policy and route, chat, authorized skill execution, research answer checks, the TypeScript sandbox worker, named knowledge resolution, semantic policy and Studio and gateway request schemas.
* `apps/studio/src/routing.tsx` provides preferences and expandable evidence. `apps/vscode/` and `apps/desktop/` receive progress and render summaries. Existing local approvals and published model eligibility remain in force.
* `tests/unit/advanced-reasoning.test.ts` and `tests/unit/named-document.test.ts` exercise new and existing paths. `benchmarks/reasoning/verification-*.mjs` and `benchmarks/results/phase3-*.json` contain reproducible evaluation code and redacted receipts.
* Existing Phase 2 JSON records and feedback links store operational metadata. No SQL migration or schema rollback is required. Disable advanced reasoning to restore the Phase 2 route. See [claims and privacy](CLAIM_EVIDENCE_MANAGEMENT.md), [verification](VERIFICATION_ENGINE.md) and [self-correction](SELF_CORRECTION.md).

## Completion and readiness

- [x] Audited prior code and verified dependencies.
- [x] Integrated six strategies, bounded dependency planning and deterministic verifiers.
- [x] Added statement and source checking, independent arithmetic, conservative uncertainty and limited repair.
- [x] Added private execution metadata, settings, status and expandable verification details.
- [x] Exercised all 12 controlled scenarios and evaluated the three configurations on the same 300 cases plus 20 protected prompts.
- [x] Kept operation local-first with no new paid service, training, deployment or Phase 4 work.
- [ ] Demonstrate gains on independent, unfamiliar problems with adequately powered, human-reviewed evaluations and longer output budgets.
- [ ] Validate packaged clients on a second host, larger installed models, GPU admission and a real authorized research service.
- [ ] Repeat the original private schedule under matching conditions and review broader contract, planning, statistical and multilingual coverage.

The controlled checks support local use of the documented workflows. General planning, evidence entailment, calibration and complex project completion remain limited. Keep the Phase 4 gate closed until these gaps and the prior phases’ open acceptance items have been reviewed.
