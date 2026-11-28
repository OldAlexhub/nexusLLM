# Nexus LLM — Nexus Server Compatibility Report

| | |
|---|---|
| **Status** | Phase 0 complete. Findings are verified against source; production deployment is **not yet tested** on a live Nexus host (see §15). |
| **Inspected repository** | `D:\My Projects\Smart Windows Server Platform` (Nexus Server v0.1.0, git `43ccbc1`, 459 tracked files) |
| **Inspection mode** | Read-only. No file in that repository was modified. No secrets were copied. The live service's data folder (`C:\ProgramData\Nexus`) is ACL-restricted and was **not** accessed. |
| **Date** | 2026-11-28 |

All paths in this document beginning with `packages/`, `apps/`, `scripts/` or `docs/` refer to the Nexus Server repository unless prefixed with `nexus-llm:`.

---

## 1. Existing Nexus architecture

Nexus Server is a TypeScript monorepo (npm workspaces) that turns a Windows PC into a private application host.

```
Nexus Desktop (Tauri, WebView2) ──HTTP 127.0.0.1──▶ Nexus Core Service (Windows service "NexusServer", Node.js 24, Fastify)
                                                     ├── Application Manager / Deployment Manager / Runtime supervision
                                                     ├── PostgreSQL + MongoDB (127.0.0.1 only)
                                                     ├── Caddy HTTPS gateway (the only public listener, 80/443)
                                                     ├── Pipelines (DuckDB, Python, R)
                                                     ├── Backups (AES-256-GCM), monitoring, logs, audit, plugins
                                                     └── Ollama AI runtime (127.0.0.1 only)
```

Sources: `README.md` ("How it's built"), `docs/architecture.md` §2–§4.

Key properties that govern Nexus LLM:

* **There is no application manifest format.** Nexus deploys an app by *inspecting its folder* (`packages/detection/src/analyze.ts → analyzeProject`). What Nexus runs is derived from `package.json`, Python manifests, R files, or `index.html`.
* Apps run as **supervised, isolated child processes** of the Core Service (`packages/runtime/src/process-provider.ts → ProcessIsolationProvider`), each bound to a private loopback port, behind the Caddy gateway.
* The Core Service runs as **LocalSystem** (`apps/server/src/main.ts` comment at line 37; `apps/server/src/service/permissions.ts`). Applications inherit that identity — there is no per-app OS user.
* The service is installed via **WinSW** (`components.json → winsw 2.12.0`) and auto-starts (`Get-Service NexusServer` on this workstation: *Running, Automatic*).

## 2. Relevant source files and implementation references

