# Correction and recovery

A correction needs a failed check and a different action. Repetition alone provides no independent evidence. The distinction is consistent with the [study of intrinsic self-correction by Huang and colleagues](https://arxiv.org/abs/2310.01798).

| Failure | Recovery | Evidence required |
| --- | --- | --- |
| Unsupported numeric premise | Recover original inputs, calculate and compare | Dedicated calculator receipt and independent inverse, formula or postfix evaluator |
| Calculator failure | Keep the local result. Try a transformed expression when available | Both methods agree within tolerance |
| Inconsistent document | Reopen the authorized original, preserve exact passages | Current version, digest and page or section references. Unresolved authority stays open |
| Failing isolated example | Propose a narrowly recognized operator change to a function | Original failure, successful repeat of the same named tests and no drop in assertion count |
| Unsupported quote or figure | Reject the claim or request a constrained revision before exposure | Citation and literal comparison on revised content |
| Sparse research | Deep can issue one additional public query based only on the authorized query | Retrieved pages and traceable references. Snippets stay labeled |
| Malformed structured output | Retry the format instruction within the route limit | Parseable output and supported shape checks |
| Worker failure | Retain Phase 2 eligible fallback before any visible output | Same project, user, adapter, resource and pin constraints |
| Missing deliverable | Flag missing file receipt or failed readback | Actual linked bytes and digest |

## Limits

The request has a deadline, generation reservations, a shared skill meter, a tool counter and a bounded correction count. A node fingerprint covers its logical operation, inputs, executor and alternative choice. The plan allows a replacement once and does not rerun completed predecessors. Invalid generated content also has a per-request digest. Repeated failures stop. There is no cross-request state for this guard. Budget accounting covers routed generation, classification reservation and metered skill calls, not independent background work or a user's next request.

Failure is visible through review status, limited output and the execution summary. Cancellation propagates. Existing model retries remain forbidden after exposing output. Failure to authorize a skill cannot be solved by calling a different unapproved executor. No files in a user's development project are changed by a proposed sandbox correction.

## Validation

`tests/unit/advanced-reasoning.test.ts` covers a single injected outage, persistent failure, unsupported challenges, unchanged tests, typed failures, timeout retention and conditional skipping. The recovery category in [the benchmark](REASONING_PERFORMANCE.md) measures final answers on recovery prompts. It is not a count of successful injected retries. Multiple model calls can still be expensive or unproductive on unstructured tasks.
