# Phase 5 acceptance · 31 December 2026

**Local validation for bounded workloads. Release sign-off remains open.** The server can run an authorized plan after Studio closes, retain completed work across a crash, and deliver checked files. This evaluation covers a Windows development PC, disposable PostgreSQL and synthetic inputs.

## What changed

The [architecture review and execution diagram](AUTONOMOUS_EXECUTION.md) start at `7f7f8a1`. Automation owns the clock. Jobs owns leasing and shutdown. [Task records and database relationships](TASK_ENGINE.md) extend both with versioned operations and durable receipts. The [ten cooperating roles](AGENT_COORDINATION.md) share typed operations. They use existing inference, tools, code isolation and verification services. Independent input reads can run concurrently. Model use is bounded.

| Path | Change |
| --- | --- |
| `apps/server/src/modules/automation` | Extended `index.ts`. Added `assignments.ts`, `task-store.ts`, `plan.ts`, `operations.ts`, `measure.ts`, `deliver.ts`, `resources.ts` and `schedule.ts`. |
| `apps/server/src` | Context and HTTP registration, Studio assignment and admin routes, reasoning graph integration. |
| [pg_023_assignments](../apps/server/src/modules/db/migrations/pg_023_assignments.sql) | Eight owner-scoped or task-linked tables for series, assignments, settings, events, artifacts, receipts, experiences and briefings. Tested [rollback](../scripts/rollback-phase5.sql) and reapplication on a disposable database with a retained user. Back up first. Rollback removes Phase 5 history. |
| `apps/studio/src` | Chat actions in `main.tsx` and Task Center in `task-center.tsx` and `task-center.css`. |
| `apps/vscode` and `apps/desktop` | Shared client, panel and desktop main process now support revocable task controls and confirmed folder inventory. |
| `tests/integration`, [benchmarks](../benchmarks/tasks), [results](../benchmarks/results) | Assignment integration and browser tests, fixture, compatibility baseline, laboratory, acceptance, forced exit, runtime, format and local inference scripts. Added package commands. |
| `docs` and `scripts` | Architecture, acceptance, screenshots, roadmap and status, [Windows startup wrapper](../scripts/windows-background.ps1) and rollback. |

[Permissions](TASK_PERMISSIONS.md) cover chat, reviewed plans, assisted execution, autonomous execution and scheduled work. [Scheduling](TASK_SCHEDULER.md) includes one-time, interval, calendar, cron, dependency and attachment triggers, overlap and missed runs. [Overnight work](OVERNIGHT_WORK.md) adds window limits and an owner briefing. See [resource settings](RESOURCE_MANAGEMENT.md), [checkpoint behavior](CHECKPOINT_RECOVERY.md), [artifact validation](ARTIFACT_MANAGEMENT.md) and [Windows setup](WINDOWS_BACKGROUND_SERVICE.md).

## Measurements

Before editing, 64 selected tests across nine files passed in 29.78 seconds. In the [original](../benchmarks/results/tasks-baseline.json) and [compatibility](../benchmarks/results/tasks-compatibility.json) runs, all 15 legacy calculator jobs verified on each side. Mean elapsed time rose from 35.40 to 40.77 ms and mean queue time from 17.87 to 21.60 ms. These small sequential samples do not establish a general performance change.

The [deterministic laboratory](../benchmarks/results/tasks-lab.json) passed **200/200** in 4.952 s. The Phase 1 evaluator scored assertions. There were 25 planning checks, 20 each for dependencies, scheduling, recovery, resources and tools, and 15 each for permissions, controls, deliverables, coordination and end-to-end assignments. All 15 end-to-end jobs completed without operation retries. They averaged 7 ms queued and 114.8 ms elapsed. All 25 files passed download verification. Peak sampled Node RSS was 328.93 MiB. The fixtures issued the required approvals. The permission suite detected no unexpected grant. Recovery cases include classification and checkpoint reuse, so their count is not a count of process restarts.

## Acceptance register

The [17 server checks](../benchmarks/results/tasks-acceptance.json) passed in 12.259 s. The [Edge test](../tests/integration/task-center.browser.test.ts) covers 1. The [local inference run](../benchmarks/results/tasks-live.json) covers 6 and 20. A pass means the listed condition was observed, including intentional pauses, cancellation and expiry.