| Concern | File | Key symbols |
|---|---|---|
| Project detection | `packages/detection/src/analyze.ts` | `analyzeProject`, `analyzeFolder`, `SUBFOLDER_CANDIDATES`, `analyzeNodePythonHelpers`, `primary` |
| Node detection | `packages/detection/src/node.ts` | `analyzeNodeComponent`, `BACKEND_FRAMEWORKS`, `DEV_SERVER`, `resolveBackendStart`, `isOrchestratorPackage` |
| Detection limits | `packages/detection/src/snapshot.ts` | `IGNORED_DIRS`, `MAX_FILES = 4000`, `MAX_FILE_BYTES = 512 KiB`, depth ≤ 8 |
| Env / port / health / storage detection | `packages/detection/src/signals.ts` | `detectEnv`, `categorizeEnv`, `GENERATABLE_SECRET`, `detectPort`, `detectHealth`, `HEALTH_PATHS`, `detectStorage`, `STORAGE_LIBS` |
| Releases | `packages/deployment/src/deployments.ts` | `DeploymentManager.prepareRelease`, `copyProject`, `EXCLUDE_DIRS`, `EXCLUDE_FILE`, `phaseCommand` (`--include=dev`), `keepReleases = 5`, `rollbackCheck` |
| Isolated environment | `packages/runtime/src/env.ts` | `buildIsolatedEnv`, `WINDOWS_ALLOWLIST` |
| Command resolution | `packages/runtime/src/resolve.ts` | `resolveCommand` (bundled `node`, `npm`, venv `python`) |
| Process launch | `packages/runtime/src/process-provider.ts` | `ProcessIsolationProvider.launch`, `killTree` (`taskkill /T`, then `/F`) |
| CPU sharing helper | `packages/runtime/native/NexusProcess.cs` | Job object, weight-based CPU (never a hard cap), memory-priority hint, **no memory cap** |
| Supervision | `packages/runtime/src/supervisor.ts` | `AppSupervisor`, `waitForPort`, `startupTimeoutMs` |
| Health & restarts | `packages/runtime/src/health.ts` | `HealthMonitor`, `DEFAULT_POLICY` (5 restarts / 10 min), memory strikes (3) |
| Memory measurement | `packages/monitoring/src/samplers.ts` | Sums `WorkingSetSize` of the process tree (`Win32_Process`) |
| Memory pressure | `packages/runtime/src/resource-pressure.ts` | `ResourcePressurePolicy` (≥ 88 % RAM → idle apps get low memory priority) |
| App lifecycle | `apps/server/src/services/apps.ts` | `composeEnv`, `launch`, `startRelease` (zero-downtime swap), `SWITCH_DRAIN_MS = 5000`, `remove`, `gatewaySites`, `AUTO_RESOURCES` |
| Gateway | `packages/network/src/gateway.ts` | `renderCaddyfile`, `publicSiteBlock`, `authLines`, `contentHandlers`, `maxBodyMb ?? 100` |
| Access modes | `packages/shared/src/contracts.ts` | `AccessMode = "private" \| "internet" \| "authorized" \| "api"`, `ResourcePolicy` |
| Gateway auth | `apps/server/src/http/routes/app-api.ts` | `GET /api/v1/gateway/authorize`, `/.nexus/login`, app API keys (`gateway:api` scope) |
| App-facing API | `apps/server/src/http/routes/app-api.ts` | `/api/v1/app/me`, `/storage`, `/secrets/:name`, `/logs`, `/health` |
| App tokens | `packages/security/src/app-tokens.ts` | `DEFAULT_APP_SCOPES`, `nxs_` tokens, hash-only storage |
| Ports | `packages/network/src/ports.ts` | `PortAllocator` range **43000–43999**, `isPortAvailable` |
| Domains | `packages/network/src/domains.ts` | `suggestHostname(appSlug, baseDomain)`, `normalizeDomain` (no wildcards) |
| Storage | `packages/storage/src/storage.ts` | `persistentDir(appId)` → `<Storage>\<appId>\local` |
| Backups | `apps/server/src/services/backups.ts`, `packages/backups/src/snapshot.ts` | `target()` file sets; `snapshotDirectory` (SQLite online backup, link refusal, change detection) |
| Data folders | `apps/server/src/services/setup.ts`, `apps/server/src/paths.ts` | `DataPaths { apps, database, files, backups, ai }`; service state under `ProgramData\Nexus` |
| Branding / env prefix | `packages/shared/src/brand.ts` | `envPrefix: "NEXUS_"`, `localDomainSuffix: "nexus.localhost"` |
| Plugins | `docs/plugins.md`, `packages/plugins/src/manager.ts` | `plugin/v1` manifest, capabilities incl. `ai.runtimes` |
| Nexus AI | `packages/ai/src/runtime.ts`, `apps/server/src/services/ai.ts` | `OllamaRuntime`; `OpenAICompatibleRuntime` exists but is **not wired** into the server |

## 3. Existing deployment lifecycle

Verified in `apps/server/src/services/apps.ts` and `packages/deployment/src/deployments.ts`:

