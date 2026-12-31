# Collection and scheduling

`learning_events` is a transactional queue of foreign keys. Unique owner, scope, source kind and reference prevent repeat capture of the same event. Each measurement stores a version, owner and time, source references, a normalized problem fingerprint, outcome, method, available resource metadata, evidence and a diagnosis. Missing fields remain unknown. The original records stay in their source systems. Human decisions append to `learning_reviews`. A correction has its own event and links to its parent when available.

| Source | Collected evidence | Limits |
| --- | --- | --- |
| Studio messages | Adjacent request and response references, observed model, token and latency metadata, language hints, strategy, tool and retrieval indicators | Personal Studio conversations and their project scope only. Assignment cards and temporary chats are skipped. |
| Follow-up and feedback | English and Arabic correction cues, explicit feedback, repeated prompts, model changes and reformulation hints | A vote, change of preference or request to try again cannot establish a factual failure. |
| Routing history | Selected model identity, available fingerprint and adapter, policy revision, outcome, elapsed time, recovery and verification signals | Depends on history being enabled. A routing success does not certify a correct answer. |
| Assignment evidence | Operation, role, revision, status, analysis, code test, document, research and tool chain, scheduled series, retries and available resources | A completed task needs a checked calculation, analysis, rate comparison or test step to count as verified. Verification scope stays limited to the recorded operation. |
| Reviewed memory examples | Authorized synthetic expressions rechecked with two parsers | Excludes raw memory contents. Ordinary preferences remain in Phase 4. |
| Laboratory | Development case metadata, first trial and latest attempt per case and target, measured outcomes, runtime and target identifiers | Up to 2,000 observations per completed run. Validation and protected material excluded. |
| Agent and existing training runs | Terminal state, available model or token count | Operational accounting only. No training launched. |

Capture is prospective. It does not backfill historical chat text. Standalone unscoped API activity, arbitrary specialist logs, edits outside NEXUS and direct operating-system activity are excluded. A short conversation context can miss a long-range correction.

## Maintenance

The Phase 5 leader checks resources before taking up to 48 references per tick. Manual analysis drains up to 100 in the selected scope. A PostgreSQL [locking read](https://www.postgresql.org/docs/current/sql-select.html) skips locked queue entries. Earlier pending turns in a conversation take precedence. A failed transaction rolls back its derived rows. Retries wait one, two and four seconds before an event is blocked. The owner can retry blocked work. Diagnostic tables never feed the capture triggers.

Each scope stores its next due time, dirty flag and completed report snapshots. Elapsed UTC intervals default to one hour, one day, seven days and thirty days. The longest due interval wins. Concurrent ticks lock the same schedule row. Idle hourly passes skip unchanged analysis. Longer passes apply retention and rebuild the bounded rolling report, including coverage, skill proposals and candidate distribution. These are interval labels, independent of the local overnight window. There is no calendar-month guarantee. Task Center adds the latest personal analysis to an existing morning briefing on read.

Only event processing is incremental per source. Changed profiles still require a grouped SQL scan across the configured window. The UI reuses saved results and marks newer evidence. Filters query current records. The explorer paginates 40 entries at a time. Reports show up to 400 matched profiles and the latest 30 history entries. A dashboard filter can be slower than opening a saved analysis.
