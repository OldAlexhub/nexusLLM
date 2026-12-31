# Statistical evaluation

## Independent unit

For each arm, a family succeeds only when every included case and trial earns a full grade. Partial grades do not count as successes. A family contributes one binary pair. Let W count challenger-only successes, L baseline-only successes and N all families. Accuracy change is (W − L) / N. Relative change divides by baseline accuracy and is unavailable at zero.

Use the exact conditional [McNemar test](https://www.statsmodels.org/stable/generated/statsmodels.stats.contingency_tables.mcnemar.html). The two-sided probability is twice the smaller discordant tail of Binomial(W + L, 0.5), capped at one. All ties yield p = 1. The comparison count M is challengers × references × (4 + number of retention categories). Adjust p to min(1, M × p).

## Bounds and interpretation

Compute Clopper–Pearson intervals by numerical inversion of binomial tails. For change, bound W/N and L/N separately at error α/(2M) each. Subtract the upper loss bound from the lower win bound and vice versa. The union bound protects both margins, including all-tie panels, under the independent representative family sampling assumption. This procedure can be conservative. Fixed heterogeneous panels cannot establish population-wide performance.

A paired stratified family bootstrap with 2,000 seeded resamples reports descriptive percentiles, preserving pair membership and stratum sizes. See [SciPy's paired resampling semantics](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.bootstrap.html). Tiny or singleton strata can produce degenerate percentiles. Exact bounds govern quality. Non-inferiority requires the lower bound to exceed the negative margin. Equivalence additionally requires the upper bound below the positive margin. A nonsignificant result alone establishes neither.

Latency uses within-family mean log ratios, a geometric mean ratio, paired bootstrap upper percentile and adjusted exact sign probability. Quality must still pass. Small adjusted tails have limited bootstrap resolution. P95 ceilings use nearest rank. Host memory is sampled system usage. The Pareto frontier retains alternatives undominated on quality, median latency and peak host RAM. Priority among qualified arms is `wQ × accuracy + wT / (1 + time ratio) + wM / (1 + RAM ratio)`. Weights sum to one. Separate policy gates are mandatory.

The sample planner returns `ceil(2 × (sqrt(log(2/alpha)) + sqrt(log(1/(1-power))))² / effect²)` using a bounded-difference Hoeffding calculation. It is a conservative planning aid for a single difference with independent samples. It does not guarantee power for the full multi-gate decision. Plan for retention strata separately.

## Reproduction

Run `node --import tsx benchmarks/evolution/reference.mjs` with Rscript available. R 4.5.2 `binom.test` produced 31 reference cases for n from 1 through 1,200. Maximum absolute discrepancy across p-values and both confidence limits was 4.22 × 10⁻¹⁵. The checked-in fixture supports CI without R. Run `node --import tsx benchmarks/evolution/audit.mjs` to reconstruct the real decision from saved measurements.
