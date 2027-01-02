import { afterEach, expect, it, vi } from "vitest";
import os from "node:os";
import { testContext } from "../helpers";
import {
  compactCpuLoad,
  hostReserveBytes,
  planWorker,
} from "../../apps/server/src/modules/engine";
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.restoreAllMocks();
});
it("enforces the aggregate configured budget with no loaded model and releases reservations exactly once", async () => {
  vi.spyOn(os, "freemem").mockReturnValue(12 * 1024 ** 3);
  vi.spyOn(os, "totalmem").mockReturnValue(32 * 1024 ** 3);
  const env = await testContext({ NXLLM_RAM_BUDGET_MB: "4096" });
  cleanup.push(env.cleanup);
  const engine = env.ctx.engine;
  await expect(engine.reserveExternal(5 * 1024 ** 3)).rejects.toThrow(
    "memory budget",
  );
  const release = await engine.reserveExternal(3 * 1024 ** 3);
  await expect(engine.reserveExternal(2 * 1024 ** 3)).rejects.toThrow(
    "memory budget",
  );
  expect((await engine.budget()).ramBytes).toBe(1024 ** 3);
  release();
  release();
  expect((await engine.budget()).ramBytes).toBe(4 * 1024 ** 3);
  const finalRelease = await engine.reserveExternal(4 * 1024 ** 3);
  finalRelease();
});
async function fixture() {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const pool = env.ctx.engine.pool;
  const workers = (pool as any).workers as Map<string, any>;
  const add = (id: string, fields: Record<string, unknown> = {}) => {
    const model = {
      id,
      kind: "chat" as const,
      name: id,
      fileSize: 100,
      filePath: "unused",
      facts: null,
    };
    const worker = {
      id,
      model,
      plan: { estimateBytes: 100, ctxPerSlot: 2048, slots: 1 },
      state: "ready",
      proc: null,
      ready: Promise.resolve(),
      inflight: 0,
      pending: 0,
      queue: [],
      lastUsedAt: 1,
      requests: 0,
      ...fields,
    };
    workers.set(`chat:${id}`, worker);
    return worker;
  };
  return { ...env, pool, workers, add };
}
it("keeps a host reserve and never credits an unallocated starting worker as resident", async () => {
  const gb = 1024 ** 3;
  vi.spyOn(os, "totalmem").mockReturnValue(32 * gb);
  vi.spyOn(os, "freemem").mockReturnValue(10 * gb);
  const { ctx, add } = await fixture();
  add("loading", { state: "starting", plan: { estimateBytes: 4 * gb } });
  const b = await ctx.engine.budget();
  expect(b.hostReserveBytes).toBe(Math.ceil(4.8 * gb));
  expect(hostReserveBytes(8 * gb)).toBe(1.5 * gb);
  expect(b.ramBytes).toBe(10 * gb - hostReserveBytes(32 * gb));
  const model = add("normal").model;
  const plan = planWorker(model, b, 2048, 1);
  expect(compactCpuLoad(model, plan, b, plan.estimateBytes, false)).toBe(true);
  expect(
    compactCpuLoad(
      model,
      plan,
      b,
      plan.estimateBytes + plan.weightBytes,
      false,
    ),
  ).toBe(false);
  expect(
    compactCpuLoad(
      model,
      plan,
      { ...b, cpuOnly: false },
      plan.estimateBytes,
      false,
    ),
  ).toBe(false);
});
it("reclaims only the oldest idle worker needed under observed pressure", async () => {
  const { pool, add, workers } = await fixture();
  vi.spyOn(os, "totalmem").mockReturnValue(32 * 1024 ** 3);
  vi.spyOn(os, "freemem").mockImplementation(
    () => (workers.has("chat:old") ? 2 : 6) * 1024 ** 3,
  );
  add("warm", { lastUsedAt: 5000 });
  add("old");
  add("active", { inflight: 1 });
  add("pending", { pending: 1 });
  add("starting", { state: "starting" });
  const queued = add("queued", { queue: [{}] });
  await pool.unloadIdle(30000);
  expect([...workers.keys()]).toEqual([
    "chat:warm",
    "chat:active",
    "chat:pending",
    "chat:starting",
    "chat:queued",
  ]);
  queued.queue = [];
});
it("preserves quick follow-ups and still honors normal idle timeouts", async () => {
  const { pool, add, workers } = await fixture();
  vi.spyOn(os, "totalmem").mockReturnValue(32 * 1024 ** 3);
  const free = vi.spyOn(os, "freemem").mockReturnValue(2 * 1024 ** 3);
  add("fresh");
  await pool.unloadIdle(7000);
  expect(workers.size).toBe(1);
  free.mockReturnValue(12 * 1024 ** 3);
  await pool.unloadIdle(30000);
  expect(workers.size).toBe(1);
  await pool.unloadIdle(3600000);
  expect(workers.size).toBe(0);
});
it("reclaims idle models for background work while preserving active, queued and pending workers", async () => {
  const { pool, workers, add } = await fixture();
  add("old");
  add("new", { lastUsedAt: 2 });
  add("busy", { inflight: 1 });
  add("pending", { pending: 1 });
  const queued = add("queued", { queue: [{}] });
  expect(await pool.trimIdleUntil(async () => pool.usedBytes() <= 300)).toBe(
    true,
  );
  expect([...workers.keys()].sort()).toEqual([
    "chat:busy",
    "chat:pending",
    "chat:queued",
  ]);
  expect(await pool.trimIdleUntil(async () => false)).toBe(false);
  queued.queue = [];
});
it("does not unload a ready model during the admission-to-slot handoff", async () => {
  const { pool, workers, add } = await fixture();
  const worker = add("handoff");
  const acquisition = pool.acquire(worker.model);
  const trimming = pool.trimIdleUntil(async () => false);
  const lease = await acquisition;
  expect(await trimming).toBe(false);
  expect(workers.has("chat:handoff")).toBe(true);
  expect(worker.inflight).toBe(1);
  lease.release();
  expect(await pool.trimIdleUntil(async () => pool.usedBytes() === 0)).toBe(
    true,
  );
});
