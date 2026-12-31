# Verification engine

`Controller` connects Phase 2 tool receipts, request-local plans, source checks and final output validation. A completed skill call establishes execution only. It does not certify the entire answer.

## Numerical work

`numeric.ts` handles bounded decimal arithmetic with an independent postfix evaluator, percentage changes, percentage points, ratios, scalar unit conversions, simple interest, one-variable linear equations, mean, median and range. The authorized calculator uses the existing precedence parser. Reconciliation compares the results or performs an inverse check within `1e-9 × max(1, |a|, |b|)`. Relative change uses the starting value, distinguishes direction and reports percentage points separately when both inputs are rates. Zero, ambiguous units and missing principals, times, totals or weights receive an explicit limitation. Arabic numerals are normalized. This is floating-point verification. It is unsuitable for exact monetary settlement, symbolic proofs or unrestricted financial models.

## Programs

Use an explicit request such as “Debug and test this JavaScript” followed by a fenced JS example using `nexus:test` in a personal Studio conversation with the coding skill enabled. The existing isolated QuickJS worker transpiles the snapshot, runs test entries and returns assertion counts, named outcomes and a digest. Explicit TS examples can receive TypeScript diagnostics using a restricted virtual compiler host with a minimal declaration set, no project file access and no package resolution. Unsupported library types can fail this check. A recognized binary arithmetic function can receive a candidate operator correction and a second isolated run. The tests must still be present and pass. The example stays in memory.

Existing repository snapshots support multiple files and integration-style imports. Full application builds and integration suites require authorized project execution. The Phase 3 server does not silently run arbitrary host commands, guarantee behavioral equivalence, or claim a complete repository build from an isolated example. Verification of this NEXUS checkout uses the real TypeScript, build and integration commands in the [acceptance report](PHASE_3_ACCEPTANCE.md).

## Data analysis

Use one CSV, TSV or single-sheet XLSX in personal Studio. Ordinary exploration and charting still use the data skill. The bounded analysis path reads the owned original after that skill runs. It checks SHA-256 and compares counts and duplicate totals with the original analysis. It inspects missing values, types, quartile outliers, ISO dates, possible key collisions, ragged rows and obvious leakage. It rejects inconsistent counts. There is no implicit imputation or join. A non-unique key is a cardinality warning. The built-in path does not perform an arbitrary join.

| Request | Requirements and evidence |
| --- | --- |
| Regression | `target=fare feature=miles` or x/y columns. Single-feature least squares, chronological or row-order 75/25 holdout, MAE and RMSE, mean baseline, feature omission and expanding-window errors |
| Classification | A complete binary target and pre-outcome numeric feature. Nearest class center, recall, specificity, balanced accuracy and majority baseline. Both classes required in each split |
| Forecast | ISO time column with unique values, target and regular spacing assumption. Compare rolling last value and trailing three by one-step MAE. The selection window is not an independent final test |
| Hypothesis test | `null=0` specifies a mean for a two-sided sign randomization test. Requires independent symmetric deviations. Effect size is separate from significance |
| Simulation and sensitivity | Seed 42, 500 empirical resamples with at most 1,000 rows per draw. Report simulated mean quantiles and a 10% scaling scenario. The interval is descriptive |
| Clustering and optimization | Two centers in one dimension, or an explicit minimum or maximum over observed values. Unsupported constraints remain unresolved |
| Transit investigation | Periods and binary on-time observations, optionally route, line, service or cause. Reconcile first versus last period totals with the sum of changes in group late-trip shares. Service mix affects the decomposition. No causal conclusion follows |
| Option comparison | A Markdown table with `Option`, `Cost (min, <= 80)` and `Reliability (max)` illustrates the input convention. Filter infeasible rows and compare all remaining alternatives by Pareto dominance. Request priorities for unresolved trade-offs |

The local analysis handles 2–20,000 rows and up to 128 columns. Predictive work needs at least six complete target rows. For an accepted analysis, download the private input/result JSON and script together. Run `node analysis.mjs analysis.json`. The JSON contains the supplied table, prompt, source digest and results. Treat it as private. Existing optional Python and R workflows remain available. The reproducibility test runs the exact emitted script in a fresh process.

## Completion and scope

Generated artifacts are read back by tenant and user or API key, then checked against size and SHA-256. File integrity does not prove that the contents meet all user preferences. Selected buffered outputs are checked for source references, numerical fidelity, quote support, word caps, missing file evidence and some unsupported execution claims. JSON parsing and required keys use the existing route validator. There is no general natural-language correctness oracle or complete JSON Schema interpreter. Technical writing, multilingual transformations and broad planning outside deterministic handlers depend on the selected model. See [claim evidence](CLAIM_EVIDENCE_MANAGEMENT.md).