1. **Register**: the owner chooses a source (local folder, ZIP upload ≤ 2 GB, GitHub repository, or a deploy key push), a data mode (`new | existing | external | none`), and an access mode. Nexus runs `analyzeProject` and stores the analysis.
2. **Prepare release** (`prepareRelease`): copy the source into `<Apps>\<appId>\releases\<seq>` (excluding `node_modules`, `.git`, `.venv`, `.next`, `.cache`, `coverage`, `.idea`, `.vscode`, real `.env*` files — but **not** `dist`, `build` or `vendor`), create a Python venv if any Python component exists, run install (`npm ci --no-audit --no-fund --include=dev` when a lock file exists), then build (`npm run build` for TypeScript backends).
3. **Start** (`launch`): compose the environment (`composeEnv`), resolve the start command to the bundled `node.exe` (no shell), launch through `NexusProcess.exe` (job object), wait up to **90 s** for the port to accept TCP (`startupTimeoutMs: 90_000`).
4. **Watch** (`HealthMonitor`): probe the validated health endpoint (or `/`) every 15 s; restart on failure with back-off; give up after 5 restarts in 10 minutes.
5. **Update**: start the new release **beside** the old one on the app's second port (`http-next`); when it answers, switch the gateway, let the old one drain for **5 seconds**, then stop it (`startRelease` with `swap`).
6. **Rollback**: any release still on disk (newest 5 are kept, `prune`) can be re-activated; confirmation is required if a newer release ran database migrations.
7. **Remove** (`remove`): stop, revoke tokens/ports/deploy keys/DB logins, delete the app row, re-sync the gateway. **Databases, backups and storage files are kept.**

## 4. Required application packaging format

Nexus LLM is packaged as **a single Node.js backend project whose repository root is the deployable folder**. The detection rules this implies (each verified in source):

| Rule | Source | Nexus LLM consequence |
|---|---|---|
| Root `package.json` with a backend framework dependency → role `backend` | `node.ts BACKEND_FRAMEWORKS` (`fastify` included) | Root `package.json` lists `fastify` in `dependencies`. |
| Start = `npm run start` unless it matches `DEV_SERVER` | `node.ts resolveBackendStart` | `"start": "node apps/server/dist/main.js"` |
| TypeScript + `build` script → build step runs | `node.ts analyzeNodeComponent` | `"build"` compiles the server bundle **and** the Studio SPA. |
| `npm ci` requires `package-lock.json` | `node.ts` install spec | Lock file is committed. |
| devDependencies are installed for builds | `deployments.ts phaseCommand` | Build tools (esbuild, vite, typescript) may live in devDependencies. |
| Top-level folders named `server`, `backend`, `api`, `client`, `frontend`, `web`, `ui`, `app`, `site` are analysed as extra components | `analyze.ts SUBFOLDER_CANDIDATES` | **The repository must not use those top-level names.** Nexus LLM uses `apps/`, `packages/`, `workers/`. |
| Any `requirements.txt`/`pyproject.toml`/`Pipfile`, or any non-test `.py` file, in a Node project creates a per-release Python venv and exposes `NEXUS_PYTHON` | `analyze.ts analyzeNodePythonHelpers`; `resolve.ts` | The Python training worker gets a Nexus-provided interpreter automatically. Heavy ML packages are **not** declared in a root manifest (they would be re-installed into every release); see §16. |
| Detection only reads ≤ 4000 files, ≤ 512 KiB each, depth ≤ 8, ignoring `dist/build/vendor/...` | `snapshot.ts` | Keep the repository lean; never commit model weights. |
| Release copies exclude real `.env` files | `deployments.ts EXCLUDE_FILE` | Configuration is supplied through Nexus settings, never a committed `.env`. |

## 5. Required application registration process

Registration is **manual through the Nexus control center** (Add Application). There is no public registration API for third-party tooling; the management API (`/api/v1/apps`) requires an authenticated Nexus user session with `app.*` permissions. Nexus LLM therefore does **not** self-register. The deployment adapter (`nexus-llm:infrastructure/nexus/`) provides:

