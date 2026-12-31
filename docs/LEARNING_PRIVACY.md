# Learning privacy and recovery

Collection starts disabled. Studio requires an authenticated owner of the selected workspace with chat and memory-write permissions. The service derives the tenant and user from the current identity. API keys cannot select another user's experiences. Each project must belong to the same tenant and user. Personal and project evidence stay separate.

| Control | Effect |
| --- | --- |
| Account and project | Both must authorize the source. Project flags cannot override disabled account permissions. The shorter retention and lower record cap win. Exclusions combine. |
| Conversation | Excluding a conversation removes its queued and derived learning records. Temporary conversations never enqueue chat examples. Re-enabling is prospective. |
| Telemetry | Enables scoped routing and task evidence and terminal operational events. Does not authorize training examples. |
| Conversation and correction | Separate capture flags. Explicit feedback can use nearby source turns for verification. Personal candidate content requires both switches and Phase 4 consent. |
| Review and export | Separate owner controls. Dataset downloads also require training-management permission. Revoking Phase 4 training consent removes prepared candidates and invalidates reports. |
| Personal, project and synthetic | Candidate authority is specific to the selected pool. Organization consent is recorded for future policy. Cross-owner sharing remains disabled. |
| Semantic comparison | Uses the configured local embedding model for supported group labels only. No additional message embedding store. |

Privacy changes are consequential. Disabling collection, turning off a capture source, or adding excluded subjects purges captured learning history across the affected scope. Restricting a capability can remove previously prepared candidates. Disabling account collection covers all projects. Studio requests confirmation of these changes. User-authored goals and original source records remain separate.

## Content and deletion

The queue stores source IDs. The worker applies Phase 4 secret and sensitivity detection plus additional restricted-data patterns. Unaccepted conversation inputs are removed from the queue. Worker errors log only the source class, retry number and blocked state. Content filtering cannot prove anonymity. Avoid enabling collection on confidential projects. Do not include private information in goal or cluster labels.

Deleting a source record cascades through its references. Message edits also invalidate dependent records. Rejecting evidence removes candidate payloads. Withdrawal drops the correction event. Experience deletion removes associated reviews, candidate, procedure links and affected scope snapshots, then schedules recomputation. Linked existing memories have their own Phase 4 lifecycle. Reports are snapshots. Candidate review changes take effect on the next analysis. Downloaded copies and backups cannot be recalled. Deleting records cannot automatically undo any hypothetical future model updates.

## Operations

The default target is 90 days and 100,000 events per scope. Longer and manual maintenance passes prune up to 5,000 excess and 5,000 expired events, with dependent records. This is a cleanup target, not a hard disk quota. Schedule repeated maintenance after a large import. PostgreSQL stores the queue, measured profiles, reviews and goal history. Archive with the normal protected database backup process. Monitor disk space, include the underlying source tables and validate restoration on a separate local database.

For rollback, stop all writers and back up the database. Export required authorized data first. Use [rollback-phase6.sql](../scripts/rollback-phase6.sql) on the correct schema. This removes Phase 6 tables, capture triggers, conversation exclusions and the migration marker. Roll back the application before restarting. Apply this downgrade before removing Phase 5 or Phase 4. The next Phase 6 startup reapplies `pg_024_learning`. Restore from backup to recover prior learning records.
