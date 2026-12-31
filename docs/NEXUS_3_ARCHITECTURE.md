# NEXUS 3.0 architecture

NEXUS runs the API, inference workers, optional training and PostgreSQL on one installation. Studio controls the server. Desktop and VS Code can separately perform approved work in a local folder. A connected client may be necessary for client-only steps. Closing the UI leaves server jobs intact while the server process runs.

```mermaid
flowchart TD
  UI[Studio · Desktop · VS Code] --> Auth[Sessions and scoped project keys]
  Auth --> Chat[Orchestration and verification]
  Chat --> Engine[Local llama.cpp worker pool]
  Chat --> Tools[Scoped knowledge, memory and tools]
  Auth --> Work[Persistent assignments]
  Work --> Jobs[Leased local workers]
  Auth --> Control[Owner Control Center]
  Control --> Policy[Policy and installation stops]
  Policy --> Manager[Lifecycle scheduler]
  Manager --> Jobs
  Jobs --> Study[Academy practice]
  Jobs --> Experiments[Training and evaluation]
  Study --> Review[Independent validators and example approval]
  Review --> Experiments
  Experiments --> Arena[Paired comparison and retention]
  Arena --> Gate{Evidence and authority}
  Gate -->|No| Feedback[Aggregate diagnosis]
  Gate -->|Yes| Bound[Staged, reversible routing]
  Bound --> Chat
  Bound --> Watch[Monitoring and recovery]
  Watch --> Feedback
  Feedback --> Study
  Chat --> Events[PostgreSQL source records and opt-in outbox]
  Work --> Events
  Events --> Manager
  Events --> Feedback
```

## Authority and execution

The application context wires a single Lifecycle instance into the existing Jobs leader and Automation loop. PostgreSQL stores durable business states. Owners can coordinate existing schedules through short grants. The underlying services still enforce user, tenant, project, runtime and artifact checks. Model output never configures an administrative operation. Local stops and the backup CLI work independently of model availability.

| Concern | Implementation |
| --- | --- |
| Context and leadership | [Context](../apps/server/src/context.ts), [Jobs](../apps/server/src/modules/jobs/index.ts), [Automation](../apps/server/src/modules/automation/index.ts) |
| Durable contracts | [Migration 028](../apps/server/src/modules/db/migrations/pg_028_lifecycle.sql), [owner state](../apps/server/src/modules/lifecycle/state.ts), [decision rules](../apps/server/src/modules/lifecycle/plan.ts) |
| Coordination | [Manager](../apps/server/src/modules/lifecycle/index.ts), [reports](../apps/server/src/modules/lifecycle/reports.ts), [archives](../apps/server/src/modules/lifecycle/backup.ts) |
| User interface | [Owner HTTP route](../apps/server/src/http/routes/studio-lifecycle.ts), [Studio](../apps/studio/src/lifecycle.tsx) |
| Verification | [Acceptance matrix](PHASE_10_ACCEPTANCE.md), [engineering report](NEXUS_3_FINAL_ACCEPTANCE.md) |

## Boundaries

The repository contains multiple generations of features. Conventional API and project permissions continue to work. Manual training and tests retain separate authority. Optional paid integrations remain opt-in. No network model broker, GPU handoff or external training service is required. The server can operate entirely offline with already staged weights, runtimes and local sources. Internet research and first-time asset acquisition need connectivity.