* a **preflight** that runs Nexus's own `analyzeProject` against the Nexus LLM folder (when the Nexus repository is available) and asserts the expected result;
* a **release simulation** that reproduces `copyProject` exclusions, `npm ci --include=dev`, `npm run build`, starts the server with an environment built by Nexus's `buildIsolatedEnv`, and probes `/health`;
* step-by-step registration instructions (`nexus-llm:docs/DEPLOYMENT_GUIDE.md`).

Recommended registration choices:

| Field | Value |
|---|---|
| Source | Local folder (the repository) or GitHub repository |
| Data | **None** (Nexus LLM uses embedded SQLite in its Nexus storage folder) |
| Access | **Public website (`internet`)** — see §8 for why `authorized`/`api` are unsuitable |
| App id / slug | `llm` → suggested host `llm.<base domain>` (`domains.ts suggestHostname`) |
| Resources | Memory limit **Automatic** (see §13 R1) |

## 6. Required service configuration

* **Port/bind**: Nexus always sets `PORT` and `HOST=127.0.0.1` and overrides any app value (`env.ts buildIsolatedEnv`). Nexus LLM listens on `HOST:PORT` exactly.
* **Startup**: the port must open within 90 s. Nexus LLM opens its HTTP port immediately and loads models **lazily**, so startup never depends on model loading.
* **Health**: Nexus validates a detected route from `HEALTH_PATHS` (`/health` first) found by the regex `app.get("/health"…)` in source (`signals.ts detectHealth`). Nexus LLM registers `app.get("/health", …)` in its Fastify server file, answering in < 50 ms without touching inference workers. Status `< 400` = healthy.
* **Shutdown**: Nexus stops apps with `taskkill /PID <pid> /T`, then `/T /F` after 8 s (`process-provider.ts`). Console-less Node processes cannot be closed politely on Windows, so **Nexus LLM must assume it will be force-killed**: all state is committed transactionally (SQLite WAL), jobs are resumable, and the whole process tree (including native inference workers) dies with it.
* **Zero-downtime updates**: two Nexus LLM instances run concurrently for ~5–15 s during every update. Nexus LLM uses a SQLite **leader lease** so only one instance runs background jobs, and memory-maps model files so concurrent workers share page-cache pages instead of doubling RAM.
* **Environment names**: settings whose name starts with `NEXUS_` are **rejected or skipped** by Nexus (`apps.ts readEnvFiles` / `uploadedEnvValues`). Nexus LLM's own settings therefore use the prefix **`NXLLM_`**.
* **Generated secret**: a variable named `APP_SECRET` matches `GENERATABLE_SECRET` (`signals.ts`), so Nexus generates a random 48-character value, keeps it in its DPAPI-wrapped vault and injects it at start. Nexus LLM uses `APP_SECRET` as its master key material; without it (standalone/Linux), it creates a key file in its data folder.

## 7. Required networking configuration

* Apps bind to **127.0.0.1 only**; the gateway is the only public listener (`docs/architecture.md` §2, `gateway.ts renderCaddyfile`).
* Nexus allocates app ports from **43000–43999** (`ports.ts PortAllocator`). Nexus LLM's internal inference workers bind 127.0.0.1 on an **OS-assigned ephemeral port** (49152–65535 on Windows), never inside Nexus's range, and require a per-worker random API key so other local apps cannot use them.
* Every app gets a local address `http://<appId>.nexus.localhost` (`apps.ts gatewaySites`, `brand.ts`) and, when not private, public HTTPS hosts (`publicHosts`). Wildcard domains are not supported (`domains.ts normalizeDomain`).
* Request bodies are capped at **100 MB** by the gateway (`gateway.ts`, `maxBodyMb ?? 100`); there is no UI to change it per app. Large model files are therefore installed by **server-side download or server-side path import**, never through browser upload.
* Caddy `reverse_proxy` streams `text/event-stream` responses without buffering, so SSE token streaming works through the gateway.
* The private network (WireGuard) gives each app its own `http://<wg-ip>:<port>` listener restricted to the WireGuard subnet (`gateway.ts privateNetworkBlocks`).

