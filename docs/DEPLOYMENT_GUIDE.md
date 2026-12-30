# Deploying Nexus LLM through Nexus

## Studio 2.0 deployment additions

Follow the [browser guide](STUDIO_2_GUIDE.md) after deploying this release.
Use **Skills & Integrations → Install local capabilities** for SearXNG, Python/R,
OCR, speech and vision. These optional Windows x64 runtimes are stored below the
persistent runtime directory; extra model weights use `C:\models\studio-2`.
No original GGUF is moved, replaced or deleted. Allow outbound HTTPS for the
verified downloads and public research; SearXNG itself binds only to loopback.

### Automatic verification time

By default, two-step enrollment and sign-in use a server-side time check.
During sign-in this runs only after password verification and receipt of a
six-digit code. The server sends HTTPS HEAD requests to Google
(`www.gstatic.com`), Apple (`www.apple.com`) and Cloudflare
(`www.cloudflare.com`). These hosts can see the server's outgoing IP and
request time. Requests contain no account data, cookies or authentication
codes. Set `NXLLM_TOTP_CLOCK=system` and restart to use only the OS clock
and disable these requests.

Two fresh response dates must agree within two seconds. The server uses the
estimated time for a single normal code check. It does not change the Windows
clock, trust the browser clock, or try additional codes. A confirmed difference
of over five minutes requires an administrator to sync the OS clock.
Successful checks are cached for 15 minutes. Unavailable sources are retried
on demand after a minute. A server starting offline uses system time.
If refresh fails, a previous estimate can be used for up to an hour.
After that, a significant remaining difference requires a fresh check or
an OS clock repair. Keep Windows time synchronization enabled for sessions,
logs and scheduled tasks.

Keep Nexus-managed `DATABASE_URL`, `APP_SECRET`, storage and port injection.
Do not upload an empty `DATABASE_URL` override. The local platform checkout at
`G:\Smart Windows Server Platform`, commit `c58d8da`, composes the same database
environment before migrations and application start (`services/apps.ts`). The
application still rejects missing or empty credentials before migrations.
The 30 November public probe returned 200 for the HTTPS Studio and health route,
401 for unauthenticated `/v1/models`, and HSTS. It does not prove that this new
release or its optional runtimes are installed on SERVER-OAH.

For final owner acceptance in Nexus Remote / the Nexus dashboard:

1. Select **nexusllm**, retain its linked PostgreSQL database and persistent
   storage, and deploy the validated `main` commit. Keep `NXLLM_MODELS_PATH=C:/models`
   and the stable existing application secret. Do not create a new empty database.
2. Check that database preparation, application start and the health check finish
   successfully. Open `https://nexusllm.server.oldalexhub.com` and sign in normally.
3. Install the desired local capabilities in Studio, choose **Use local search**,
   and run **Test live search** and **Test Python & R**. Select the existing Qwen3
   4B model only if the server's normal RAM admission permits it.
4. Run the seven acceptance workflows in [the browser guide](STUDIO_2_GUIDE.md):
   live research, spreadsheet Python/R downloads, image/scan, voice, specialist
   setup/publication, paraphrased/API/workflow refusals, and retained data after
   redeployment. Check English/Arabic OCR with your own representative scans.
5. Create a Nexus backup of the linked database, application storage and encrypted
   configuration. Restore into a separate test app/database and verify an owned
   conversation, generated file and published specialist. Redeploy the original
   app without deleting storage and verify these again.

No privileged remote management session is available to this development run.
Actual SERVER-OAH installation, service-account permissions, backup/restore and
new-release redeployment remain owner checks. Do not report the local rehearsal
as production completion.

## Existing deployment procedure

The current `main` branch includes PostgreSQL, Studio, bounded agents, CPU LoRA training and repeatable evaluation. These capabilities have local acceptance tests; the SERVER-OAH deployment and native research acceptance remain outstanding. Preserve the existing inference research and any retained application data.

The owner is handling the Nexus dashboard and production server checks. Do not install a competing database/service on SERVER-OAH.

