import assert from "node:assert/strict";
import { writeFileSync, readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { fixture, until } from "./fixture.mjs";
import { createContext } from "../../apps/server/src/context.ts";
import { silentLogger } from "../../apps/server/src/modules/shared/index.ts";
import { options } from "../../apps/server/src/modules/memory/understand.ts";
import { local } from "../../apps/server/src/modules/automation/schedule.ts";
import { zipSync, unzipSync } from "fflate";
import { spawn } from "node:child_process";
const f = await fixture(),
  { t, u, env, c } = f;
let ctx = f.ctx;
const rows = [],
  query = (sql, ...p) => ctx.db.all(sql, p);
const start = Date.now();
const create = (s) => ctx.assignments.create(t, u, s);
const see = (id, status, ms) => until(ctx, t, u, id, status, ms);
const act = (id, op, v = {}) => ctx.assignments.control(t, u, id, { op, ...v });
const files = async (id) => (await ctx.assignments.details(t, u, id)).files;
const arithmetic = { objective: "Compute 504 / 7", memory: false };
const transit = { ...f.spec, objective: "Analyze transit performance" };
const add = async (name, text) =>
  (await ctx.attachments.add(t, u, c, name, Buffer.from(text))).id;
const approve = async (row) =>
  act(row.id, "approve", {
    node: "outbox",
    hash: row.data.approvals.outbox.hash,
  });
async function restart() {
  console.log("closing context");
  const config = ctx.config;
  await ctx.close();
  console.log("recreating context");
  ctx = await createContext(config, silentLogger);
  env.ctx.close = () => ctx.close();
  ctx.jobs.start(50);
  await ctx.jobs.tick();
  console.log("ready", ctx.jobs.isLeader);
}
const evidence = (x) => ({
  queueMs: x.data.started - x.created_at,
  elapsedMs: x.data.ended - x.created_at,
  attempts: x.data.attempts,
  retries: x.data.nodes.reduce((a, n) => a + Math.max(0, n.tries - 1), 0),
  outcome: x.status,
  files: x.data.nodes.flatMap((n) => n.artifacts ?? []).length,
  peakNodeMB: x.data.peakMB,
});
async function test(id, name, fn) {
  console.log("Testing", id);
  const then = Date.now();
  try {
    const report = await fn();
    console.log(id, name, "PASS", JSON.stringify(report));
    rows.push({ id, name, ok: true, duration: Date.now() - then, ...report });
  } catch (e) {
    console.error(
      id,
      name,
      "FAIL",
      String(e).slice(0, 650),
      e.stack?.split("\n")[1],
    );
    rows.push({ id, name, ok: false, reason: String(e).slice(0, 450) });
    process.exitCode = 1;
  }
  writeFileSync(
    process.argv.includes("--lifecycle")?"benchmarks/results/phase10-acceptance.json":"benchmarks/results/tasks-acceptance.json",
    JSON.stringify({ elapsed: Date.now() - start, rows }, null, 2),
  );
}
async function hold(tool, after = false, hook) {
  const a = ctx.assignments,
    perform = a.perform.bind(a);
  let hit;
  const blocked = new Promise((r) => (hit = r));
  a.perform = async (j, t, n, signal) => {
    if (n.tool !== tool) return perform(j, t, n, signal);
    a.perform = perform;
    if (after) await perform(j, t, n, signal);
    if (hook) await hook(signal);
    hit(t);
    await wait(60000, undefined, { signal });
    throw Error("interruption expected");
  };
  return {
    blocked: () =>
      Promise.race([
        blocked,
        wait(20000, undefined, { ref: false }).then(() => {
          throw Error("Missing interruption point " + tool);
        }),
      ]),
  };
}
try {
  await test(2, "Resume after server context shutdown", async () => {
    const h = await hold("export"),
      r = await create(transit);
    await ctx.assignments.due();
    const before = await h.blocked();
    console.log("checkpoint");
    assert.ok(
      before.data.nodes.filter((n) => n.state === "verified").length >= 3,
    );
    const then = Date.now();
    await restart();
    const x = await see(r.id);
    assert.equal(x.data.nodes.find((n) => n.id === "analysis").tries, 1);
    return { ...evidence(x), recoveryMs: Date.now() - then };
  });
  await test(
    3,
    "Interrupt after durable destination write before acknowledgement",
    async () => {
      const r = await create({ ...arithmetic, outbox: true }),
        a = await see(r.id, "waiting for approval");
      const h = await hold("outbox", true);
      await approve(a);
      await ctx.assignments.due();
      await h.blocked();
      const then = Date.now();
      await restart();
      const x = await see(r.id),
        effects = await query(
          "SELECT at FROM assignment_receipts WHERE task_id=?",
          r.id,
        );
      assert.equal(effects.length, 1);
      assert.equal(x.data.nodes.find((n) => n.tool === "outbox").tries, 2);
      return {
        ...evidence(x),
        recoveryMs: Date.now() - then,
        effects: effects.length,
      };
    },
  );
  await test(4, "One-time timed dataset report", async () => {
    const at = Date.now() + 1300;
    const a = await create({
      ...transit,
      level: 4,
      schedule: { kind: "once", at },
    });
    await ctx.assignments.scheduled(at - 1);
    assert.equal(
      (await query("SELECT id FROM assignments WHERE series_id=?", a.id))
        .length,
      0,
    );
    // Windows timers can wake just before the requested wall-clock slot.
    while (Date.now() < at) await wait(Math.max(1, at - Date.now()));
    let runs;
    do {
      await ctx.assignments.due();
      runs = await query(
        "SELECT id,created_at FROM assignments WHERE series_id=?",
        a.id,
      );
      if (runs.length) break;
      await wait(20);
    } while (Date.now() < at + 2000);
    assert.equal(runs.length, 1, "expected a single committed run within 2s");
    const [r] = runs;
    const x = await see(r.id);
    assert.ok((await files(r.id)).length);
    assert.ok(r.created_at - at >= 0 && r.created_at - at < 2000);
    return { ...evidence(x), scheduleDeviationMs: r.created_at - at };
  });
  await test(5, "Separate occurrence identities and artifacts", async () => {
    const at = Date.now() + 120000,
      a = await create({
        ...arithmetic,
        level: 4,
        schedule: { kind: "interval", at, minutes: 2 },
      });
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const slot = at + i * 120000;
      await Promise.all([
        ctx.assignments.scheduled(slot),
        ctx.assignments.scheduled(slot),
      ]);
      const [r] = await query(
        "SELECT id FROM assignments WHERE series_id=? AND slot=?",
        a.id,
        slot,
      );
      const x = await see(r.id);
      runs.push((await files(x.id))[0].id);
    }
    await ctx.assignments.seriesAction(t, u, a.id, { op: "cancel" });
    assert.equal(new Set(runs).size, 3);
    return { runs: runs.length };
  });
  await test(7, "Transient export interruption and bounded retry", async () => {
    const a = ctx.assignments,
      original = a.perform.bind(a);
    a.perform = async (j, t, n, s) => {
      if (n.tool === "export") {
        a.perform = original;
        throw Error("ECONNRESET");
      }
      return original(j, t, n, s);
    };
    const r = await create(transit),
      x = await see(r.id);
    assert.equal(x.data.nodes.find((n) => n.tool === "analysis").tries, 1);
    assert.equal(x.data.nodes.find((n) => n.tool === "export").tries, 2);
    return evidence(x);
  });
  await test(8, "Independent work while approval waits", async () => {
    const r = await create({ ...transit, outbox: true }),
      a = await see(r.id, "waiting for approval");
    assert.ok((await files(r.id)).length);
    assert.equal(
      (await query("SELECT at FROM assignment_receipts WHERE task_id=?", r.id))
        .length,
      0,
    );
    await assert.rejects(
      act(r.id, "approve", { hash: "different", node: "outbox" }),
    );
    await approve(a);
    return evidence(await see(r.id));
  });
  await test(9, "Amend midway and reuse verified input", async () => {
    const h = await hold("report"),
      r = await create(transit);
    await ctx.assignments.due();
    await h.blocked();
    await act(r.id, "amend", {
      instruction: "Add a comparison by provider and a chart",
    });
    const x = await see(r.id);
    assert.equal(x.data.revision, 2);
    assert.equal(
      (
        await query(
          "SELECT seq FROM assignment_events WHERE task_id=? AND event='Verified' AND detail->>'node'='input-0'",
          r.id,
        )
      ).length,
      1,
    );
    assert.ok((await files(r.id)).some((f) => f.name.endsWith("svg")));
    return evidence(x);
  });
  await ctx.db.run(
    "INSERT INTO projects(id,tenant_id,user_id,name,created_at,updated_at) VALUES('harbor',?,?,'Harbor',now()::text,now()::text)",
    [t, u],
  );
  await test(
    10,
    "QuickJS failing baseline, isolated correction and verified archive",
    async () => {
      const original = "export function add(a,b){ return a-b; }";
      const repo = await ctx.coding.importZip(
        t,
        u,
        "harbor",
        "Arithmetic",
        Buffer.from(
          zipSync({
            "math.js": Buffer.from(original),
            "math.test.js": Buffer.from(
              "import {test,assert} from 'nexus:test';import {add} from './math.js';test('addition',()=>{assert.equal(add(5,2),7);assert.equal(add(4,-3),1)});",
            ),
          }),
        ),
      );
      const r = await create({
          objective: "Fix the bug and run tests",
          projectId: "harbor",
          repository: repo.id,
        }),
        x = await see(r.id);
      const artifacts = await files(r.id),
        read = async (name) =>
          (
            await ctx.assignments.download(
              t,
              u,
              r.id,
              artifacts.find((f) => f.name === name).id,
            )
          ).bytes;
      assert.equal(JSON.parse(await read("baseline.json")).passed, false);
      assert.equal(JSON.parse(await read("tests.json")).passed, true);
      assert.match(
        Buffer.from(unzipSync(await read("review.zip"))["math.js"]).toString(),
        /a \+ b/,
      );
      assert.equal(
        (
          await query(
            "SELECT content FROM coding_files WHERE repository_id=? AND path='math.js'",
            repo.id,
          )
        )[0].content,
        original,
      );
      return evidence(x);
    },
  );
  await test(11, "Transit performance and independent validation", async () => {
    const r = await create(f.spec),
      x = await see(r.id);
    const o = x.data.nodes.find((n) => n.tool === "analysis").result;
    assert.match(o.text, /94% to 75% \(-19 percentage points\)/);
    assert.match(o.text, /Lower vehicle availability/);
    const expected = [
      [98, 5, 100, 4.081633],
      [80, 4.5, 90, 33.333333],
      [91.666667, 5, 100, 10.909091],
      [99.166667, 5, 100, 5.042017],
    ];
    assert.deepEqual(
      o.rows.slice(1).map((row) => row.slice(-4)),
      expected,
    );
    const a = await files(r.id);
    for (const ext of ["svg", "xlsx", "md", "cjs"])
      assert.ok(a.some((f) => f.name.endsWith(ext)));
    return evidence(x);
  });
  await test(12, "Rate amendments and cited discrepancies", async () => {
    const ids = [];
    for (const [i, line] of [
      "Contract A 2025-01-01 $15.00 12\nContract B 2026-01-01 $5 10",
      "Amendment A 2026-01-01 $18.25 12",
      "Rate A 2026-02-01 $20 12",
    ].entries())
      ids.push(await add("rates" + i + ".txt", line));
    const r = await create({
        objective: "Compare contracts with rate schedules",
        conversationId: c,
        files: ids,
      }),
      x = await see(r.id);
    const o = x.data.nodes.find((n) => n.tool === "contracts").result;
    assert.deepEqual(
      o.rows.slice(1).map((row) => row[4]),
      [219, 50],
    );
    assert.match(o.text, /discrepancy/);
    for (let i = 0; i < 3; i++)
      assert.ok(o.text.includes("rates" + i + ".txt L"));
    return evidence(x);
  });
  await test(13, "Client absent then paired inventory", async () => {
    const r = await create({ ...arithmetic, client: "desktop" }),
      x = await see(r.id, "waiting for client");
    assert.ok((await files(r.id)).length);
    const { token } = await act(x.id, "pair");
    await assert.rejects(
      ctx.assignments.client(x.id, token, {
        client: "vscode",
        entries: ["main.js"],
      }),
    );
    await ctx.assignments.client(x.id, token, {
      client: "desktop",
      entries: ["main.js"],
    });
    await assert.rejects(
      ctx.assignments.client(x.id, token, {
        client: "desktop",
        entries: ["main.js"],
      }),
    );
    return evidence(await see(x.id));
  });
  await test(14, "Cancellation stops controlled subprocess", async () => {
    let child;
    const h = await hold("report", false, async (signal) => {
      child = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], {
        windowsHide: true,
        signal,
        stdio: "ignore",
      });
      child.on("error", () => {});
    });
    const r = await create(arithmetic);
    await ctx.assignments.due();
    await h.blocked();
    await act(r.id, "cancel");
    for (
      let i = 0;
      i < 100 &&
      ((child.exitCode === null && child.signalCode === null) ||
        ctx.assignments.resources.holds.size);
      i++
    )
      await wait(20);
    assert.ok(child.exitCode !== null || child.signalCode);
    assert.equal(ctx.assignments.resources.holds.size, 0);
    const x = await see(r.id, "cancelled");
    assert.equal((await files(r.id)).length, 0);
    return evidence(x);
  });
  await test(15, "Disk quota pause and integrity", async () => {
    const r = await create({ ...arithmetic, outbox: true }),
      x = await see(r.id, "waiting for approval");
    const [file] = await files(r.id);
    await act(x.id, "amend", { changes: { quotaMB: 0, formats: ["json"] } });
    const paused = await see(r.id, "waiting for resources");
    assert.match(paused.data.issue, /disk|quota/i);
    assert.equal(
      (await ctx.assignments.download(t, u, r.id, file.id)).sha,
      file.sha,
    );
    await act(r.id, "cancel");
    return { preserved: 1 };
  });
  await test(16, "Deadline expiry preserves files", async () => {
    const r = await create({
      ...arithmetic,
      outbox: true,
      deadline: Date.now() + 2200,
    });
    const x = await see(r.id, "waiting for approval");
    assert.ok(x.data.risk);
    const expired = await see(r.id, "expired");
    assert.ok(expired.data.remaining.length && (await files(r.id)).length);
    return evidence(expired);
  });
  await test(17, "Shortened overnight window and briefing", async () => {
    const a = ctx.assignments,
      z = "America/New_York",
      now = Date.now();
    await a.configure(t, u, "", {
      zone: z,
      night: {
        start: local(now - 60000, z).time,
        end: local(now + 120000, z).time,
        brief: local(now + 180000, z).time,
        cpu: 100,
      },
    });
    const x = await Promise.all(
      [2, 5].map(async (n) =>
        see(
          (
            await create({
              objective: "Calculate " + n + " * 5",
              level: 4,
              overnight: true,
            })
          ).id,
        ),
      ),
    );
    await a.maintain(now + 180000);
    const brief = (await a.dashboard(t, u)).briefing;
    assert.ok(
      x.every(
        (r) =>
          r.data.lastWindow &&
          brief.tasks.some((t) => t.id === r.id) &&
          brief.files.some((f) => f.task_id === r.id),
      ),
    );
    return { tasks: x.length, simulatedWindow: true };
  });
  await test(18, "Scope-aware report preferences", async () => {
    for (const p of ["harbor", null])
      await ctx.memory.add({
        tenantId: t,
        userId: u,
        scope: p ? "project" : "user",
        projectId: p,
        content: p
          ? "I prefer concise bullet reports for harbor operations."
          : "My private harbor note is Lagoon.",
        source: "user_stated",
        kind: "preference",
      });
    const r = await create({
        objective: "Write a harbor operations report. Calculate 50 * 16",
        projectId: "harbor",
      }),
      x = await see(r.id);
    const o = x.data.nodes.find((n) => n.tool === "report").result;
    assert.match(o.text, /- 50 \* 16/);
    assert.ok(!JSON.stringify(x).includes("Lagoon"));
    return evidence(x);
  });
  await test(
    19,
    "Verified synthetic candidate, opt-in and no training",
    async () => {
      const lesson = await ctx.memory.add({
        tenantId: t,
        userId: u,
        scope: "user",
        content: "Check products by independent calculation.",
        source: "user_stated",
        category: "reflective",
      });
      const r = await create(arithmetic),
        x = await see(r.id),
        arg = { memoryId: lesson.id, wrong: 70, synthetic: true };
      await assert.rejects(act(x.id, "candidate", arg));
      await ctx.memory.center.configure(
        t,
        u,
        options.parse({ training: true }),
      );
      const candidate = await act(x.id, "candidate", arg);
      assert.equal(
        (
          await query(
            "SELECT review FROM memory_examples WHERE id=?",
            candidate.id,
          )
        )[0].review,
        "eligible",
      );
      assert.equal(
        (await query("SELECT id FROM jobs WHERE type LIKE '%train%'")).length,
        0,
      );
      return evidence(x);
    },
  );
} finally {
  await env.cleanup();
}
