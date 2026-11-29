import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import {
  CpuTuning,
  summarizeTuning,
  type TuningReport,
  type TuningSample,
} from "../../apps/server/src/modules/diagnostics/tuning";
import {
  applyConfiguration,
  configurationPlan,
} from "../../apps/server/src/modules/diagnostics/configuration";
import { buildServer } from "../../apps/server/src/http/server";
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
const samples = (): TuningSample[] =>
  [1, 2, 4].flatMap((threads) =>
    [0, 1].flatMap((round) =>
      [0, 1].map((prompt) => ({
        threads,
        round,
        prompt,
        tokens: 64,
        decodeMs: threads === 2 ? 500 : threads === 4 ? 1000 : 1500,
        wallMs: 2000,
        outputHash: String(prompt),
        output: `Fixture output ${prompt}`,
        peakProcessBytes: 1024,
      })),
    ),
  );
async function fixture() {
  const env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "3072",
  });
  cleanup.push(env.cleanup);
  const { ctx } = env;
  const tenant = await ctx.tenants.create("CPU tuning fixture");
  const user = await ctx.identity.createUser({
    username: "tuning",
    displayName: "Tuning owner",
    password: "correct horse tuning fixture",
    platformRole: "owner",
  });
  const bytes = Buffer.from("tuning-fixture"),
    file = join(env.dir, "model.gguf"),
    exe = join(env.dir, "runtime.exe");
  writeFileSync(file, bytes);
  writeFileSync(exe, "test runtime");
  await ctx.db.run(
    "INSERT INTO models(id,name,kind,file_path,file_size,sha256,created_at) VALUES(?,?,?,?,?,?,?)",
    [
      "tuning-fixture",
      "Tuning fixture",
      "chat",
      file,
      bytes.length,
      createHash("sha256").update(bytes).digest("hex"),
      new Date().toISOString(),
    ],
  );
  vi.spyOn(ctx.engine.runtime, "serverPath").mockResolvedValue(exe);
  const measure = vi
    .spyOn(ctx.tuning as any, "measure")
    .mockImplementation(async (...args: unknown[]) => {
      (args[3] as TuningReport).samples = samples();
    });
  const run = (signal = AbortSignal.timeout(10000)) =>
    ctx.tuning.run(tenant.id, user.id, "tuning-fixture", signal);
  const authorize = () =>
    ctx.automation.authorize(tenant.id, user.id, "models.manage");
  return { ...env, user, tenant, measure, run, authorize, exe };
}
it("requires complete identical-output paired measurements and improvement in every pair", () => {
  expect(summarizeTuning(samples(), [1, 2, 4], 4).recommendedThreads).toBe(2);
  expect(
    summarizeTuning(samples().slice(1), [1, 2, 4], 4).recommendedThreads,
  ).toBeNull();
  const changed = samples();
  changed[0]!.outputHash = "changed";
  expect(summarizeTuning(changed, [1, 2, 4], 4).reason).toMatch(
    /Outputs changed/,
  );
  const noisy = samples();
  noisy.find((s) => s.threads === 2)!.decodeMs = 1100;
  expect(summarizeTuning(noisy, [1, 2, 4], 4).recommendedThreads).toBeNull();
  const short = samples();
  short[0]!.tokens = 1;
  expect(summarizeTuning(short, [1, 2, 4], 4).reason).toMatch(/too short/);
});
it("measures without changing settings, applies only the reviewed thread count and retains undo", async () => {
  const f = await fixture(),
    before = await f.ctx.engine.resourceSettings();
  const result = await f.run();
  expect(result.status).toBe("measured");
  expect(await f.ctx.engine.resourceSettings()).toEqual(before);
  expect((await f.ctx.engine.status()).budget.trainingReservedBytes).toBe(0);
  await f.ctx.db.transaction(() => f.ctx.tuning.apply(result.id, f.authorize));
  expect(await f.ctx.engine.resourceSettings()).toEqual({
    ...before,
    threads: 2,
  });
  const plan = await configurationPlan(f.ctx);
  expect(plan.undo).not.toBeNull();
  await f.ctx.db.transaction(() =>
    applyConfiguration(f.ctx, {
      action: "undo",
      revision: plan.revision,
      undoId: plan.undo!.id,
    }),
  );
  expect(await f.ctx.engine.resourceSettings()).toEqual(before);
});
it("refuses stale, outdated and changed-runtime approvals", async () => {
  const f = await fixture(),
    result = await f.run();
  await expect(f.ctx.tuning.apply("old-run", f.authorize)).rejects.toThrow(
    /current measured/,
  );
  await f.ctx.settings.set("resources", { threads: 3 });
  await expect(f.ctx.tuning.apply(result.id, f.authorize)).rejects.toThrow(
    /settings changed/,
  );
  await f.ctx.settings.set("resources", {});
  const old = {
    ...result,
    finishedAt: new Date(Date.now() - 8 * 86400000).toISOString(),
  };
  await f.ctx.settings.set("resources.cpuTuning", old);
  await expect(f.ctx.tuning.apply(result.id, f.authorize)).rejects.toThrow(
    /seven days/,
  );
  await f.ctx.settings.set("resources.cpuTuning", result);
  writeFileSync(f.exe, "changed runtime");
  await expect(f.ctx.tuning.apply(result.id, f.authorize)).rejects.toThrow(
    /runtime changed/,
  );
});
it("serializes probes across instances and releases reservations and leases after cancellation", async () => {
  const f = await fixture();
  let started!: () => void;
  const begin = new Promise<void>((resolve) => {
    started = resolve;
  });
  f.measure.mockImplementationOnce(
    async (...args: unknown[]) =>
      new Promise((_resolve, reject) => {
        (args[4] as AbortSignal).addEventListener(
          "abort",
          () => reject(new Error("cancelled")),
          { once: true },
        );
        started();
      }),
  );
  const ctl = new AbortController(),
    pending = f.run(ctl.signal);
  await begin;
  await expect(f.run()).rejects.toThrow(/already running/);
  const other = new CpuTuning(f.ctx);
  await expect(
    other.run(
      f.tenant.id,
      f.user.id,
      "tuning-fixture",
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow(/Another application instance/);
  ctl.abort();
  const result = await pending;
  expect(result.status).toBe("refused");
  expect(result.recommendedThreads).toBeNull();
  expect((await f.ctx.engine.status()).budget.trainingReservedBytes).toBe(0);
  expect(
    await f.ctx.db.get(
      "SELECT name FROM leases WHERE name='system:cpu-tuning'",
    ),
  ).toBeUndefined();
  expect((await f.run()).status).toBe("measured");
});
it("enforces authorization and memory limits before executing a probe", async () => {
  const f = await fixture();
  await expect(
    f.ctx.tuning.run(
      f.tenant.id,
      "unknown",
      "tuning-fixture",
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow(/permission/);
  await f.ctx.settings.set("resources", { ramBudgetMb: 1 });
  await expect(f.run()).rejects.toThrow(/memory budget/);
  expect(f.measure).not.toHaveBeenCalled();
  expect((await f.ctx.engine.status()).budget.trainingReservedBytes).toBe(0);
});
it("requires authenticated CSRF-confirmed approval and rolls settings and undo back on audit failure", async () => {
  const f = await fixture(),
    result = await f.run();
  const app = await buildServer(f.ctx);
  cleanup.push(() => app.close());
  const session = await f.ctx.identity.createSession(f.user.id, f.tenant.id, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  expect(
    (await app.inject({ url: "/api/studio/system/assistant/tuning" }))
      .statusCode,
  ).toBe(401);
  const req = {
    url: "/api/studio/system/assistant/tuning/apply",
    method: "POST" as const,
    cookies: { nxllm_session: session.token },
    payload: { runId: result.id, confirm: true },
  };
  expect((await app.inject(req)).statusCode).toBe(403);
  const authorized = { ...req, headers: { "x-nexus-llm": "studio" } };
  expect(
    (
      await app.inject({
        ...authorized,
        payload: { ...req.payload, confirm: false },
      })
    ).statusCode,
  ).toBe(400);
  const before = await f.ctx.engine.resourceSettings();
  vi.spyOn(f.ctx.audit, "record").mockRejectedValueOnce(
    new Error("audit unavailable"),
  );
  expect((await app.inject(authorized)).statusCode).toBe(500);
  expect(await f.ctx.engine.resourceSettings()).toEqual(before);
  expect((await configurationPlan(f.ctx)).undo).toBeNull();
});
