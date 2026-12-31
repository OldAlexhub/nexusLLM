# Phase 4 · local acceptance register

**Local implementation and targeted validation complete. Production sign-off and progression to Phase 5 remain open.** No production database, downloadable installer or deployed model was changed. No foundation or adapter training ran.

## Evidence and scope

[Assessment and migration](MEMORY_ARCHITECTURE.md) · [Benchmark methodology and raw results](MEMORY_BENCHMARKS.md) · [Privacy controls](MEMORY_PRIVACY.md) · [Future example interface](MEMORY_TRAINING_INTERFACE.md) · [Overview capture](images/memory-overview.png) · [Goal capture](images/memory-goals.png)

The following register distinguishes actual model responses from deterministic service, API, chat and browser assertions. It covers all 20 requests but is not 20 independent blind, end-to-end model evaluations. Data was synthetic and PostgreSQL was disposable. The integration test uses stored chat messages, authenticated server requests and real service calls. Tests exercise some legacy paths with isolated fakes in the wider regression suite. Live reports use real local GGUF inference.

| # | Scenario | Local evidence |
| ---: | --- | --- |
| 1 | Cross-conversation statistics | Live automatic save of R. Fresh chat used R and returned a mean calculation. |
| 2 | Correction | Live “I now prefer Python” changed the next response. Historical query recovered R. |
| 3 | One assignment only | Live response used R with no preference in context. Another thread used Python. |
| 4 | Employment history | Two employers, June 2018 and previous/current queries passed in Studio service. Calendar checks include the user’s time zone. |
| 5 | Restart and resume | Closed the full application context, recreated it using the same PostgreSQL schema, reopened the server and resumed architecture and unfinished release testing in a new thread. No host reboot. |
| 6 | Relationship | Distinct near names, unrelated personal employment and a two-edge dependency were tested. |
| 7 | Goal | Edge entered three milestones and completion evidence for one. Active status, stale edits and version restore were checked through the API. |
| 8 | Hypothetical | Extraction and acquisition declined a possible move. |
| 9 | Quotation | Rewriting someone else's statement did not create a user fact. |
| 10 | Language | Egyptian Arabic preference retrieved from English, and English from Arabic. A separate live morning-drink query needed the hybrid path. |
| 11 | Irrelevance | A mixed-history technical debugging question selected no personal preference. Live generated answer and supplied context were recorded. |
| 12 | Deletion | Removed a recognized record, restarted the application, reindexed the table, consolidated and verified absence. A separate chat check verifies confirmation and replay rejection. |
| 13 | Project isolation | Cross-project lookup failed before a grant, succeeded after explicit sharing and failed after an edit revoked it. |
| 14 | User isolation | Second owner denied in chat, inspection and graph lookup. Independent live vector lookup returned zero foreign hits. Existing agent and customer tests remain in scope. |
| 15 | Temporary conversation | No explicit save or proposal. The message cannot enter the candidate review route. The transcript is retained. |
| 16 | Attribution | A different thread identified the correct originating conversation; source links include message ID and mention date. |
| 17 | Experience | Unauthorized and incorrect arithmetic rejected. Local calculator independently verified 12 × 7 = 84, the approved example became eligible and category deletion removed it. |
| 18 | Conflict | Contradictory cities withheld and a clarification returned. Legacy suggestion replacement tested in Edge. |
| 19 | Long-term project | January, April and June 2017 events distinguish past database, rejection reason and active replacement. |
| 20 | Reconsideration | [Live reviewed recommendation](../benchmarks/results/memory-reconsider.json) retrieved the former advice, goal, limited resources, new priority and abandoned site. The new answer proposed a free venue. |

## Test record

