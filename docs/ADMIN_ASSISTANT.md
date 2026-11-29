# Administrative assistant

Open **System Settings** to see the administrative assistant. Its measured checks work before a model is
installed. They cover PostgreSQL and migrations, application/model directories, runtime, default chat model,
observed inference, disk capacity and the oversized-model policy. Backup restoration remains explicitly
unverified: the assistant has no production backup or deployment evidence.

After the CPU runtime and a checksum-recorded, license-verified chat model are available, **Explain with local AI**
uses the smallest registered model that fits the current worker budget. It keeps the default model unchanged.
The answer is generated locally from the question and an allow-listed snapshot of checks/resource limits.
No credentials, environment values, raw logs, client documents, memories or conversations are retrieved.
The measured checks remain visible beside the model's explanation, which can be wrong.

The AI explanation cannot execute commands, change settings, send messages, install software or deploy an application.
The separate guided configuration workflow below changes only reviewed resource settings. Explanations are limited to 512 output tokens, two minutes,
one request per administrator and two per server process, with six requests per minute per administrator.
Cancellation or navigation away aborts inference and releases the worker lease. The ordinary worker memory and
queue guards still apply. No model is downloaded automatically. Request text and answer are not persisted by
this feature; usage and an audit event containing model/check IDs are recorded.

`GET /api/studio/system/assistant` returns measured checks. `POST` with `{ "question": "..." }` returns the local
explanation and the exact snapshot used. Both require a signed-in platform owner/administrator with
`models.manage`; POST additionally requires Studio's CSRF header. Private/public Studio authentication rules
continue to apply. There is no external AI provider or new administrative credential.

Validation: PostgreSQL-backed permission, CSRF, missing-model, secret-exclusion, no-retrieval, lease-cleanup,
oversized-model and concurrent-request tests; real Qwen2.5 0.5B browser inference, unchanged configuration,
usage recording and mobile overflow checks. Larger-model quality and measured automatic tuning remain separate work.


## Guided configuration

In **System Settings > Administrative assistant > Guided configuration**, open **Review recommended configuration**.
The preview shows the current and proposed values before **Apply recommended settings** changes anything.
The starting configuration selects CPU, at most four threads (respecting the configured environment limit),
one chat slot, a 4096-token context, five-minute idle unloading, automatic memory budgeting and disabled oversized
loading. Automatic RAM still respects a Nexus environment limit when present. These are conservative starting
values, not a measured performance optimum, and they do not establish production readiness.

Existing requests and workers are not restarted. Updated limits apply to new worker allocations. Use
**Review previous settings > Restore previous settings** to undo the last guided change. A subsequent manual
edit invalidates that undo option; refresh the preview instead of overwriting another administrator's work.
The preview rejects stale approval. Manual and guided edits share a PostgreSQL transaction lock, and guided
changes, undo history and audit events commit together. Undo survives application restart and database backup.

`GET /api/studio/system/assistant/configuration` returns the deterministic preview. `POST` accepts only
`action` (`apply` or `undo`), the returned `revision`, `confirm: true`, and `undoId` for restoration. Both require
platform model-management permission; POST additionally requires Studio CSRF protection. The language model
cannot supply settings, commands or arbitrary action arguments. No production environment variables, Nexus
services, credentials, default models or model downloads are changed by this workflow.

Validation includes PostgreSQL permission/CSRF tests, conflicting approvals, stale previews, undo invalidation
and atomic rollback when audit persistence fails. Browser acceptance exercises preview, apply and restore with
actual HTTP requests and persistent settings, including a mobile viewport. The clean-release rehearsal also
covers restoring settings and undo history into a separate PostgreSQL database.
