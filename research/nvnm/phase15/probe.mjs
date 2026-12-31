// Invoked only by scripts/test-postgres.mjs with a private throwaway cluster.
import pg from "pg";
import http from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
const url = new URL(process.env.NXLLM_TEST_DATABASE_URL);
if (
  process.env.NODE_ENV !== "test" ||
  url.hostname !== "127.0.0.1" ||
  url.username !== "nxllm_test" ||
  !url.port
)
  throw Error("Disposable test cluster required");
const db = new pg.Client({ connectionString: url.href, query_timeout: 2000 });
await db.connect();
const dir = process.env.NV15_PROBE;
const samples = [];
const server = http.createServer(async (_req, res) => {
  try {
    const r = await db.query(
      "select id, title from threads where project=7 order by id desc limit 32",
    );
    res.end(JSON.stringify(r.rows));
  } catch {
    res.writeHead(500).end();
  }
});
try {
  await db.query(
    "create temporary table threads as select id, id%32 project, 'example '||id title from generate_series(1,4096) id",
  );
  await db.query("create index on threads(project,id)");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  async function point(state) {
    const start = performance.now();
    await delay(25);
    const t = performance.now();
    await db.query("select 1");
    const q = performance.now();
    const response = await fetch(
      "http://127.0.0.1:" + server.address().port + "/recent",
    );
    if (!response.ok || (await response.json()).length !== 32)
      throw Error("invalid read");
    samples.push({
      state,
      timer: Math.max(0, t - start - 25),
      db: q - t,
      http: performance.now() - q,
    });
  }
  await point("warmup");
  for (let i = 0; i < 55; i++) await point("before");
  const child = spawn(
    "python",
    [
      "-B",
      "research/nvnm/phase15/runner.py",
      "load",
      "--output",
      process.env.NV15_OUTPUT,
    ],
    {
      stdio: "inherit",
      windowsHide: true,
      env: { ...process.env, NXLLM_TEST_DATABASE_URL: "" },
    },
  );
  const done = once(child, "exit");
  while (child.exitCode === null && !child.signalCode) {
    let state = "setup";
    try {
      const a = JSON.parse(readFileSync(join(dir, "active.json"), "utf8"));
      if (
        a.config?.group === "probe" &&
        a.sample?.ws &&
        Date.now() - Date.parse(a.updated) < 800
      )
        state = "during";
    } catch {}
    await point(state);
  }
  const [status] = await done;
  for (let i = 0; i < 55; i++) await point("after");
  writeFileSync(
    join(dir, "probe.json"),
    JSON.stringify({ samples, status, host: process.env.COMPUTERNAME }),
  );
  if (status) throw Error("load failed");
} finally {
  server.close();
  await db.end();
}
