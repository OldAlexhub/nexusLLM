# Upgrade and rollback

1. Record the currently deployed commit, Node and PostgreSQL versions, storage roots, model digests, champion slots and enabled schedules. Drain or pause active work. Retain existing keys and ownership. Do not test an upgrade against the only live copy.
2. For a pre-028 schema use the existing platform backup procedure, or make a PostgreSQL custom-format dump and a protected copy of the complete data and model trees with writers stopped. Preserve configuration and required encryption keys separately. Verify the copy in an isolated host context. The new archive CLI expects lifecycle tables.
3. Install locked dependencies and build in the new checkout. Start the new application against the isolated database and copied folders with external tools disconnected. The normal startup migration runner verifies history and applies `pg_028_lifecycle`. Check the single migration record and compare prior data and bindings before testing new work.
4. Verify owner sign-in, chat history, project scope, memory, jobs, settings, model paths, existing schedules and ordinary chat. Review Control Center. Upgrade creates no owner policy, training approvals or automatic promotions. Existing independent schedules continue unless explicitly stopped.
5. Exercise an isolated backup and restore. Test emergency stop and restart before enabling Autopilot. Run the [acceptance procedures](PHASE_10_ACCEPTANCE.md).

```powershell
node scripts/test-postgres.mjs tests/integration/continuous.test.ts tests/integration/lifecycle.test.ts
node scripts/test-postgres.mjs --script --import tsx benchmarks/tasks/crash.mjs --lifecycle
```

The disposable migration test populates seven core tables in a Phase 9 schema and compares complete rows after remigration, including the project binding. The crash drill downgrades and reapplies migrations 023–028. These fixtures cover representative records. Production-size upgrades require separate rehearsal.

## Reversal

Prefer restoring the verified pre-upgrade copy and prior binary together. For a disposable downgrade, disable Autopilot, drain the queue, close all application processes, check the selected database and search path, inspect [the rollback script](../scripts/rollback-phase10.sql) and execute it with PostgreSQL error-stop enabled. This removes lifecycle controls, logs, links, reports and archive receipts. It cannot reverse already completed work or restore prior program settings. Record and disable sensitive schedules separately before downgrading. Older binaries do not enforce lifecycle stops.
