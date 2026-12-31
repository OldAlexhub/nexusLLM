# Phase 2 acceptance · 30 December 2026

**Decision.** Local implementation is available for review. Production promotion and independent acceptance remain open. Do not infer broad intelligence gains from this sample. No production rollout, external worker, weight update or Phase 3 change was performed.

## Evidence and checklist

| Requirement | Evidence | Assessment |
| --- | --- | --- |
| Existing architecture and Phase 1 | [Implementation record](NEXUS_3_IMPLEMENTATION_STATUS.md), Phase 1 audit, 15 pre-change passes | Verified on this host |
| Central service and preference versions | [Architecture](INTELLIGENCE_ORCHESTRATION.md), `pg_021_orchestration.sql`, Studio and gateway integrations | Implemented |
| Task understanding and complexity | 35 overlapping labels, five levels, referenced turns, optional idle local classifiers, [239 regression cases](../benchmarks/reasoning/adaptive-cases.txt) | Local rules tested. Independent and semantic calibration open |
| Model comparison and scheduling | [Profiles](MODEL_CAPABILITY_PROFILES.md), actual GGUF inference, controlled comparison and incompatible runtime tests | CPU verified. Real compatible head-to-head category evidence remains sparse |
| Existing skill discovery and execution | [Tool routing](TOOL_ROUTING.md), five successful calculator runs, real QuickJS assertions, document and CSV rate comparison | Verified locally for bounded workflows. External services depend on installation and authorization |
| Multiple stages | Linked arithmetic, table processing with document retrieval and scoped synthesis, optional classification before generation | Bounded pipelines. No unrestricted workflow generation |
| Context allocation | [Context controls](CONTEXT_MANAGEMENT.md), source deduplication, constraint overflow, personal recall and project isolation tests | Verified for tested cases. Implicit references and long-document completeness remain limited |
| Recovery | One injected admission fault recovered with real alternate inference, structured retry test, invalid numeric output returned computed table only | Bounded. Partial streaming cannot be silently restarted |
| Resources | Existing RAM admission, queue priority, native device fit flags, warm reuse, observed loads and working sets | Local CPU tested. GPU configuration and sustained mixed demand require verification |
| Experience | Authenticated owner isolation, mutation header, descriptive outcomes, feedback, revisions and offline replay | Verified with disposable PostgreSQL and Edge. No model training |
| Client experience | Workspace mode, saved defaults, replay, opt-in published project API, VS Code webview, shared Desktop code and existing app regressions | Source integration. No new installer or packaged extension delivered |
| Regression and reproducibility | [Commands, metrics and limitations](ROUTING_EVALUATION.md), [live receipt](../benchmarks/results/phase2-live.json), [routing receipt](../benchmarks/results/phase2-routing.json) | Build passed. Remaining validation below |

## Test accounting

- `npm.cmd run build` passed, including TypeScript, server bundling, Studio and migration packaging.
- Final combined run of the unit directory and eight selected integration files passed **285/285 across 50 files**, 181.83 s. This includes the real CPU laboratory check, measured routing, cross-thread companion recall, Studio, project layout, VS Code sidebar, Desktop download and new routing UI.
- The separate full project-scope browser file passed **2/2** with Qwen3 4B in 281.277 s. It covered source citations and refusal of indirect prohibited actions, conflicting system messages and source-injected instructions on published requests.
- After an additional equivalent-candidate and one-sided-evidence test, the focused orchestration suite passed **11/11** in 4.27 s. Ten cases overlap the combined run. The total is **288 distinct passing tests** across runs. The 239 prompt fixtures are counted separately.
- During development an eligibility test failed once and passed in isolation and in the final combined run. A long-running mixed suite loaded an earlier service while the rate comparison test was being added. That test passed in fresh focused and combined runs. A PostgreSQL client deprecation warning about overlapping queries appeared during the broader suite. No test failed in the final runs.
- The full integration matrix, especially workflows that train adapters, was intentionally excluded. The existing regression tests use local fixtures, temporary credentials and disposable PostgreSQL. No customer interaction is needed.

## Before and after

Both paths completed ten of ten live turns and passed nine answer checks. Median turn time changed from 1,743 to 1,165.5 ms. Adaptive routing avoided inference for three arithmetic requests. One cold switch increased a constrained greeting from 1,160 to 6,036 ms. Both paths missed the same single-word Arabic translation. A preliminary tuning run exposed a simple logic error on the smaller model. Auto now favors capacity for logical reasoning and strict formats when matched evidence is insufficient. The final workload includes the original eight prompts plus two conversational probes. Treat it as a development comparison.

The pure planner accepted a reference top label on 233 of 239 questions, with 0.9593 micro F1 and 238 exact tool sets. It admitted zero of 201 denied tool choices in the isolated filter test. This is neither an independent benchmark nor a security guarantee.

## Phase 3 readiness

Keep Phase 3 on hold. Validate on a separate host with a frozen, independently labeled workload. Measure warm classifier quality, repeat switch and concurrency measurements under memory pressure, run configuration-matched Phase 1 comparisons, and exercise the CUDA or Vulkan path on actual devices. Check packaged Desktop and VS Code clients against a staging server and separately approved connectors. Verify broader multilingual accuracy, output validation and sensitive action boundaries before expanding the reasoning surface.
