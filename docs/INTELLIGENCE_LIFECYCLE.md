# Intelligence lifecycle

## Persistent flow

```mermaid
sequenceDiagram
  participant U as Owner
  participant C as Control Center
  participant P as PostgreSQL
  participant S as Scheduler
  participant A as Academy
  participant T as Training
  participant E as Evolution
  U->>C: Authorize selected activities and budgets
  C->>P: Commit policy revision
  P->>P: Record eligible source change and outbox reference
  S->>P: Claim events and recheck activity windows
  S->>A: Launch authorized study
  A->>P: Practice, grades and exercise fingerprints
  U->>A: Review individual export candidates
  S->>T: Admit enabled training program
  T->>P: Revalidate permissions and persist split
  T->>P: Save checkpoint, adapter and inference check
  S->>E: Submit one eligible challenger
  E->>P: Save paired results and independent decision
  alt Authorized and eligible
    E->>P: Stage a monitored generation
  else Evidence insufficient
    E->>P: Preserve current routing and log feedback
  end
  S->>P: Create measured review
  C->>U: Show outcomes and pending decisions
```

## Data contracts

`pg_028_lifecycle` adds the installation switch, revisioned owner policy, campaigns, opt-in event outbox, consumer log, candidate links, reports, host samples and backup receipts. Insert and transition triggers record reference-only version 1 events, keyed by owner, source, kind, record and correlation. Consumers take up to 64 due rows using row locks. A unique event reference in the log prevents double application. An event and its acknowledgement commit together. Failures retry after 30 and 60 seconds, then move to a failed state. Replay is restricted to failed events and does not replay a business operation.

The design follows the [transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html). [PostgreSQL locking reads](https://www.postgresql.org/docs/current/sql-select.html) permit concurrent queue consumers to skip claimed rows. The manager inspects authoritative durable state even when optional telemetry is off. No external message service is required.

## Following a result

Start with the decision ID and policy revision in the timeline. Study receipts point to campaign and study IDs. Study ordinals and source fingerprints map through the approved dataset manifest to the training run. `lifecycle_links` connects it to the competition. A generation references the approved competition arm and its parent. Worker progress, checkpoint files, attempt records and resource evidence live in the original services. The controller does not duplicate raw conversations or assessment content in the queue. Aggregate health samples cannot attribute all host consumption to one activity.

Leases and admission control reduce duplicate work. Action-specific receipts and database uniqueness are still necessary at every external boundary. There is no blanket exactly-once guarantee for third-party side effects. Review the [controlled interruption](../benchmarks/results/phase10-crash.json) and [golden run](PHASE_10_ACCEPTANCE.md).
