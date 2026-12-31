# Evolution governance

[Migration pg_027](../apps/server/src/modules/db/migrations/pg_027_evolution.sql) is additive. Existing defaults, role grants, training statuses and laboratory data are preserved. The earlier experimental adapter approval prohibition remains in force.

| Table | Authority and integrity |
|---|---|
| evolution_policy | Append-only owner revision, settings, reason and timestamp |
| evolution_panels, evolution_exposures | Sealed questions and one-use fingerprints |
| evolution_runs, evolution_samples | Frozen plan, write-once decision and unique immutable observations |
| evolution_generations, evolution_slots | Immutable approval lineage and versioned active pointer |
| evolution_bindings | Hashed conversation admission and historical generation |
| evolution_health, evolution_events | Append-only operational observations and audit trail |
| evolution_schedules | Owner scope, cadence, next due time, fingerprint and status |

Use authenticated Studio requests with the existing Studio header, active training permission and platform owner check. Policies and pointers are serialized by database locks and optimistic versions. A private adapter cannot be promoted across users. Project ownership alone gives no promotion privilege. The worker rechecks current ownership and policy at activation. Auto promotion needs separate affirmative consent. Revoke it by saving manual mode.

Protected panels are excluded from the Learning and Academy partition guard and Training contamination scan. No ordinary conversation is replayed automatically. Owner-visible sealed results are aggregate only. Failed or insufficient results generate diagnostic recommendations. Learning ingestion is conditional on enabled telemetry and uses only status and capability. No hidden answer or inferred positive training label is exported.

## Trust and retention

The server, database administrator, installed binaries and independent panel curator remain trusted. Database triggers prevent accidental edits through normal write paths. An administrator with schema privileges could alter records. These controls do not prove the independence, license validity or completeness of owner-supplied material. The sealed table is sensitive even without direct UI exposure. Use restricted local database access and protected backups. Keep private data out of panels and review notes. Source withdrawal invalidates dependent training artifacts. There is no general self-service erasure path for append-only evidence. Resolve legal retention and erasure procedures before a multi-user deployment.

[Acceptance](PHASE_9_ACCEPTANCE.md) records the scope of testing, unsupported cases and remaining launch gates.
