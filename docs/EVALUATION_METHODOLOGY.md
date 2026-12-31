# Evaluation methodology

## Unit of observation

An observation is a response to one versioned item, for one target and trial. Attempts are append-only. A retry uses the same seed as its first attempt. Trial zero uses the configured seed and trial k uses seed + k. Repeated trials at zero temperature may be identical. Seeds do not guarantee identical results across engines, thread schedules or hardware.

The run freezes the full definitions, retrieval configuration, selected route, model and adapter identities, requested settings, installed runtime description, Node version, OS, hardware and budget. The measurement retains actual worker settings, token counts when supplied, a hash of the generated request, response and verification evidence. The local reproduction script separately hashes the runtime executable. Live knowledge, memory, wall time and system load can change. Reproducing system results requires preserving the corresponding external state.

## Scoring and denominators

The default unit for dashboard rates is the **latest recorded attempt per target, case and trial**. Filters apply before aggregation. A partial run describes recorded observations only. Every ratio with an empty denominator is unavailable. A completed job indicates the queue finished, regardless of score.

| Metric | Computation |
| --- | --- |
| Accuracy | Count of score = 1 divided by count with non-null score. Partial answers do not count as full successes. |
| Credit | Mean score over scored observations. Correct abstention scores 1. Incorrect, unsupported, incomplete, truncated and inappropriate abstention score 0. |
| First success | Full successes on first attempts divided by scored first attempts. |
| Recovery | Full successes among retried observations divided by all retried observations. A second infrastructure failure does not count as a recovery. |
| Completion | Responses reaching a final answer without truncation or empty output divided by all recorded observations. This measures delivery independently of correctness. |
| Precision, recall and F1 | On uncertainty items only, the positive class is a required abstention. A recognized abstention is a predicted positive. With TP true positives, P actual positives and Q predicted positives, use TP/Q, TP/P and 2TP/(P+Q). |
| Confidence | Brier score, mean squared difference of supplied probability and full-credit indicator, only for valid confidence responses. Lower is better. No inferred probabilities. |
| Unsupported claims | Fraction flagged unsupported among responses where the verifier can check support. |
| Hallucination proxy | Fraction of assessable closed-source or uncertainty responses with an unsupported requested value. Includes exact field mismatches. This narrow measure can misclassify paraphrases. It does not estimate free-form hallucination prevalence. |
| Citation correctness | Responses with the required exact value and source divided by citation-checked responses. |
| Instruction adherence | Passed format flags divided by responses with a machine-checkable format flag. This is not a general instruction-following score. |
| Timeouts | Timeout outcomes divided by all recorded observations. |

Execution failure, timeout, missing dependency, invalid case and pending review carry null scores. Inspect their counts alongside accuracy. Excluding infrastructure failures can cause selection bias. Never infer success from a missing measurement. A rubric review adds an attributed record and updates the effective result. Earlier review records remain available.

## Verification

- Exact preserves every character. Normalized comparison removes surrounding code fences, normalizes Unicode and case, ignores Arabic vocalization and elongation, collapses whitespace and trims terminal punctuation. Numeric comparison takes a single finite value within an explicit absolute tolerance or max(1e-9, |reference| × 1e-9). A limited arithmetic evaluator compares numerical expressions. It cannot prove symbolic identities.
- JSON comparison respects value types and array order. Named steps award one point per correct field divided by the number required plus any unexpected fields. Required phrases earn proportional credit unless a prohibited phrase is present.
- JavaScript answers run in the existing isolated QuickJS worker against supplied vectors. Each passing vector must produce one assertion. SQL compares ordered arrays in a new in-memory SQLite database per answer. A worker applies a SELECT-only subset, a function allowlist, read authorization, a row limit and a deadline. Without the [Node SQLite authorizer](https://nodejs.org/api/sqlite.html#databasesetauthorizercallback) verification is unavailable. Restricted SQL and JavaScript tests do not prove general program correctness.
- Citations and grounded fields receive half for the requested value and half for the matching source if the value is correct. Tool verification executes the proposed operation in a closed numeric registry, then checks operation, ordered arguments and result. A raw model never receives tool execution results.
- Human items require a reviewer and a saved reason. An optional second model can advise only on items with scored calibration examples. The judge must have a different verified weight hash. It grades at least six distinct responses, including at least two for each of 0, 0.5 and 1. Exact agreement below 80% suppresses suggestions. Agreement on a few local examples is a screening check, not independent proof of judge validity. A suggestion never changes a score. There is no self-judged pass.

## Uncertainty and change decisions

The point estimate describes this fixed benchmark. For sensitivity to case selection, group observations by category and subcategory, keeping trials and variations together. Let w be the group's fraction of scored observations. Under independent bounded **family means** with fixed weights, the [two-sided Hoeffding bound](https://mathweb.ucsd.edu/~xip024/Teaching/Math281C_Spring2020/lect3.pdf) gives a conservative 95% half-width of `range × sqrt(log(40) × sum(w²) / 2)`. Use range 1 for accuracy and 2 for a paired difference, clipped to the feasible scale. Effective family count is `1 / sum(w²)`. Counts beside the interval report actual observed trials and distinct families.

Paired effects are mean changes in first-attempt full-credit indicators, candidate minus baseline, on identical complete case definitions, trial indices and seeds. Different modes, fewer than 30 effective families, incomplete runs, missing scores or unmatched items preclude a decision. Lower bound above +0.02 means measured improvement. Upper bound below −0.02 means measured regression. Otherwise report no meaningful detected difference. This last outcome does not establish equivalence.

Intervals are conditional on independence across families. Shared sources, shared scenario parameters, correlated skills, authoring bias and post-hoc filtering can violate that assumption. The sample is curated. Do not extrapolate to a population of users, compare unlike profiles or treat multiple exploratory comparisons as a confirmatory experiment. No benchmark updates routing or promotes a model.

## Timing and diagnostics

Response time starts before identity and worker checks, with TTFT at the first streamed non-reasoning text delta. Direct skills have no TTFT. Response time stops before verification. Median and P95 use nearest rank on available response times. Prompt and generation rates come from engine timings in tokens per second. Cold worker startup is measured by the pool. A warm request has no load observation. Tool time includes direct dispatch or the controlled operation. Verification duration includes any adviser checks and may overlap controlled tool time. Elapsed includes the entire attempt. All durations are milliseconds.

Host RAM is sampled at entry and approximately every 500 ms. CPU utilization is the change in non-idle ticks divided by all observed host ticks. When available, local `nvidia-smi` samples the first GPU's used memory and utilization. Per-observation GPU figures use the maximum observed value. Run peak memory is the largest observation and CPU and GPU summaries average available observations. Memory is in MiB. Sampling may miss short peaks and includes other processes. Missing platform counters remain null.

Weakness priority multiplies failure frequency, average lost credit, average difficulty weight, evidence weight and `distinct failed items / (distinct failed items + 5)`. Weights from beginner to expert are 1.5, 1.25, 1 and 0.75, favoring foundational gaps. Direct evidence such as execution, explicit format failure, human review or infrastructure error weighs 1. Other classifications weigh 0.65. Diagnostic labels suggest a review path. They cannot identify the actual internal cause. Infrastructure failures remain separately labeled.