## 8. Required authentication and security integration

Nexus offers one access mode **per application** (`contracts.ts AccessMode`), applied by Caddy `forward_auth` to **every path** of the site:

| Mode | Gateway behaviour | Suitable for Nexus LLM? |
|---|---|---|
| `private` | Local `*.nexus.localhost` only | Studio only; no client API |
| `internet` | No gateway auth | **Yes** — Nexus LLM enforces its own auth |
| `authorized` | Nexus user sign-in (cookie) required on all paths | No — would block API clients using agent keys |
| `api` | A Nexus app API key (`nxs_…`, scope `gateway:api`) required on all paths | No — would block the Studio and cannot scope keys per agent |

Because the same site must serve a private management UI and public, per-agent APIs, Nexus LLM registers as **`internet`** and enforces authentication itself:

* **Surface classification by Host header.** Caddy routes requests to the app only through (a) the loopback-bound `*.nexus.localhost` site, (b) WireGuard-restricted `http://:<port>` sites (IP-literal Host), or (c) public site blocks matching `publicHosts`. Nexus LLM treats a request as **public** when its Host is a DNS name other than `*.localhost`, and as **private** otherwise.
* **Public surface** (default): `/health`, `/v1/*`, `/agents/<slug>/v1/*` only, all requiring Nexus LLM API keys. **Studio is not served on public hosts** unless the owner enables it and has two-step verification enabled.
* Nexus LLM never trusts `X-Nexus-User` headers (they are only meaningful in `authorized` mode and would be forgeable in `internet` mode).

Proposal (not implemented, requires Nexus changes): per-path access rules, e.g. `authorized` for `/` and `internet` for `/agents/*` and `/v1/*`. See §17.

## 9. Required persistent storage configuration

| Data | Location | Backed up by Nexus? |
|---|---|---|
| Nexus LLM database (SQLite, WAL), uploaded knowledge files, datasets, adapters, exports | `NEXUS_STORAGE_DIR` = `<Storage>\<appId>\local` (injected by `composeEnv`) | **Yes** — `backups.ts target()` snapshots `<Storage>\<appId>` using SQLite's online backup API for SQLite files |
| Model weights (GGUF), inference runtime binaries, Python training environment, caches | `NXLLM_MODELS_PATH`, `NXLLM_RUNTIME_PATH` (owner-configured, default derived: `<data root>\NexusLLM\{models,runtime}`) | **No** — replaceable downloads, deliberately excluded |
| Process home/temp | `<Apps>\<appId>\home` (`deployments.ts homeDir`) | Yes (whole app folder is backed up) — Nexus LLM stores nothing large there |

Constraints discovered in `packages/backups/src/snapshot.ts`:

* A symbolic link or junction **pointing outside** the app's folders makes the backup fail. Nexus LLM never creates links in its storage folder.
* A non-SQLite file that **changes during backup** fails the backup ("A file changed during backup"). Nexus LLM keeps continuously written files (training checkpoints in progress, download partials, logs) **outside** `NEXUS_STORAGE_DIR`, and moves only completed artefacts in.
* The app folder `<Apps>\<appId>` (all 5 releases + home) is also backed up. Model files must never be placed there.

Default derivation of the model folder: `NEXUS_STORAGE_DIR` has the shape `<root>\Storage\<appId>\local` (`setup.ts`: `files: <root>\Storage`), so Nexus LLM derives `<root>\NexusLLM\models` and refuses any configured path inside `NEXUS_STORAGE_DIR` or the release folder.

## 10. Available infrastructure APIs

