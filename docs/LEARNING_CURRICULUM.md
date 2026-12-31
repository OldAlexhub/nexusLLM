# Learning priorities and curriculum

The owner can add an objective in Studio or choose editable templates in **Privacy and Settings**. Templates cover data science, software, business, transport and multilingual work. A saved goal is a scope-specific revision. Choosing Egyptian Arabic, for example, boosts matching evidence when available. An objective alone has no baseline. Use retention priorities for general skills and exclusions for subjects outside the learning scope.

## Ranking

See [the scoring implementation](../apps/server/src/modules/learning/report.ts). For a matched group, add the following contributions.

| Input | Points |
| --- | --- |
| Lower 95% failure bound | 30 times the bound |
| Frequency | Up to 12, one per distinct failure |
| Severity | Three per severity unit, up to 15 |
| Demonstrated deterioration | 10 |
| Operational reach | Twice one plus the number of distinct operation IDs, capped at 8 |
| Evidence | Ten times mean evidence score |
| Observed processing cost | 5 divided by one plus elapsed seconds divided by the configured seconds budget |
| Point failure rate | Ten times the rate |

Apply the configured focus multiplier (default 1.3) and matching owner weight (0–2). Round, then cap confirmed and recurring patterns at 100, emerging patterns at 44 and other patterns at 19. Critical begins at 80, high at 60, medium at 40, low at 20. Monitor and insufficient evidence are below those action levels. These are explicit heuristics. Elapsed time and distinct operation counts are proxies for cost and reach. The budget changes ranking and does not allocate training compute.

## Proposed work

An automatic objective needs supported evidence. It includes the measured baseline and interval, a target of at least 90% or five points over baseline up to 100%, difficulty, proposed exercises, verification, expected action and known dependencies. Compound percentage work can wait on a supported basic percentage weakness. Unknown dependencies require review. The [sample curriculum](../benchmarks/results/learning-curriculum.json) was generated from synthetic cases.

Reviewers can prioritize, approve, defer, reject or reopen objectives. Learning history keeps prior analysis snapshots until deletion or retention. No exercise is generated or executed here. Future practice requires explicit scope, a safe independent verifier, separate development inputs, prerequisite resolution, budget enforcement and protected-set isolation. Approval does not establish improvement or mastery.
