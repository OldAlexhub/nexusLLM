# Autonomous execution

In AI Workspace, attach the source files, select **Run in background**, enter a specific request and send. For example, try “Compare transit providers and prepare a spreadsheet and chart” with [the example data](../benchmarks/tasks/fixture.mjs). **Run now** raises priority. **Schedule** and **Make recurring** open a form for explicit confirmation. Chat remains conversational by default. Temporary conversations and specialist playgrounds are excluded from personal assignment intake.

Use **Task Center** to inspect the execution plan, progress, decisions and deliverables. Click an assignment to amend the objective or supply missing inputs. New assignment accepts structured fields under input IDs. A local model is optional for deterministic work. Select a local model recommendation to use inference. A successful run verifies its supported operations. Review suggested recommendations and OCR with the source before acting.

```mermaid
flowchart LR
    Studio --> Intake[Owner and policy checks]
    Intake --> Graph[Versioned graph]
    Graph --> DB[(Local PostgreSQL)]
    Automation -->|leader only| Jobs
    Jobs -->|fenced claim| Graph
    Graph --> Local[Local tools and inference]
    Graph --> Pair[Explicit client pairing]
    Local --> Checks[Independent checks]
    Pair --> Checks
    Checks --> DB
    DB --> Results[Task Center and briefing]
```

Keep the server and PostgreSQL running. Closing a client leaves server work queued or running. A disconnected client cannot provide its workspace inventory. The paired desktop or VS Code client can submit it later. A powered-off server resumes through the queue when restarted. No other computer supplies inference.

## Where this fits

The pre-change review at `7f7f8a1` found a leased Jobs runner, an Automation workflow clock, fixed-size agent loops, tool-specific approvals, specialist tasks, training and evaluation queues, browser routines, coding snapshots and the Phase 4 maintenance timer. These services continue to own their original records. The extension adds an assignment graph and scheduled occurrences to Automation and registers a resumable job type. Existing scheduled tasks remain in Automations.

Phase 1 supplies verification and measurement. Phase 2 supplies classification, preferences and eligible model routing. Phase 3 supplies planning checks, numerical review, evidence reconciliation and bounded source repair. Phase 4 provides scoped preferences and opt-in example review. No new daemon, paid model, automatic training or production rollout is required.

- [Engine and API](TASK_ENGINE.md) · [Schedules](TASK_SCHEDULER.md) · [Overnight](OVERNIGHT_WORK.md)
- [Roles](AGENT_COORDINATION.md) · [Permissions](TASK_PERMISSIONS.md) · [Recovery](CHECKPOINT_RECOVERY.md)
- [Resources](RESOURCE_MANAGEMENT.md) · [Artifacts](ARTIFACT_MANAGEMENT.md) · [Windows](WINDOWS_BACKGROUND_SERVICE.md)
- [Measured acceptance and remaining scope](PHASE_5_ACCEPTANCE.md)
