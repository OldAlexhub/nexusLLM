# Consolidation and monitoring

Under **Privacy and Settings**, enable nightly or weekly work and choose a server-local hour from 0 to 23. Both schedules start off. The process polls every five minutes, checks available RAM and worker activity and selects at most four due owners. It defers below 1 GiB free or when inference is busy. A persisted last-success marker and transaction advisory lock prevent duplicate committed owner jobs. Failure rolls back the report and completion marker. A later tick can recover after restart. Previously written vectors may remain, guarded by current content.

| Window | Work |
| --- | --- |
| Immediate | Confirm explicit writes after persistence. Maintain full text, remove stale derived results and attempt local indexing. |
| After eligible interaction | Observe permitted recurring requests. Three distinct conversations within 90 days may trigger a suggestion. |
| Nightly | Refresh up to 12 missing or mismatched local vectors outside the consolidation lock. Check up to 5,000 active personal records and eight project scopes, each bounded. Archive normalized duplicates, preserve original rows and strengthen retained importance. |
| Weekly | Review disputes, aging records, goal review dates, repeated edits and unused important preferences. Summarize the current and preceding seven days of lookup and feedback counts. |
| Manual | **Consolidate now** and **Review now** run owner checks. **Review related memories** offers the existing local semantic comparison and approval flow. |

Only exact normalized equivalents with compatible structured data can be archived automatically. Repetition increases salience, never verified truth. Scheduled similarity hints use at most 64 cached vectors in matching project and model scopes. Pair review can use a local model. A person must decide any semantic merge. Reconciliation stores source IDs and digests. Correcting or deleting a source invalidates derived content. A retained archived original can be restored.

Review reports and policy history in the settings panel. Search hit counts measure candidate presence. Incorrect and irrelevant flags come from the owner. Time, scope and category vetoes still apply to pinned entries. The balanced and strict settings are versioned choices. Re-select the previous setting to roll back. [Offline comparisons](MEMORY_BENCHMARKS.md) report protected regressions. Neither setting promotes itself. The runtime weekly report compares observed usage, not an automatic replay of private conversations.

Limits include bounded scan coverage, incomplete rotation on very large accounts and cold-start costs. Busy checks occur between work units. Ongoing SQL or embedding calls cannot be guaranteed to yield instantly. No multi-night soak on the destination hardware has been performed.
