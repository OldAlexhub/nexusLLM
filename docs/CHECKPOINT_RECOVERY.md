# Checkpoint recovery

Jobs owns the single-server lease, heartbeat and abort controllers. The scheduler links a durable job ID before dispatch. A claim locks the assignment and checks the current lease owner, expiry, job owner, attempt, cancellation flag, task identity and permissions. Each operation records intent before calling its executor. Long operations periodically refresh activity. Artifacts and checks commit together. Work that did not return a valid result is replayed from the last committed node.

An owner action locks the same record, detaches the job and aborts cancellable work. A late worker cannot update the changed assignment. During shutdown Jobs requeues interrupted resumable work. After abrupt loss another server instance must acquire the lease before recovering the orphan. This is a single-machine recovery design.

The private outbox demonstrates destination reconciliation. Its insert and unique task plus approval fingerprint commit independently of the acknowledgement. Replay checks the matching destination row. There is no external send. Other supported external reads are bounded and may be repeated. A future connector with an uncertain write must present a destination receipt or stop for review.

Input hashes and repository revisions are checked before reuse and commit. Plan changes retain verified nodes only when their inputs and dependency chain still match. Source edits invalidate affected descendants. Approval changes require a fresh review. Model and tool failures have bounded retries with delays stored in PostgreSQL. The live process cannot resume mid-token, mid-PDF or inside a sandbox instruction. An unavailable database can delay recovery until connectivity returns.

## Recovery drills

Run `node scripts/test-postgres.mjs --script --import tsx benchmarks/tasks/acceptance.mjs` for graceful restart, controlled interruption, checkpoint preservation, cancellation and deadlines. Run `benchmarks/tasks/crash.mjs` through the same harness for a child that exits after its destination write. The latter checks one receipt, one original calculation and the actual lease wait. [Recorded drill](../benchmarks/results/tasks-crash.json).

## Database rollback

Stop every writer and take a consistent PostgreSQL backup. Roll the application back to the prior revision and run [the rollback SQL](../scripts/rollback-phase5.sql) against the correct schema before starting it. This deletes Phase 5 work and its migration marker. Export required deliverables first. Legacy jobs, workflows, conversations and Phase 4 reviewed examples remain. Restoring a backup is necessary to restore assignment history. The next Phase 5 startup applies `pg_023_assignments` automatically.
