# Attribution and correction checks

Start with **Learning Center → Root Cause Analysis**. Inspect the operation, verification method and original source references. Confirm that the source and applicable context were available before attributing an error to the model.

The rule engine retains concurrent causes. It prioritizes invalid evaluation evidence, infrastructure, missing sources, memory, tool and context failures before general reasoning cues. A missing available arithmetic tool points to tool policy. Unknowns go to human review. A confirmed arithmetic discrepancy establishes the discrepancy itself. It cannot establish the model's internal reason for making it. Suspicions and supported factors remain separate from directly checked conditions.

[Offline replay](../apps/server/src/modules/learning/replay.ts) accepts a frozen development case, supplied document context, a selected source and recorded output. It checks the exact or numeric reference with Phase 1. Comparing source digests distinguishes missing inputs from a wrong selection. Controlled raw reasoning failures with matching context may justify a capability investigation after repeated evidence. The replay helper never invokes a browser, writes to an external destination or re-runs a tool.

## Correction policy

- For plain decimal arithmetic and simple percentages, require agreement between Phase 3's recursive parser and independent postfix evaluator. Compare an unambiguous numerical response to the verified value. Only a wrong original with a matching replacement can produce a correction candidate.
- Preserve unsupported factual and technical corrections as pending. Accepting the classification cannot turn them into supervised labels. Isolated code tests and document reconciliation can establish scoped operation outcomes. They do not validate every correction about those domains.
- Preference and identity statements carry user authority within that owner's scope. Phase 4 controls storage. A change of opinion and a request for another version remain distinct signals.
- Review can exclude, dispute, partially verify, reclassify or reject an observation. Withdrawal removes its source learning event and dependent candidates. The original conversation stays available unless separately deleted.

Attribution depends on structured evidence and text cues. Translations, extended dialogues, oblique corrections and novel tool errors require review. The fixed fixtures measure rule behavior. No universal causal inference or automatic factual certification is claimed.
