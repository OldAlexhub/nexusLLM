import { setup } from "./fixture.mjs";
import { writeFileSync } from "node:fs";
import { cpus, freemem } from "node:os";
import assert from "node:assert/strict";
import { schemaMigrations } from "../../apps/server/src/modules/db/index.ts";
import { readFileSync } from "node:fs";
import { buildServer } from "../../apps/server/src/http/server.ts";
import { profiles } from "../../apps/server/src/modules/learning/report.ts";
const f = await setup(),
  { t, u, db, s, p, l, pair } = f,
  out = { rows: [] };
const clock = () => performance.now(),
  cpu = () =>
    cpus().reduce(
      (a, x) => [
        a[0] + x.times.idle,
        a[1] + Object.values(x.times).reduce((v, n) => v + n, 0),
      ],
      [0, 0],
    );
let peak = 0;
const sampler = setInterval(
  () => (peak = Math.max(peak, process.memoryUsage().rss)),
  40,
);
const app = await buildServer(f.ctx);
try {
  const auth = await f.ctx.identity.createSession(u, t, {
    ip: null,
    userAgent: null,
    mfa: false,
  });
  const dashboard = async () => {
    const result = await app.inject({
      method: "POST",
      url: "/api/studio/learning",
      payload: { op: "dashboard" },
      headers: {
        cookie: "nxllm_session=" + auth.token,
        "x-nexus-llm": "studio",
      },
    });
    assert.equal(result.statusCode, 200);
    return result.json();
  };
  await db.exec(readFileSync("scripts/rollback-phase10.sql", "utf8"));
  await db.exec(readFileSync("scripts/rollback-phase9.sql", "utf8"));
  await db.exec(readFileSync("scripts/rollback-phase8.sql", "utf8"));
  await db.exec(readFileSync("scripts/rollback-phase7.sql", "utf8"));
  await db.exec(readFileSync("scripts/rollback-phase6.sql", "utf8"));
  const original = clock();
  for (let i = 0; i < 60; i++) await pair(158 + i + " + 4", String(162 + i));
  out.preMigrationPairMs = (clock() - original) / 60;
  await db.migrate(schemaMigrations);
  for (const enabled of [false, true]) {
    await l.configure(s, { ...p, enabled });
    const start = clock();
    for (let i = 0; i < 60; i++) await pair(158 + i + " + 4", String(162 + i));
    const insert = clock() - start;
    const before = clock(),
      processed = await l.drain(150, s);
    out[enabled ? "enabled" : "disabled"] = {
      insertPairMs: insert / 60,
      processed,
      drainMs: clock() - before,
    };
  }
  await l.configure(s, { ...p, enabled: false });
  await l.configure(s, { ...p, quota: 1100000 });
  const base = Date.now();
  let previous = 0;
  for (const n of [1000, 10000, 100000, 1000000]) {
    if (n > 100000 && freemem() < 1.5 * 1024 ** 3) break;
    peak = process.memoryUsage().rss;
    const c = cpu(),
      start = clock();
    let eventMs = 0,
      processMs = 0;
    for (let i = previous; i < n; i += 5000) {
      const low = i + 1,
        high = Math.min(i + 5000, n),
        now = clock();
      const row = await db.get(
        `WITH a AS (INSERT INTO learning_events(tenant_id,user_id,scope,kind,ref,at,next_at,state)
 SELECT ?,?,'','synthetic',g::text,?::bigint-g*100,NULL,'processed' FROM generate_series(?::int,?::int) g RETURNING id)
 SELECT min(id) lo,max(id) hi FROM a`,
        [t, u, base, low, high],
      );
      eventMs += clock() - now;
      const begin = clock();
      await db.run(
        `INSERT INTO experiences(event_id,tenant_id,user_id,scope,at,domain,capability,population,strategy,model,language,difficulty,outcome,method,elapsed,fingerprint,evidence,analysis)
 SELECT id,tenant_id,user_id,scope,at,'mathematics',case when id%2=0 then 'percentage' else 'arithmetic' end,'synthetic','calculator','fixture','en','simple',case when id%3=0 then 'failure' else 'verified' end,'controlled',id%300,repeat('0',48)||lpad(ref,16,'0'),'{"origin":"synthetic","recovered":false}'::jsonb,'{"diagnosis":{"primary":"mathematics","detail":"arithmetic error","actions":["tool improvement"]},"quality":{"importance":3,"evidence":0.9}}'::jsonb FROM learning_events WHERE id BETWEEN ? AND ?`,
        [row.lo, row.hi],
      );
      processMs += clock() - begin;
    }
    const before = clock(),
      summary = await l.summary(s);
    assert.equal(summary.counts.total, n);
    const aggregateMs = clock() - before;
    const then = clock();
    const results = await profiles(db, s, p);
    assert.equal(
      results.profiles.reduce((v, x) => v + x.n, 0),
      n,
    );
    const weaknessMs = clock() - then;
    const page = clock();
    await db.all(
      "SELECT id,domain,analysis FROM experiences WHERE tenant_id=? AND user_id=? AND scope=? ORDER BY id DESC LIMIT 40",
      s,
    );
    const pageMs = clock() - page,
      lookup = clock();
    for (let i = 0; i < 50; i++)
      assert.ok(
        await db.get(
          "SELECT id FROM experiences WHERE tenant_id=? AND user_id=? AND scope=? AND fingerprint=? LIMIT 1",
          [...s, String(n - 11 * i).padStart(64, "0")],
        ),
      );
    const duplicateMs = (clock() - lookup) / 50;
    await db.run(
      "INSERT INTO learning_reports(tenant_id,user_id,scope,at,cycle,report) VALUES(?,?,'',?,'synthetic',?::jsonb)",
      [t, u, Date.now(), JSON.stringify({ ...summary, ...results })],
    );
    const load = clock();
    const view = await dashboard();
    assert.equal(view.counts.total, n);
    assert.equal(view.rows.length, 40);
    const dashboardMs = clock() - load;
    const storage = await db.get(
        "SELECT (pg_total_relation_size('learning_events')+pg_total_relation_size('experiences')) bytes",
      ),
      end = cpu();
    const result = {
      n,
      batch: n - previous,
      eventMs,
      eventsPerSecond: (1000 * (n - previous)) / eventMs,
      processMs,
      aggregateMs,
      pageMs,
      dashboardMs,
      weaknessMs,
      duplicateMs,
      bytes: storage.bytes,
      peakNodeMiB: peak / 1048576,
      cpuPct: 100 * (1 - (end[0] - c[0]) / (end[1] - c[1])),
      elapsed: clock() - start,
    };
    out.rows.push(result);
    console.log(result);
    previous = n;
    writeFileSync(
      "benchmarks/results/learning-volume.json",
      JSON.stringify(out, null, 2),
    );
  }
} finally {
  clearInterval(sampler);
  await app.close();
  await f.env.cleanup();
}
