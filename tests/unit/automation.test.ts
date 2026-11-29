import { afterEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import {
  Automation,
  taskConfigSchema,
} from "../../apps/server/src/modules/automation";
import { Jobs } from "../../apps/server/src/modules/jobs";
import { calculate } from "../../apps/server/src/modules/reasoning/calculator";
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
async function environment() {
  const env = await testContext();
  cleanups.push(env.cleanup);
  const user = await env.ctx.identity.createUser({
    username: "task-owner",
    displayName: "Task Owner",
    password: "correct horse battery task",
    platformRole: "owner",
  });
  const tenant = await env.ctx.tenants.create("Automation company");
  return { ...env, user, tenant };
}
function planner(automation: Automation, actions: Record<string, unknown>[]) {
  return vi
    .spyOn(automation as any, "generate")
    .mockImplementation(async () => ({
      action: actions.shift() ?? {
        tool: "finish",
        input: "Complete",
        target: "",
        summary: "Report results",
      },
      tokens: 20,
    }));
}

it("shows only selected workspace specialist descriptions without exposing private instructions", async () => {
  const { ctx, user, tenant } = await environment();
  const selected = await ctx.agents.create(
    tenant.id,
    {
      name: "Pricing expert",
      description: "Approved unit pricing",
      config: {
        instructions: "Private policy text must not enter coordinator context.",
      },
    },
    user.id,
  );
  await ctx.agents.create(
    tenant.id,
    {
      name: "Unselected expert",
      description: "Unselected details",
      config: { instructions: "Other policy" },
    },
    user.id,
  );
  const otherTenant = await ctx.tenants.create("Other specialist workspace");
  const foreign = await ctx.agents.create(
    otherTenant.id,
    {
      name: "Foreign expert",
      config: { instructions: "Foreign policy" },
    },
    user.id,
  );
  const prepare = vi
    .spyOn(ctx.chat, "prepare")
    .mockRejectedValue(new Error("context captured"));
  const config = taskConfigSchema.parse({
    objective: "Ask the pricing expert",
    tools: ["specialist"],
    specialistIds: [selected.id],
  });
  await expect(
    (ctx.automation as any).generate(
      tenant.id,
      config,
      [],
      AbortSignal.timeout(1000),
      1024,
      user.id,
    ),
  ).rejects.toThrow("context captured");
  const instructions = prepare.mock.calls[0]![0].config?.instructions;
  expect(instructions).toContain("Pricing expert");
  expect(instructions).toContain("Approved unit pricing");
  expect(instructions).not.toContain("Private policy text");
  expect(instructions).not.toContain("Unselected expert");
  prepare.mockClear();
  await expect(
    (ctx.automation as any).generate(
      tenant.id,
      { ...config, specialistIds: [foreign.id] },
      [],
      AbortSignal.timeout(1000),
      1024,
      user.id,
    ),
  ).rejects.toThrow(/not found/);
  expect(prepare).not.toHaveBeenCalled();
});
async function waitFor(
  ctx: Awaited<ReturnType<typeof testContext>>["ctx"],
  tenant: string,
  id: string,
  status: string,
) {
  for (let i = 0; i < 200; i++) {
    await ctx.jobs.tick();
    const run = await ctx.automation.require(tenant, id);
    if (run.status === status) return run;
    if (run.status === "failed") throw new Error(run.error ?? "Task failed");
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("Task did not reach " + status);
}

it("calculates bounded arithmetic without evaluating executable text", () => {
  expect(calculate("17 * 23 + sqrt(81)")).toBe(400);
  expect(calculate("-2^2 + 2^-2")).toBe(-3.75);
  for (const input of [
    "process.exit()",
    "constructor.constructor('return process')()",
    "1/0",
    "9^999",
    "a=3",
  ])
    expect(() => calculate(input)).toThrow();
});

it("refuses coordinator context loss and releases the acquired model lease", async () => {
  const { ctx, tenant, user } = await environment();
  const release = vi.fn();
  const prepare = vi.spyOn(ctx.chat, "prepare").mockResolvedValue({
    lease: { release },
    droppedMessages: 1,
  } as any);
  const config = taskConfigSchema.parse({
    objective: "Combine both recorded quantities",
    tools: ["calculate"],
  });
  const history = [
    {
      action: {
        tool: "calculate",
        input: "17*3",
        target: "",
        summary: "First quantity",
      },
      status: "complete",
      result: { expression: "17*3", value: 51 },
    },
    {
      action: {
        tool: "calculate",
        input: "6*4",
        target: "",
        summary: "Second quantity",
      },
      status: "complete",
      result: { expression: "6*4", value: 24 },
    },
  ];
  await expect(
    (ctx.automation as any).generate(
      tenant.id,
      config,
      history,
      AbortSignal.timeout(1000),
      1024,
      user.id,
    ),
  ).rejects.toThrow("complete task objective and recorded evidence");
  expect(release).toHaveBeenCalledTimes(1);
  const request = prepare.mock.calls[0]![0];
  expect(request.history).toHaveLength(3);
  expect(request.history.at(-1)!.content).toBe(config.objective);
  expect(JSON.stringify(request.history)).toContain("17*3");
  expect(JSON.stringify(request.history)).toContain("6*4");
  expect(request.maxTokens).toBe(512);
  expect(request.effort).toBe("low");
});

it.each(["stop", "length"])(
  "honors published specialist limits, refunds tokens and reports %s termination",
  async (finishReason) => {
    const { ctx, tenant, user } = await environment();
    const specialist = await ctx.agents.create(
      tenant.id,
      {
        name: "Bounded specialist",
        config: { instructions: "Answer briefly.", maxOutputTokens: 64 },
      },
      user.id,
    );
    await ctx.agents.publish(
      tenant.id,
      specialist.id,
      "Reviewed limit",
      user.id,
    );
    await ctx.agents.update(tenant.id, specialist.id, {
      config: { maxOutputTokens: 1024 },
    });
    const release = vi.fn();
    const prepare = vi.spyOn(ctx.chat, "prepare").mockResolvedValue({
      lease: { release, baseUrl: "http://127.0.0.1:1", apiKey: "test-only" },
      params: { messages: [], maxTokens: 32 },
      citations: [],
    } as any);
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        choices: [
          {
            message: { content: "A bounded answer" },
            finish_reason: finishReason,
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
      }),
    );
    planner(ctx.automation, [
      {
        tool: "specialist",
        target: specialist.id,
        input: "Give a brief answer",
        summary: "Consult specialist",
      },
    ]);
    const run = await ctx.automation.create(tenant.id, user.id, {
      objective: "Consult the selected specialist",
      tools: ["specialist"],
      specialistIds: [specialist.id],
    });
    const final = await waitFor(ctx, tenant.id, run.id, "succeeded");
    expect(prepare.mock.calls[0]![0].maxTokens).toBe(64);
    expect(prepare.mock.calls[0]![0].config?.maxOutputTokens).toBe(64);
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string).max_tokens).toBe(
      32,
    );
    expect(final.tokens_used).toBe(48);
    expect(final.steps[0]!.result).toMatchObject({
      answer: "A bounded answer",
      finishReason,
      truncated: finishReason === "length",
    });
    if (finishReason === "length")
      expect(
        (final.steps[0]!.result as { limitation: string }).limitation,
      ).toContain("partial answer");
    expect(release).toHaveBeenCalledTimes(1);
  },
);

