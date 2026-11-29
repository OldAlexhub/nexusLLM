# Nexus LLM architecture

Current implementation, 2026-11-29. This supersedes the original SQLite design. See [development status](DEVELOPMENT_STATUS.md) for verification evidence and remaining work, and [Nexus compatibility](NEXUS_COMPATIBILITY.md) for infrastructure boundaries.

## Runtime and ownership

Nexus supervises one Node.js application. Fastify serves the compiled React Studio and APIs from one origin. PostgreSQL holds application records. The server starts bounded, authenticated loopback llama.cpp workers for local CPU inference and a separate Python process for approved CPU or optional CUDA training. Fixed document/repository parsers and the isolated QuickJS test interpreter use worker threads. Nexus retains responsibility for HTTPS, service supervision, deployment, database provisioning and backups.

The application uses `DATABASE_URL`, Nexus-provided `APP_SECRET`, `HOST` and `PORT`, and its own `NXLLM_*` settings. Startup validates the existing encryption-key fingerprint and refuses a changed secret. Initial setup requires a one-time code from the application logs. `/live` checks the process; `/ready` checks database/schema, storage, model directory and compiled Studio. Successful inference is reported separately.

## Data and isolation

PostgreSQL uses an asynchronous connection pool, checked forward-only SQL migrations and transactional advisory locks. There is no SQLite fallback. Retained legacy SQLite files are not automatically migrated. Knowledge retrieval combines PostgreSQL full-text ranking with cosine similarity over stored float32 BYTEA vectors; no separate vector service is required.

Tenant identity comes from an authenticated session or API key. Tenant-owned queries include tenant scope. Personal conversations, attachments, project memories, source snapshots, coding patches, training runs, evaluations and autonomous tasks additionally enforce their owner's identity. Specialist API task results belong to the originating key. Scoped foreign keys and transactions protect ownership across updates and deletion. Platform administrators do not automatically receive another user's private task/source history.

Core tables cover identity/memberships/sessions, settings, model registrations, jobs/leases/workers, conversations/messages/projects/attachments, specialists and published versions, knowledge/documents/chunks, memories and reviewed suggestions, training datasets/runs/adapters, evaluation suites/runs/results, automation runs/steps/workflows, specialist API tasks, coding repositories/files/changes, usage and audit history. See the SQL migrations for the exact schema.

## Main modules

| Module | Responsibility |
|---|---|
| `db`, `security`, `tenancy` | PostgreSQL, identity/RBAC, encrypted secrets, sessions/TOTP, API keys, rate limits, audit chain and workspaces |
| `engine`, `models` | Hardware/GGUF inspection, pinned runtime and model installation, integrity checks, worker admission/queues, idle unload and safe removal |
| `chat`, `reasoning` | Streaming/history/branching, explicit/default model choice, bounded context/output profiles, deterministic arithmetic |
| `knowledge`, `attachments` | Document parsing/retrieval, citations and private conversation uploads |
| `memory` | Scoped facts, expiry/archive/export, reviewed suggestions and semantic consolidation; optional local comparisons quote both sources and never automatically change trusted facts |
| `agents`, `api-tasks` | Specialist configuration/publication, key-scoped APIs and durable asynchronous requests |
| `automation` | Bounded tool-using tasks, persisted steps, permission checks, memory approval and recurring schedules |
| `coding` | Private ZIP/GitHub snapshots, TypeScript syntax/symbol analysis, dependency context, reviewed multi-file edits, isolated JS/TS verification, bounded correction, Git patch export and reviewed atomic GitHub publication |
| `training`, `evaluation` | Reviewed conversation/document datasets, CPU/optional CUDA LoRA, replay/KL retention experiments, checkpoint/resume, private answer comparison, explicit adapter approval and reproducible expected-answer checks |
| `api-tools`, `mcp`, `database-tools` | Private approved HTTPS reads, public HTTPS MCP read tools and reviewed PostgreSQL column/filter lookups with encrypted credentials and bounded execution |
| `jobs` | Durable queue, leader lease, cancellation, recovery and completion fencing |
| `diagnostics`, `nexus-adapter` | Configuration/readiness checks and Nexus integration |

## Inference and background work

A request chooses an explicitly pinned chat model or the installed default. A missing/disabled explicit model fails; it does not silently switch models. The worker pool admits loads using weight/context/buffer estimates, RAM reserve, thread limits, cross-process leases and bounded queues. Idle workers can be unloaded. These estimates are not a hard OS memory sandbox.

