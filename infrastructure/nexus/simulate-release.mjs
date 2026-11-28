// Nexus release simulation: reproduces Nexus Server's deployment lifecycle for Nexus LLM using Nexus's own code
// where it is exported, without running or modifying Nexus itself.
//   1. clean source from `git archive <commit>` (what a GitHub/clean-folder deploy provides)
//   2. release copy with the exclusion list parsed from Nexus's packages/deployment/src/deployments.ts
//   3. npm ci --no-audit --no-fund --include=dev ; npm run build   (Nexus's install/build steps)
//   4. start `npm run start` in an environment from Nexus's buildIsolatedEnv; wait ≤ 90 s for the port; GET /health
//   5. zero-downtime overlap: release 2 beside release 1 on the same storage; only one holds the job lease
//   6. Nexus-style stop of release 1 (taskkill /T, then /T /F after 8 s); release 2 takes over the lease
//   7. forced kill (taskkill /T /F) of release 2; restart; data intact
//   8. rollback: release 1 starts again on the storage written by release 2
// Usage: node infrastructure/nexus/simulate-release.mjs [--commit HEAD] [--nexus <path>] [--work <dir>] [--keep]
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const nexusRoot = opt("nexus", process.env.NEXUS_SOURCE_DIR || "D:\\My Projects\\Smart Windows Server Platform");
const commit = opt("commit", "HEAD");
const work = opt("work", join(os.tmpdir(), `nxllm-nexus-sim-${Date.now()}`));
const keep = argv.includes("--keep");
const results = [];
const children = new Set();
const step = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) throw new Error(`step failed: ${name}`);
};

const { register } = await import("tsx/esm/api");
register();
const { buildIsolatedEnv } = await import(pathToFileURL(join(nexusRoot, "packages", "runtime", "src", "env.ts")).href);

// Nexus's exclusion rules, read from its source so the simulation cannot silently drift from Nexus.
const depSrc = readFileSync(join(nexusRoot, "packages", "deployment", "src", "deployments.ts"), "utf8");
const EXCLUDE_DIRS = new Set([...depSrc.match(/const EXCLUDE_DIRS = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));
const EXCLUDE_FILE = /^\.env(\.(local|development|production|test))?(\.local)?$/i;

function copyProject(from, to) {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true, filter: (src) => {
    const rel = relative(from, src);
    if (!rel) return true;
    if (rel.split(sep).some((s) => EXCLUDE_DIRS.has(s))) return false;
    return !EXCLUDE_FILE.test(basename(src));
  } });
}

