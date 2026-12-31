# Owner administration

Sign in privately with an active platform owner session. Open Studio → Control Center. A revoked or inactive user loses administrative access even if the tab stays open. Commands require a Studio session, the Studio request header and schema-validated bodies. Consequential controls require explicit consent. The service does not accept a model-generated privilege grant. Keep the private interface inaccessible from the public internet.

## Recommended starting configuration

Start in manual mode. Inspect the inference runtime, local model identity, reserves and [backup drill](BACKUP_AND_RESTORE.md). Enable only maintenance with an appropriate time zone and a daily review. Add experience collection only with consent. Introduce assignments, learning and finally training separately. Keep production promotion manual. Enable event collection only if the reference log is appropriate for the installation.

During the first week compare application memory, pending work, disk growth, response times, time spent in model loading, missed schedules and owner decisions. Leave the machine awake for server-compatible assignments. Pause nonessential work if system memory drops. Review failures before retrying. Preserve receipts for rejected and successful candidates.

## Interfaces

`POST /api/studio/lifecycle` accepts a discriminated operation. The [route definitions](../apps/server/src/http/routes/studio-lifecycle.ts) and [strict schema](../apps/server/src/modules/lifecycle/plan.ts) define all supported fields. Settings use an optimistic revision. After a conflict, discard the stale draft and apply reviewed edits to the current policy.

| Operations | Scope |
| --- | --- |
| board, ask, inventory | Owner and tenant data, plus installation health and aggregate storage |
| configure, campaign, allocate, change | Personal policy and explicitly scoped studies |
| task | Delegated task controls with current revision and fresh authorization |
| control, tomorrow | Installation stops across all users |
| report, replay | Owner reviews and retry of failed event delivery |
| backup, preview, cleanup | Installation archives, owner receipts and expired scratch files |

A control request succeeds when the stop is committed and cancellation signalled. Check the job states to confirm that workers finished. See [emergency controls](EMERGENCY_CONTROLS.md). An installation administrator must also protect local service credentials, logs, artifacts, backups and the operating system account.