Injected for every app (`apps.ts composeEnv`): `NEXUS_APP_ID`, `NEXUS_API_URL` (`http://127.0.0.1:<mgmt>/api/v1/app`), `NEXUS_STORAGE_URL`, `NEXUS_STORAGE_DIR`, `NEXUS_API_TOKEN` (scopes `storage:read`, `storage:write`, `secrets:read`, `logs:write`, `health:read`).

| Endpoint | Scope | Use by Nexus LLM |
|---|---|---|
| `GET /api/v1/app/me` | any | Identity check in diagnostics |
| `POST/GET/DELETE /api/v1/app/storage…` | storage:* | Not used (direct folder access is simpler and backed up identically) |
| `GET /api/v1/app/secrets/:name` | secrets:read | Read settings at runtime without restart (optional) |
| `POST /api/v1/app/logs` | logs:write | Not needed — stdout/stderr are captured |
| `GET /api/v1/app/health` | health:read | Shows Nexus's view of the app in Studio diagnostics |

**Not available to apps**: server-wide CPU/RAM/disk metrics, other apps' status, gateway/domain configuration, backup triggers, notifications, Nexus user directory. Nexus LLM therefore measures its own resource use locally and links to the Nexus control center for server-wide monitoring.

## 11. Existing monitoring capabilities

