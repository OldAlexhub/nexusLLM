# Evolving memory · Phase 4

Start in **Studio → Memory → Privacy and Settings**. Existing users keep their suggestion choice. New users start with explicit saves. Goals, project decisions and corrections live outside the model. Retrieval works without a GPU, a running chat model or a network service.

## Assessment before implementation

At `7e4b6b3`, migrations through pg_021 supplied scoped memories, conversation ownership, project foreign keys, Postgres full text search, optional local vectors, conflict exclusion, suggestion approval, exact consolidation and semantic pair review. Direct Studio saves and the owner profile worked. Desktop and VS Code already shared connection-local notebook code. Knowledge collections, project snapshots, verified models and adapters had independent access rules. The Phase 1 scoring functions, Phase 2 prepared context and Phase 3 source verification were usable without schema forks.

The old chat supplement added personal facts regardless of topic. A content edit overwrote its earlier value. Approval receipts had limited source links and lacked a general deletion path for derived conclusions. There was no effective-time model, goal evidence, scheduled owner review or separate consent boundary for future examples. The original benchmark and audit are described in [measurements](MEMORY_BENCHMARKS.md).

## Runtime

```mermaid
flowchart LR
  A[Signed-in Studio message] --> B{Permissions and mode}
  B -->|temporary or off| C[Chat only]
  B -->|eligible user statement| D[Classify and check source]
  D -->|needs approval| E[Existing suggestions]
  E -->|approved| F[MemoryService]
  D -->|authorized| F
  F --> G[(PostgreSQL)]
  G --> H[Scope, dates, conflicts]
  H --> I[Text, relationships and optional local vectors]
  I --> J[Recheck scope and revision]
  J --> K[Budgeted context and source IDs]
  G --> L[Studio review and export]
  G --> M[Opted-in local maintenance]
  L -->|arithmetic only| N[Verified candidate]
```

```mermaid
erDiagram
  MEMORIES ||--o{ MEMORY_HISTORY : versions
  MEMORIES ||--o{ MEMORY_ORIGINS : mentions
  MEMORIES ||--o{ MEMORY_SHARES : grants
  MEMORIES ||--o| MEMORY_EXAMPLES : authorizes
  MEMORIES ||--o{ MEMORY_SUGGESTIONS : approvals
  MEMORIES o|--o{ MEMORY_RECONCILIATIONS : receipts
  MEMORIES o|--o{ MEMORIES : precedes
  PROJECTS ||--o{ MEMORY_SHARES : receives
```

`memories` remains the single authoritative record. Indexed category, slot, effective start, predecessor and revision supplement the old kind, search vector, scope, fact, confidence, importance and expiry columns. `details` holds optional typed metadata with original language, source method, evidence, retention and time precision. A relationship is an edge on the record, scoped and versioned with its text. The owner is the authenticated tenant and user for personal/project scopes. Existing organization, agent and customer records retain their own scope.

A source may be declined, queued, rejected or approved. An active record may be withheld as disputed or expired. Superseded, erroneous and rejected records are archived with a reason. Physical deletion leaves opaque markers. Model interpretation alone cannot confirm a claim. Scope locks serialize additions and corrections. The center checks the expected revision on edits. A trigger records material changes and removes stale embeddings, derived conclusions, permissions and examples. The generated full-text index updates atomically. A failed local embedding leaves a searchable text record.

## Upgrade and recovery

1. Stop writers. Take and restore-test an encrypted PostgreSQL backup, including migrations and settings. Use the normal server migration runner, which verifies checksums. `pg_022_memory.sql` extends existing tables and seeds category, slot and prior approved origins without re-reading chats. Legacy statements with no reliable metadata remain usable through lexical search. Historical versions begin at upgrade.
2. Verify owner counts, source receipts and explicit saves using a disposable copy. The down script is **offline only**. Export new data, resolve temporary chats explicitly and run `psql -v ON_ERROR_STOP=1 -f scripts/rollback-phase4.sql` against the intended schema with the server stopped. Then use the prior build. It retains existing summaries, status and legacy settings, discards Phase 4-only history, policies, shares, examples, markers and receipts without a target. A full snapshot is needed to undo later data mutations. Downgrading restores older privacy behavior.
3. For a failed transaction, restart with the same build and inspect the migration ledger before retry. Never edit the checksum of an installed migration. Reconcile subsequent deletions before re-enabling access to a restored backup.

[Acquisition](MEMORY_ACQUISITION.md) · [Retrieval](MEMORY_RETRIEVAL.md) · [Time](TEMPORAL_MEMORY.md) · [Personalization](PERSONAL_INTELLIGENCE.md) · [Maintenance](MEMORY_CONSOLIDATION.md) · [Privacy](MEMORY_PRIVACY.md) · [Learning](MEMORY_TRAINING_INTERFACE.md) · [Acceptance](PHASE_4_ACCEPTANCE.md)
