# Backup and isolated restoration

Treat a backup as a complete installation secret. It can contain multiple users' records, files, session material, private configurations and training artifacts. Use a trusted local service account, a private destination and a key kept in a separate secret store.

## Configure and create

1. Configure `NXLLM_BACKUP_DIR` as an absolute directory outside data and model roots. Restrict access to the service account. Set `NXLLM_BACKUP_KEY` to a securely generated 32-byte value encoded in base64. Retain it separately for every archive using it. Never commit or paste the key into chat. Configure `NXLLM_PG_BIN` if the installed PostgreSQL tools are outside the default directory. Only localhost PostgreSQL URLs are accepted.
2. Quiesce writers and verify space. A custom-format dump captures the configured schema. The worker streams regular files under the data root, optionally the model root. It skips symbolic links, stores sizes and SHA-256 digests and checks for changes while reading each file. Installation binaries, environment variables, externally referenced weights, system roles, other schemas and runtime dependencies need separate preservation. There is no common atomic snapshot across PostgreSQL and the filesystem.
3. In **Recovery** choose a backup and confirm the installation scope. A queued receipt is provisional. Wait for **verified**, run the archive check and record its ID. For automatic backups authorize the backup activity, interval and permitted windows. A failed attempt counts toward the interval. Retry manually after fixing the cause.
4. Copy verified archives to independently protected storage and rehearse recovery. Preserve earlier verified copies. There is no automatic deletion of old archives.

The format uses Node's [authenticated encryption APIs](https://nodejs.org/api/crypto.html) with AES-256-GCM, a fresh random nonce per member, archive and member identity as associated data, an authenticated manifest and a plaintext digest check after decryption. The worker uses [PostgreSQL custom-format dumps](https://www.postgresql.org/docs/current/app-pgdump.html). Use trusted archives and matching client tools.

## Rehearse without touching the live database

Run from a controlled recovery checkout with its own local `DATABASE_URL`, storage settings, archived key and backup directory. A verification drill needs permission to create and drop a temporary database. Use a separate recovery operator for that permission.

```powershell
node --import tsx scripts/lifecycle-restore.mjs --preview backup_REPLACE
node --import tsx scripts/lifecycle-restore.mjs --verify backup_REPLACE
node --import tsx scripts/lifecycle-restore.mjs --retain-isolated backup_REPLACE
```

Replace the entire example ID with the actual lowercase receipt ID. Preview authenticates all members. Verify restores a random new database and an isolated temporary file tree, fences execution, checks critical table counts and model and generation references, then removes the drill copy. Retain-isolated keeps a successful copy and prints its location for an operator. Its decrypted files need the same protection as the original data.

Keep the retained database disconnected until original paths and secrets are remapped, sessions rotated, consent withdrawals reapplied and restored artifacts checked. Review roles, ownership, application versions, model digests, schedules, champion health and a known conversation. Never start a retained copy against live paths. Cutover and cleanup of retained drill material are separate manual operations. This CLI has no in-place overwrite mode.

The [integration test](../tests/integration/lifecycle.test.ts) performs a genuine dump, fresh restoration, control checks and damage detection. The test fixture is small. Large model trees, a full host loss and live cutover still need owner acceptance.
