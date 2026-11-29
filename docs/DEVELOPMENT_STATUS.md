# Development Status

Updated 2026-11-29. Vocabulary: **Tested** = automated tests or recorded runs exercise it and pass ·
**Implemented** = code exists and compiles, not yet exercised by tests · **Partial** · **Experimental** ·
**Planned** · **Blocked**.

Standard integration and original research are listed separately. Nothing in the integration table is a
research contribution.

## Track R — Native inference research

| Item | Status | Evidence |
|---|---|---|
| Prior-art study (kimi-k3-in-c, llama.cpp b12774; MoE-Infinity, SeqMoE, Bevy) | Updated with primary-paper review | `docs/research/PRIOR_ART.md` |
| Methodology (success dimensions, memory accounting, correctness gates) | Done (first edition) | `docs/research/METHODOLOGY.md` |
| Benchmark harness: preflight, abort on low memory, llama-bench mode, real-prompt server mode | Tested | Refusal verified (exit 3 at 76% CPU); llama-bench runs recorded |
| E0 compiler-effect baseline (dense 0.5B) | Tested (single session) | `docs/BENCHMARKS.md` E0-1 |
| Real-prompt baselines (load modes, threads) | Planned | Waiting for a quiet period |
| Pinned llama.cpp source fetch and verification | Tested | `scripts/engine/fetch-llama-src.mjs` (commit matches manifest, clean tree) |
| Native build from source (MSVC, CPU-only, runtime CPU dispatch) | Tested (builds) | `engine/`, `scripts/engine/build-engine.cmd` |
| `nexus-trace` (MoE routing trace + gate-lookahead prediction) | **Tested** on OLMoE-1B-7B: 6 workloads, output identical with/without tracing | BENCHMARKS E2-1 |
| Trace analyser, cache simulator (LRU, LFU, static, Belady), server replay | Tested (unit + real traces) | `tests/unit/trace-sim.test.ts`, E2-1 |
| E0-3 repacking memory/speed measurement | Tested (2 pairs, ABAB) | BENCHMARKS E0-3 |
| Model anatomy tool | Tested | `npm run bench:anatomy` |
| Expert-aware residency, explicit streaming, memory controller, prefetch | Planned | E4–E6 |
| **Original inference optimisations** | **None yet** | — |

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
| Nexus analyzer | 15/15 checks against G:\Smart Windows Server Platform, commit c58d8da. |
| React Studio | Browser-tested setup/login, dashboard, model import, streaming chat, company knowledge, specialist publication and all navigation routes; desktop/mobile inspected. |
| Projects | Private projects, instructions and conversation grouping; ownership enforced in the database and routes. Coding source and project-memory deletion preserve conversations. |
| Coding Workspace | Private ZIP snapshots, source/symbol/import search, JS/TS/JSON syntax checks, manual and local-model patches, bounded correction, revision/hash checks and explicit application to the snapshot. Real Git applies exports byte-for-byte; a real CPU browser test fixes a small TypeScript function. Host project test execution and remote Git integration remain incomplete; see CODING.md. |
| Conversation attachments | Private owner-scoped uploads, bounded document parsing, relevant excerpts/citations, downloads, deletion and branch-point copying. Tested through real browser inference and cross-user/workspace checks. |
| Security | Tested: password/TOTP, sessions/CSRF, role checks, audit chain, API-key lifecycle and two-company isolation. Startup refuses a changed APP_SECRET. |
| Real inference | Browser streams Qwen2.5 0.5B CPU output. API e2e also exercises embeddings, two specialists, separate policies, key revocation and updated knowledge. Workstation evidence only. |
| Model manager | Pinned catalogue, verified/resumable downloads, discovery, checksum-checked import, defaults, load/unload, guarded exact-file removal. Production download paths not exercised. |
| Documents | PDF, DOCX and XLSX parsed in bounded worker threads, alongside text/Markdown/CSV/JSON/HTML/code. Scanned PDFs needing OCR are rejected with an explanation. |
| Memory | Personal/project/organization and specialist/customer scopes, expiry/archive/restore, complete streamed export, atomic duplicate handling and exact consolidation. Opt-in direct-statement suggestions require review; labeled conflicts are checked before replacement and withheld from retrieval while ambiguous. Real browser approval/replacement tested. General semantic learning/contradiction reasoning remains incomplete; see MEMORY.md. |
| Background jobs | Durable queue, cancellation, bounded recovery, lease ownership and stale-completion fencing tested across two runners. This is not autonomous agent execution. |
| Reasoning | Profiles/context/output budgets plus bounded multi-step agent execution and a deterministic arithmetic verifier. General reasoning/coding quality remains model-dependent and advanced orchestration is incomplete. |
| Agents and automations | Implemented and tested: browser builder, objectives, allow-listed calculator/knowledge/memory/specialist tools, persisted steps, output-token reservations, timeouts, duplicate-action suppression, explicit memory approval, private run history, recurring schedules and cancellation. Small-model planning remains limited; completion is not a proof of answer correctness. |
| Training | Real CPU LoRA on Qwen2.5 0.5B: frozen base, approved datasets, held-out loss, checkpoint/cancel/resume, explicit adapter approval, checksum-bound specialist inference and version rollback. A real ten-step test resumed checkpoint 5 and served the exported adapter. See TRAINING.md. GPU/QLoRA unavailable. |
| Evaluation | Saved immutable test suites, one/two-target comparisons, deterministic text/number/JSON checks, private persisted results, recovery and cancellation. Real CPU evaluation passes through the browser. Checks do not establish general model quality. |
| Asynchronous specialist API | Durable key-private tasks, frozen published configuration, idempotent submission, polling/results/deletion, queue/output/deadline bounds, cancellation, revocation/unpublish checks, checkpoint recovery and generated OpenAPI documentation. Real CPU answer and isolation/recovery tests pass. External tool execution is separate and remains incomplete. |
| Original native inference optimization | Experimental research only; no measured native improvement. |

