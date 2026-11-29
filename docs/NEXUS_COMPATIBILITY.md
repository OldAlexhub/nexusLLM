ï»¿# Nexus Server compatibility

Verified read-only against `G:\Smart Windows Server Platform`, commit `c58d8da7648fc9fdf9e6531bbe4adb0e8c9f24fa`, rechecked on 2026-11-29. The working tree contains owner changes in HTTPS diagnostics/gateway handling; this is not a pristine-commit validation. The current analyzer still passes all 15 checks. These are source findings, not evidence of a live production deployment. No Nexus infrastructure files were changed.

| Area | Verified implementation and implication |
|---|---|
| Detection | `packages/detection/src/{analyze,node,signals,types,snapshot}.ts`: root Fastify application, genuine `pg` dependency, `DATABASE_URL`, build/start/migrate scripts, `/health`, generated `APP_SECRET`, persistent storage. Current analyzer exposes `healthPath`. |
| PostgreSQL | `packages/database/src/manager.ts`, `postgres.ts`, `wiring.ts`: dedicated database, non-login owner/read-only roles, restricted application login, generated credentials in the vault, connection injection. Public connection/schema privileges are revoked. |
| MongoDB compatibility | `packages/database/src/documents.ts`, `ferretdb.ts`: FerretDB backed by managed PostgreSQL. It is not required by Nexus LLM. |
| Deployment | `apps/server/src/services/apps.ts`, `packages/deployment/src/deployments.ts`: provision/link database, prepare release, build, automatic migrations, start, health gate, gateway swap, old-process drain and rollback. |
| Environment | `apps/server/src/services/apps.ts`, `packages/runtime/src/env.ts`: isolated HOME/TEMP and minimal PATH; Nexus injects database/storage/app API variables and owns HOST/PORT. Real `.env` files are excluded from release copies. |
| Runtime | `packages/runtime/src/supervisor.ts`, process provider and health monitor: child supervision, Windows process-tree termination, bounded restart policies and memory monitoring. Live account/resources still require owner verification. |
| Storage | `packages/storage/`: persistent application data under `<Storage>/<appId>/local`. Nexus removal retains database, backups and storage unless separately removed. |
| Gateway | `packages/network/src/gateway.ts`: declared hosts, local/private/public access, HTTPS termination and unknown-host rejection. Actual production hostname is owner-configured. |
| Backup | `apps/server/src/services/backups.ts`, `packages/backups/`: linked PostgreSQL database, application persistent storage, and encrypted application configuration/secrets are backup targets. Live restore has not been tested. |
| Secrets/logs | `packages/security/`, deployment/runtime logs: generated application secrets are stored and injected by Nexus. App logs must not print credentials. |

`npm run nexus:preflight -- --nexus "G:/Smart Windows Server Platform"` bundles and executes that checkout's actual analyzer. All 15 checks passed during recovery. The checkout is never modified. This proves analyzer compatibility only.

## Production storage evidence

`\\Server-oah\c\models` was reachable. A uniquely named probe file was written, read back and removed. The share reported 989,548,507,136 total bytes and 849,834,074,112 free bytes at inspection. Inherited ACL entries included SYSTEM and Administrators with full control.

The owner-designated local destination is `C:\models`. Remote CIM inspection was denied and `\\Server-oah\c\ProgramData\Nexus` was access-restricted. Therefore the actual share mapping, live runtime identity, resource availability and service-account access are **not yet independently verified**.

At the owner's request on 2026-11-29, Qwen2.5 0.5B and Nomic Embed Text v1.5 were copied into `\\Server-oah\c\models`.
Each source and destination was checked against the pinned publisher SHA-256 and file size. All four model transfers and destination checksums are now complete: Qwen2.5 0.5B, Nomic Embed Text v1.5, OLMoE 1B-7B and Qwen3 30B-A3B. See [the verification manifest](../infrastructure/nexus/server-oah-models.json). No additional model download or production inference was started.

Retained legacy files were found by metadata only under `\\Server-oah\c\Nexus\Storage\nexusllm\local`: `nexus-llm.db`, `nexus-llm.db-wal`, `nexus-llm.db-shm`, and `setup-code.txt`. Their contents were not read or changed. A clean deployment creates a separate PostgreSQL database; it does not import or delete this legacy data.

## Release boundary

Deploy a clean checkout. Nexus's exclusions do **not** exclude `.nxllm-dev`, so selecting the development folder directly can copy research models and caches. Git archive/clean Git checkout excludes these ignored assets. Compiled Studio, server, migrations and configuration validator are mandatory build outputs.

The owner elected to perform Nexus deployment and production server checks. Follow [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md). Live database provisioning, model storage, HTTPS, inference, backup restoration and infrastructure rollback remain owner-side acceptance checks, not completed claims.
