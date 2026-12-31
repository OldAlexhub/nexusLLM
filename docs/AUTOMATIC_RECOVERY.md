# Bounded recovery

Jobs elect a local leader through PostgreSQL. When a leader reacquires the lease, stale running work is reconciled. Resumable work with fewer than five recorded attempts can be queued again. Non-resumable, cancelled or exhausted jobs require an explicit decision. Assignment steps independently reconcile verified artifacts and durable outbox receipts before repeating operations. Interrupted exports may use their existing retry allowance. Input errors and denial of permission do not acquire a retry entitlement.

A failed campaign launch backs off using the policy cooldown. After the configured maximum it pauses. A comparison submission uses a unique candidate link and transitions to blocked after the allowed attempts. A persisted comparison can be inspected without a duplicate submission. An interrupted backup must be verified or rerun into a fresh directory. No partially written directory qualifies as a verified receipt.

Review a worker failure in Activity. Check the reason and original permissions. Ensure model files and disks are available. Release only the affected stop and approve a fresh execution if necessary. Inspect the old attempt and new result before considering the incident closed. Do not revive deleted evidence, change a protected panel, weaken a promotion gate or bypass a training withdrawal to complete a retry.

## Evidence

- [Actual process exit](../benchmarks/results/phase10-crash.json) interrupted durable delivery. The resumed operation recorded exactly one receipt.
- [Controlled stale records](../benchmarks/results/phase10-operations.json) exercised application restart, successful resumption and exhaustion. This second drill simulates the crash markers.
- [Generation recovery](../benchmarks/results/phase10-recovery.json) exercised a fresh service process, synthetic qualification, targeted regression and missing files with real inference probes.

The application does not restart an offline operating system, reinstall corrupted dependencies, repair a damaged PostgreSQL cluster or reverse external side effects automatically. Use a supervised service and a tested backup procedure on a persistent installation.