- Before implementation, the dependency check passed 57 focused tests. The baseline scored 201/500. The changed service scored 500/500 on the same 50 synthetic families. Review the limitations and confidence intervals before using this as a forecast.
- A broad run first passed 323/324. A late settings fetch overwrote an in-progress choice. After correcting the form, **327/327 passed across 55 files** in 201.58 seconds, including additional policy tests. A separate filtered browser run passed 3/3 selected tests for setup, GGUF import and the original suggestion workflow. Eleven unrelated cases were excluded, including real training.
- Later changes added conversational deletion confirmation, approval checks for previous recommendations and goal UI refinements. The final release build, including TypeScript checking, succeeded. Vite reported a large Studio bundle. **32/32 focused tests across five files** passed in 10.32 seconds. Counts overlap and must not be summed. The broad run predates those final changes.
- Browser captures use headless Edge with synthetic owner data. The test checks settings, editing, pinning, relationship display and small-screen containment. The live benchmark exercised Qwen3 4B and Nomic on CPU. No remote model service, paid provider or production data was used.

```powershell
npm.cmd run build
node scripts/test-postgres.mjs tests/unit tests/integration/orchestration.browser.test.ts tests/integration/evaluation-routing.browser.test.ts tests/integration/laboratory.browser.test.ts tests/integration/companion.test.ts tests/integration/workspace.browser.test.ts tests/integration/project-chat-layout.browser.test.ts tests/integration/vscode-sidebar.test.ts tests/integration/desktop-download.test.ts tests/integration/memory-center.browser.test.ts tests/integration/memory-continuity.test.ts tests/integration/memory-semantic.browser.test.ts
node scripts/test-postgres.mjs tests/integration/studio.browser.test.ts -t "sets up an owner|imports a verified GGUF|reviews direct conversation facts"
node scripts/test-postgres.mjs tests/integration/memory-continuity.test.ts tests/integration/memory-center.browser.test.ts tests/unit/memory-policies.test.ts tests/unit/memory-review.test.ts tests/unit/memory-semantic.test.ts
```

The capture flag writes synthetic PNGs under `docs/images`. Omit it to leave committed screenshots alone. The browser sequence above assumes installed Edge and the local runtime/model paths described in the benchmark scripts. The filtered Studio run needs its setup and model import cases.

## Change inventory

| Area | Files |
| --- | --- |
| Server | `apps/server/src/context.ts`, `modules/memory/{index,center,understand,recommend}.ts`, `modules/chat/index.ts`, `modules/skills/index.ts`, `http/routes/{studio-chat,studio-memory,memory-center}.ts` relative to server source |
| PostgreSQL | `modules/db/migrations/pg_022_memory.sql` and `scripts/rollback-phase4.sql` |
| Studio | `apps/studio/src/{main.tsx,memory-center.tsx,memory-center.css,memory-semantic.tsx}` |
| Editor and desktop | Shared `apps/vscode/{memory,conversation}.cjs` |
| Evaluation | `benchmarks/memory/{continuity-cases,continuity,live,reconsider}.mjs` and eight `benchmarks/results/memory-*.json` reports |
| Automated checks | `tests/unit/memory-policies.test.ts` and `tests/integration/{memory-continuity.test.ts,memory-center.browser.test.ts}` |
| Operator documentation | [Architecture index](MEMORY_ARCHITECTURE.md), [product guide](PERSONAL_INTELLIGENCE.md), this register, implementation status, roadmap and two PNGs |

## Completion and readiness

- [x] Preserve legacy records, extend owner scopes, test migration and rollback with a pre-existing row.
- [x] Support ten memory categories, temporal correction, explicit saves, optional automatic acquisition, approval, goal evidence, source history and scoped deletion.
- [x] Implement 13 Memory Center sections, temporary chat and local quality reports.
- [x] Measure original and current behavior, test local inference, compare two policy settings and measure lexical retrieval up to 100,000 synthetic records.
- [x] Separate dynamic private records from narrowly verified, revocable arithmetic examples. No training.
- [ ] Establish independent generalization beyond the shared 50 fixture families. Broad mixed-language coverage, extended histories and open-ended answer accuracy need separate evaluation.
- [ ] Validate actual packaged desktop and VS Code clients, including lossless user-bound memory exchange if desired. Current local notebooks stay separate from Studio.
- [ ] Validate sustained maintenance under load, high-volume semantic indexing and replay after real backup recovery on SERVER-OAH. No deployment was attempted.
- [ ] Expand verification beyond arithmetic and test future dataset revocation before any training integration. The current weekly monitor summarizes observations. It does not autonomously tune or promote a policy.

Phase 5 remains closed. The measured results support further local use and evaluation with the above safeguards.