it("requires explicit approval for a personal memory and rejects other users and replay", async () => {
  const { ctx, user, tenant } = await environment();
  planner(ctx.automation, [
    {
      tool: "remember",
      input: "I prefer written status reports.",
      target: "",
      summary: "Propose a reporting preference",
    },
  ]);
  const run = await ctx.automation.create(tenant.id, user.id, {
    objective: "Save an approved preference",
    tools: ["remember"],
  });
  await waitFor(ctx, tenant.id, run.id, "awaiting_approval");
  expect((await ctx.memory.list(tenant.id, {})).length).toBe(0);
  const other = await ctx.identity.createUser({
    username: "other-owner",
    displayName: "Other",
    password: "correct horse other owner",
    platformRole: "owner",
  });
  await expect(
    ctx.automation.decide(tenant.id, run.id, 1, other.id, true),
  ).rejects.toThrow(/not found/);
  expect(await ctx.automation.list(tenant.id, other.id)).toEqual([]);
  await ctx.automation.decide(tenant.id, run.id, 1, user.id, true);
  await expect(
    ctx.automation.decide(tenant.id, run.id, 1, user.id, true),
  ).rejects.toThrow(/no longer pending/);
  await waitFor(ctx, tenant.id, run.id, "succeeded");
  expect(await ctx.memory.list(tenant.id, {})).toMatchObject([
    {
      userId: user.id,
      scope: "user",
      source: "approved_correction",
      content: "I prefer written status reports.",
    },
  ]);
});

