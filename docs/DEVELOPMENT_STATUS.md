# Development Status

Updated 2026-11-28. Vocabulary: **Tested** = automated tests or recorded runs exercise it and pass ·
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

## Platform (standard engineering, not research)

| Capability | Status | Evidence |
|---|---|---|
| Server: config (`NXLLM_*`), SQLite + migrations, structured logs | Tested | unit + e2e |
| Security: scrypt, TOTP (RFC vector), sessions + CSRF header, API keys, RBAC, audit chain, rate limits | Tested | `tests/unit/security.test.ts`, e2e |
| Tenancy and isolation (knowledge, specialists, keys, memory) | Tested (e2e, 2 companies) | `tests/integration/server.e2e.test.ts` |
| llama-server worker pool (budget, LRU, queue, idle unload, orphan reaping) | Tested e2e for load/serve; eviction/orphan paths not yet tested | Overlaps upstream router-mode LRU |
| GGUF metadata reader | Tested on real files | unit |
| Model catalog (licence-verified, pinned revisions), verified resumable downloads | Partial: catalog integrity tested; download job not exercised by tests | |
| Chat streaming (Studio SSE), conversations, export, branching | Tested (stream + persist); branch/export not tested | |
| Knowledge: txt/md/csv/json/html/code, chunking, FTS5 + vectors, RRF, citations, versioning | Tested e2e | PDF/DOCX/XLSX: Planned |
| Memory: scoped, explicit "remember", retrieval, deletion | Tested e2e (customer isolation) | Consolidation: Planned |
| Specialists: templates, wizard draft, versions, publish/rollback, generated docs + OpenAPI | Tested (unit + e2e publish) | |
| OpenAI-compatible gateway (`/v1`, `/agents/<slug>/v1`, streaming, embeddings) | Tested e2e | Tool calling on agent routes: Planned |
| Reasoning | Budgets only (profiles, effort) | Orchestration: Planned |
| Coding, training, autonomous agents, evaluation | Planned | |
| Studio web application | **Not built** | |

## Nexus compatibility

| Item | Status |
|---|---|
| Source inspection report | Done |
| Nexus's own analyzer on this repository | Tested: 13/13 (`npm run nexus:preflight`) |
| Release lifecycle simulation | **Tested: 15/15 steps** on commit `44cd353` (clean archive, Nexus copy rules, `npm ci`, build, isolated env, health, overlap + lease, Nexus-style stop, forced kill, restart, rollback) — `infrastructure/nexus/last-simulation.json`. Limits: ran as the developer account with Node v24.22.2, without Nexus's job-object helper, health monitor or gateway |
| Dev-data deployment guard | Tested: preflight warns when the folder holds `.nxllm-dev/` or model files |
| Live Nexus deployment | Blocked (not authorised; compatibility and security tests first) |

## Known issues

* Worker RAM estimates for compute buffers are uncalibrated (marked in code); E0 will replace them with measurements.
* Workstation benchmarks run beside a live Nexus Server; they are development evidence only.
* Deploying this working folder (instead of a clean checkout) would copy `.nxllm-dev/` into every Nexus release.

## Latest research checkpoint

The E2-2/E3-1 report and exact resume command are in [BENCHMARKS.md](BENCHMARKS.md#e2-2-and-e3-1-audited-research-checkpoint).
The committed trace bundle can be replayed with `npm run research:reproduce`; it explicitly reports tuning-only
results while held-out collection is incomplete. Prediction was disabled by all ten tuning-selected simulation
configurations after its costs were included. These are estimates, not native inference improvements.

Next: finish the held-out runs when the unchanged memory/CPU guard passes, measure the lightweight routing-only
hook, then implement and validate bounded expert streaming against the strongest pinned upstream configuration.
Qwen3 remains blocked by physical memory and isolation requirements. No production deployment or service changes
were performed.
