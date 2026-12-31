import { it, expect, vi } from "vitest";
import type { Goal } from "../../apps/server/src/modules/lifecycle/state";
import { testContext } from "../helpers";
import { randomBytes } from "node:crypto";
import { buildServer } from "../../apps/server/src/http/server";
import {
  mkdirSync,
  existsSync,
  utimesSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { schemaMigrations } from "../../apps/server/src/modules/db";
import { createContext } from "../../apps/server/src/context";
import { silentLogger } from "../../apps/server/src/modules/shared";
import {
  restoreIsolated,
  preview,
} from "../../apps/server/src/modules/lifecycle/backup";

async function laboratory() {
  const env = await testContext(),
    { ctx } = env;
  await ctx.automation.stop();
  const t = (await ctx.tenants.create("Synthetic lab")).id;
  const owner = async (username: string) =>
    (
      await ctx.identity.createUser({
        username,
        displayName: username,
        password: "synthetic research password",
        platformRole: "owner",
      })
    ).id;
  const u = await owner("operator");
  const memory = (content: string) =>
    ctx.memory.add({
      tenantId: t,
      userId: u,
      scope: "user",
      kind: "preference",
      content,
      source: "owner_entered",
    });
  return { env, t, u, ctx, db: ctx.db, l: ctx.lifecycle, owner, memory };
}
const auto = {
  mode: "auto",
  events: true,
  manage: ["maintenance", "learning"],
  briefing: "00:00",
};
it("upgrades a populated Phase 9 schema and verifies an encrypted recovery in a new database", async () => {
  const { env, t, u, ctx, db, l, memory } = await laboratory();
  try {
    await db.exec(readFileSync("scripts/rollback-phase10.sql", "utf8"));
    await db.run(
      "INSERT INTO projects(id,tenant_id,user_id,name,created_at,updated_at) VALUES('transit',?,?,'Transit',now()::text,now()::text)",
      [t, u],
    );
    const thread = await ctx.chat.createConversation(t, u, {
      title: "Dispatch",
    });
    await db.run("UPDATE conversations SET project_id='transit' WHERE id=?", [
      thread.id,
    ]);
    await memory("I prefer short morning briefings.");
    await db.run(
      "INSERT INTO models(id,name,kind,file_path,file_size,created_at) VALUES('reference','Offline fixture','chat','fixture',0,now()::text)",
    );
    await ctx.settings.set("resources", { threads: 2 });
    await ctx.assignments.create(t, u, {
      objective: "Compute 21 + 36",
      memory: false,
    });
    const tables = [
      "users",
      "settings",
      "projects",
      "conversations",
      "memories",
      "assignments",
      "models",
    ];
    const snapshot = () =>
      Promise.all(
        tables.map((name) => db.all("SELECT * FROM " + name + " ORDER BY 1")),
      );
    const before = await snapshot();
    expect(before.every((x) => x.length > 0)).toBe(true);
    expect(await db.migrate(schemaMigrations)).toEqual(["pg_028_lifecycle"]);
    expect(await snapshot()).toEqual(before);
    await l.configure(t, u, auto, 0, true);
    await l.step(t, u);
    vi.stubEnv("NXLLM_BACKUP_DIR", join(env.dir, "archives"));
    vi.stubEnv("NXLLM_BACKUP_KEY", randomBytes(32).toString("base64"));
    writeFileSync(
      join(ctx.config.dataDir, "evidence.txt"),
      "synthetic restore record",
    );
    writeFileSync(join(ctx.config.modelsDir, "fixture"), "disposable fixture");
    ctx.jobs.start(100);
    const { id, job } = await l.requestBackup(t, u, true);
    await vi.waitFor(
      async () =>
        expect((await ctx.jobs.require(job)).status).not.toMatch(
          /running|queued/,
        ),
      { timeout: 30000 },
    );
    const end = await ctx.jobs.require(job);
    expect(end.status, end.error ?? "Backup failed").toBe("succeeded");
    const proof = await restoreIsolated(
      ctx.config,
      id,
      AbortSignal.timeout(30000),
    );
    expect(proof.fenced).toBe(true);
    expect(proof.receipt.version).toBe(
      JSON.parse(readFileSync("package.json", "utf8")).version,
    );
    expect(proof.receipt.files).toBeGreaterThanOrEqual(3);
    tables.forEach((name, i) =>
      expect(proof.counts[name]).toBe(before[i]!.length),
    );
    expect(proof.counts.lifecycle_reports).toBeGreaterThan(0);
    expect((await l.controls()).stops).toEqual([]);
    expect((await l.current(t, u)).settings.mode).toBe("auto");
    console.log("Verified disposable recovery", JSON.stringify(proof));
    appendFileSync(join(env.dir, "archives", id, "0"), "damage");
    await expect(preview(id)).rejects.toThrow();
  } finally {
    vi.unstubAllEnvs();
    await env.cleanup();
  }
}, 90000);

it("consumes only authorized evidence once, retries bounded failures and rejects revoked or foreign access", async () => {
  const { env, t, u, ctx, db, l, memory, owner } = await laboratory();
  try {
    await memory("I prefer concise answers.");
    expect(await db.all("SELECT * FROM lifecycle_events")).toHaveLength(0);
    await expect(l.configure(t, u, auto, 0, false)).rejects.toThrow(
      /authorize/,
    );
    await l.configure(t, u, auto, 0, true);
    await expect(l.configure(t, u, auto, 0, true)).rejects.toThrow(/Refresh/);
    await memory("I prefer winter transit schedules.");
    const o = await l.current(t, u);
    await Promise.all([l.consume(o, Date.now()), l.consume(o, Date.now())]);
    const events = await db.all(
      "SELECT * FROM lifecycle_log WHERE event IS NOT NULL",
    );
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain("winter");
    const other = await owner("outsider");
    expect((await l.board(t, other)).log).toHaveLength(0);
    await expect(
      l.create(
        t,
        other,
        { target: "Practice", study: { request: "math" }, scope: "transit" },
        true,
      ),
    ).rejects.toThrow();
    await memory("I prefer weekend reports.");
    await db.run("UPDATE lifecycle_events SET version=2 WHERE state='pending'");
    for (let i = 1; i <= 5; i++) await l.consume(o, Date.now() + i * 100000);
    const failure = await db.get<{ id: number; tries: number }>(
      "SELECT * FROM lifecycle_events WHERE state='failed'",
    );
    expect(failure?.tries).toBe(3);
    await expect(l.replay(t, other, failure!.id)).rejects.toThrow();
    await db.run("UPDATE lifecycle_events SET version=1 WHERE id=?", [
      failure!.id,
    ]);
    await l.replay(t, u, failure!.id);
    await l.consume(o, Date.now());
    expect(
      await db.all("SELECT * FROM lifecycle_log WHERE event IS NOT NULL"),
    ).toHaveLength(2);
    const campaign = await l.create(
      t,
      u,
      { target: "Math practice", study: { request: "math" }, minimum: 60 },
      true,
    );
    await expect(
      l.create(
        t,
        u,
        { target: "Math practice", study: { request: "math" }, minimum: 50 },
        true,
      ),
    ).rejects.toThrow(/allocations/);
    await expect(l.change(t, other, campaign.id, "paused")).rejects.toThrow();
    const shares = { priority: 8, minimum: 30, maximum: 70, boostDays: 7 };
    await expect(
      l.allocate(t, other, campaign.id, 0, shares),
    ).rejects.toThrow();
    await l.allocate(t, u, campaign.id, 0, shares);
    await expect(l.allocate(t, u, campaign.id, 0, shares)).rejects.toThrow(
      /Refresh/,
    );
    const second = await l.create(
      t,
      u,
      { target: "Coding", study: { request: "Programming" }, minimum: 60 },
      true,
    );
    await expect(
      l.allocate(t, u, campaign.id, 1, { ...shares, minimum: 60 }),
    ).rejects.toThrow(/allocations/);
    await db.run(
      "UPDATE lifecycle_campaigns SET spent=CASE WHEN id=? THEN 2000 ELSE 6000 END",
      [campaign.id],
    );
    expect((await l.board(t, u)).campaigns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: campaign.id, actual: 25, version: 1 }),
      ]),
    );
    await l.change(t, u, second.id, "archived");
    await l.change(t, u, campaign.id, "paused");
    const d = await l.step(t, u);
    expect(d?.area).toBe("maintenance");
    expect((await l.board(t, u)).reports).toHaveLength(5);
    await l.step(t, u);
    expect((await l.board(t, u)).reports).toHaveLength(5);
    await l.configure(
      t,
      u,
      { ...auto, mode: "paused", events: false },
      1,
      true,
    );
    expect(
      await db.get("SELECT 1 WHERE lifecycle_permit(?,?,'learning')", [t, u]),
    ).toBeUndefined();
    await db.run("UPDATE users SET platform_role='user' WHERE id=?", [u]);
    await expect(l.step(t, u)).rejects.toThrow(/owner/);
    await expect(l.stop(t, u, "all")).rejects.toThrow(/owner/);
    await expect(l.board(t, u)).rejects.toThrow(/owner/);
  } finally {
    await env.cleanup();
  }
}, 30000);
it("serializes study launch and honors an independent pause from Learning Center", async () => {
  const { env, t, u, ctx, db, l } = await laboratory();
  try {
    // This test exercises admission and never invokes the model.
    writeFileSync(join(env.dir, "registry-fixture.gguf"), Buffer.alloc(0));
    await db.run(
      "INSERT INTO models(id,name,kind,file_path,file_size,created_at) VALUES('test-model','Study fixture','chat',?,0,now()::text)",
      [join(env.dir, "registry-fixture.gguf")],
    );
    await ctx.models.setDefault("chat", "test-model");
    await ctx.learning.configure([t, u, ""], {
      enabled: true,
      synthetic: true,
    });
    await l.configure(t, u, auto, 0, true);
    const o = await l.current(t, u);
    const { id } = await l.create(
      t,
      u,
      {
        target: "Transit mathematics",
        study: { request: "Study mathematics ratio", allowed: ["mathematics"] },
      },
      true,
    );
    await db.run(
      "UPDATE lifecycle_policy SET admitted=ARRAY['learning'],grants_until=? WHERE tenant_id=? AND user_id=?",
      [Date.now() + 60000, t, u],
    );
    const get = async () =>
      (await db.get<Goal>("SELECT * FROM lifecycle_campaigns WHERE id=?", [
        id,
      ]))!;
    const before = await get();
    await Promise.all([
      l.study(o, before, Date.now()),
      l.study(o, before, Date.now()),
    ]);
    const running = await get();
    expect(running.cycles).toBe(1);
    expect(await db.all("SELECT id FROM academy_studies")).toHaveLength(1);
    await ctx.academy.control([t, u, ""], running.study!, "pause");
    await l.study(o, running, Date.now());
    expect((await get()).state).toBe("paused");
    await l.change(t, u, id, "active");
    expect((await ctx.academy.get([t, u, ""], running.study!)).status).toBe(
      "active",
    );
  } finally {
    await env.cleanup();
  }
}, 30000);
it("keeps the host reserve while waiting for transient pressure and cancels before spawning", async () => {
  const { env, ctx } = await laboratory();
  try {
    const engine = ctx.engine;
    const normal = await engine.budget();
    const low = {
      ...normal,
      ramBytes: 0,
      capacityBytes: 0,
      ceilingBytes: 8192 * 1024 ** 2,
    };
    const budget = vi.spyOn(engine, "budget").mockResolvedValue(low);
    const used = vi
      .spyOn(engine.pool, "usedBytes")
      .mockReturnValue(2048 * 1024 ** 2);
    const trim = vi.spyOn(engine.pool, "trimIdleUntil");
    const speech = new AbortController();
    const pending = engine.reserveExternal(1536 * 1024 ** 2, speech.signal);
    speech.abort();
    await expect(pending).rejects.toThrow();
    expect(trim).not.toHaveBeenCalled();
    used.mockRestore();
    const model = {
      id: "temporary",
      name: "Synthetic",
      filePath: "unused",
      kind: "chat" as const,
      fileSize: 1e9,
      facts: null,
    };
    const cancel = new AbortController();
    const waiting = engine.pool.acquire(model, { signal: cancel.signal });
    cancel.abort();
    await expect(waiting).rejects.toThrow(/cancelled/);
    expect(engine.pool.status()).toHaveLength(0);
    budget.mockRestore();
    const next = await engine.budget();
    expect(next.ramBytes).toBe(next.capacityBytes);
  } finally {
    vi.restoreAllMocks();
    await env.cleanup();
  }
}, 15000);
it("aborts simultaneous workers, rejects queued work and persists an emergency stop through restart", async () => {
  const { env, t, u, ctx, l } = await laboratory();
  let second;
  try {
    await l.configure(t, u, auto, 0, true);
    ctx.jobs.start(50);
    let active = 0;
    const types = ["training.fixture", "assignments.fixture"];
    for (const type of types) {
      ctx.jobs.register(type, async (j) => {
        active++;
        try {
          await wait(30000, null, { signal: j.signal });
          return {};
        } finally {
          active--;
        }
      });
      await ctx.jobs.enqueue(
        type,
        "Interruptible test",
        {},
        { tenantId: t, createdBy: u },
      );
    }
    await vi.waitFor(() => expect(active).toBe(2), { timeout: 5000 });
    expect(
      (await l.ask(t, u, "Stop all background activities")).confirmation,
    ).toBe(true);
    expect((await l.controls()).stops).toEqual([]);
    expect((await l.stop(t, u, "all")).signalled).toBe(2);
    await vi.waitFor(() => expect(active).toBe(0));
    await expect(ctx.jobs.enqueue(types[0]!, "Denied", {})).rejects.toThrow(
      /stopped/,
    );
    await ctx.close();
    second = await createContext(ctx.config, silentLogger);
    env.ctx.close = () => second!.close();
    const fresh = second.lifecycle;
    expect((await fresh.controls()).stops).toEqual(["all"]);
    expect(
      await second.db.all("SELECT * FROM jobs WHERE status='cancelled'"),
    ).toHaveLength(2);
    await expect(
      second.assignments.create(t, u, { objective: "Compute 21 + 36" }),
    ).rejects.toThrow(/stopped/);
    await fresh.stop(t, u, "all", true);
    await fresh.tomorrow(t, u);
    expect((await fresh.controls()).until_training).toBeGreaterThan(Date.now());
    expect(
      await second.db.get("SELECT 1 WHERE lifecycle_open('training')"),
    ).toBeUndefined();
    expect(
      await second.db.get("SELECT 1 WHERE lifecycle_open('assignments')"),
    ).toBeTruthy();
  } finally {
    await env.cleanup();
  }
}, 45000);

