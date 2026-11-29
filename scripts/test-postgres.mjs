// A disposable PostgreSQL cluster on loopback. Never connects to the production database.
import { spawn, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  existsSync,
  openSync,
  closeSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import net from "node:net";

const bin =
  process.env.NXLLM_TEST_PG_BIN ||
  (process.platform === "win32"
    ? "C:/Program Files/PostgreSQL/18/bin"
    : "/usr/lib/postgresql/18/bin");
const exe = (name) =>
  join(bin, name + (process.platform === "win32" ? ".exe" : ""));
if (!existsSync(exe("initdb")))
  throw new Error(
    "Set NXLLM_TEST_PG_BIN to an installed PostgreSQL bin directory. Tests require real PostgreSQL.",
  );
const root = mkdtempSync(join(tmpdir(), "nxllm-pg-test-"));
const data = join(root, "data");
const password = randomBytes(24).toString("hex");
const pw = join(root, "password");
writeFileSync(pw, password, { mode: 0o600 });
const port = await new Promise((resolvePort, reject) => {
  const server = net.createServer();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const port = server.address().port;
    server.close(() => resolvePort(port));
  });
});
function run(name, args) {
  const path = join(root, `${name}.log`);
  const fd = openSync(path, "a");
  try {
    const result = spawnSync(exe(name), args, {
      windowsHide: true,
      stdio: ["ignore", fd, fd],
      timeout: 60000,
    });
    if (result.status !== 0)
      throw new Error(`${name} failed: ${readFileSync(path, "utf8")}`);
  } finally {
    closeSync(fd);
  }
}
let started = false;
try {
  run("initdb", [
    "-D",
    data,
    "-U",
    "nxllm_test",
    "--pwfile",
    pw,
    "--auth=scram-sha-256",
    "--encoding=UTF8",
    "--locale=C",
  ]);
  run("pg_ctl", [
    "-D",
    data,
    "-l",
    join(root, "postgres.log"),
    "-o",
    `-h 127.0.0.1 -p ${port} -F`,
    "-w",
    "start",
  ]);
  started = true;
  console.log("Disposable PostgreSQL is ready; running application tests.");
  const child = spawn(
    process.execPath,
    process.argv[2] === "--script"
      ? process.argv.slice(3)
      : ["node_modules/vitest/vitest.mjs", "run", ...process.argv.slice(2)],
    {
      stdio: "inherit",
      windowsHide: true,
      env: {
        ...process.env,
        NODE_ENV: "test",
        NXLLM_TEST_DATABASE_URL: `postgresql://nxllm_test:${password}@127.0.0.1:${port}/postgres`,
      },
    },
  );
  process.exitCode = await new Promise((resolveCode) => {
    child.once("error", () => resolveCode(1));
    child.once("exit", (code) => resolveCode(code ?? 1));
  });
} finally {
  if (started) run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
  const target = resolve(root);
  if (
    target.startsWith(
      resolve(tmpdir()) + (process.platform === "win32" ? "\\" : "/"),
    ) &&
    target.includes("nxllm-pg-test-")
  )
    rmSync(target, { recursive: true, force: true });
}
