# Assignment engine

The implementation is in `apps/server/src/modules/automation`. `plan.ts` compiles a bounded graph of typed operations from the objective, structured scope, available inputs and routing policy. The original request is retained through amendments. `task-store.ts` owns records, schedules, interventions and history. `assignments.ts` coordinates execution and checks. `operations.ts` calls the actual services. `schedule.ts` and `resources.ts` handle calendar and runtime admission.

```mermaid
erDiagram
  ASSIGNMENT_SETTINGS }o--|| USERS : limits
  ASSIGNMENT_SERIES ||--o{ ASSIGNMENTS : schedules
  USERS ||--o{ ASSIGNMENTS : owns
  PROJECTS o|--o{ ASSIGNMENTS : scopes
  CONVERSATIONS o|--o{ ASSIGNMENTS : originates
  ASSIGNMENTS }o--o| JOBS : current
  ASSIGNMENTS ||--o{ ASSIGNMENT_EVENTS : records
  ASSIGNMENTS ||--o{ ASSIGNMENT_ARTIFACTS : produces
  ASSIGNMENTS ||--o{ ASSIGNMENT_RECEIPTS : reconciles
  ASSIGNMENTS ||--o| ASSIGNMENT_EXPERIENCES : measures
  USERS ||--o{ ASSIGNMENT_BRIEFINGS : reads
```

The assignment row holds the current JSONB snapshot including dependencies, source versions, plan revision, operations, permissions, approvals, evidence and budget counters. Event rows capture creation, plan changes, attempts, decisions and termination. Queued work moves through planning, ready, running, verification and a terminal outcome. Dependency, information, resource, approval and client waits release the job. A failed prerequisite cannot satisfy a barrier. Retry is bounded. Draft and paused work require an explicit start or resume. Archive is terminal. Verification counts reflect committed nodes.

## Owner API

Use the existing authenticated Studio session and `x-nexus-llm: studio` on JSON requests. Paths below are relative to `/api/studio/assignments`. Never place credentials in URLs.

| Method and path | Purpose |
| --- | --- |
| GET / | Latest 200 assignments, files and series in the owner scope, resources and latest briefing |
| POST / | Create a task or series with the strictly validated `spec` in plan.ts |
| GET /{id} | Plan, results, children, files and up to 300 recent events |
| POST /watch | SSE invalidations with reauthentication on reconnect |
| POST /{id}/control | Revision-aware intervention, decision or evidence review |
| GET /{id}/files/{file} | Integrity-checked download |
| POST /settings | Get or set policy, with optional project ID |
| POST /series/{id} | Edit, pause, resume or cancel a schedule |

Example request body for attached files

```json
{"objective":"Analyze operating data and produce a comparison spreadsheet","level":3,"conversationId":"cnv_example","files":["file_example"],"formats":["xlsx","pdf"],"runtime":1800,"retries":2}
```

To add a comparison, send `{"op":"amend","revision":1,"instruction":"Compare provider trends","changes":{"formats":["xlsx","svg"]}}`. For a different dataset, supply the replacement `files` array. To remove an obsolete requirement replace `changes.objective`. `depends` contains existing same-project assignment IDs and `parent` allows a single level of children. Children are separately submitted and can explicitly wait on prerequisites. No model can spawn unbounded child work.

## Future learning boundary

Experience evidence includes classification, revision, roles, models, tools, checks, attempts, durations and failure details. Join the assignment, events and feedback by task ID for the objective and correction history. These records are private operational evidence. `candidate` takes an explicitly reviewed synthetic arithmetic correction, an eligible Phase 4 procedural or reflective memory ID and a wrong answer with `synthetic` explicitly set to true. It checks owner, project, sensitivity, active status, write authority, training consent and independent arithmetic. The existing `memory_examples` review and deletion lifecycle applies. No training data export, practice, adapter creation, competition or promotion runs here. These boundaries preserve the later roadmap phases.