const nodeExe = process.execPath;
const npmCli = [join(dirname(nodeExe), "node_modules", "npm", "bin", "npm-cli.js"), join(dirname(nodeExe), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js")].find(existsSync);
const run = (args, cwd, env, timeoutMs) =>
  new Promise((res) => {
    const p = spawn(nodeExe, args, { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let tail = "";
    const keepTail = (d) => (tail = (tail + d).slice(-3000));
    p.stdout.on("data", keepTail);
    p.stderr.on("data", keepTail);
    const timer = setTimeout(() => p.kill(), timeoutMs);
    p.on("exit", (code) => (clearTimeout(timer), res({ code, tail })));
  });
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const waitPort = async (port, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const ok = await new Promise((r) => { const c = net.connect({ port, host: "127.0.0.1" }); c.once("connect", () => (c.destroy(), r(true))); c.once("error", () => (c.destroy(), r(false))); });
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
};
const taskkill = (pid, force) => new Promise((r) => execFile("taskkill", ["/PID", String(pid), "/T", ...(force ? ["/F"] : [])], { windowsHide: true }, () => r()));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const storage = join(work, "Storage", "nexus-llm", "local");
const appSecret = randomBytes(36).toString("base64url");
function appEnv(port, release) {
  const env = buildIsolatedEnv({
    homeDir: join(work, "Apps", "nexus-llm", "home"),
    pathDirs: [],
    port,
    appEnv: { NEXUS_APP_ID: "nexus-llm", NEXUS_STORAGE_DIR: storage, APP_SECRET: appSecret },
  });
  env.PATH = [dirname(nodeExe), env.PATH].join(";");
  return { env, cwd: release };
}

async function start(release, label) {
  const port = await freePort();
  const { env, cwd } = appEnv(port, release);
  const p = spawn(nodeExe, [npmCli, "run", "start"], { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  children.add(p);
  let log = "";
  p.stdout.on("data", (d) => (log = (log + d).slice(-6000)));
  p.stderr.on("data", (d) => (log = (log + d).slice(-6000)));
  const t0 = Date.now();
  const up = await waitPort(port, 90_000);
  return { p, port, up, ms: Date.now() - t0, label, log: () => log };
}

async function nexusStop(inst) {
  await taskkill(inst.p.pid, false);
  const exited = await Promise.race([new Promise((r) => inst.p.once("exit", () => r(true))), new Promise((r) => setTimeout(() => r(false), 8000))]);
  if (!exited) await taskkill(inst.p.pid, true);
  await new Promise((r) => (inst.p.exitCode !== null ? r() : inst.p.once("exit", r)));
  children.delete(inst.p);
}

const health = async (port) => {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(5000) });
    return r.status === 200 && (await r.json()).status === "ok";
  } catch {
    return false;
  }
};
const leaseOwner = () => {
  const db = new DatabaseSync(join(storage, "nexus-llm.db"), { readOnly: true });
  try {
    return db.prepare("SELECT owner, expires_at FROM leases WHERE name = 'jobs'").get() ?? null;
  } finally {
    db.close();
  }
};

try {
  console.log(`work folder: ${work}`);
  mkdirSync(join(work, "src"), { recursive: true });
  const tarFile = join(work, "src.tar");
  execFileSync("git", ["-c", `safe.directory=${root.replace(/\\/g, "/")}`, "archive", "--format=tar", "-o", tarFile, commit], { cwd: root });
  execFileSync(join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", tarFile, "-C", join(work, "src")]);
  step("clean source from git archive", existsSync(join(work, "src", "package.json")), commit);

  const rel1 = join(work, "Apps", "nexus-llm", "releases", "1");
  copyProject(join(work, "src"), rel1);
  step("release copy with Nexus exclusion rules", existsSync(join(rel1, "package.json")) && !existsSync(join(rel1, ".nxllm-dev")), `${EXCLUDE_DIRS.size} excluded dir names from Nexus source`);

  const toolEnv = buildIsolatedEnv({ homeDir: join(work, "Apps", "nexus-llm", "home"), pathDirs: [dirname(nodeExe)], port: 0, appEnv: { npm_config_cache: join(work, "Apps", ".cache", "npm"), npm_config_update_notifier: "false" } });
  delete toolEnv.PORT;
  delete toolEnv.HOST;
  let r = await run([npmCli, "ci", "--no-audit", "--no-fund", "--include=dev"], rel1, toolEnv, 20 * 60_000);
  step("npm ci --include=dev", r.code === 0, r.code === 0 ? "" : r.tail.slice(-400));
  r = await run([npmCli, "run", "build"], rel1, toolEnv, 20 * 60_000);
  step("npm run build", r.code === 0 && existsSync(join(rel1, "apps", "server", "dist", "main.js")), r.code === 0 ? "" : r.tail.slice(-400));

  const a = await start(rel1, "release 1");
  step("release 1 opens its port within 90 s", a.up, `${a.ms} ms`);
  step("release 1 /health returns 200 {status: ok}", await health(a.port));
  await new Promise((res) => setTimeout(res, 3000));
  const ownerA = leaseOwner()?.owner;
  step("release 1 holds the job lease", !!ownerA, ownerA ?? "none");

  const rel2 = join(work, "Apps", "nexus-llm", "releases", "2");
  copyProject(join(work, "src"), rel2);
  cpSync(join(rel1, "node_modules"), join(rel2, "node_modules"), { recursive: true });
  cpSync(join(rel1, "apps", "server", "dist"), join(rel2, "apps", "server", "dist"), { recursive: true });
  const b = await start(rel2, "release 2");
  step("release 2 starts beside release 1 (zero-downtime overlap)", b.up && (await health(b.port)) && (await health(a.port)), `${b.ms} ms`);
  await new Promise((res) => setTimeout(res, 3000));
  step("only one instance holds the job lease during overlap", leaseOwner()?.owner === ownerA);

  await nexusStop(a);
  step("release 1 stopped the way Nexus stops apps (taskkill /T, then /F)", !alive(a.p.pid));
  await new Promise((res) => setTimeout(res, 17_000));
  const ownerB = leaseOwner()?.owner;
  step("release 2 takes over the lease after release 1 stops", !!ownerB && ownerB !== ownerA, ownerB ?? "none");

  await taskkill(b.p.pid, true);
  await new Promise((res) => (b.p.exitCode !== null ? res() : b.p.once("exit", res)));
  children.delete(b.p);
  const db = new DatabaseSync(join(storage, "nexus-llm.db"), { readOnly: true });
  const migrations = db.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get().n;
  const keycheck = db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'crypto.keycheck'").get().n;
  db.close();
  step("forced kill leaves a consistent database", migrations >= 2 && keycheck === 1, `${migrations} migrations recorded`);

  const b2 = await start(rel2, "release 2 restart");
  step("release 2 restarts after a forced kill", b2.up && (await health(b2.port)), `${b2.ms} ms`);
  await nexusStop(b2);

  const a2 = await start(rel1, "rollback");
  step("rollback: release 1 starts on storage written by release 2", a2.up && (await health(a2.port)), `${a2.ms} ms`);
  await nexusStop(a2);
  step("storage stayed outside releases", existsSync(join(storage, "nexus-llm.db")) && !existsSync(join(rel1, "nexus-llm.db")));
} catch (e) {
  console.error(`\nSimulation stopped: ${e.message}`);
  process.exitCode = 1;
} finally {
  for (const c of children) await taskkill(c.pid, true);
  writeFileSync(join(root, "infrastructure", "nexus", "last-simulation.json"), JSON.stringify({ at: new Date().toISOString(), commit, node: process.version, results }, null, 2));
  if (!keep) rmSync(work, { recursive: true, force: true });
  console.log(`\n${results.filter((x) => x.ok).length}/${results.length} steps passed`);
}
