import { afterEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import { evaluationTargetSchema, scoreAnswer } from "../../apps/server/src/modules/evaluation";
it("restricts manual reasoning comparisons to base models", () => {
  const target = { label: "Probe", modelId: "fixture", effort: "medium" };
  expect(evaluationTargetSchema.parse(target)).toEqual(target);
  expect(evaluationTargetSchema.safeParse({ ...target, effort: "maximum" }).success).toBe(false);
  expect(evaluationTargetSchema.safeParse({ ...target, adapterId: "a" }).success).toBe(false);
  expect(evaluationTargetSchema.safeParse({ label: "A", agentId: "a", effort: "low" }).success).toBe(false);
});
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
it("scores bounded explicit criteria without executing code or treating partial numeric matches as success", () => {
  expect(
    scoreAnswer({ prompt: "x", expected: "144", rule: "number" }, "144").passed,
  ).toBe(true);
  expect(
    scoreAnswer(
      { prompt: "x", expected: "144", rule: "number" },
      "The answer could be 144 or 145",
    ).passed,
  ).toBe(false);
  expect(
    scoreAnswer(
      { prompt: "x", expected: "blue badge", rule: "contains" },
      "Use the BLUE   badge.",
    ).passed,
  ).toBe(true);
  expect(
    scoreAnswer(
      { prompt: "x", expected: '{"a":1,"b":2}', rule: "json" },
      '```json\n{"b":2,"a":1}\n```',
    ).passed,
  ).toBe(true);
  expect(
    scoreAnswer({ prompt: "x", expected: '{"a":1}', rule: "json" }, '{"a":2}')
      .passed,
  ).toBe(false);
  expect(
    scoreAnswer({ prompt: "x", expected: "true", rule: "exact" }, "false")
      .passed,
  ).toBe(false);
});
it("isolates suites and results, checkpoints actual pass/fail outcomes, and freezes specialist instructions", async () => {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const { ctx } = env;
  await ctx.db.run(
    "INSERT INTO models (id,name,kind,file_path,file_size,created_at) VALUES (?,?,?,?,?,?)",
    [
      "eval_fixture",
      "Evaluation fixture",
      "chat",
      "unit-test-model",
      1,
      new Date().toISOString(),
    ],
  );
  const user = await ctx.identity.createUser({
      username: "evaluator",
      displayName: "Evaluator",
      password: "correct horse evaluation test",
      platformRole: "owner",
    }),
    tenant = await ctx.tenants.create("Evaluation company"),
    other = await ctx.tenants.create("Other company");
  const agent = await ctx.agents.create(
    tenant.id,
    {
      name: "Candidate",
      config: {
        instructions: "Original instructions.",
        modelId: "eval_fixture",
      },
    },
    user.id,
  );
  const suite = await ctx.evaluation.addSuite(
    tenant.id,
    user.id,
    "Arithmetic",
    [
      { prompt: "12*12?", expected: "144", rule: "number" },
      { prompt: "2+2?", expected: "4", rule: "number" },
    ],
  );
  await expect(
    ctx.evaluation.create(other.id, user.id, suite.id, [
      { label: "foreign", agentId: agent.id },
    ]),
  ).rejects.toThrow(/not found/);
  await expect(
    ctx.evaluation.create(tenant.id, "another-user", suite.id, [
      { label: "foreign", agentId: agent.id },
    ]),
  ).rejects.toThrow();
  const fakeAnswer = vi
    .spyOn(ctx.evaluation as any, "answer")
    .mockImplementation(async (...args: unknown[]) => ({
      answer: (args[2] as { prompt: string }).prompt === "12*12?" ? "144" : "5",
      tokens: 1,
      modelId: "fixture",
      adapterId: null,
    }));
  const run = await ctx.evaluation.create(tenant.id, user.id, suite.id, [
    { label: "Candidate", agentId: agent.id },
  ]);
  await ctx.agents.update(tenant.id, agent.id, {
    config: { instructions: "Changed instructions." },
  });
  for (let i = 0; i < 100; i++) {
    await ctx.jobs.tick();
    if (
      (await ctx.evaluation.list(tenant.id, user.id))[0]?.status === "succeeded"
    )
      break;
    await new Promise((r) => setTimeout(r, 30));
  }
  const result = (await ctx.evaluation.list(tenant.id, user.id))[0]!;
  expect(result.id).toBe(run.id);
  expect(result.status).toBe("succeeded");
  expect(result.results.map((r) => r.passed)).toEqual([true, false]);
  expect(result.targets[0]?.config.instructions).toBe("Original instructions.");
  expect(fakeAnswer).toHaveBeenCalledTimes(2);
  expect(await ctx.evaluation.list(tenant.id, "another-user")).toEqual([]);
  expect(await ctx.evaluation.list(other.id, user.id)).toEqual([]);
  // Simulate losing a job after its result checkpoint but before terminal status.
  await ctx.db.run("UPDATE evaluation_runs SET status='running' WHERE id=?", [
    run.id,
  ]);
  await ctx.db.run(
    "UPDATE jobs SET status='queued',finished_at=NULL WHERE id=?",
    [result.job_id],
  );
  for (let i = 0; i < 100; i++) {
    await ctx.jobs.tick();
    if (
      (await ctx.evaluation.list(tenant.id, user.id))[0]?.status === "succeeded"
    )
      break;
    await new Promise((r) => setTimeout(r, 30));
  }
  expect((await ctx.evaluation.list(tenant.id, user.id))[0]?.status).toBe(
    "succeeded",
  );
  expect(fakeAnswer).toHaveBeenCalledTimes(2);
});