it("rejects unapproved tools and knowledge from another tenant", async () => {
  const { ctx, user, tenant } = await environment();
  const other = await ctx.tenants.create("Other company");
  const kb = await ctx.knowledge.create(other.id, "Private", "");
  await expect(
    ctx.automation.create(tenant.id, user.id, {
      objective: "Read private knowledge",
      knowledgeBaseIds: [kb.id],
    }),
  ).rejects.toThrow();
  planner(ctx.automation, [
    {
      tool: "remember",
      input: "Unapproved",
      target: "",
      summary: "Attempt a write",
    },
  ]);
  const run = await ctx.automation.create(tenant.id, user.id, {
    objective: "Only calculate",
    tools: ["calculate"],
  });
  for (
    let i = 0;
    i < 100 &&
    (await ctx.automation.require(tenant.id, run.id)).status !== "failed";
    i++
  ) {
    await ctx.jobs.tick();
    await new Promise((r) => setTimeout(r, 10));
  }
  expect(await ctx.automation.require(tenant.id, run.id)).toMatchObject({
    status: "failed",
    error: expect.stringContaining("outside the approved list"),
  });
  expect(await ctx.memory.list(tenant.id, {})).toEqual([]);
});

it("schedules once, prevents overlap, and cannot approve a cancelled task", async () => {
  const { ctx, user, tenant } = await environment();
  planner(ctx.automation, [
    {
      tool: "remember",
      input: "A proposed scheduled preference",
      target: "",
      summary: "Ask for approval",
    },
  ]);
  const flow = await ctx.automation.saveWorkflow(tenant.id, user.id, {
    name: "Scheduled review",
    intervalMinutes: 5,
    configuration: {
      objective: "Propose an approved preference",
      tools: ["remember"],
    },
  });
  await ctx.jobs.tick();
  await ctx.db.run("UPDATE workflows SET next_run_at=0 WHERE id=?", [flow.id]);
  await Promise.all([
    ctx.automation.scheduleDue(),
    ctx.automation.scheduleDue(),
  ]);
  const runs = await ctx.automation.list(tenant.id, user.id);
  expect(runs).toHaveLength(1);
  const run = await waitFor(ctx, tenant.id, runs[0]!.id, "awaiting_approval");
  await ctx.automation.scheduleDue(Date.now() + 3600000);
  expect(await ctx.automation.list(tenant.id, user.id)).toHaveLength(1);
  await ctx.automation.cancel(tenant.id, run.id, user.id);
  await expect(
    ctx.automation.decide(tenant.id, run.id, 1, user.id, true),
  ).rejects.toThrow(/no longer pending/);
  expect(await ctx.memory.list(tenant.id, {})).toEqual([]);
  await ctx.automation.workflowAction(tenant.id, flow.id, user.id, "pause");
  expect((await ctx.automation.workflows(tenant.id, user.id))[0]).toMatchObject(
    { enabled: 0 },
  );
});

it("recovers a persisted tool step without losing the approved tool scope", async () => {
  const { ctx, user, tenant } = await environment();
  await ctx.jobs.stop();
  const run = await ctx.automation.create(tenant.id, user.id, {
    objective: "Compute six times seven",
    tools: ["calculate"],
  });
  await ctx.db.run(
    "UPDATE jobs SET status='running',run_owner='crashed',attempts=1 WHERE id=?",
    [run.job_id],
  );
  await ctx.db.run("UPDATE agent_runs SET status='running' WHERE id=?", [
    run.id,
  ]);
  await ctx.db.run(
    "INSERT INTO agent_steps (run_id,ordinal,action,created_at) VALUES (?,?,?,?)",
    [
      run.id,
      1,
      JSON.stringify({
        tool: "calculate",
        input: "6*7",
        target: "",
        summary: "Verify multiplication",
      }),
      new Date().toISOString(),
    ],
  );
  const jobs = new Jobs(ctx.db, ctx.log),
    recovered = new Automation({ ...ctx, jobs });
  cleanups.push(async () => {
    await recovered.stop();
    await jobs.stop();
  });
  planner(recovered, []);
  for (
    let i = 0;
    i < 100 &&
    (await recovered.require(tenant.id, run.id)).status !== "succeeded";
    i++
  ) {
    await jobs.tick();
    await new Promise((r) => setTimeout(r, 10));
  }
  const final = await recovered.require(tenant.id, run.id);
  expect(final.status).toBe("succeeded");
  expect(final.steps[0]).toMatchObject({
    ordinal: 1,
    status: "complete",
    result: { value: 42 },
  });
  expect(final.steps).toHaveLength(2);
});

it("deduplicates approved memories using PostgreSQL scalar functions", async () => {
  const { ctx, user, tenant } = await environment();
  const input = {
    tenantId: tenant.id,
    scope: "user" as const,
    userId: user.id,
    content: "Use metric units.",
    source: "owner_entered" as const,
  };
  const first = await ctx.memory.add(input),
    second = await ctx.memory.add(input);
  expect(second.id).toBe(first.id);
  expect(second.importance).toBeGreaterThan(first.importance);
  expect(
    await ctx.memory.retrieve({ tenantId: tenant.id }, "units", 5),
  ).toEqual([]);
});
