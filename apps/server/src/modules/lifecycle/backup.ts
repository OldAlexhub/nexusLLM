import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  stat,
  lstat,
  realpath,
  appendFile,
  mkdir,
  readdir,
  open,
  mkdtemp,
  rm,
} from "node:fs/promises";
import { join, relative, isAbsolute, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { pipeline } from "node:stream/promises";
import { Readable, Writable } from "node:stream";
import { spawn } from "node:child_process";
import { once } from "node:events";
import pg from "pg";
import type { AppConfig } from "../../config";
import { AppError, newId } from "../shared";
import type { Reports } from "./reports";
type File = { name: string; size: number; sha256: string };
type Manifest = {
  version: 1;
  schema: string;
  app: string;
  created: number;
  includeModels: boolean;
  files: File[];
};
function settings() {
  const dest = process.env.NXLLM_BACKUP_DIR,
    key = Buffer.from(process.env.NXLLM_BACKUP_KEY ?? "", "base64");
  if (!dest || !isAbsolute(dest) || key.length !== 32)
    throw AppError.invalid(
      "Configure a separate absolute backup directory and a 32-byte backup key.",
    );
  return { dest, key };
}
function below(root: string, path: string) {
  const r = relative(root, path);
  return !isAbsolute(r) && r !== ".." && !r.startsWith(".." + sep);
}
function postgres(
  config: AppConfig,
  command: string,
  args: string[],
  signal: AbortSignal,
) {
  const url = new URL(config.databaseUrl);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
    throw AppError.invalid(
      "Only local PostgreSQL is supported by the backup worker.",
    );
  const bin =
    process.env.NXLLM_PG_BIN ??
    process.env.NXLLM_TEST_PG_BIN ??
    (process.platform === "win32" ? "C:/Program Files/PostgreSQL/18/bin" : "");
  const child = spawn(bin ? join(bin, command) : command, args, {
    env: {
      ...process.env,
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGHOST: url.hostname.replace(/[\[\]]/g, ""),
      PGPORT: url.port || "5432",
      PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    },
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    signal,
  });
  child.stderr.resume();
  const exited = once(child, "close").then(([code]) => {
    if (code !== 0)
      throw Error(
        command +
          " failed. Verify PostgreSQL tools, permissions and available space.",
      );
  });
  return { child, exited };
}
async function encrypt(
  source: Readable,
  file: string,
  aad: string,
  signal: AbortSignal,
) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", settings().key, iv);
  cipher.setAAD(Buffer.from(aad));
  const digest = createHash("sha256");
  let size = 0;
  source.on("data", (chunk: Buffer) => {
    size += chunk.length;
    digest.update(chunk);
  });
  await pipeline(
    source,
    cipher,
    createWriteStream(file, { flags: "wx", mode: 0o600 }),
    { signal },
  );
  await appendFile(file, Buffer.concat([iv, cipher.getAuthTag()]));
  return { size, sha256: digest.digest("hex") };
}
async function decrypt(
  file: string,
  aad: string,
  dest: Writable,
  signal: AbortSignal,
) {
  if (!(await lstat(file)).isFile()) throw Error("Invalid archive member");
  const f = await open(file, "r"),
    tail = Buffer.alloc(28);
  let n: number;
  try {
    n = (await f.stat()).size - 28;
    if (n < 0 || (await f.read(tail, 0, 28, n)).bytesRead !== 28)
      throw Error("Truncated backup");
  } finally {
    await f.close();
  }
  const cipher = createDecipheriv(
    "aes-256-gcm",
    settings().key,
    tail.subarray(0, 12),
  );
  cipher.setAAD(Buffer.from(aad));
  cipher.setAuthTag(tail.subarray(12));
  await pipeline(
    n ? createReadStream(file, { end: n - 1 }) : Readable.from([]),
    cipher,
    dest,
    { signal },
  );
}
export async function backup(
  config: AppConfig,
  id: string,
  includeModels: boolean,
  signal: AbortSignal,
) {
  const { dest } = settings();
  if (!/^backup_[a-z0-9]+$/.test(id)) throw Error("Invalid backup ID");
  await mkdir(dest, { recursive: true, mode: 0o700 });
  const base = await realpath(dest);
  for (const path of [config.dataDir, config.modelsDir])
    if (below(await realpath(path).catch(() => resolve(path)), base))
      throw AppError.invalid("Store backups outside the source trees.");
  const dir = join(base, id);
  await mkdir(dir, { mode: 0o700 });
  const manifest: Manifest = {
    version: 1,
    app: config.version,
    schema: config.databaseSchema || "public",
    created: Date.now(),
    includeModels,
    files: [],
  };
  const { child, exited } = postgres(
    config,
    "pg_dump",
    [
      "--format=custom",
      "--no-owner",
      "--no-acl",
      "--schema=" + manifest.schema,
    ],
    signal,
  );
  child.stdin.end();
  const [db] = await Promise.all([
    encrypt(child.stdout, join(dir, "0"), id + "/0", signal),
    exited,
  ]);
  manifest.files.push({ name: "database", ...db });
  async function walk(path: string, prefix: string) {
    for (const d of await readdir(path, { withFileTypes: true })) {
      signal.throwIfAborted();
      if (d.isSymbolicLink()) continue;
      const file = join(path, d.name),
        name = prefix + "/" + d.name;
      if (d.isDirectory()) await walk(file, name);
      else if (d.isFile()) {
        const before = await stat(file),
          i = manifest.files.length;
        const m = await encrypt(
          createReadStream(file),
          join(dir, String(i)),
          id + "/" + i,
          signal,
        );
        if (
          before.size !== m.size ||
          before.mtimeMs !== (await stat(file)).mtimeMs
        )
          throw Error("Source changed during backup. Retry in an idle window.");
        manifest.files.push({ name, ...m });
      }
    }
  }
  await walk(config.dataDir, "data");
  if (includeModels) await walk(config.modelsDir, "models");
  await encrypt(
    Readable.from([Buffer.from(JSON.stringify(manifest))]),
    join(dir, "manifest"),
    id + "/manifest",
    signal,
  );
  return await preview(id, signal);
}
async function read(id: string, signal: AbortSignal) {
  if (!/^backup_[a-z0-9]+$/.test(id)) throw Error("Invalid backup ID");
  const dir = join(settings().dest, id),
    chunks: Buffer[] = [];
  if (!(await lstat(dir)).isDirectory()) throw Error("Invalid directory");
  await decrypt(
    join(dir, "manifest"),
    id + "/manifest",
    new Writable({
      write(c, _, cb) {
        chunks.push(c);
        cb();
      },
    }),
    signal,
  );
  const m = JSON.parse(Buffer.concat(chunks).toString()) as Manifest;
  if (
    m.version !== 1 ||
    !m.files.length ||
    m.files[0]?.name !== "database" ||
    !/^\w+$/.test(m.schema)
  )
    throw Error("Invalid backup metadata");
  return { m, dir };
}
export async function preview(
  id: string,
  signal = AbortSignal.timeout(3600000),
) {
  const { m, dir } = await read(id, signal);
  for (const [i, x] of m.files.entries()) {
    const hash = createHash("sha256");
    await decrypt(
      join(dir, String(i)),
      id + "/" + i,
      new Writable({
        write(c, _, cb) {
          hash.update(c);
          cb();
        },
      }),
      signal,
    );
    if (hash.digest("hex") !== x.sha256)
      throw Error("Backup verification failed");
  }
  return {
    files: m.files.length,
    bytes: m.files.reduce((s, x) => s + x.size, 0),
    created: m.created,
    version: m.app,
    includeModels: m.includeModels,
    verified: true,
  };
}
// Restore into a freshly created database only. No server, workers or scheduled activities start.
export async function restoreIsolated(
  config: AppConfig,
  id: string,
  signal: AbortSignal,
  keep = false,
) {
  const start = Date.now(),
    receipt = await preview(id, signal),
    { m, dir } = await read(id, signal);
  const url = new URL(config.databaseUrl);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
    throw Error("Local database required");
  const admin = new pg.Client({ connectionString: config.databaseUrl });
  const name = "nx_restore_" + randomBytes(10).toString("hex");
  await admin.connect();
  let created = false,
    success = false;
  const folder = await mkdtemp(join(tmpdir(), "nx-restore-"));
  try {
    await admin.query("CREATE DATABASE " + name + " TEMPLATE template0");
    created = true;
    url.pathname = "/" + name;
    const dump = join(folder, "database.dump");
    await decrypt(
      join(dir, "0"),
      id + "/0",
      createWriteStream(dump, { flags: "wx", mode: 0o600 }),
      signal,
    );
    const { child, exited } = postgres(
      { ...config, databaseUrl: url.href },
      "pg_restore",
      ["--exit-on-error", "--no-owner", "--no-acl", "--dbname=" + name, dump],
      signal,
    );
    child.stdin.end();
    child.stdout.resume();
    await exited;
    await rm(dump);
    const test = new pg.Client({ connectionString: url.href });
    await test.connect();
    const counts: Record<string, number> = {};
    try {
      await test.query('SET search_path TO "' + m.schema + '"');
      await test.query(
        "UPDATE lifecycle_switch SET stops=ARRAY['all'],revision=revision+1",
      );
      await test.query(
        "UPDATE lifecycle_policy SET settings=jsonb_set(settings,'{mode}','\"paused\"'),grants_until=0,admitted='{}'",
      );
      await test.query(
        "UPDATE jobs SET status='cancelled',cancel_requested=1 WHERE status IN ('queued','running')",
      );
      await test.query("UPDATE workflows SET enabled=0");
      await test.query("UPDATE assignment_series SET state='paused'");
      await test.query("UPDATE training_programs SET enabled=false");
      await test.query("UPDATE evolution_schedules SET enabled=false");
      for (const table of [
        "users",
        "projects",
        "settings",
        "conversations",
        "memories",
        "assignments",
        "assignment_series",
        "models",
        "training_runs",
        "evolution_policy",
        "evolution_slots",
        "lifecycle_reports",
        "lifecycle_campaigns",
      ])
        counts[table] = (
          await test.query("SELECT count(*)::int n FROM " + table)
        ).rows[0].n;
      if (
        (
          await test.query(
            "SELECT 1 FROM evolution_slots s LEFT JOIN evolution_generations g ON g.id=s.generation WHERE s.generation IS NOT NULL AND (g.id IS NULL OR g.slot<>s.slot)",
          )
        ).rowCount
      )
        throw Error("Dangling recovery configuration");
      if (
        (
          await test.query(
            "SELECT 1 FROM training_runs r LEFT JOIN models m ON m.id=r.base_model_id WHERE m.id IS NULL",
          )
        ).rowCount
      )
        throw Error("Missing model reference");
    } finally {
      await test.end();
    }
    for (const [i, x] of m.files.entries()) {
      if (!i) continue;
      const file = resolve(folder, x.name);
      if (!below(folder, file)) throw Error("Invalid archive path");
      await mkdir(join(file, ".."), { recursive: true, mode: 0o700 });
      await decrypt(
        join(dir, String(i)),
        id + "/" + i,
        createWriteStream(file, { flags: "wx", mode: 0o600 }),
        signal,
      );
    }
    success = true;
    return {
      receipt,
      counts,
      fenced: true,
      elapsedMs: Date.now() - start,
      ...(keep ? { database: name, folder } : {}),
    };
  } finally {
    try {
      if (!keep || !success) {
        if (created) await admin.query("DROP DATABASE " + name);
        if (below(tmpdir(), folder) && folder !== tmpdir())
          await rm(folder, { recursive: true, force: true });
      }
    } finally {
      await admin.end();
    }
  }
}
export function register(manager: Reports) {
  const { ctx, db } = manager;
  ctx.jobs.register(
    "lifecycle.backup",
    async (j) => {
      const t = j.job.tenantId!,
        u = j.job.createdBy!,
        id = String(j.job.payload.id);
      try {
        await manager.owner(t, u);
        if (
          j.job.payload.scheduled &&
          !(await db.get(
            "SELECT 1 FROM lifecycle_policy WHERE tenant_id=? AND user_id=? AND settings->>'mode'='auto' AND lifecycle_permit(tenant_id,user_id,'backup')",
            [t, u],
          ))
        )
          throw Error("Schedule no longer authorized");
        if (
          !(await db.get(
            "SELECT 1 FROM lifecycle_backups WHERE tenant_id=? AND user_id=? AND id=? AND state='queued'",
            [t, u, id],
          ))
        )
          return { skipped: true };
        const result = await backup(
          ctx.config,
          id,
          !!j.job.payload.includeModels,
          j.signal,
        );
        await db.run(
          "UPDATE lifecycle_backups SET state='verified',receipt=?::jsonb WHERE id=? AND state='queued'",
          [JSON.stringify(result), id],
        );
        return result;
      } catch {
        await db.run(
          "UPDATE lifecycle_backups SET state='failed' WHERE id=? AND state='queued'",
          [id],
        );
        throw AppError.invalid(
          "Backup failed. Verify key, destination, capacity and PostgreSQL tools.",
        );
      }
    },
    { concurrency: 1 },
  );
}
export async function queue(
  manager: Reports,
  t: string,
  u: string,
  includeModels: boolean,
  scheduled: boolean,
) {
  await manager.owner(t, u);
  settings();
  const id = newId("backup");
  return manager.db.transaction(async () => {
    await manager.owner(t, u, true);
    await manager.ctx.evolution.lock("backup:installation");
    if (
      await manager.db.get(
        "SELECT 1 FROM lifecycle_backups WHERE state='queued'",
      )
    )
      throw AppError.conflict("Backup already in progress.");
    await manager.db.run(
      "INSERT INTO lifecycle_backups VALUES(?,?,?,?,'queued','{}')",
      [id, t, u, Date.now()],
    );
    const job = await manager.ctx.jobs.enqueue(
      "lifecycle.backup",
      "Encrypted local backup",
      { id, includeModels, scheduled },
      { tenantId: t, createdBy: u },
    );
    await manager.db.run(
      "UPDATE lifecycle_backups SET receipt=?::jsonb WHERE id=?",
      [JSON.stringify({ job: job.id }), id],
    );
    return { id, job: job.id };
  });
}