* Per-app CPU %, process-tree memory (sum of `WorkingSetSize`) and storage bytes are shown in the Nexus control center (`contracts.ts AppSummary`, `monitoring/samplers.ts`).
* stdout/stderr are captured with secret redaction (values ≥ 12 chars containing letters and digits from the app's environment are masked: `apps.ts launch → redactor.addSecret`) and an "Explain these errors" feature.
* Health probes, restart history and crash-loop detection (`health.ts`).
* Nexus LLM adds AI-specific metrics (tokens/s, time to first token, queue depth, loaded models, worker RAM, cache stats, API usage per key) inside Studio.

## 12. Existing update and rollback procedures

Updates arrive by folder change (manual "Deploy update" or automatic folder watching), ZIP upload, deploy-key push, or GitHub polling (default every 2 minutes). All go through the zero-downtime swap (§3.5). Rollback re-activates any of the newest 5 releases. Nexus LLM obligations:

* **Schema migrations are forward-only and additive** within a minor version, and are recorded in the database, so the previous release can still read the database after a rollback. A release that requires a non-additive change must say so in `CHANGELOG.md`; the owner should take a Nexus backup first (Nexus's `rollbackCheck` only knows about migrations it ran itself, i.e. none for Nexus LLM).
* Persistent data lives outside releases, so updates and rollbacks preserve it.

## 13. Identified compatibility risks

| # | Risk | Evidence | Mitigation in Nexus LLM |
|---|---|---|---|
| R1 | A per-app memory limit counts memory-mapped model pages and restarts the app after 3 over-limit samples | `health.ts` memory strikes; `samplers.ts` sums `WorkingSetSize` | Recommend memory limit **Automatic**; Nexus LLM enforces its own configurable RAM budget before loading models and unloads idle models. If an owner sets a limit, Studio warns when it is below *budget + 1 GB*. |
| R2 | Two instances overlap during updates; both may spawn inference workers or run background jobs | `apps.ts startRelease`, `SWITCH_DRAIN_MS` | Lazy model loading; mmap (shared page cache); SQLite leader lease for jobs; worker registry with owner PID. |
| R3 | Streaming responses longer than the 5 s drain are cut during an update | `SWITCH_DRAIN_MS = 5000` | Clients receive a terminated stream; long work should use async tasks (durable, resumed by the new instance). Documented in the API specification. |
| R4 | Forced termination — no graceful shutdown on Windows | `killTree` | Transactional state, resumable jobs, workers die with the process tree; orphan reaping on start (worker PID + owner PID check). |
| R5 | `NEXUS_*` setting names cannot be set by the owner | `apps.ts uploadedEnvValues` | All Nexus LLM settings use `NXLLM_*`. |
| R6 | Gateway access modes are per site, not per path | `gateway.ts publicSiteBlock` | Register as `internet`; Host-based surface classification; Studio private by default. |
| R7 | 100 MB request body cap | `gateway.ts` | Server-side model download/import; knowledge uploads ≤ 100 MB each. |
| R8 | Models inside backed-up folders would bloat every backup; links break backups | `backups.ts`, `snapshot.ts` | Separate model/runtime folders; no links. |
| R9 | Files changing during backup fail it | `snapshot.ts` | Only completed artefacts are written under `NEXUS_STORAGE_DIR`; temp/partial files elsewhere. |
| R10 | Minimal `PATH` (managed runtimes + System32 only) | `env.ts buildIsolatedEnv` | Native workers are launched by absolute path; extraction uses `%SystemRoot%\System32\tar.exe`. |
| R11 | Apps run as LocalSystem; no OS-level isolation between apps | `main.ts`, `process-provider.ts` | Untrusted code execution is **disabled** until a real sandbox (e.g. Podman on WSL2, already supported by Nexus's `PodmanIsolationProvider`) is configured. Worker API keys protect loopback ports. |
| R12 | Nexus AI (Ollama) may hold a model in RAM concurrently | `services/ai.ts` | Nexus LLM's budget is computed from *currently available* RAM, not total RAM; Studio shows the headroom. |
| R13 | Each release gets its own Python venv | `deployments.ts prepareRelease` | Training dependencies are installed once into `NXLLM_RUNTIME_PATH\python-train` on owner request, not per release. |
| R14 | Detection reads only the first 4000 files | `snapshot.ts MAX_FILES` | Repository kept small; generated files gitignored. |

## 14. Proposed Nexus LLM integration architecture

```
Internet ─HTTPS 443─▶ Caddy (Nexus) ──▶ 127.0.0.1:<43xxx>  Nexus LLM server (Node 24, Fastify; Nexus-supervised)
                                            ├── Public surface:  /v1/*, /agents/<slug>/v1/*   (Nexus LLM API keys)
                                            ├── Private surface: Studio SPA + /api/studio/*  (Nexus LLM sessions)
                                            ├── SQLite (WAL) in NEXUS_STORAGE_DIR           (backed up by Nexus)
                                            └── child processes (die with the tree):
                                                 ├── llama-server (chat)       127.0.0.1:<ephemeral>, --api-key
                                                 ├── llama-server (embeddings) 127.0.0.1:<ephemeral>, --api-key
                                                 └── python training worker   (Phase 6, on demand)
Model weights / runtime binaries: NXLLM_MODELS_PATH, NXLLM_RUNTIME_PATH (not backed up, replaceable)
```

Nexus supervises one process; Nexus LLM supervises its own workers within its RAM budget.

## 15. Required integration tests

Automated (in `nexus-llm:tests/nexus-compatibility/`):

1. **Detection**: running Nexus's `analyzeProject` on the repository yields one Node backend (Fastify), start `npm run start`, build `npm run build`, health candidate `/health`, no database requirement, storage requirement detected, no extra components.
2. **Release simulation**: copy with Nexus's exclusions → `npm ci --include=dev` → `npm run build` → start with `buildIsolatedEnv` (scrubbed env, private HOME/TEMP, minimal PATH) → port opens < 90 s → `/health` returns 200.
3. **Forced kill**: `taskkill /T /F` the tree → no orphan workers remain → restart → data intact.
4. **Overlap**: two instances on the same data folder → only one holds the job lease.
5. **Surface classification**: Studio routes return 404 for public Host headers; API routes require keys.
6. **Settings**: no configuration variable starts with `NEXUS_`.

**Results (2026-11-28):** items 1 (`npm run nexus:preflight`, 13/13) and 2–4 (`npm run nexus:simulate`, 15/15 on
commit `44cd353`) pass; item 5 is covered by the end-to-end test suite. Additional finding: Nexus's release copy
does not exclude `.nxllm-dev/`, so Nexus LLM must be deployed from a clean checkout or GitHub; the preflight warns.
The simulation ran as the developer account with Node v24.22.2, without Nexus's job-object helper, health monitor
or gateway, so it does not replace item 7.

Manual on a Nexus host (not yet performed — **blocking claim of production compatibility**):

7. Register the app through the control center, verify health validation, local URL, public URL with HTTPS, update with zero downtime, rollback, backup and restore, removal leaving other apps unaffected.

## 16. Features Nexus LLM must implement independently

* Authentication for Studio users (passwords, sessions, TOTP), per-tenant RBAC, per-agent API keys — Nexus's mechanisms are per-site (§8).
* Inference worker supervision, RAM budgeting, model loading/unloading, orphan reaping.
* Model downloads, checksum verification, model and license registries.
* AI-specific metrics, usage accounting, rate limiting per API key.
* Background job queue with leader lease, schedules, resumable tasks.
* Training environment management (one persistent venv in the runtime folder, created from `NEXUS_PYTHON`).
* Data export/import of AI data (projects, agents, knowledge, memory) for portability.

## 17. Features Nexus LLM should delegate to Nexus

| Capability | Nexus mechanism |
|---|---|
| Process supervision, restart, crash-loop detection | `AppSupervisor`, `HealthMonitor` |
| Windows service, auto-start | WinSW service `NexusServer` |
| HTTPS, certificates, domains, reverse proxy | Caddy gateway |
| Remote private access | WireGuard private network |
| Releases, updates, rollback | `DeploymentManager` |
| Backups (encrypted, verified, scheduled) and restore | Backup manager, including SQLite online backup |
| Log capture, redaction, error explanation | Logs manager |
| Master-key custody | Vault-generated `APP_SECRET` |
| Python interpreter provisioning | `NEXUS_PYTHON` |

**Proposals requiring Nexus changes** (documented only; nothing was changed):

* P1 — Per-path access policies so the Studio can use Nexus `authorized` sign-in while `/v1` and `/agents` stay `internet`.
* P2 — A per-app `maxBodyMb` setting in the UI.
* P3 — A `metrics:read` app-token scope exposing server CPU/RAM/disk, so Studio can show Nexus metrics without duplicating sampling.
* P4 — Backup exclusion rules (e.g. a `.nexus-nobackup` marker) for caches.
* P5 — A configurable drain period for apps with long-lived streams.
* P6 — Wire `OpenAICompatibleRuntime` into Nexus AI settings so Nexus AI can use Nexus LLM as its engine.

## 18. Unsupported or unverified infrastructure capabilities

| Capability | Status |
|---|---|
| Domain `llm.server.oldalexhub.com` | **Unverified.** Domain configuration is runtime data in the ACL-protected `ProgramData\Nexus`; it was not read. Nexus suggests `<appId>.<baseDomain>`, so the base domain must be `server.oldalexhub.com` and the app id `llm`. |
| Which machine is the production Nexus host | **Unverified.** A Nexus service is running on this workstation (Core Ultra 9 285, RTX 5080, Windows 11 Home). The specified production host (i5-12500, Windows 11 Pro) was not accessible. |
| Container isolation (Podman on WSL2) | Supported by Nexus code (`podman-provider.ts`) but not available on this workstation per Nexus's own checklist notes. |
| App-initiated backups, notifications, metrics | Not available via the app API. |
| Per-app OS user isolation | Not supported (LocalSystem). |
| Graceful shutdown signal on Windows | Not provided (forced termination after 8 s). |
| Automatic app registration via API | Not available to third parties. |
| Live end-to-end deployment of Nexus LLM | **Not yet tested.** Production compatibility must not be claimed until §15 item 7 passes. |
