# Evaluation and measured model selection

Evaluation saves private, immutable test suites and the exact specialist or model configuration selected for each run. It records generated answers, deterministic checks, token counts and elapsed time. Supported checks are normalized exact text, substring, a single numeric value, and canonical JSON. A passing substring check does not establish the truth of an answer.

To use measured selection in Studio:

1. In Evaluation, save at least four representative questions and expected answers. Keep separate questions for checking the eventual choice.
2. Compare one or two installed base models. Wait for the complete run and review its recorded answers.
3. In AI Workspace, choose **Measured: your suite** from the Model menu while using the general assistant.
4. Each request chooses the eligible model with the most passing checks. Equal scores use the lower recorded median latency, then a stable model-ID tie break. The answer's history records the choice, suite hash, model hash, score and candidate eligibility.

Selection is explicit: users choose the evaluation relevant to their task. Ordinary automatic and manual choices retain their existing behavior. This does not classify arbitrary tasks or route specialist/API/agent requests. Project context, knowledge and memory continue to work in general chat; their prompts and sampling settings differ from evaluation, so benchmark scores do not guarantee equivalent performance there.

Only completed, owner-private runs with 4–20 cases and verified base-model identities qualify. Every candidate must have exactly one answer for each case. Scores are recomputed from answers. Models must still be enabled, retain their registered SHA-256 and size, pass file verification, fit current memory limits, and have passed at least one check. No eligible model means an actionable refusal, never an unmeasured fallback. Existing worker admission checks still apply when loading. Specialist/adapter results, legacy runs without model identity and duplicate base-model targets cannot select a base model.

Model identity is verified before new evaluations and before/after evaluated answers. SHA-256 results are cached only for unchanged path/device/inode/size/modification/change-time metadata; the cache holds at most 64 entries and two file checks may run concurrently. This assumes the server's local filesystem is trusted. Loaded workers are keyed by model checksum as well as ID and kind, preventing reimports from reusing different loaded weights. Specialist instructions remain frozen; broader external-knowledge and runtime-version drift are not fully captured by these checks.

Training owners can also compare their **private candidate** adapters with the matching base before approval. Candidate access checks the owner and training permission; the target freezes its adapter checksum and rechecks it before/after answers. These evaluations remain private and do not enable the candidate in chat or specialists. Completed paired comparisons with 4–20 questions feed Training Center's review of actual gains and regressions. See [candidate review and approval rules](TRAINING.md#private-candidates-and-approval-evidence). Adapter scores remain excluded from base-model routing.

## Measured acceptance, 29 November 2026

A real Qwen2.5 0.5B Q4_K_M CPU run passed **4/4 selection checks**. Chat routing then passed **2/4 held-out strict numeric checks**. The two failures contained the correct arithmetic value but added expressions/prose, violating the requested output format. Their failures remain in the raw results. Only one eligible model was used; **no improvement over a fixed model or general reasoning-quality gain is established**.

The selection run uses seed 42 and temperature 0. Held-out requests use the existing Studio fast profile, without a seed override. This is a single shared-workstation acceptance run with warm file cache, not a controlled latency comparison. A separate browser test verifies real evaluation, dropdown selection, streamed inference and persisted decision history. Unit tests cover two-candidate ranking, ties, private ownership, incomplete evidence, changed weights, memory refusal, cancellation and worker reuse.

[Raw answers, scores, timing, source hashes and model hash](../benchmarks/results/2026-11-29T17-50-21-600Z-evaluation-routing.json). [Fixed fixture](../benchmarks/reasoning/routing-cases.json).

Reproduce with the verified local runtime/model already installed:

```powershell
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/evaluate-routing.mjs
```

This uses a disposable local PostgreSQL database. It does not connect to SERVER-OAH's application database, download models or change the server's configuration. Broader model comparisons, representative domain datasets, calibrated routing decisions and deeper answer verification remain acceptance work.

## Two-model paired study (29 November 2026)

A fixed twelve-question calibration compared Qwen2.5 0.5B and Qwen3 4B Instruct 2507. Both passed resource/identity eligibility. Actual calibration scores were **2/12** and **7/12**, so the existing accuracy-first router selected 4B. Median recorded calibration latencies were 157.5 ms and 1,264 ms, respectively; higher accuracy took precedence over the faster small model.

On twelve separate final questions, evaluated with both models and seeds 42/43 in reversed model order, the selected 4B scored **7/12 in each trial**, versus **2/12** for 0.5B. There were no execution failures. Every 4B failure contained the correct arithmetic result but added prose or calculations despite the requested numeric-only format. The strict failures remain failures; the score is not silently replaced with a looser answer-extraction metric. Other 0.5B answers also had arithmetic/logic errors.