| # | Result and evidence |
| --- | --- |
| 1 | Passed. Submitted an analysis in Edge, closed the tab while queued, ran the worker without a page, reopened Task Center and downloaded the spreadsheet. |
| 2 | Passed. Recreated the server context at an export boundary. Recovery took 273 ms. Previously verified work was retained. |
| 3 | Passed. Recovery after a destination write took 115 ms with one receipt. The separate [hard exit drill](../benchmarks/results/tasks-crash.json) terminated the process with exit 71. Recovery including lease expiry took 15,105 ms. Two outbox attempts produced one receipt and zero duplicate effects. Calculation, report and export each ran once. |
| 4 | Passed. The report occurrence was created 14 ms after its target and produced three files. The harness polls the scheduler directly. A previous single sleep could wake early. The revised test checks the pre-slot state, waits for the clock and requires one committed run within two seconds. |
| 5 | Passed. Three simulated slots produced distinct runs and file IDs under competing ticks. |
| 6 | Passed. A single chat slot was reserved for interactive work. The background task entered a resource wait and then completed. See the paired timing below. |
| 7 | Passed. Injected one connection reset during export. The second export attempt succeeded and analysis ran once. |
| 8 | Passed. Analysis and files existed with zero private outbox receipts before approval. A wrong fingerprint was rejected. No external communication occurred. |
| 9 | Passed. An amendment produced revision two with a chart. The source input had one verification event. |
| 10 | Passed for the sample. A failing QuickJS arithmetic test passed after the isolated correction. Checked the corrected archive, test evidence and unchanged original source. |
| 11 | Passed. Independently checked 16 derived values across four provider periods, the 19-point North deterioration, associated factors, chart, spreadsheet and script. |
| 12 | Passed. Three files contributed line references. The signed amendment yielded $219, the other contract $50. Conflicting rate sheet flagged. |
| 13 | Passed for the bridge. With the client absent, server output remained available. Wrong-client and replay attempts failed. One authorized inventory resumed the task. |
| 14 | Passed. Cancellation stopped a controlled child process, released its reservation and prevented new output. |
| 15 | Passed. A controlled zero quota paused work and retained an existing file. No physical disk was filled. |
| 16 | Passed. A restrictive deadline expired with one file preserved and no completion claim. |
| 17 | Passed for a shortened window. Two jobs ran and a simulated clock advanced to the briefing. A full night remains untested. |
| 18 | Passed. A project preference affected the report and unrelated private content stayed out. |
| 19 | Passed. A verified synthetic correction produced an opt-in review candidate. No training took place. |
| 20 | Passed for a supported transit analysis. Local inference, deterministic tools, source verification, seven files, script replay and terminal checks completed. |

## Local model and files

The [workload](../benchmarks/tasks/live.mjs) queued a synthetic transit comparison before initiating interactive chat. The interactive lease was active when the worker tried to use the model. Background work yielded and resumed without user intervention. On CPU llama.cpp b12774, Qwen3 4B Instruct 2507 Q4_K_M ran with four threads, one chat slot, a 4,096-token context and an 8,192 MiB configured ceiling.

| Measurement | Observed |
| --- | --- |
| Warm-up, measured separately | 11.600 s |
| Interactive alone and with work queued | 3.641 s and 4.490 s, up 23.31% for one pair |
| Assignment including contention | 13.224 s, first claim after 22 ms, model step 5.529 s |
| Execution | 11 of 11 operations on their first attempt, seven checked artifacts, no manual action |
| Whole-system average CPU | 21.30% |
| Sampled peak Node RSS | 385.07 MiB |
| Model worker estimate | 3,564 MiB |
| Largest observed drop in free system RAM | 1,272.84 MiB |

These memory measurements have different scopes and cannot be added. The scheduler can defer a new model step. It cannot interrupt an already running inference to guarantee latency. In an earlier launch, dynamic memory admission rejected warm-up when only 2.1 GiB of AI budget was available. Retrying later with sufficient free memory succeeded. An earlier open-ended model reply failed schema validation. The final workload uses a constrained draft suggestion and report ordering. Deterministic tools calculate and verify the numbers. Exhausted recommendation attempts can leave partial results.

North fell from 94% to 75% on time. Delivery fell from 98% to 80%, and complaints rose from 4.08 to 33.33 per thousand trips. South reached 97% on time. Lower availability coincided with North's decline. These observations alone cannot establish causation.