1. In Nexus, add a clean Git checkout of `https://github.com/OldAlexhub/nexusLLM`, branch `main`. Do not select the workstation folder containing `.nxllm-dev`.
2. Confirm detection selects Node.js >=22.13, `npm ci --include=dev`, `npm run build`, `npm run start`, automatic `npm run migrate`, PostgreSQL required and `/health`.
3. For a first installation, select **Create New PostgreSQL Database** and private application access. For the existing nexusllm installation, retain its linked database, storage and stable APP_SECRET. Keep any retained SQLite files untouched. Nexus should inject the linked database credentials. Never substitute example credentials.
4. Set `NXLLM_MODELS_PATH=C:/models`, `NXLLM_LOG_LEVEL=info`, `NXLLM_IDLE_UNLOAD_MINUTES=15`. Leave HOST, PORT, DATABASE_URL, APP_SECRET, NEXUS_STORAGE_DIR and NEXUS app API variables managed by Nexus.
5. Check actual SERVER-OAH CPU/free RAM and other applications before setting optional `NXLLM_MAX_THREADS` / `NXLLM_RAM_BUDGET_MB`. With these unset, the app uses half the logical CPUs and a conservative RAM budget capped by current availability with a reserve. Set `NXLLM_PUBLIC_BASE_URL` to the actual intended HTTPS URL when Nexus has assigned it.
6. Verify the network share maps to local C:\models, the runtime account can read/write it, and it is outside release folders. Do not weaken share ACLs. Confirm it survives a redeployment.
7. Deploy. In Nexus logs, obtain the one-time setup code. Open the private app address, create the owner account, then open System Settings to verify PostgreSQL, migrations and writable storage. In Administrative assistant, review Guided configuration and apply the CPU starting settings if appropriate; the preview and undo work without terminal commands.
8. In Model Manager, install the pinned CPU runtime and discover/import the four GGUFs already copied and SHA-256 verified on the designated server share ([manifest](../infrastructure/nexus/server-oah-models.json)). Confirm the share maps to the configured local C:/models directory first. The first chat model should be Qwen2.5 0.5B for smoke testing; the separately added [Qwen3 4B model](../infrastructure/nexus/server-oah-qwen3-4b.json) is a tested larger candidate once its reported memory requirement fits the server budget. Import the verified Nomic embedding model for semantic retrieval. Do not load the 30B research model without a safe budget.
9. Select a default chat model and send a message in AI Workspace. Verify streamed nonempty output. Diagnostics distinguishes a runtime/model being present from successful inference in the current process.
10. Create company knowledge and two independent specialists; test and publish each, then test its generated API endpoint/key from an authorized client. Revoke a test key and verify rejection. Do not put real keys in screenshots or Git.
11. If training is needed, use Training Center to install the isolated CPU runtime and pinned original Qwen2.5 0.5B training base. Import the matching GGUF deployment model, upload approved JSONL examples, and start a small run within the server's available RAM. Review held-out results, approve the adapter, select it in a specialist, test, then publish. See [Training](TRAINING.md).
12. Save expected answers in Evaluation and compare the specialist against the base model. Agents and Automations provide bounded tool use, schedules and explicit approval for proposed memory changes.

## Redeployment, backup and rollback

Use Nexus's backup operation for the linked PostgreSQL database, application storage and encrypted configuration. Base-model downloads are replaceable and outside that backup; private documents, datasets, checkpoints and trained adapters live in scoped application storage. Keep APP_SECRET stable because it protects stored secrets.

Restore a backup into a **separate test application/database** and verify login, conversations, documents, model registrations and specialist keys there. Never restore over the live database as an untested rehearsal. Verify a Nexus release rollback without deleting the newer database. Schema changes must remain backward-compatible with the rollback target; the old SQLite build is not a PostgreSQL rollback target.

## Troubleshooting

- DATABASE_URL missing: the migration did not receive a nonempty connection setting. In **Settings → Application internals → nexusllm**, confirm the linked PostgreSQL database and remove any empty manual DATABASE_URL override. The **supplied by Nexus** list describes detected settings; it does not prove injection into the migration process. If injection still fails, copy **this application's own database connection URL** into a secret environment setting named **DATABASE_URL**, then retry deployment. Keep that value inside Nexus, never in Git, logs or support messages. Do not use the database administrator connection or example credentials. If database credentials are rotated later, update this explicit override too.
- Migration failure: read the specific log; do not edit an already-applied SQL migration or delete migration history.
- APP_SECRET mismatch: restore the original application secret with the database backup. Startup refuses to replace the encryption key silently.
- `/live` succeeds but `/ready` fails: inspect database, migrations, storage/model-directory access and Studio assets.
- Model will not fit: lower context/concurrency or choose a smaller model. Do not bypass the memory guard on a shared production host.
- Studio unavailable: verify the build includes `apps/studio/dist/index.html` and its JavaScript/CSS assets, and use the private Nexus URL for initial setup.

These are production acceptance steps for the owner. Local tests and source compatibility checks do not establish that these actions have been performed on SERVER-OAH.
