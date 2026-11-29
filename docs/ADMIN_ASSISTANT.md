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

The assistant cannot execute commands, change settings, send messages, install software or deploy an application.
It directs administrators to existing Studio workflows. Explanations are limited to 512 output tokens, two minutes,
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
usage recording and mobile overflow checks. Larger-model quality and automated configuration remain separate work.
