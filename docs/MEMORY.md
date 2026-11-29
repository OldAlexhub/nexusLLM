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

## Reviewed semantic consolidation

In personal or project memory, open **Review related memories → Find related memories**. The selected local embedding model compares complete approved memory texts in that scope. It examines up to 100 recent active, unexpired memories and 64,000 source characters, reports omitted records, and shows at most 20 candidate pairs. A sixty-second deadline, two simultaneous scans per process, one per user and four starts per minute bound the work. No embedding model is downloaded automatically. Missing models or source that would exceed the model's context produce an explanation instead of silently truncating a memory.

Candidates use cosine similarity of at least 0.8, plus directly conflicting values for the same recognized fact label or exact normalized duplicates. Different numbers and explicit English negation produce review cues. Similarity is not a probability of agreement; related facts can refer to different subjects, periods or units. These cues do not establish that two statements contradict one another, and they miss many contradictions.

Write the **Approved consolidated fact**, review both sources, check the approval box, then save. Nexus rechecks the source versions and scope in a transaction, archives both originals, and stores the human-approved correction with the earliest source expiry. Concurrent or stale approvals cannot overwrite a later edit. The new fact is indexed locally when an embedding model is available; lexical retrieval remains available otherwise. Scanning alone changes no fact, and no model-generated summary becomes trusted automatically.

**Consolidation history** links the new fact to its sources. Originals remain in archived memory and can be edited, restored or deleted through the existing controls. History flags a source edited since review. It stores source IDs/hashes rather than an extra hidden copy of their text; deleting a source removes its text from this view, and deleting the consolidated fact removes its receipt. This workflow currently supports the owner's personal/project scopes, not organization or specialist/customer consolidation.

## Measured semantic results

### Optional comparison of meaning

For a candidate pair, select a local chat model and choose **Compare meaning with local AI**. The model classifies the statements as conflicting, equivalent, compatible or uncertain, explains its judgment and quotes exact substrings from both sources. The request includes only those two complete memories and a fixed comparison instruction. It has no tools, external API, knowledge retrieval or other memory context. A missing quotation, invalid response, stale/expired source, oversized model or insufficient context refuses the result. Source quotations establish provenance, not correctness of the model's reasoning.

The comparison is advisory and leaves both memories active. It does not choose the true statement or automatically fill the approved replacement. Subject, time, units and conditions still need review. The existing explicit consolidation approval rechecks source versions. Two comparisons per process, one per user, four requests per minute and a two-minute deadline bound the work. The API is `POST /api/studio/memory/compare` with `{ids:[leftId,rightId],revision,projectId?,modelId?}`; authenticated Studio ownership and CSRF checks apply. No comparison text is copied into hidden history or trusted memory.

The fixed 24-pair comparison benchmark completed **48 actual Qwen3 4B CPU judgments**, one per source order: **34/48** matched the four-class labels. All six conflict pairs were recognized in both orders, but there were **11 false conflict judgments**: precision **52.17%**, recall **100%**. Equivalent and compatible classes each scored 11/12; none of the 12 ambiguous/uncertain judgments matched its label. The labels are author judgments, especially for missing units, referents and subjective terms; this convenience set is not a population estimate. Orders agreed for 22/24 pairs. All outputs passed the JSON/exact-source checks, and every original remained unchanged. Provenance validation therefore did not ensure correct reasoning.

This is **not reliable general contradiction detection**. In particular, one source order incorrectly treated different refund rules for sealed/opened products as a conflict, and several ambiguous statements were interpreted with invented shared context. No prompt or threshold was tuned on these results. [All statements, judgments, source/model hashes and failures](../benchmarks/results/2026-11-29T22-51-51-200Z-memory-comparison.json). Reproduce with `node scripts/test-postgres.mjs --script --import tsx benchmarks/memory/compare.mjs` after installing the pinned 4B model. It tests the comparison stage independently of embedding candidate retrieval and counts invalid output as failure. Repeats of the same pair are correlated.

### Earlier embedding study

A fixed fixture contains 18 hand-authored policy-memory pairs: six development and twelve held-out, with equivalent, contradictory and distinct statements. The 0.8 threshold was fixed before the run. Real CPU Nomic Embed Text v1.5 Q4_K_M embeddings for all 36 statements took **555 ms**, including worker acquisition, on the workstation. This is one small warm-file run, not a latency distribution or general intelligence benchmark.

On the twelve held-out pairs, candidate retrieval found **7 of 8** pairs needing review, with **1 false-positive candidate**: **87.5% precision and recall**. Exact normalized duplicate detection retrieved none of those eight paraphrased/conflicting pairs. The warning cues flagged only **1 of 4** actual contradictions and incorrectly warned on **1** equivalent pair. General contradiction detection therefore remains incomplete; human review is required. No threshold was selected from the held-out results.

[Raw per-pair scores, labels, model/data/source hashes and summary](../benchmarks/results/2026-11-29T17-31-23-092Z-memory-semantic.json). Reproduce using existing local model/runtime files with `node scripts/test-postgres.mjs --script --import tsx benchmarks/memory/evaluate.mjs`; it uses a disposable PostgreSQL database and downloads nothing.

## Validation

PostgreSQL tests exercise scope/owner isolation, direct-message provenance, opt-in, explicit approval, stale
conflict decisions, duplicate submission/consolidation, project deletion and exports beyond 500 rows. The real
browser workflow sends CPU-generated chat turns, approves a preference, reviews a conflicting preference and
opens the archived record. These checks do not establish general model learning or answer accuracy.

Semantic review adds tests for scope/owner privacy, expired/archived exclusion, invalid vectors and input bounds, no silent embedding truncation, cancelled/stale scans, concurrent/stale approvals, earliest expiry, explicit confirmation, audit rollback and deletion privacy. A separate real-embedding browser workflow scans two conflicting facts, approves the corrected fact, checks archived originals and opens lineage history on desktop/mobile. Production memory inference on SERVER-OAH remains unverified.
