# Memory measurements · 30–31 December 2026

These are local engineering checks on fictional inputs. No production history or model training was used. The distinction between extraction, multi-session use, updates, time and abstention is also useful in [LongMemEval](https://arxiv.org/abs/2410.10813). The numbers below are from the repository’s own test set, not that benchmark.

## Protocol

At `7e4b6b3` the original service was measured first, including its independent private-chat supplement. The same synthetic inputs ran against the changed service using disposable PostgreSQL on the development computer. `continuity-cases.mjs` defines 50 scenario families, each varied ten times by identity, organization, date or preferred tool. Eight variants per family are development inputs and two carry the protected label. The families and labels are public. These cases are neither blind nor 500 independent tests. The protected label measures regressions within those families. It does not establish transfer.

The Phase 1 suite validator, digest, exact verifier, summary and paired estimators run offline. Each case stores an intended fact or negative control in the real service, includes distractors, uses a separate retrieval call with K=3 and scores the first ID or abstention. It clears the synthetic store between cases. Multiple-session chat and restart behavior is checked separately in integration tests. The extraction score measures detection of an eligible statement. It does not score every extracted field or end-to-end chat persistence. The 40 negative extraction cases cover temporary requests, quoted rewrites, hypotheticals and translations. No embeddings were installed in this paired comparison.

| Scenario | Original top result correct | Phase 4 |
| --- | ---: | ---: |
| Identity | 10/50 | 50/50 |
| Preference | 41/50 | 50/50 |
| Historical | 20/50 | 50/50 |
| Correction | 0/50 | 50/50 |
| Continuity | 10/50 | 50/50 |
| Project | 30/50 | 50/50 |
| Relationship | 40/40 | 40/40 |
| Goal | 20/40 | 40/40 |
| English and Arabic | 0/40 | 40/40 |
| Reject unrelated context | 0/40 | 40/40 |
| Isolation | 30/30 | 30/30 |
| Abstain after deletion | 0/10 | 10/10 |
| **Total** | **201/500** | **500/500** |

| Measure | Before | After |
| --- | ---: | ---: |
| Recognized eligible statements | 190/420 | 420/420 |
| Detection precision | 100% | 100% |
| Detection recall | 45.24% | 100% |
| False accepts | 0/40 | 0/40 |
| Mean precision among up to 3 returned, missing target scores zero | 28.17% | 98.81% |
| Recall at 3 | 52.38% | 100% |
| Mean reciprocal rank among positives | 0.465 | 1.000 |
| Obsolete correction distractor returned | 10/50 | 0/50 |
| Protected top result | 40/100 | 100/100 |
| Unauthorized target returned | 0/30 | 0/30 |
| Deleted target resurfaced | 0/10 | 0/10 |
| Unrelated context on negative controls | 50/80 | 0/80 |
| Mean estimated tokens of raw memory text | 18.15 | 13.17 |
| Median / p95 retrieval, ms | 1.05 / 1.79 | 1.52 / 2.20 |

The old deletion cases returned unrelated preferences. They never returned the deleted targets. Aggregate `exposed` in the raw report includes irrelevant control IDs. Use `by.privacy` to measure unauthorized exposure. Likewise the aggregate distractor flag includes similar names. Use `by.correction` to measure obsolete facts. Estimated tokens omit wrappers, structured metadata and the rest of the model prompt.

The Phase 1 paired estimate is +59.8 percentage points with a conservative interval of +21.39 to +98.21 points and effective N=50. The 500/500 result has a family-aware interval of 80.79–100%. The initial date parser failed all ten explicit month/year questions with terminal punctuation. Repair and inspection used this workload. The fixtures should be treated as regression coverage. [Original](../benchmarks/results/memory-original.json) · [Current](../benchmarks/results/memory-current.json) · [Strict policy](../benchmarks/results/memory-strict.json). Strict tied balanced with zero protected regressions. This arm does not exercise semantic thresholds. No automatic switch occurred.

## Scale

The test bulk-inserts simple catalog entries in ascending sizes. Index time includes the incremental insert and ANALYZE. The storage column reports PostgreSQL relation and index bytes for `memories` only. Peak RSS is the cumulative Node process high-water mark, excluding PostgreSQL and independent workers. Each size runs 16 single rare-term queries, one eight-request batch and one bounded consolidation. Assembly times measure joining and estimating retrieved text. The 95th percentile with 16 samples is the maximum.

| Records | Storage B | Insert ms | Median / p95 ms | Peak MiB | Assembly ms | Consolidate ms | Eight together ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 237568 | 6.2 | 1.44 / 4.40 | 299.1 | 0.007 | 1.30 | 145.06 |
| 1,000 | 679936 | 15.2 | 2.22 / 5.29 | 299.7 | 0.002 | 2.72 | 7.45 |
| 10,000 | 5742592 | 134.1 | 2.58 / 6.23 | 302.0 | 0.002 | 15.13 | 7.64 |
| 100,000 | 61399040 | 1690.3 | 3.25 / 6.15 | 303.5 | 0.002 | 91.83 | 10.16 |

All four current sizes returned 16/16 correct single hits with precision 1 and 8/8 batch hits. At 100,000 the original median was 27.68 ms and p95 136.63 ms. Consolidation examines at most 5,000 rows. The first concurrent batch includes connection startup. The raw seed bypasses per-record classification, history and embeddings. This does not measure common-word search, high write contention, 100,000 vectors or production traffic. [Baseline scale](../benchmarks/results/memory-original-scale.json) · [Current scale](../benchmarks/results/memory-current-scale.json).

## Genuine local inference

A separate CPU run used llama.cpp b12774, four threads, a 4,096-token context, Nomic Embed Text v1.5 Q4_K_M and Qwen3 4B Instruct 2507 Q4_K_M. Nomic embedded 100 synthetic records in 881 ms including initial startup. Five queries ranked four targets first with pure cosine. The English morning-drink question ranked the Arabic preference 100th. Hybrid ranked all five first and returned one record each. Vector-only latency ranged from 9.1 to 12.8 ms. Hybrid ranged from 13.6 to 20.0 ms. A foreign user retrieved zero results.

The model proposed three grounded suggestions from three eligible statements, including Arabic. Six generated responses passed narrow expected-content checks, with zero unrelated records supplied to the debugging question. The statistical language sequence was R, Python, one-time R, then Python. The reconsideration response cited the revised $200 budget and low foot traffic. Its memory context contained the goal and three subsequent changes. The earlier generated recommendation was not automatically promoted. There is no representative false-generation rate from six checks. One earlier attempt stopped under RAM pressure. The completed run unloaded idle workers between stages. [Raw local answers and retrieval](../benchmarks/results/memory-live.json).

A [second CPU scenario](../benchmarks/results/memory-reconsider.json) generated an initial market-research recommendation and requested preservation in its own thread. The test explicitly opted in to sensitive content and approved the exact suggestion. A later chat retrieved the approved advice, business goal, low foot traffic, new priority and budget. Qwen proposed a free venue under $200. An early attempt offered a verification abstention as advice. The service now excludes partial outcomes and known abstention messages. The test rejects that failure even if the ID matches. The passing scenario uses a low-risk planning question. The original question with a specific lease allowance still has no verified answer.

## Reproduce in PowerShell

```powershell
npm.cmd run build
node scripts/test-postgres.mjs --script --import tsx benchmarks/memory/continuity.mjs
$env:NEXUS_MEMORY_POLICY = "strict"
node scripts/test-postgres.mjs --script --import tsx benchmarks/memory/continuity.mjs
Remove-Item Env:NEXUS_MEMORY_POLICY
node scripts/test-postgres.mjs --script --import tsx benchmarks/memory/live.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/memory/reconsider.mjs
```

For a fresh baseline use a separate checkout of `7e4b6b3` with the two continuity scripts copied in and the same dependencies. Keep its original report before running the current arm. Live inference requires the named local GGUF files in `.nxllm-dev/models` and the corresponding CPU runtime. Raw results are overwritten in the working tree. The scripts refuse non-test environments.
