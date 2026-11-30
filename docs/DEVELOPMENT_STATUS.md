# Development Status

Updated 2026-11-30. Vocabulary: **Tested** = automated tests or recorded runs exercise it and pass ·
**Implemented** = code exists and compiles, not yet exercised by tests · **Partial** · **Experimental** ·
**Planned** · **Blocked**.

Standard integration and original research are listed separately. Nothing in the integration table is a
research contribution.

## AI Workspace interface follow-up

Conversation menus now expose rename, export and confirmed deletion on desktop
and mobile. Search includes titles and message content. The compact composer,
focused view and mobile history retain existing project and media workflows.
See the [Workspace guide](WORKSPACE_GUIDE.md) and
[validation record](WORKSPACE_UX_ACCEPTANCE.md).

## Studio 2.0 capability checkpoint

[Studio 2.0](STUDIO_2_GUIDE.md) adds a managed local search service, isolated Python/R,
local OCR/voice/vision and semantic policy enforcement. Actual results and remaining
model-quality, upstream dependency and production limits are recorded in
[Studio 2.0 acceptance](STUDIO_2_ACCEPTANCE.md). The checkpoint below is historical.
That checkpoint's complete regression passes **241/241 tests in 41 files**, including
all seven new browser/API flows, plus type checking and the production build.
The compiled application at `2aa63d8` passes **72/72 local release checks**, including
actual Python/R execution before and after PostgreSQL backup/restore. Remaining
upstream Pillow advisories, bounded model quality and production access are still
open; see the linked acceptance record.

## Previous validated checkpoint

The unified workspace follow-up passes **229/229 tests in 39 files**, including
seven new browser acceptance tests, the production build/type checks and an npm
audit with zero known vulnerabilities. The five primary areas, twelve-template
project builder, shared permissioned skills, data exports, reviewed reminders and
schedules are implemented. The embedded training flow executes real CPU training
and publishes an approved adapter; the small four-question trial remains 3/4
before and after training. Live public-page extraction succeeds, while the tested
public SearXNG search providers return HTTP 429. [Workflow evidence and exact
remaining limits](UNIFIED_EXPERIENCE.md). Source `5ea8459` passes **229/229** tests
without retries, skipped tests or unhandled errors, and **62/62** expanded
clean-release checks against the installed Nexus source map, including actual PDF
generation and PostgreSQL backup/restore of published projects, scoped access,
private files, skill settings and reminders. [Release receipt](../benchmarks/results/2026-11-30-unified-release.json).

Earlier application source `b44716d` passed **206/206 tests in 37 files**, type checking, the production build and **54/54** clean-release checks against the installed Nexus source map. The database-agent regression found in the preceding full run was fixed and the full suite repeated without weakening assertions. [Historical validation](../benchmarks/results/2026-11-29-final-validation.json).

Actual NVMe Q2/Q4 streaming now has exact token/logit comparisons, two cache budgets and a frequency-based cache follow-up, but remains slower than upstream. Six Qwen3 4B GPU trials demonstrate narrow policy adaptation and retention; all adapters remain private. The 4B coding fixture passes 6/6, paired final routing scores 7/12 versus 2/12, advisory conflict precision is 52.17%, and composed delegation studies remain 0/6. [Benchmark report and limitations](BENCHMARK_REPORT.md).

The additional Qwen3 4B GGUF is checksum-verified on the SERVER-OAH model share alongside the preserved four original files. Actual Nexus environment injection, service-account access, inference and production lifecycle checks remain owner acceptance work. Native total-memory control, larger-than-RAM execution and general reasoning/memory/agent quality remain unaccepted. These are explicit remaining requirements, not a completion declaration.

## Track R — Native inference research

