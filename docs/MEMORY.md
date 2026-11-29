# Memory and conversation learning

Memories live in PostgreSQL and survive application restarts and redeployments. Studio supports personal,
project and organization views, editing, expiry, archive/restore, permanent deletion and JSON export.
Specialists also use agent/customer scopes. Personal and project memories belong to their creator, including
when another workspace member is an administrator. Exports stream all authorized records in bounded pages.

## Learning from conversations

Enable **Memory → Enable memory suggestions** to collect straightforward facts from your own ordinary chat
messages. Examples: “My preferred language is TypeScript” and “I prefer short answers for code reviews”.
This is a conservative English rule-based detector, not general semantic inference. It ignores assistant output,
specialist conversations, fenced code, quoted lines and common credential-like statements. It proposes at most
five facts per message and keeps at most 100 pending suggestions per user/workspace. It does not run another model.

Suggestions retain their source message and remain outside retrieval until approved. A new value for the same
recognized fact label is shown as a possible contradiction. **Replace conflicting memories** explicitly archives
the older values; rejecting leaves existing memory unchanged. If memory changed after the review opened, refresh
before deciding. Repeated submissions/decisions cannot create duplicate approvals.

The detector is deliberately limited: it can miss paraphrases and cannot decide whether a statement is true.
Review each suggestion. Direct “remember that …” instructions remain explicit memory requests, and manually
entered memories remain available. Recognized conflicting active values are excluded from retrieval until one
is edited or archived. This is a guard for labeled facts, not a general contradiction solver.

## Projects and consolidation

Project facts are visible only to their owner in that project; they are not retrieved in personal or other-project
conversations. Explicit remember requests in a project also use its scope. Deleting a project removes its project
memories and suggestions; the confirmation explains this and conversations are preserved without the project.

**Consolidate duplicates** archives exact normalized duplicates in the selected private scope, keeping a record
of the originals. Different expiration dates remain separate. It does not automatically rewrite or merge the
meaning of distinct statements. Concurrent duplicate inserts are serialized per scope. Expired and archived
memories are excluded from answers; they can still be exported or deleted.

## Validation

PostgreSQL tests exercise scope/owner isolation, direct-message provenance, opt-in, explicit approval, stale
conflict decisions, duplicate submission/consolidation, project deletion and exports beyond 500 rows. The real
browser workflow sends CPU-generated chat turns, approves a preference, reviews a conflicting preference and
opens the archived record. These checks do not establish general model learning or answer accuracy.