it("blocks ambient and revoked requests and keeps ephemeral conversations out of lifecycle delivery", async () => {
  const { env, ctx, t, u, l, db } = await laboratory(),
    app = await buildServer(ctx);
  try {
    const auth = await ctx.identity.createSession(u, t, {
      ip: null,
      userAgent: null,
      mfa: false,
    });
    const post = (payload: Record<string, unknown>, header = true) =>
      app.inject({
        method: "POST",
        url: "/api/studio/lifecycle",
        headers: {
          cookie: "nxllm_session=" + auth.token,
          ...(header ? { "x-nexus-llm": "studio" } : {}),
        },
        payload,
      });
    const stop = { op: "control", area: "all", resume: false, consent: true };
    expect((await post(stop, false)).statusCode).toBeGreaterThanOrEqual(400);
    expect((await post({ ...stop, consent: false })).statusCode).toBe(400);
    expect((await post({ ...stop, asOwner: true })).statusCode).toBe(400);
    expect(
      (await post({ op: "ask", text: "وقف كل المهام" })).json().confirmation,
    ).toBe(true);
    expect((await l.controls()).stops).toEqual([]);
    await l.configure(t, u, auto, 0, true);
    await ctx.learning.configure([t, u, ""], {
      enabled: true,
      conversation: true,
      personal: true,
    });
    const c = await ctx.chat.createConversation(t, u, { title: "Temporary" });
    await db.run("UPDATE conversations SET temporary=true WHERE id=?", [c.id]);
    await db.run(
      "INSERT INTO messages(id,tenant_id,conversation_id,role,content,created_at) VALUES('hidden',?,?,'assistant','never retain this example',now()::text)",
      [t, c.id],
    );
    expect(
      await db.all("SELECT * FROM learning_events WHERE conversation_id=?", [
        c.id,
      ]),
    ).toHaveLength(0);
    expect(
      await db.all("SELECT * FROM lifecycle_events WHERE correlation=?", [
        c.id,
      ]),
    ).toHaveLength(0);
    const response = await post({ op: "board" });
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.body).not.toContain("never retain");
    await db.run("UPDATE users SET platform_role='user' WHERE id=?", [u]);
    expect((await post(stop)).statusCode).toBeGreaterThanOrEqual(400);
    expect((await l.controls()).stops).toEqual([]);
  } finally {
    await app.close();
    await env.cleanup();
  }
}, 30000);