Current suite: **110 passed, 17 files**, including real PostgreSQL, nine browser workflows, CPU inference, tool-using agents,
real LoRA checkpoint recovery and browser training/approval/adapter selection. Build includes backend, Studio assets,
migrations, document/repository/training workers and configuration validation. Nexus analyzer passes 15/15 checks. The locked
27-wheel Python dependency installation passed hash-verifying pip resolution and `pip check`; `npm audit --omit=dev`
reported zero vulnerabilities. These checks do not establish general model quality or replace production verification.

## Production boundary

The owner will remove/redeploy the old application and perform server-side Nexus checks. A read-only probe of
`https://nexusllm.server.oldalexhub.com/health` returned v0.1.0; its homepage returned 404 before removal.
The current application has not been verified on SERVER-OAH. Database provisioning, runtime identity, C:\models
mapping/access, production models, HTTPS routing, backup restore and Nexus rollback remain unverified.

The designated model share was readable/writable, with approximately 850 GB free before transfer. On 2026-11-29,
Qwen2.5 0.5B, Nomic Embed Text v1.5 and OLMoE were copied to `\\Server-oah\c\models` and their SHA-256 hashes verified
from the destination. Transfer of the already-downloaded Qwen3 research model is in progress.
Destination files do not establish service-account access or successful server inference. Retained SQLite/WAL
files were left untouched. See the compatibility report.

The original 15/15 release simulation at 44cd353 tested SQLite and is historical evidence only. It does not establish
PostgreSQL release readiness. The updated simulation passed **21/21 checks** again at commit `d23c1d6`, including automation/training/evaluation, reviewed memory and the asynchronous specialist API,
using a disposable PostgreSQL cluster, a restricted application login, clean Git builds, compiled Studio,
process overlap/restart and a separate-database backup/restore drill. See `infrastructure/nexus/last-simulation.json`.

## Known limits

- Worker memory estimates remain conservative estimates; no hard OS memory sandbox is provided by this app.
- Do not deploy the development working folder: Nexus does not exclude `.nxllm-dev`.
- Legacy SQLite data is retained but not automatically imported into the new PostgreSQL database.
- Product and native-research acceptance remain incomplete; local checks do not substitute for production evidence.

## Latest research checkpoint

The E2-2/E3-1 report and exact resume command are in [BENCHMARKS.md](BENCHMARKS.md#e2-2-and-e3-1-audited-research-checkpoint).
The committed trace bundle can be replayed with `npm run research:reproduce`; it explicitly reports tuning-only
results while held-out collection is incomplete. Prediction was disabled by all ten tuning-selected simulation
configurations after its costs were included. These are estimates, not native inference improvements.

Next: finish the held-out runs when the unchanged memory/CPU guard passes, measure the lightweight routing-only
hook, then implement and validate bounded expert streaming against the strongest pinned upstream configuration.
Qwen3 remains blocked by physical memory and isolation requirements. No production deployment or service changes
were performed.
