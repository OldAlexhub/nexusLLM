# Synthetic training data

The factory projects authorized practice records into an owner-reviewed pool. It never submits work to the trainer. Personal synthetic preparation, human review, corrections, memory training consent, export permission and the training management role are independent gates. Source excerpts, projects, subjective answers, disputed items, transfer, retention and tool exams cannot enter this export. Structured Arabic examples still need linguistic review. Revoking memory training consent withdraws candidates and removes manifest history.

Candidate states include pending, approved, rejected, ineligible, invalid, withdrawn, linguistic review and quarantine. Approval is explicit. The deterministic answer is the preferred target. A rejected answer is included only for eligible, fully wrong submissions. The output is not an unrestricted preference-learning corpus. Avoid using format-only failures as reasoning negatives.

## Phase 8 boundary

The export contains newline-delimited `academy.messages.v1` examples and a separate manifest. Each line carries ID, study/ordinal reference, skill objective, model identifier, generation version, template, lesson digest, inputs, preferred answer, optional rejected answer, user/assistant messages, verification, difficulty, language, privacy, partition, approval and history. The input plus preferred answer has a content digest. The whole JSONL has a SHA-256 digest. See [example lines and manifest](../benchmarks/results/academy-4b.json) under `dataset`. Benchmark approvals use a synthetic test actor. Production requires owner review.

The pipeline regenerates each selected exercise, checks the key again, screens the current partition stamp, rechecks consent and round-trips the schema and digest. Owner exports have one study, a family cap of 1–10 and a maximum of 100 records. Token overlap and exact fingerprints remove near copies. The sample is entirely synthetic. There is no embedding-based cross-language deduplication, mixed human replay pool or cross-study balancing yet.

A future importer must revalidate eligibility and source lineage, check current held-out overlap, verify the manifest bytes, rerun the independent checks, deduplicate across batches, enforce domain, language and difficulty mix and record revocations before any training authorization. No Phase 8 implementation is included.