| Item | Status | Evidence |
|---|---|---|
| Prior-art study (kimi-k3-in-c, llama.cpp b12774; MoE-Infinity, SeqMoE, Bevy) | Updated with primary-paper review | `docs/research/PRIOR_ART.md` |
| Methodology (success dimensions, memory accounting, correctness gates) | Done (first edition) | `docs/research/METHODOLOGY.md` |
| Benchmark harness: preflight, abort on low memory, llama-bench mode, real-prompt server mode | Tested | Refusal verified (exit 3 at 76% CPU); llama-bench runs recorded |
| E0 compiler-effect baseline (dense 0.5B) | Tested (single session) | `docs/BENCHMARKS.md` E0-1 |
| Real-prompt baselines (load modes, threads) | Measured on a shared workstation | BENCHMARKS E0-2/E0-3; file-cache/order limitations retained |
| Pinned llama.cpp source fetch and verification | Tested | `scripts/engine/fetch-llama-src.mjs` (commit matches manifest, clean tree) |
| Native build from source (MSVC, CPU-only, runtime CPU dispatch) | Tested (builds) | `engine/`, `scripts/engine/build-engine.cmd` |
| `nexus-trace` (MoE routing trace + gate-lookahead prediction) | **Tested** on OLMoE-1B-7B: 6 workloads, output identical with/without tracing | BENCHMARKS E2-1 |
| Trace analyser, cache simulator (LRU, LFU, static, Belady), server replay | Tested (unit + real traces) | `tests/unit/trace-sim.test.ts`, E2-1 |
| E0-3 repacking memory/speed measurement | Tested (2 pairs, ABAB) | BENCHMARKS E0-3 |
| Model anatomy tool | Tested | `npm run bench:anatomy` |
| Explicit expert demand streaming | Experimental | Synthetic LRU/LFU tests and two-token OLMoE byte-identical smoke; very slow. BENCHMARKS E4-1. Adaptive memory control and prefetch remain incomplete. |
| **Original inference advantage over upstream** | **None validated** | — |

Models for research: Qwen2.5-0.5B (dense, verified); OLMoE-1B-7B-0924 Q4_K_M (Apache-2.0, 4,213,512,672 bytes,
**SHA-256 verified**); Qwen3-30B-A3B Q4_K_M (Apache-2.0, 18,556,685,824 bytes, **SHA-256 verified** after one interrupted download was
refused by the size check and resumed). Not yet run: needs ~19 GB resident; the workstation has ~10 GB available
beside the live Nexus (see Decisions in the session report). Each is SHA-256-verified before use.

**Preliminary research findings (OLMoE only; see BENCHMARKS E2-1):** strong routing locality; LRU collapses below
the per-token working set; 87–89% gate-lookahead predictability; default repacking costs ~3 GB private memory for
prefill-only gains and changes outputs.

## Platform recovery (`main`, as requested by the owner)

