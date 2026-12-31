# Experience intelligence

In Studio, open **Learning Center → Privacy and Settings**. Turn on only the sources you want to review. Enable personal collection before configuring a project. After new activity, use **Analyze now** for an immediate review. Open a failure, check the evidence and decide whether to dispute it. No model weights or routing policies change.

## Architecture review

At `5e487b0` Phase 1 already held benchmark partitions, observations, a verifier and contamination checks. Phase 2 saved routing decisions when history was enabled. Phase 3 recorded reasoning methods, checks and recovery, with independent arithmetic parsers. Phase 4 owned sensitive-content detection, memory controls and reviewed examples. Phase 5 recorded task experience and owned the leader clock. Studio also stored conversation turns, feedback, agent runs and training and adapter metadata. These records had different meanings and no shared per-owner measurement of repeated errors. A successful process exit alone offered little evidence of correctness.

The [migration](../apps/server/src/modules/db/migrations/pg_024_learning.sql) adds one owner-scoped index over these records. Source transactions queue references. The existing Automation leader processes pending work asynchronously and pauses admission during active inference or assignments. There is no new daemon or cloud service.

```mermaid
flowchart LR
  Inputs[Source transactions] --> Gate[Owner and project permissions]
  Gate --> Queue[(learning_events)]
  Queue --> Reader[Read authorized references]
  Reader --> Check[Independent checks and diagnosis]
  Check --> Evidence[(experiences)]
  Evidence --> Reports[Profiles and curriculum]
  Evidence --> Privacy[Consent and partition checks]
  Privacy --> Review[Candidate review]
  Review --> Export[Validated local export]
  Reports --> Studio[Learning Center and briefing]
```

```mermaid
erDiagram
  LEARNING_SETTINGS ||--o{ LEARNING_EVENTS : permits
  LEARNING_EVENTS ||--o{ EXPERIENCES : produces
  EXPERIENCES o|--o{ EXPERIENCES : corrects
  EXPERIENCES ||--o{ LEARNING_REVIEWS : revises
  EXPERIENCES ||--o| LEARNING_CANDIDATES : supports
  EXPERIENCES ||--o| LEARNING_PROCEDURES : links
  MEMORIES ||--o{ LEARNING_PROCEDURES : references
  LEARNING_SETTINGS ||--o{ LEARNING_REPORTS : snapshots
  LEARNING_SETTINGS ||--o{ LEARNING_GOALS : directs
```

The server implementation is in [modules/learning](../apps/server/src/modules/learning) and [the Studio route](../apps/server/src/http/routes/studio-learning.ts). The authenticated JSON endpoint is `POST /api/studio/learning` with the existing Studio header. Empty scope means the current user's personal workspace. A project ID selects only that owner's project. The API accepts typed actions and derives identity from the server session.

## Reading guide

- [Collection and scheduling](EXPERIENCE_COLLECTION.md), [taxonomy](FAILURE_TAXONOMY.md), [root causes](ROOT_CAUSE_ANALYSIS.md)
- [Weakness discovery](WEAKNESS_DISCOVERY.md), [curriculum](LEARNING_CURRICULUM.md), [quality](LEARNING_DATA_QUALITY.md)
- [Privacy and rollback](LEARNING_PRIVACY.md), [candidate preparation](TRAINING_CANDIDATES.md), [evaluation separation](LEARNING_CONTAMINATION_PREVENTION.md)
- [Acceptance register and measured limits](PHASE_6_ACCEPTANCE.md)
