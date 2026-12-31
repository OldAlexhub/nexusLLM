# Candidate review and export

A candidate is a possible future example. It has no effect on model weights. For a personal example, enable collection, conversation evidence, correction collection, personal candidates and human review. Memory Center training consent is also required. Choose project permissions separately. Synthetic memory examples require synthetic preparation. Keep dataset export off until needed.

1. Open **Review Queue**. Compare the original, proposed correction, method, scope, source reference and quality fields.
2. Approve a verified candidate or reject or dispute the record. Regular review cannot bypass verification. Approval of analysis alone cannot promote a candidate.
3. With export permission, choose **Training Candidates**, one pool and an output format. **Export approved records** returns a local JSON file after fresh checks. This requires `training.manage`. Empty or oversized exports fail closed. The current limit is 500 approved examples per selected pool.
4. Preserve the event ID, example ID, partition fingerprint, policy version and synthetic provenance. Store downloaded files in protected local storage. Revalidate before any future use.

[Dataset projections](../apps/server/src/modules/learning/datasets.ts) support reviewed corrections, instructions, numeric preference pairs, masked multi-turn examples, tool selection, structured output, analytical labels and recovery procedures. Derived views are synthetic representations of the same arithmetic label. They cannot serve as independent examples. The underlying source is restricted to verified numeric corrections. Programming evidence stays in the Phase 5 review archive. Arbitrary code, documents, private free text, organization and public pools remain outside automatic dataset export.

The event, parent experience, candidate, owner scope, model and partition fingerprint link back to source evidence. Every approved export is checked against current permissions and evaluation partitions. A changed partition fingerprint blocks reuse until renewed review and preparation. No adapter lineage is created because no adapter is trained.