Chat assembles permitted knowledge, memory and history within the model's context budget, streams local output, propagates cancellation and records usage. Profiles set context/output/thinking budgets. Explicit evaluation-based routing ranks eligible verified models by recorded task accuracy, then latency, while checking resources. It is only as representative as its selected checks. Arithmetic, immutable evaluation cases, coding syntax and isolated tests provide specific verifiers; general answer correctness remains model-dependent.

Durable jobs enforce per-type concurrency and ownership leases. Handlers define their own checkpoints and recovery bounds. Specialist tasks freeze publication/configuration/model selection; coding tasks freeze source and reserve generation attempts; automation records tool steps and token budgets; training resumes retained checkpoints. Queued and running work remains subject to cancellation and authorization checks.

## Studio and execution boundary

Private Nexus/loopback surfaces expose Studio. Public surfaces expose health and authenticated model/specialist APIs; public Studio requires the explicit setting and TOTP. Studio mutations require `X-Nexus-LLM: studio` in addition to the authenticated SameSite session. Studio API responses are not cached.

The source parser does not evaluate uploaded modules or repository configuration. Explicit test jobs transpile supported source with fixed compiler settings and execute it in QuickJS WebAssembly without host callbacks, filesystem, credentials, network or installed packages. Interpreter memory/stack/time limits and an outer cancellable worker deadline bound execution. This is not a host shell or arbitrary project test environment. A test-verified AI candidate still needs review before it changes the saved source. GitHub publication is a separate reviewed action.

Approved external tools have fixed endpoints or reviewed schemas, private credentials, selected task scope and execution/output budgets. PostgreSQL tools allow parameterized read-only lookups with fixed workspace filters and column grants, not model-generated SQL. The coordinator receives bounded names/descriptions of only the selected workspace specialists, chooses a permitted target, and records its answer and citations. The specialist uses its published configuration; calls share the parent deadline/token budget and cannot recursively delegate or inherit the coordinator's database/API credentials. Descriptions and observations are untrusted reference data. Broader tool protocols, writes and general autonomous collaboration remain incomplete. See [Coding Workspace](CODING.md), [Memory](MEMORY.md), [Training](TRAINING.md), [MCP](MCP.md), [database tools](DATABASE_TOOLS.md) and [current agent capabilities](DEVELOPMENT_STATUS.md) for evidence and limits.

## Storage and release

The coordinator preserves each tool's input, scope and result in compact context records, with the original objective kept as the most recent user request for both planning and final answers. It uses the existing deep context allowance with low generation effort and the same 512-token step cap. If the objective and observations cannot fit, it refuses the next step instead of silently dropping evidence; the acquired model lease is released. Delegated responses respect the published specialist output limit, the remaining parent budget and the prepared context limit; unused reserved tokens are refunded. Responses terminated at their output cap retain a partial-answer warning in the recorded observation. Empty database results explicitly mean missing evidence, not zero stock or permission to invent identifiers. These safeguards do not establish that the model's final answer is correct.

- PostgreSQL contains records, source snapshots, patches, vectors and job state. Nexus must back up the linked database.
- `NEXUS_STORAGE_DIR` (or `NXLLM_DATA_PATH` standalone) contains irreplaceable private document/attachment files, datasets, training checkpoints/adapters and secret-key metadata.
- `NXLLM_MODELS_PATH`, normally `C:\models` on the target server, holds replaceable GGUF/base weights outside the release and application backup directory.
- `NXLLM_RUNTIME_PATH` holds pinned inference binaries, isolated training dependencies, download staging and worker tracking outside the release.
- Clean Git release builds include the server, Studio assets, SQL migrations, parser/training workers and configuration validator. Development models, caches and credentials are excluded from Git. Deploy from a clean checkout, not the development working folder.

The owner handles SERVER-OAH deployment and live acceptance. Share-level model copies do not prove service-account access, server inference, HTTPS routing or backup/rollback success. Follow the [deployment guide](DEPLOYMENT_GUIDE.md).

## Research boundary

Production inference currently uses pinned upstream llama.cpp b12774. Native routing instrumentation, predictor analysis and cache-policy simulations are research artifacts, not a validated original optimization. Explicit bounded expert streaming now has short actual NVMe comparisons with exact tokens/logits, lower process working set and worse upstream throughput. A validated total-memory controller and successful physically constrained inference remain open research work. [Benchmark results](BENCHMARKS.md) distinguish measured runs, simulation estimates and unverified claims.
