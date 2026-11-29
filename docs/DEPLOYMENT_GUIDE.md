# Deploying Nexus LLM through Nexus

The current `main` branch includes PostgreSQL, Studio, bounded agents, CPU LoRA training and repeatable evaluation. These capabilities have local acceptance tests; the SERVER-OAH deployment and native research acceptance remain outstanding. Preserve the existing inference research and any retained application data.

The owner is handling the Nexus dashboard and production server checks. Do not install a competing database/service on SERVER-OAH.

1. In Nexus, add a clean Git checkout of `https://github.com/OldAlexhub/nexusLLM`, branch `main`. Do not select the workstation folder containing `.nxllm-dev`.
2. Confirm detection selects Node.js >=22.13, `npm ci --include=dev`, `npm run build`, `npm run start`, automatic `npm run migrate`, PostgreSQL required and `/health`.
3. Select **Create New PostgreSQL Database** and private application access. Keep the retained SQLite files untouched. Nexus should create/link the database and generate/inject its credentials and a stable APP_SECRET. Never substitute example credentials.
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