| Capability | Status and evidence |
|---|---|
| PostgreSQL client, transactional/checksummed migrations, concurrent startup, native full-text search | Tested on real PostgreSQL 18; no SQLite fallback. |
| Nexus analyzer and database wiring | 18/18 checks against the G: source checkout; installed SERVER-OAH code passes database wiring/npm checks and reports one Python-helper warning (17/18 overall). See NEXUS_COMPATIBILITY.md. |
| React Studio | Browser-tested setup/login, dashboard, model import, streaming chat, company knowledge, specialist publication and all navigation routes; desktop/mobile inspected. |
| Projects | Private projects, instructions and conversation grouping; ownership enforced in the database and routes. Coding source and project-memory deletion preserve conversations. |
| Coding Workspace | Private ZIP snapshots, source/symbol/import search, JS/TS/JSON syntax checks, manual and local-model patches, bounded correction, revision/hash checks and explicit application to the snapshot. Real Git applies exports byte-for-byte; a real CPU browser test fixes a small TypeScript function. GitHub import and reviewed publication now have privacy/race/transport tests, a browser flow and real local Git validation. Live public import and authenticated GitHub publication pass; synchronous JS/TS tests and candidate verification now run in an isolated QuickJS interpreter; arbitrary project environments remain unsupported. See CODING.md. |
| Conversation attachments | Private owner-scoped uploads, bounded document parsing, relevant excerpts/citations, downloads, deletion and branch-point copying. Tested through real browser inference and cross-user/workspace checks. |
| Security | Tested: password/TOTP, sessions/CSRF, role checks, audit chain, API-key lifecycle and two-company isolation. Startup refuses a changed APP_SECRET. |
| Real inference | Browser streams Qwen2.5 0.5B CPU output. API e2e also exercises embeddings, two specialists, separate policies, key revocation and updated knowledge. Workstation evidence only. |
| Model manager | Pinned catalogue, verified/resumable downloads, discovery, checksum-checked import, defaults, load/unload, guarded exact-file removal. Production download paths not exercised. |
| Documents | PDF, DOCX and XLSX parsed in bounded worker threads, alongside text/Markdown/CSV/JSON/HTML/code. Scanned PDFs needing OCR are rejected with an explanation. |
| Memory | Personal/project/organization and specialist/customer scopes, expiry/archive/restore, complete streamed export, atomic duplicate handling and exact consolidation. Opt-in direct-statement suggestions require review; labeled conflicts are checked before replacement and withheld from retrieval while ambiguous. Real browser approval/replacement and local-embedding candidate review tested. Reviewed semantic consolidation preserves archived sources, expiry and private lineage. General contradiction reasoning remains incomplete; see MEMORY.md. |
| Background jobs | Durable queue, cancellation, bounded recovery, lease ownership and stale-completion fencing tested across two runners. This is not autonomous agent execution. |
| Reasoning | Profiles/context/output budgets plus bounded multi-step agent execution and a deterministic arithmetic verifier. General reasoning/coding quality remains model-dependent and advanced orchestration is incomplete. |
| Agents and automations | Implemented and tested: browser builder, objectives, allow-listed calculator/knowledge/memory/specialist tools, persisted steps, output-token reservations, timeouts, duplicate-action suppression, explicit memory approval, private run history, recurring schedules and cancellation. Small-model planning remains limited; completion is not a proof of answer correctness. |
| External API tools | Private approved HTTPS GET integrations with encrypted bearer credentials, selected task scope, fixed endpoints/query keys, public DNS pinning, response bounds and revocation. Isolation/network tests and a real CPU browser planner pass; a separate live HTTPS transport smoke passes. See API_TOOLS.md. Approved public HTTPS MCP read tools also pass protocol, privacy and real CPU browser tests, plus a live documentation search. Scoped read-only PostgreSQL lookups now pass real database and CPU-browser acceptance; arbitrary queries, delegated database access and write APIs remain incomplete. See MCP.md and DATABASE_TOOLS.md. |
| Training | Reviewed private conversation responses can be corrected and assembled into approved datasets with deterministic held-out splits; browser-tested privacy, failed-response exclusion and deduplication. Real CPU LoRA on Qwen2.5 0.5B: frozen base, approved datasets, held-out loss, checkpoint/cancel/resume, explicit adapter approval, checksum-bound specialist inference and version rollback. A real ten-step test resumed checkpoint 5, evaluated its private candidate and served the approved adapter. Private paired answer review and explicit regression/unevaluated-quality acknowledgment are implemented and browser-tested. See TRAINING.md. Optional CUDA training ran six real 0.5B trials; replay/KL did not preserve all general controls. Reviewed company-document examples retain checked provenance. Six Qwen3 4B CUDA trials and exported CPU adapter inference are now measured: replay/KL scored 16/16 domain and 16/16 controls in all three seeds. This is a narrow synthetic retention result, not general retention. Pinned 1.5B support remains unmeasured. QLoRA remains unavailable. |
| Evaluation | Saved immutable test suites, one/two-target comparisons, deterministic text/number/JSON checks, private persisted results, recovery and cancellation. Real CPU evaluation passes through the browser. Explicit general-chat routing can rank verified eligible base models by completed private checks and record the decision. Checks do not establish general model quality; see EVALUATION.md. |
| Asynchronous specialist API | Durable key-private tasks, frozen published configuration, idempotent submission, polling/results/deletion, queue/output/deadline bounds, cancellation, revocation/unpublish checks, checkpoint recovery and generated OpenAPI documentation. Real CPU answer and isolation/recovery tests pass. Selected public HTTPS read APIs are available to Studio tasks; arbitrary external tool execution remains incomplete. |
| Administrative assistant | Read-only measured checks and bounded local AI explanations in System Settings. Role/CSRF isolation, secret exclusion, lease cleanup and concurrent-request guards tested; a real CPU browser explanation passes. Reviewed CPU starting settings and transactional undo are browser-tested. A separate bounded CPU probe now measures paired thread-count performance with identity/memory guards, reviewed apply and undo; real browser acceptance passes. Broader hardware tuning and autonomous administration remain incomplete. See CPU_TUNING.md. |
| Original native inference optimization | Experimental research only; no measured native improvement. |

