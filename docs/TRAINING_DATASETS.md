# Approved dataset snapshots

## Personal automatic path

Academy exports approved, deterministic synthetic exercises under current learning consent. It regenerates the reference, checks the grade and protected partitions, and verifies the digest on reload. The builder accepts up to 32 studies and caps each family at five. It orders by fingerprint, filters duplicates and near matches, and keeps at most 80 domain examples and 100 total. Default eligibility requires 12 domain examples, three families and at least two validation examples. Technical fixtures can lower the domain threshold to six. The validation slice is the final fifth rounded up or the configured minimum, whichever is larger. Replay comes exclusively from other capabilities in the training split.

The UI shows the approved examples, counts, family diversity, exclusions, teacher and source membership. The manifest records the source study, ordinal, reviewed prompt fingerprint, reference fingerprint, export digest, verifier, capability and linked weakness when available. The canonical uploaded file has its own SHA-256. The worker checks token counts after applying the actual template and enforces the configured token floor before optimization. Word counts in the UI are never substituted for token counts.

## Manual data

Use one JSON object per line. An illustrative preference row is

```json
{"prompt":"What is 25% of 80?","response":"20","rejected":"21","split":"train","purpose":"domain"}
```

The file must fit 8 MiB and contain 6–10,000 rows. Use all explicit train/validation labels or none. Hold out at least two. The optional `history` contains alternating role/content pairs and `purpose` can be replay. A document source must identify an approved version with id and digest. Never upload secrets or protected assessments. Prompt, response, rejection and prior turns pass through the contamination guard.

Use the original upload section for manual files. Automatic programs source examples from Academy. A changed or withdrawn source blocks reuse. Rebuild a new snapshot and train fresh after review.