it("checks quota and retention, protects unrelated files, and prevents automated backup after revocation", async () => {
  const { env, t, u, ctx, l } = await laboratory();
  try {
    await l.configure(t, u, { ...auto, quotaMB: 1, keepDays: 1 }, 0, true);
    const o = await l.current(t, u);
    const folder = join(ctx.config.dataDir, "lifecycle-scratch");
    mkdirSync(folder);
    for (const name of [
      "scratch_dead.tmp",
      "scratch_live.tmp",
      "other.tmp",
      "adapter.gguf",
    ]) {
      const path = join(folder, name);
      writeFileSync(path, "protected");
      if (!name.includes("live")) utimesSync(path, new Date(0), new Date(0));
    }
    expect((await l.inventory(t, u)).over).toBe(true);
    expect((await l.cleanup(o, Date.now())).count).toBe(1);
    expect(existsSync(join(folder, "scratch_dead.tmp"))).toBe(true);
    await l.stop(t, u, "maintenance");
    await expect(l.cleanup(o, Date.now(), true)).rejects.toThrow();
    await l.stop(t, u, "maintenance", true);
    await l.cleanup(o, Date.now(), true);
    expect(existsSync(join(folder, "scratch_dead.tmp"))).toBe(false);
    for (const name of ["scratch_live.tmp", "other.tmp", "adapter.gguf"])
      expect(existsSync(join(folder, name))).toBe(true);
    vi.stubEnv("NXLLM_BACKUP_DIR", join(env.dir, "archives"));
    vi.stubEnv("NXLLM_BACKUP_KEY", randomBytes(32).toString("base64"));
    await l.stop(t, u, "backup");
    await expect(l.requestBackup(t, u, false)).rejects.toThrow(/stopped/);
    expect((await l.board(t, u)).backups).toHaveLength(0);
  } finally {
    vi.unstubAllEnvs();
    await env.cleanup();
  }
}, 30000);
