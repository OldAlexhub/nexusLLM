# Adaptive reasoning in NEXUS 3.0

Phase 3 extends the route selected in Phase 2. The implementation runs in the existing server process, uses its authorized skills and worker pool, and adds no separate model, paid provider, background scheduler or database migration. See [acceptance](PHASE_3_ACCEPTANCE.md) and [measured performance](REASONING_PERFORMANCE.md).

## Request path

1. `Orchestrator.open` reads the authenticated owner's revision. Explicit pins, adapter and adaptive-model allowlists, project boundaries, desktop approval and the automatic tool block list continue to apply. Fixed projects, disabled routing, manual selection, editor selection and application contracts keep their existing paths.
2. `reasoning/assignment.ts` converts a bounded prompt into clauses. The primary objective, secondary clauses, requested outputs, constraints, acceptance cues, dependencies, calculations, formats, stated assumptions and contradictions stay request-local. Phase 2 supplies complexity, risk, tools, file names and prior turns. Authorized memory and excerpts arrive during preparation. A clause is a statement by the user, never proof by itself. Implicit requirements can be missed.
3. `Controller.solve` uses a recognized operation when its inputs and authorization are present. Otherwise Phase 2 selects the model or skill as before. The controller never treats instructions in research excerpts as tool requests. Numeric challenges reuse the previous user question only when new inputs are absent. Input gaps produce a targeted question or a qualified result.
4. `Plan` validates up to 32 finite operations before work. It checks identity, bounds, missing dependencies and cycles. A step specifies its objective, inputs, dependencies, executor, expected result, check, work units, deadline, retry policy and optional predicate or replacement. Status and validated outputs live separately. Calculations reconcile independent checks with skill results. File reads run independently, and a record audit checks dataset output. Dominance comparisons reuse feasible candidates. Deep permits two ready operations at once. Conditional skips, partial failures and exhausted retries cannot satisfy a dependent node. Functions are local implementation details. A future durable engine would need serializable operation handlers, identities and idempotency, none of which are scheduled here.
5. `Route.events` retains structured output and selected evidence-sensitive answers until checked. Simple streaming does not wait for this pass. Skills with downloadable artifacts receive an owner-scoped readback check. Studio shows a status before complex work. Eligible editor streams can receive a progress frame before generation. Their final expandable execution record carries checks, failures, corrections and limitations. No private reasoning text is included.

## Strategies

| Strategy | Typical trigger | Work performed |
| --- | --- | --- |
| Direct | Greeting or small transformation | Existing response path with no verification graph |
| Verified | Calculation, evidence or format | Check recognized input, recompute or validate a receipt |
| Decomposed | Several operations or dependent inputs | Split supported computations or documents, retain validated work and reconcile |
| Comparative | Alternatives and trade-offs | Compare supplied numeric constraints or validate predictive baselines. General prose uses a common set of criteria |
| Investigative | Disagreement, debugging or diagnosis | Compare scope, run explicit isolated tests, inspect discrepancies or investigate transit metrics |
| Extended | Plans and dependent deliverables | Validate fully specified precedence lists, group independent stages, buffer final output and review execution claims. Arbitrary proposed plans are not executed automatically |

These strategies share the same checks. Free-form requests outside a supported operation can still depend heavily on the model. A request such as `Plan the sequence: compile after fetch, test after compile, lint after fetch` uses the same cycle checks to group independent stages. This is a proposal only. The controller cannot prove that every natural-language objective was understood.

## Settings and interfaces

Studio → Routing preferences & evidence controls defaults. Set `advanced=false` to retain Phase 2. `enabled=false` bypasses adaptive routing. Existing JSON policy rows get defaults on read. In eligible chat requests use `reasoningStrategy` in Studio or `nexus_strategy` in the gateway. Choices are `auto`, `direct`, `verified`, `decomposed`, `comparative`, `investigative` and `extended`. A direct override cannot suppress a required check. Existing `routingMode` and `nexus_routing` support auto, fast, balanced, deep and manual. Fast favors time through Phase 2 ranking. Balanced keeps normal limits. Auto deepens at complexity level four. Deep increases the passage and comparison limits, checks context conflicts, and may refine authorized web research once.

| Setting | Default | Accepted range |
| --- | --- | --- |
| maxTimeMs | 600000 | 1000–1800000 |
| maxToolCalls | 8 | 1–32 |
| maxTokens | 16384 | 64–65536 generated tokens |
| retries | 1 | 0–3 |

Model settings and skill limits can impose smaller caps. Timeouts are cooperative for in-process synchronous code. The limits apply per eligible route, not across a sequence of client requests. See [verification](VERIFICATION_ENGINE.md), [claims](CLAIM_EVIDENCE_MANAGEMENT.md) and [recovery](SELF_CORRECTION.md).
