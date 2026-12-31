# Privacy and deletion

The authenticated tenant and user determine the scope. Studio checks permission and its anti-CSRF header on mutations. Neither the UI filter nor a model-suggested ID authorizes a record. Personal and project records stay private to their owner. A project grant is explicit, limited to another project of that owner and revocable through **Project access**. Editing or invalidating a shared fact clears grants. The original organization and published customer/agent policies remain in force.

## Choose what persists

- Session or conversation context may remain in history. Start a new **Temporary** thread to skip long-term memory reads, writes, behavioral observations and local proposals. Temporary here means memory-free chat. The transcript is still stored. Delete the chat separately if necessary.
- Sensitive automatic acquisition and behavioral learning require opt-in. Credentials, card security codes, secret keys and verification codes are rejected by patterns. Patterns cannot identify every secret. Never submit secrets to chat. Input documents and tool results do not become personal profile instructions.
- Temporary records expire in one day and short-term records in 30 days. Long, persistent and periodic-review records remain until corrected or removed. Pins affect ranking. Expiry excludes ordinary retrieval. It does not reclaim storage.
- **Export memories** streams authorized summaries. Individual **Export record** includes available source, history, relationship, grant and example details. Store exported files securely.

## Delete and verify

For a single clear memory, say “Forget that”. For the current thread, say “Forget that conversation”. The assistant shows a record count and a confirmation phrase. A ten-minute confirmation is bound to the current owner, conversation and revision set. Repeating it or changing those records invalidates the request.

Choose **Delete** on one record or open **Privacy and Settings → Forget selected memories**. Select category, project, conversation ID or dates, then type `DELETE`. **Clear all personal memory** leaves project records alone. Use the behavioral and relational filters to remove learned patterns or edges. Category filters apply to classified records. Older pending suggestions without category metadata may require manual review.

Deletion removes rows, generated text index entries, vectors, linked approvals, versions, origin links, grants, learning examples and material derived conclusions. Relationship data lives on the record. A merge receipt may display an unavailable source. Opaque record and message IDs block replay through the acquisition pipeline. The service does not rebuild memories by mining old chats. A new explicit statement is a new source. Lookup metrics contain counts, language and timing. Scheduled cleanup prunes old lookup and observation events. Backups, prior exports, independent source documents, separate local client stores and historical chat messages are outside this deletion operation.

Restore backups offline and apply the deletion ledger or replay post-backup deletion requests before returning data to users. There is no automatic purge of independent backup copies. Match backup expiration to the operator’s documented retention policy. Keep independent lineage and revocation receipts before releasing future datasets. Deleting a record cannot erase information from an already trained model.