This demonstrates a comparative selection benefit on this small fixed set, not automatic classification of arbitrary tasks or broad reasoning reliability. The same twelve questions repeated with greedy sampling are correlated observations. Both sides used the same instructions, 512-token cap, four CPU threads, 6 GiB budget, 4,096-token context and one slot. Selection never used final answers. The shared workstation prevents an isolated latency claim. The study records the router's selection and paired target responses; it does not issue an additional routed copy of every final request.

[Raw calibration, selection, all final answers and hashes](../benchmarks/results/2026-11-29T23-00-07-952Z-paired-routing.json). Reproduce with `node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/paired-routing.mjs` and both pinned GGUFs already installed.

## Bounded specialist delegation

In Agents, select the specialists and tools permitted for the task. Give each specialist a concise description explaining its expertise, review its instructions/knowledge and publish it. The coordinator sees only selected names/descriptions and IDs; it does not receive private instructions or another workspace's specialists. It may ask successive specialists, combine their observations and verify arithmetic with the calculator. Each result remains in the task's step history. Child answers cannot execute further tools or expand the parent's approved scope.

The fixed [delegation study](../benchmarks/reasoning/delegation-cases.json) exercises inventory reads, two policy specialists and verified purchase/profit calculations. Run `node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/delegation.mjs` with the pinned 4B GGUF already installed. It uses separate disposable databases, three cases repeated twice and strict answer plus required-observation checks. The original run scored **0/6** accepted tasks: five task processes finished and one failed with truncated JSON. The coordinator guessed inventory identifiers, received empty rows and used invented operands; successful calculator calls did not validate those assumptions. All steps and failures remain in the [baseline report](../benchmarks/results/2026-11-29T23-02-16-762Z-delegation.json). Sharing one model across policy specialists does not demonstrate broad independent-agent collaboration.

Inspection also found that context fitting could silently discard earlier observations. The revised coordinator compacts recorded inputs/results, refuses any dropped objective/evidence, asks standalone specialist questions and explicitly labels empty database results as missing evidence. The same allocated context, memory reserves and step/output limits remain enforced. These changes are engineering safeguards, not proof that the model's conclusions are correct.

A separate [targeted follow-up fixture](../benchmarks/reasoning/delegation-followup-cases.json) was authored after seeing the baseline failures and fixed before its first run. It uses new prices, quantities and shipping thresholds and supplies exact SKUs. It is development acceptance, not a blind population benchmark; it cannot be directly interpreted as a controlled before/after improvement. Reproduce with `node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/delegation.mjs --fixture benchmarks/reasoning/delegation-followup-cases.json`.


The targeted follow-up at application commit `e95b579` also scored **0/6** accepted tasks, despite all six task processes finishing. It did obtain the approved inventory and specialist observations. Failures included unsupported calculator conditionals, repeated failed expressions, charging shipping above the free-shipping threshold, answering per-kit profit instead of total profit and extraneous final punctuation. One trial returned the correct total without a successful verifying calculation; another calculated the right total but violated the strict final format. Both remain failures.

The recorded harness initially rejected valid database stock fields because the database tool intentionally serializes values as strings or null. A separate, reproducible score review fixes only numeric parsing; task answers, expected values, required specialist/calculator evidence and isolation checks are unchanged. The corrected total remains 0/6. [Original follow-up with all steps](../benchmarks/results/2026-11-29T23-28-58-310Z-delegation.json), [explicit score correction](../benchmarks/results/2026-11-29T23-28-58-310Z-delegation-score-review.json), [review script](../benchmarks/reasoning/review-delegation-scores.mjs). Subsequent code additionally labels specialist responses cut off by their published output cap as partial evidence; no general task-quality improvement is claimed from that metadata change.


A subsequent full regression caught the small-model database workflow echoing the generic final instruction. Commit `b44716d` keeps the original objective as the latest user request for both planning and finalization. The real database browser regression then passed without weakening its answer or isolation assertions. Repeating the already-seen six composed tasks after this fix still scored **0/6**; that run is explicitly marked `developmentRecheck: true` and is not an independent held-out study. [All recheck steps](../benchmarks/results/2026-11-29T23-46-48-339Z-delegation.json), [retained full-suite regression](../benchmarks/results/2026-11-29-regression-453fa29.json). General composed-task quality remains unaccepted.
