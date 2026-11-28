# Nexus LLM — Architecture

> Build once. Own forever. Specialize repeatedly. Deploy freely.

This document records the architecture and the decisions behind it. Compatibility constraints come from
[NEXUS_COMPATIBILITY.md](NEXUS_COMPATIBILITY.md); every decision below that mentions Nexus cites a finding there.

## 1. System context

```
             ┌──────────── Nexus Server (existing, unchanged) ─────────────┐
 Browser ──▶ │ Caddy HTTPS gateway ─▶ 127.0.0.1:<PORT>                       │
 API client ─▶│                      Nexus LLM server  (one supervised app)  │
             │  WinSW service · supervision · releases · backups · logs     │
             └──────────────────────────────────────────────────────────────┘
                                      │ child processes (die with the tree)
                    ┌─────────────────┼───────────────────────┐
              llama-server (chat)  llama-server (embed)   python worker (Phase 6)
              127.0.0.1:<ephemeral> + per-worker API key
```

Nexus Server manages infrastructure; Nexus LLM manages AI. Nexus LLM does not run its own reverse proxy,
certificate manager, Windows service wrapper, backup engine or process supervisor for itself.

## 2. Decisions (ADR summary)

| # | Decision | Rationale |
|---|---|---|
| D1 | **Modular monolith** in one Node.js 24 / TypeScript server, plus native and Python worker processes | Nexus supervises exactly one app process per registration; a monolith keeps RAM overhead low on a shared 32 GB host. |
| D2 | **Module folders, not 17 npm packages** (`apps/server/src/modules/<module>/index.ts`) | Nexus builds with one `npm ci && npm run build`; one dependency tree makes deploys reproducible. Boundaries are enforced by each module exporting a single interface from `index.ts`; cross-module imports go through it. Can be split into packages later without API changes. |
| D3 | **llama.cpp `llama-server` as the initial native inference engine** (pinned build, SHA-256 verified) | Mature C/C++ CPU inference (AVX2/AVX-512 runtime dispatch, quantization, mmap, MoE, LoRA, speculative decoding). Original work targets what it lacks: memory budgeting, multi-tenant routing, expert-cache research (Phase 7). Replaced or patched only when profiling shows a measurable gain. |
| D4 | **SQLite via built-in `node:sqlite`** (WAL, FTS5 verified on Node 24, SQLite 3.53) | No native npm modules to compile on the server; Nexus backs SQLite up with its online-backup API. |
| D5 | **Embedded vector search** (float32 BLOBs, brute-force cosine) + FTS5 BM25, fused with reciprocal-rank fusion | Sufficient to ~10⁵ chunks per tenant on this CPU; zero extra services. Qdrant remains an optional adapter behind `VectorIndex`. |
| D6 | **Register with Nexus as `internet`; enforce all auth in Nexus LLM** | Nexus access modes are per site (R6). Studio is served only on private surfaces unless explicitly enabled with MFA. |
| D7 | **Settings prefix `NXLLM_`**; master key from Nexus-generated `APP_SECRET` | Nexus rejects `NEXUS_*` settings (R5); `APP_SECRET` is generated and vault-held by Nexus. |
| D8 | **Lazy model loading, idle unloading, mmap, RAM budget** | Startup must not depend on model loading (90 s port timeout); update overlap must not double RAM (R2); other Nexus apps must stay responsive. |
| D9 | **Durable job queue in SQLite with a leader lease** | Nexus force-kills processes (R4) and runs two instances during updates (R2). |
| D10 | **Models and runtimes outside backed-up folders** | R8/R9. Irreplaceable data (DB, documents, adapters, datasets) lives in `NEXUS_STORAGE_DIR`. |
| D11 | **React + Vite SPA served by the same server** | One origin, one cookie, one deployment; works through the Nexus gateway, the WireGuard network and `*.nexus.localhost`. |
| D12 | **Fastify + zod** | Same stack as Nexus Server (shared skills, proven on this host); schema validation at every boundary. |
| D13 | **Untrusted code execution disabled** until a real sandbox is configured | Apps run as LocalSystem without OS isolation (R11). |

## 3. Module map