Latest full regression: **206 passed, 37 files, no skips**, including real PostgreSQL, eighteen browser workflows, CPU inference, tool-using agents,
reviewed conversation datasets, HTTPS API tasks, real LoRA checkpoint recovery and browser training/approval/adapter selection. Build includes backend, Studio assets,
migrations, document/repository/training workers and configuration validation. Nexus source-checkout preflight passes 18/18 checks. The locked
46-wheel Python dependency installation passed hash-verifying pip resolution and `pip check`; `npm audit --omit=dev`
reported zero vulnerabilities. These checks do not establish general model quality or replace production verification.

## Production boundary

The owner will remove/redeploy the old application and perform server-side Nexus checks. An earlier read-only probe of
`https://nexusllm.server.oldalexhub.com/health` returned v0.1.0; its homepage returned 404 before removal. The latest November 29 probe failed with a TLS internal-error alert ([raw probe](../benchmarks/results/2026-11-29-production-health-probe.json)).
The current application has not been verified on SERVER-OAH. Database provisioning, runtime identity, C:\models
mapping/access, production models, HTTPS routing, backup restore and Nexus rollback remain unverified.

The designated model share had approximately 850 GB free before transfer. On 2026-11-29, all four GGUFs
(Qwen2.5 0.5B, Nomic Embed Text v1.5, OLMoE and Qwen3-30B-A3B) were copied to `\\Server-oah\c\models` and
fully SHA-256 verified by reading the destination bytes. Total: **23,345,705,152 bytes**. Workstation originals
were preserved. [Verified manifest](../infrastructure/nexus/server-oah-models.json) records exact filenames,
sizes, hashes, pinned sources and completion times. Server runtime-account access, the share's local mapping
and production inference remain unverified. Retained SQLite/WAL files were left untouched.

The original 15/15 release simulation at 44cd353 tested SQLite and is historical evidence only. It does not establish
PostgreSQL release readiness. The updated simulation passed **31/31 checks** at commit `eb45949`, including compiled repository parsing, reviewed source patches, encrypted API configuration, guided resource settings/undo, and restored source/API/configuration records,
using a disposable PostgreSQL cluster, a restricted application login, clean Git builds, compiled Studio,
process overlap/restart and a separate-database backup/restore drill. See [the published release evidence](../benchmarks/results/2026-11-29-nexus-release-eb45949.json).

## Known limits

- Worker memory estimates remain conservative estimates; no hard OS memory sandbox is provided by this app.
- Do not deploy the development working folder: Nexus does not exclude `.nxllm-dev`.
- Legacy SQLite data is retained but not automatically imported into the new PostgreSQL database.
- Product and native-research acceptance remain incomplete; local checks do not substitute for production evidence.

## Remaining acceptance work

The eight requested areas are still **partially complete**. The remaining acceptance work is:

| Area | Remaining work |
|---|---|
| Inference engine | Short native NVMe Q2/Q4 comparisons now exist. Longer independent workloads, strong upstream tuning, adaptive total-memory control and physically constrained operation remain open. No upstream speedup is established. |
| Coding intelligence | Broader project environments, semantic repository analysis and other Git providers. Isolated synchronous JS/TS verification, bounded debugging and GitHub review/publication now have actual evidence; 4B passed 6/6 small coding trials. |
| Advanced reasoning | Broader answer verification and representative calibrated routing. Two-model selection scored 7/12 versus 2/12 on separate final questions, but composed delegation still fails; operational completion is not verified reasoning. |
| Long-term memory | General contradiction detection remains unreliable. Advisory 4B comparisons matched 34/48 class labels, with 52.17% conflict precision and 100% recall on six unique conflicts in both orders; approved source mutation remains controlled. |
| Autonomous agents | Private-network/stdio MCP, write-capable tools, broader database integrations and full multi-agent collaboration beyond bounded tasks, specialist calls and approved HTTPS/MCP reads. |
| Specialized training | Real Qwen3 4B GPU training and CPU adapter evaluation now pass the narrow three-seed replay/retention criterion. Broader representative domain/general tasks and production CPU training remain unmeasured. |
| User experience | Broader model/context/concurrency tuning and setup automation. Short measured CPU thread tuning, reviewed apply and undo are now exercised; general autonomous administration remains incomplete. |
| Production deployment | Owner-side runtime identity, configuration, model import/inference, HTTPS routing, backup/restore and live end-to-end acceptance on SERVER-OAH. |

