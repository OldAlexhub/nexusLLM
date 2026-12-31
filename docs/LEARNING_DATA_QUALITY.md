# Experience quality and diversity

Five dimensions remain visible independently in each assessment. Version `experience-v1` uses these rules.

| Dimension | Calculation |
| --- | --- |
| Evidence | 1 for independently checked corrections, 0.9 for checked outcomes, 0.35 for a method without decisive evidence and 0.1 for no method. |
| Usefulness | Half the evidence score plus 0.2 for novelty, 0.2 for recovery or independent correction, and 0.1 for explicitly hard tasks. Rounded to two decimals. |
| Privacy eligibility | Requires positive settings and an admissible candidate. No score can grant access. |
| Readiness | Requires privacy eligibility, independent verification, novelty, no detected overlap and the configured evidence minimum (default 0.9). Review and export remain separate gates. |
| Operational importance | Recorded severity or a default of three for failures and one otherwise. |

A verified correction can therefore score 1 on evidence and 0.9 on usefulness while still being barred from export. These heuristics have no measured calibration against later independent improvement. Cause confidence and sampling uncertainty are separate measures.

The pipeline preserves occurrence counts. It groups normalized prompts, flags contradictory labels, blocks missing or invalid responses and keeps at most 30 active examples of a given template within one scope and pool. Mathematical operand order is retained. Ordered arithmetic prompts with the same bag of tokens can have different meanings.

Data Quality shows domain, language, difficulty, origin, status and review-pool counts. A dominant cell above 75% after the sample minimum triggers a concentration warning. Before future replay, group derived views by source and balance across matched domains. Selection currently follows experience ID within one approved pool. There is no automated training sampler or claim of catastrophic-forgetting prevention.
