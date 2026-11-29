// Workstation-only development environment. Production uses Nexus-managed PostgreSQL and injected settings.
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  openSync,
  closeSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { hostname } from "node:os";
import { randomBytes } from "node:crypto";
import net from "node:net";

if (
  hostname().toLowerCase() === "server-oah" ||
  process.env.NEXUS_APP_ID ||
  process.env.NODE_ENV === "production"
)
  throw new Error(
    "Use Nexus deployment on the production host. This script is only for a development workstation.",
  );
const root = resolve(".");
const local = join(root, ".nxllm-dev", "local-postgres");
const data = join(local, "data");
const bin =
  process.env.NXLLM_TEST_PG_BIN || "C:/Program Files/PostgreSQL/18/bin";
const executable = (name) =>
  join(bin, name + (process.platform === "win32" ? ".exe" : ""));
mkdirSync(local, { recursive: true });
function run(name, args) {
  const log = join(local, "control.log");
  const fd = openSync(log, "a");
  try {
    const result = spawnSync(executable(name), args, {
      windowsHide: true,
      stdio: ["ignore", fd, fd],
      timeout: 60000,
    });
    if (result.status !== 0)
      throw new Error(
        `${name} failed. See ${log}; no production service was modified.`,
      );
  } finally {
    closeSync(fd);
  }
}
const configFile = join(local, "development.json");
let settings;
if (existsSync(configFile))
  settings = JSON.parse(readFileSync(configFile, "utf8"));
else {
  const envFile = existsSync(join(root, ".env"))
    ? ".env.development.local"
    : ".env";
  if (existsSync(join(root, envFile)))
    throw new Error(
      "A local development environment already exists. It has not been overwritten.",
    );
  const port = await new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolvePort(port));
    });
  });
  const pw = join(local, "init-password");
  const initialized = existsSync(join(data, "PG_VERSION"));
  if (initialized && !existsSync(pw))
    throw new Error(
      "An existing development cluster needs its original environment. It has not been changed.",
    );
  const password = initialized
    ? readFileSync(pw, "utf8").trim()
    : randomBytes(24).toString("hex");
  settings = { port, envFile };
  writeFileSync(pw, password, { mode: 0o600 });
  if (!initialized)
    run("initdb", [
      "-D",
      data,
      "-U",
      "nxllm_development",
      "--pwfile",
      pw,
      "--auth=scram-sha-256",
      "--encoding=UTF8",
      "--locale=C",
      "--no-sync",
    ]);
  run("pg_controldata", [data]);
  writeFileSync(configFile, JSON.stringify(settings), { mode: 0o600 });
  const env = {
    NODE_ENV: "development",
    HOST: "127.0.0.1",
    PORT: "8787",
    DATABASE_URL: `postgresql://nxllm_development:${password}@127.0.0.1:${port}/postgres`,
    APP_SECRET: randomBytes(48).toString("hex"),
    NXLLM_DATA_PATH: join(root, ".nxllm-dev", "data"),
    NXLLM_MODELS_PATH: join(root, ".nxllm-dev", "models"),
    NXLLM_RUNTIME_PATH: join(root, ".nxllm-dev", "runtime"),
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "3072",
    NXLLM_IDLE_UNLOAD_MINUTES: "15",
    NXLLM_LOG_LEVEL: "info",
    NXLLM_PUBLIC_BASE_URL: "http://127.0.0.1:8787",
  };
  writeFileSync(
    join(root, envFile),
    Object.entries(env)
      .map(
        ([key, value]) =>
          `${key}=${JSON.stringify(value.replaceAll("\\", "/"))}`,
      )
      .join("\n") + "\n",
    { mode: 0o600 },
  );
  rmSync(pw);
}
const alreadyRunning =
  spawnSync(executable("pg_ctl"), ["-D", data, "status"], {
    windowsHide: true,
    stdio: "ignore",
  }).status === 0;
if (!alreadyRunning)
  run("pg_ctl", [
    "-D",
    data,
    "-l",
    join(local, "postgres.log"),
    "-o",
    `-h 127.0.0.1 -p ${settings.port} -c shared_buffers=32MB -c max_connections=24`,
    "-w",
    "start",
  ]);
let stopping = false;
const child = spawn(
  process.execPath,
  [
    `--env-file=${settings.envFile || ".env"}`,
    process.argv.includes("--check")
      ? "apps/server/dist/validate-config.js"
      : "apps/server/dist/main.js",
  ],
  { cwd: root, stdio: "inherit", windowsHide: true },
);
function stop() {
  if (stopping) return;
  stopping = true;
  child.kill();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
await new Promise((resolveExit) =>
  child.once("exit", (code) => {
    process.exitCode = code ?? 0;
    resolveExit();
  }),
);
if (!alreadyRunning) run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
