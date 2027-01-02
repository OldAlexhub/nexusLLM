# ATLAS Velocity research index

Start with [the executive report](VELOCITY_RESEARCH_REPORT.md) for the 20 requested findings or [the offline Studio reviewer](Studio-Review.html) for the production decision. The candidate is disabled. No inference changes to Nexus are part of this branch.

## Exact execution

- [Latency breakdown](LATENCY_BREAKDOWN.md) and [bottlenecks](BOTTLENECK_ANALYSIS.md)
- [Hardware limits](HARDWARE_PERFORMANCE_LIMITS.md), [CPU](CPU_OPTIMIZATION.md), [stock comparison](STOCK_COMPARISON.md)
- [Demand scheduling and public prefix](STORAGE_SCHEDULING.md), [layout](STORAGE_LAYOUT.md), [reuse](COMPUTATIONAL_REUSE.md)
- [Full stability record](OVERSIZED_ENDURANCE.md), [validation](INDEPENDENT_VALIDATION.md), [uncertainty](STATISTICAL_ANALYSIS.md)

## Quality and feasibility

- [Adaptive precision](ADAPTIVE_PRECISION.md), [target verification](SPECULATIVE_DECODING.md)
- [Grading](INTELLIGENCE_EVALUATION.md), [more parameters](LARGER_MODELS.md)
- [Negative findings](NEGATIVE_FINDINGS.md), [limitations](LIMITATIONS.md), [research contribution](SCIENTIFIC_CONTRIBUTION.md), [primary sources](PRIOR_ART.md)

## Review and publication

- [Studio handoff](STUDIO_HANDOFF.md), [reproduction](REPRODUCIBILITY.md), [readiness](PUBLICATION_READINESS.md)
- [Manuscript](VELOCITY.md), [LaTeX](VELOCITY.tex), [citation](CITATION.cff), [metadata](publication.json), [BibTeX](VELOCITY.bib)
- Protocol and stage decisions are in protocol.json, protocol.sha256 and plan-followup.md. Numerical results are in runs.csv, requests.csv, pairs.csv, generation.csv, long-generation.csv, long-checkpoints.csv and quality-review.csv.

The evidence ZIP also supplies the raw JSON and frame files, original six comparison records, all generated figures, PDF, DOCX, detailed profile tables, supervisor events and checksums. Restore it for full analysis. The Git patch keeps the compact record, source and tests isolated. Only authored public test fixtures enter these offline experiments.