- [PDF report](../benchmarks/results/tasks/nexus-report.pdf), [workbook](../benchmarks/results/tasks/nexus-report.xlsx), [chart](../benchmarks/results/tasks/chart.svg), [Markdown](../benchmarks/results/tasks/nexus-report.md) and [JSON](../benchmarks/results/tasks/nexus-report.json)
- [Source digests](../benchmarks/results/tasks/sources.json) and [reproduction script](../benchmarks/results/tasks/reproduce.cjs). The separate [input fixture](../benchmarks/results/tasks/input.json) replayed all metric rows exactly. The [run record](../benchmarks/results/tasks-live.json) includes artifact sizes and hashes.
- [Additional runtimes](../benchmarks/results/tasks-runtimes.json) matched the local four-row, nine-column parse in Python (9.816 s) and R (2.197 s). OCR extracted 125.50 USD in 1.013 s. The result stayed partially complete pending visual review. A separate smoke run reopened ten export formats.
- [Task Center overview](images/tasks/overview.png) and [verified results](images/tasks/results.png) were captured in Edge with synthetic data.

## Reproduce locally

Use the repository dependencies, a supported Node version (tested with 24.22.2), PostgreSQL binaries and Edge. Set `NXLLM_TEST_PG_BIN` if PostgreSQL 18 is outside its default location. The harness uses disposable local clusters. The commands overwrite benchmark outputs. The baseline command records compatibility on this branch. For the original baseline, copy the standalone `baseline.mjs` into the same relative path in an isolated checkout at `7f7f8a1` with dependencies installed.

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd run test:tasks
npm.cmd run bench:tasks
foreach ($test in 'baseline','acceptance','crash','smoke') {
  node scripts/test-postgres.mjs --script --import tsx "benchmarks/tasks/$test.mjs"
  if ($LASTEXITCODE) { throw "Failed $test" }
}
Get-Content -Raw benchmarks/results/tasks/input.json | node benchmarks/results/tasks/reproduce.cjs
```

The following additional checks require existing local science and OCR assets in `.nxllm-dev`, the named model under `.nxllm-dev/models` and `.nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe`. No model or runtime binaries are included in this change.

```powershell
node scripts/test-postgres.mjs --script --import tsx benchmarks/tasks/runtimes.mjs
$env:NEXUS_TASK_MODEL='Qwen3-4B-Instruct-2507-Q4_K_M.gguf'
node scripts/test-postgres.mjs --script --import tsx benchmarks/tasks/live.mjs
```

Type checking, build and the focused suite passed (7 tests in 2 files). Vite warned about large chunks. The broader selected regression run passed 330 tests across 56 files in 221.91 s during development. The browser test overlaps the focused run. Training workflows were excluded. To reproduce that selection, run the following after building.

```powershell
node scripts/test-postgres.mjs tests/unit tests/integration/orchestration.browser.test.ts tests/integration/evaluation-routing.browser.test.ts tests/integration/laboratory.browser.test.ts tests/integration/companion.test.ts tests/integration/workspace.browser.test.ts tests/integration/project-chat-layout.browser.test.ts tests/integration/vscode-sidebar.test.ts tests/integration/desktop-download.test.ts tests/integration/memory-center.browser.test.ts tests/integration/memory-continuity.test.ts tests/integration/memory-semantic.browser.test.ts tests/integration/task-center.browser.test.ts
```

## Completion checklist and Phase 6 decision

- [x] Reuse existing services, migrate and roll back a test database, check legacy jobs, retain task state outside HTTP sessions.
- [x] Exercise dependency planning, approvals, scheduling, cancellation, resumption, confirmed client input, delivery and morning briefing.
- [x] Run the 200-case laboratory, 20 scoped acceptance scenarios, forced exit and real CPU workload. Save outputs and screenshots.
- [x] Check the Windows wrapper with `-CheckOnly`. Leave operating-system registration and production unchanged.
- [ ] Run overnight and multi-day endurance, real reboot, database outage and sustained resource-pressure tests on SERVER-OAH. GPU and VRAM behavior remain unmeasured here. CPU and GPU targets are admission controls.
- [ ] Validate packaged VS Code and desktop clients. The HTTP bridge was exercised with test clients. Windows installation, disconnection inside packaged clients and unrestricted PC control were outside the test. The paired inventory accepts confirmed top-level names only.
- [ ] Broaden workload coverage. The planner handles listed input contracts and typed operations. Software repair evidence covers an arithmetic fixture in isolation. General multi-file development, unfamiliar contract formats, open-ended autonomous research, external provider reliability and arbitrary database workflows need separate evidence. Public query execution requires approval. The private receipt test makes no guarantee about other destinations.
- [ ] Evaluate larger histories, simultaneous users and deployment limits. Dashboard summaries show up to 200 recent assignments. Approval and information waits may require user action.

**Phase 6 remains closed.** The local execution history and explicitly reviewed candidate interface are available for later evaluation. Defer promotion until the remaining gates have independent evidence. No automatic training, distributed execution, production deployment or external messaging was performed.