| Module | Folder | Responsibility | Status |
|---|---|---|---|
| Shared | `modules/shared` | Errors, logger, ids, time, validation helpers | Phase 1 |
| Database | `modules/db` | SQLite connection, forward-only migrations, transactions | Phase 1 |
| Security | `modules/security` | scrypt passwords, sessions, TOTP, API keys, RBAC, AES-GCM secret box, rate limits, hash-chained audit | Phase 1 |
| Tenancy | `modules/tenancy` | Tenants (clients), memberships, roles | Phase 1 |
| Nexus Adapter | `modules/nexus-adapter` | Nexus environment detection, path derivation, Nexus app-API client, surface classification | Phase 1 |
| Engine | `modules/engine` | Hardware probe, GGUF metadata parser, runtime installer, worker pool with RAM budget, idle unload, orphan reaping | Phase 1 |
| Model Manager | `modules/models` | Curated catalog (verified licenses), resumable verified downloads, local import, registry | Phase 1 |
| Jobs / Scheduler | `modules/jobs` | Durable queue, leader lease, progress, cancellation | Phase 1 (schedules: Phase 4) |
| Router | `modules/router` | Model selection by capability, availability and budget; inference profiles | Phase 1 |
| Reasoning | `modules/reasoning` | Effort → token/time/iteration budgets; deterministic calculator; verification loop | Phase 1 budgets, Phase 5 orchestration |
| Chat | `modules/chat` | Conversations, messages, branching, prompt assembly, streaming | Phase 1 |
| Knowledge | `modules/knowledge` | Ingestion, parsing, chunking, embeddings, hybrid retrieval, citations, versioning | Phase 2 |
| Memory | `modules/memory` | Scoped long-term memory, retrieval, correction, deletion, export | Phase 2 |
| Agents | `modules/agents` | Specialist definitions, versions, templates, publication, wizard drafts | Phase 3 |
| Gateway | `http/gateway` | OpenAI-compatible and agent-specific APIs, usage accounting | Phase 1/3 |
| Tools | `modules/tools` | Tool registry, permissions, approval gates | Phase 4 |
| Coder | `modules/coder` | Repository intelligence (Tree-sitter), coding workspace | Phase 5 |
| Trainer | `workers/training` + `modules/trainer` | Datasets, LoRA training jobs, evaluation, adapter deployment | Phase 6 |
| Evaluation | `modules/evaluation` | Datasets, runs, comparisons, promotion gates | Phase 3 basic, Phase 6 full |
| Studio | `apps/studio` | Web application | Phase 1+ |

## 4. Request surfaces

| Surface | Host header | Routes served |
|---|---|---|
| **Private** | `*.nexus.localhost`, `localhost`, IP literals (WireGuard, loopback) | Everything |
| **Public** | Any other DNS name (arrives only via Nexus public site blocks) | `/health`, `/v1/*`, `/agents/<slug>/v1/*`; Studio only if `publicStudio` is enabled **and** the signing-in user has TOTP |

Studio API calls must send `X-Nexus-LLM: studio` on state-changing requests (CSRF defence in addition to
`SameSite=Strict` cookies).

## 5. Data model (core tables)

`tenants`, `users`, `memberships`, `sessions`, `audit_log` (hash chain), `settings`, `models`, `jobs`, `leases`,
`workers`, `conversations`, `messages`, `agents`, `agent_versions`, `knowledge_bases`, `documents`, `chunks`
(+ `chunks_fts`), `memories` (+ `memories_fts`), `api_keys`, `usage_events`.

Every tenant-owned row carries `tenant_id`. Repository functions take a `TenantScope` derived from the
authenticated principal (session membership or API key) — never from request bodies.

## 6. Inference path

1. Router picks a model (agent pin → capability match → installed default) and an inference profile.
2. `WorkerPool.acquire(model, kind)` returns a running worker or starts one if the estimated RAM
   (`weights + KV cache + overhead`) fits the budget, evicting idle least-recently-used workers first.
3. The request is queued per worker (bounded; overflow → HTTP 429 with `Retry-After`).
4. Tokens stream from llama-server (SSE) through Nexus LLM to the client; cancellation aborts upstream.
5. Usage, latency and tokens/s are recorded.

Inference profiles (Fast, Balanced, Deep, Maximum, Experimental) set context size, max output tokens,
reasoning budget tokens, thread count and verification passes — measurable budgets, not prompt wording.

## 7. Storage layout

```
NEXUS_STORAGE_DIR (backed up)          NXLLM_MODELS_PATH (not backed up)   NXLLM_RUNTIME_PATH (not backed up)
  nexus-llm.db (+ -wal, -shm)            <model files>.gguf                  llama.cpp/<build>-<variant>/
  knowledge/<tenant>/<doc>/<file>        manifests (in DB)                   downloads/*.part
  adapters/<tenant>/<adapter>/           (Phase 6)                           python-train/ (Phase 6)
  exports/                                                                   workers.json (orphan reaping)
  master.key  (standalone only; with Nexus the key comes from APP_SECRET)
```

## 8. Security architecture

See [SECURITY_MODEL.md](SECURITY_MODEL.md). Highlights: scrypt passwords, TOTP, `SameSite=Strict` sessions,
HMAC-free 256-bit API keys stored as SHA-256 digests, tenant scope from identity, worker API keys, retrieved
content treated as untrusted data, management private by default, no telemetry.