## Earlier research checkpoint

The E2-3/E3-2 completion is in [BENCHMARKS.md](BENCHMARKS.md#e2-3--e3-2-completed-held-out-validation-29-november-2026).
All 24 held-out triplets preserve tokens/logits exactly. P1 achieves 88.45% precision/recall at m=8 on eight unseen
prompts; the tuning-selected m=12 gives 96.52% recall and 64.34% precision. `npm run research:reproduce` now evaluates
both splits from verified portable traces. All ten tuning-selected simulated policies still disable prediction.
These results do not demonstrate a native speedup.

A Windows demand-streaming prototype now exists in `engine/tools/nexus-stream.cpp`. Its native synthetic tests pass
for exact unbuffered reads, pinned demand, cache hits, page decommit/reload, byte limits and restoration of original
tensor storage. The initial two-token OLMoE smoke preserved tokens/logits exactly but decoded at only 0.066 tok/s. The newer optional file-order reader passes native tests; its real-model check was refused by the memory gate. Upstream startup prefetch and OS caches remain outside
the explicit expert-cache bound; no total-RAM reduction or original performance improvement is claimed.

A verified OLMoE research copy on the workstation NVMe measured 2.97 GB/s at 1.125 MiB reads (three QD1 trials). The earlier E4-1 file was on the USB HDD. Hardware-calibrated simulation now selects prediction at 3 GB only, estimating 3.03% held-out time reduction; this is not a native gain. BENCHMARKS E4-2 contains provenance and limits.

Next: lightweight-hook overhead calibration, broader streaming correctness on the NVMe copy, and isolated memory/latency comparison
against the strongest pinned upstream configuration. Qwen3 remains subject to its separate physical-memory gate.
No production deployment or Nexus service changes were performed.

E4-3 adds bounded asynchronous reads (depths 1/2/4), cancellation draining and optional adaptive expert-cache
commitment. All 16 native storage configurations and 40 cancellation/failure cycles pass. The actual NVMe
inference comparison was refused with 7.95 GiB available versus 9.92 GiB required. Native inference speed,
end-to-end memory savings and larger-than-physical-RAM operation remain unvalidated. See BENCHMARKS E4-3.


The administrative assistant now includes a deterministic configuration preview, explicit application and undo
in the browser. Concurrent/manual edits are fenced and serialized, with settings and audit committed atomically.
This configures a conservative CPU starting point; it does not perform measured hardware/model tuning or prove
production readiness. See ADMIN_ASSISTANT.md for the workflow and validation scope.


Final validation for the guided-configuration change: the complete 126-test suite passed, followed by four
browser flows after the resource-form refresh correction; type checking and production build passed again.
The clean release at `eb45949` passed all 31 lifecycle/restore checks. The production dependency audit reported
zero known vulnerabilities. None of these checks proves the unresolved native research or server-side acceptance.
The ignored workstation `.env` contains the owner-supplied hostname and `C:/models`; DATABASE_URL and APP_SECRET
remain Nexus-managed deployment values, and hardware-specific limits remain automatic until server inspection.


## Remote Git checkpoint (2026-11-29)

GitHub source imports are pinned to an immutable commit and verified against Git blob hashes, including recovery of archive line-ending transformations. Studio can review cumulative changes and explicitly publish to the selected existing branch with GitHub's atomic expected-head check. Credentials remain encrypted/private; excluded remote files are protected. Public import of this repository passed with 237 files and 25 exclusions. Browser publication uses a controlled GitHub response, and a separate test applies the publication to real local Git. Live authenticated GitHub publication remains unverified.

The complete 136-test suite, production build and type check passed; the production dependency audit reports zero vulnerabilities. The latest NVMe retry remained blocked at 6.2 GiB available versus the unchanged model/overhead requirement plus reserve. No native inference performance gain or larger-than-RAM result is claimed.

The clean release at `e6643e0` also passed all **36/36** migration, readiness, restart and separate-database backup/restore checks using the installed Nexus code. [Raw release evidence](../benchmarks/results/2026-11-29-nexus-release-e6643e0.json). This remains a local disposable rehearsal, not SERVER-OAH acceptance.

Repository context selection now ranks paths, symbols, source terms, imports and affected tests across the saved snapshot. Studio shows the complete files selected within the model's estimated context budget and invalidates stale reviews. The full **139-test suite** passes, including a real CPU coding request with implementation and test source. This does not execute project tests or establish whole-program understanding.

Live authenticated GitHub publication also passed: 251 imported files, one approved receipt committed to existing main, and exact remote blob verification in 7.117 seconds. [Raw acceptance](../benchmarks/results/2026-11-29T17-01-16-509Z-github-publication-acceptance.json). This exercises the real GitHub API from the workstation, not the SERVER-OAH deployment.

## MCP checkpoint (2026-11-29)

Approved public HTTPS MCP read tools now support discovery, session/protocol negotiation, JSON/SSE responses, schema review, encrypted credentials, per-task selection, definition-change refusal and revocation. The official SDK's server/client communicate over real TLS in protocol tests. A real CPU browser planner reads a tool result and reports it; duplicate requests reuse recorded observations. A live Microsoft Learn search passes in 3.024 seconds. See [MCP evidence and limits](MCP.md).

The full **147-test suite / 24 files**, production build and type check pass. The production dependency audit reports zero vulnerabilities; the dependency inventory was regenerated. Commit `ec61ba4` passes **40/40** clean release, restart and separate-database restore checks using installed Nexus code, including retained MCP approvals and credential privacy. [Raw release report](../benchmarks/results/2026-11-29-nexus-release-ec61ba4.json). This is a local disposable rehearsal, not production acceptance. Native inference improvement, larger-than-RAM proof and the other outstanding capabilities remain open.

## Semantic memory checkpoint (2026-11-29)

Local embeddings now identify related personal/project memories for explicit review. Approved consolidation archives both original facts, preserves the earliest expiry and records owner-private lineage without retaining deleted source text. Concurrent changes invalidate stale approvals. Browser tests exercise the actual Nomic CPU embeddings and review workflow.

The fixed 12-pair held-out fixture measured 87.5% candidate precision/recall (7 true positives, 1 false positive, 1 false negative). Conflict cues found only 1 of 4 contradictions and warned incorrectly on 1 equivalent pair. These results support candidate retrieval for human review; advanced contradiction detection remains incomplete. [Raw scores and hashes](../benchmarks/results/2026-11-29T17-31-23-092Z-memory-semantic.json).

The complete regression suite passes **154 tests / 26 files**, and the production build and type check pass.

Clean release `39ed6ce` also passes **43/43** migration, lifecycle and separate-database backup/restore checks against installed Nexus code, including retained approved memory lineage and source-deletion privacy. [Raw release report](../benchmarks/results/2026-11-29-nexus-release-39ed6ce.json). Production acceptance remains owner-side and unverified.

## Measured routing checkpoint (2026-11-29)

Studio general chat can explicitly select a model from a completed private evaluation. It ranks actual answer checks before latency, verifies model identity, preserves memory guards, refuses unmeasured fallbacks and saves decision evidence with the answer. Specialist and adapter scores are excluded. New worker keys prevent different reimported weights from sharing an old loaded worker.

Real CPU acceptance: 4/4 selection checks and 2/4 held-out strict numeric checks. The two failures added extra text to correct arithmetic values. Only one model was eligible, so no comparative quality gain is claimed. [Raw data](../benchmarks/results/2026-11-29T17-50-21-600Z-evaluation-routing.json); [workflow and limits](EVALUATION.md).

Routing validation at `4084b3d`: type checking and production build pass; production dependency audit reports zero vulnerabilities. The whole-suite attempt passed 161/162 tests across 28 files: the unseeded 0.5B attachment answer cited the file but omitted the requested code. The unchanged 13-test browser file passed on rerun, including that answer. No assertion was relaxed. This remains evidence of variable small-model answer quality. The clean release passes 44/44 lifecycle/restore checks. [Raw release report](../benchmarks/results/2026-11-29-nexus-release-4084b3d.json).

## CPU tuning checkpoint (2026-11-29)

A separate bounded CPU worker compares fixed-output paired thread measurements while reserving memory through the application engine. It requires explicit review to apply a thread setting, rechecks stale settings/hardware/model/runtime state, and uses transactional audit and undo. Unit tests cover memory refusal, permissions, cancellation, distributed serialization, stale approval and audit rollback; the real browser probe applied four threads and restored the previous settings.

The raw workstation probe measured 70.90 / 41.05 / 28.11 tokens/s at four / two / one threads with twelve matching-output samples. The current four-thread setting remained best. [Protocol and limits](CPU_TUNING.md). No original engine speedup, general optimum or SERVER-OAH performance is claimed. Available workstation RAM was about 8.6 GiB after the probe, still below the unchanged native OLMoE comparison requirement plus reserve; no unsafe native retry was attempted.

The subsequent complete regression run passes **169 tests across 30 files**, including the unchanged attachment-answer assertion, real evaluation routing and real CPU tuning with reviewed apply/undo. Production build and type checking pass. The earlier variable-answer failure remains recorded above.

Clean release `17cb2af` passes **45/45** migration, readiness, restart, authenticated-feature and separate-database restore checks using installed Nexus code. [Raw release report](../benchmarks/results/2026-11-29-nexus-release-17cb2af.json). This remains a local disposable rehearsal; SERVER-OAH acceptance is unverified.

## Domain training checkpoint (2026-11-29)

The single predeclared 240-step rank-8 CPU LoRA experiment improved 16 held-out support-policy exact answers from 0 to 12, but reduced eight general controls from 8 to 2. Validation loss fell from 1.993192 to 0.027914. The adapter was exercised only in a disposable benchmark workspace and is unsuitable as a general replacement. [Raw evidence](../benchmarks/results/2026-11-29T18-17-10-737Z-domain-training.json). This result motivates evaluating actual candidate answers before approval; larger-model/GPU training and broadly useful domain specialization remain incomplete.


## Private adapter review checkpoint (2026-11-29)

Owners can evaluate a trained candidate before approval, compare actual answers against its base, and review individual gains and lost checks in Training Center. Normal chat, specialist configuration and public APIs still require approval. Candidate access and immutable adapter/base identities are rechecked; approval binds the reviewed evidence, requires explicit acknowledgment of missing answer evidence or regressions, and records the decision transactionally. This supports informed review without claiming a universal quality threshold.

The retained Harbor Desk adapter again scored 2/8 general controls against the base model's 8/8 using real CPU inference through the evaluation service. The gate refused unacknowledged regressions and left the candidate unapproved. [Raw evidence](../benchmarks/results/2026-11-29T18-35-05-018Z-adapter-review.json). The original domain-training harness now evaluates privately without approving its output.

The full regression passed **172 tests / 31 files**, including the extended browser train/evaluate/review/approve/select workflow and real LoRA checkpoint recovery. Two initial browser attempts failed on test locators for nested labels; accessible-role selectors corrected those test failures. A final base-reimport race guard passed the focused 16-test training/evaluation/routing suite. Production dependency audit reports zero vulnerabilities. No assertion or memory guard was weakened. After validation, available RAM was about 8.9 GiB, below the native OLMoE comparison's approximately 9.92 GiB requirement including reserve, so no unsafe native benchmark was attempted.

Clean release `cef8ff1` passes **46/46** lifecycle, migration, authentication and separate-database restore checks using installed Nexus code. [Raw report](../benchmarks/results/2026-11-29-nexus-release-cef8ff1.json). The final production build/type check pass. These local checks do not verify SERVER-OAH production provisioning, model execution or a native inference improvement.


## Scoped database checkpoint (2026-11-29)

Platform administrators can approve owner-private PostgreSQL lookups for a workspace and select them in tasks/workflows. Fixed workspace filters, column-only SELECT grants, parameterized queries, reviewed schema identity, read-only transactions, encrypted credentials, revocation, cancellation, bounded output and source query limits are enforced. The application never accepts SQL from the model or changes the source database.

Five focused database tests and one real CPU browser workflow pass against a separate disposable PostgreSQL database; the existing six automation tests also pass. The browser agent returned company A's stock 17 while company B's stock 42 remained outside the fixed filter. A repeated tool call reused its observation. [Raw result](../benchmarks/results/2026-11-29-database-tool-acceptance.json). This is one acceptance workload, not a general agent-success rate. Remote TLS and production database connections remain unverified; read access is limited to the configuring platform administrator. See DATABASE_TOOLS.md.
