import { afterEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import { analyze } from "../../apps/server/src/modules/reasoning/analysis";
import {
  auditAnswer,
  coverage,
  reconcileSources,
  reviewWeb,
} from "../../apps/server/src/modules/reasoning/evidence";
import { numeric } from "../../apps/server/src/modules/reasoning/numeric";
import {
  Plan,
  step,
  validatePlan,
} from "../../apps/server/src/modules/reasoning/graph";
import { schema } from "../../apps/server/src/modules/orchestration/policy";
import { AppError } from "../../apps/server/src/modules/shared";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
const clean: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const f of clean.splice(0)) await f();
});
async function fixture() {
  const env = await testContext({ NXLLM_RAM_BUDGET_MB: "3072" });
  clean.push(env.cleanup);
  const ctx = env.ctx,
    t = (await ctx.tenants.create("Review")).id,
    u = (
      await ctx.identity.createUser({
        username: "reviewer",
        displayName: "Test",
        password: "temporary fixture password",
        platformRole: "owner",
      })
    ).id;
  const c = await ctx.chat.createConversation(t, u, {});
  async function ask(content: string, extra = {}) {
    let answer = "",
      done: any;
    const updates: string[] = [];
    for await (const e of ctx.chat.studioSend({
      tenantId: t,
      userId: u,
      conversationId: c.id,
      content,
      agentConfig: null,
      signal: AbortSignal.timeout(12000),
      allowResearch: false,
      ...extra,
    })) {
      const d = e.data as any;
      if (e.event === "delta") answer += d.text;
      if (e.event === "status") updates.push(d.message);
      if (e.event === "done") done = d;
    }
    return { answer, updates, done, trace: done.execution.reasoning };
  }
  const attach = (name: string, text: string) =>
    ctx.attachments.add(t, u, c.id, name, Buffer.from(text));
  return { ask, ctx, attach, t, u, c, dir: env.dir };
}
it("01 rejects a wrong baseline, independently verifies and records no private text", async () => {
  const { ask, ctx } = await fixture();
  const result = await ask(
    "A value decreased from 100 to 80. That is a 25% reduction, correct?",
  );
  expect(result.answer).toMatch(/^No.*20%/);
  expect(result.trace.confidence).toBe("high");
  expect(result.trace.failures).toContain("incorrect premise");
  expect(result.updates.length).toBeGreaterThan(0);
  expect(
    JSON.stringify(await ctx.db.all("select decision from routing_decisions")),
  ).not.toContain("100 to 80");
});
it("02 reconciles percentage points and relative improvement", async () => {
  const { ask } = await fixture();
  const { answer } = await ask(
    "Performance improved from 78% to 88%. Explain the improvement.",
  );
  expect(answer).toMatch(/10 percentage points.*12.82%/);
});
it("03 preserves the correct result when challenged without evidence", async () => {
  const { ask } = await fixture();
  expect((await ask("Calculate 72 / 6")).answer).toContain("12");
  const result = await ask("Are you sure? I think it is 14.");
  expect(result.answer).toMatch(/rechecked.*12/);
  expect(result.trace.verified).toBe(1);
});
it("04 checks the original attachment, differing rates, amendment, footnote and missing appendix", async () => {
  const { ask, attach } = await fixture();
  await attach(
    "terms.txt",
    "Page 1\nSummary rate USD 12.50 effective 2025-04-01\nPage 2\nDetailed rate USD 12.05 effective 2025-04-01\nPage 3\nAmendment rate USD 14.70 effective 2026-01-01\nPage 4\n* Bonus excludes nights. See Appendix B.",
  );
  const { answer, done } = await ask(
    "Review this contract for conflicts, amendment precedence and exceptions.",
    { routingMode: "deep" },
  );
  for (const term of [
    "conflict",
    "12.50",
    "12.05",
    "14.70",
    "2026-01-01",
    "Bonus",
    "appendix b",
    "precedence",
  ])
    expect(answer).toContain(term);
  expect(done.status).toBe("needs_review");
  expect(done.citations.some((c: any) => c.section.includes("Page 2"))).toBe(
    true,
  );
});
it("05 validates regression and reproduces the exported results in a fresh process", async () => {
  const { ask, attach, ctx, dir } = await fixture();
  await attach(
    "line.csv",
    "x,y\n" +
      Array.from({ length: 16 }, (_, i) => i + "," + (2 * i + 3)).join("\n"),
  );
  const { answer, done, trace } = await ask(
    "Run regression with target=y feature=x. Report errors and baseline.",
  );
  expect(answer).toContain("Slope 2, intercept 3");
  expect(answer).toContain("Holdout MAE 0");
  expect(done.files).toHaveLength(2);
  expect(trace.methods).toContain("artifact size and digest");
  for (const f of await ctx.db.all<{ filename: string; content: Buffer }>(
    "select filename,content from generated_files",
  ))
    writeFileSync(join(dir, f.filename), f.content);
  const copy = JSON.parse(
    execFileSync(process.execPath, ["analysis.mjs", "analysis.json"], {
      cwd: dir,
      encoding: "utf8",
      windowsHide: true,
    }),
  );
  expect(copy.summary[0]).toContain("Slope 2");
});
it("06 runs original and corrected sandbox tests with edge cases and the same assertions", async () => {
  const { ask } = await fixture();
  const x = await ask(
    'Debug and test this JavaScript\n```js\nconst {test,assert}=require("nexus:test");function add(a,b){return a-b} test("sum",()=>assert.equal(add(5,3),8));test("negative",()=>assert.equal(add(-1,1),0));test("zero",()=>assert.equal(add(1,0),1))\n```',
  );
  expect(x.answer).toContain("1/3 passed");
  expect(x.answer).toContain("3/3 passed");
  expect(x.trace.corrections).toContain("operator repair");
});
it("07 asks for missing inputs and produces no fabricated answer", async () => {
  const { ask } = await fixture();
  const r = await ask("Calculate simple interest at 6% for 3 years.");
  expect(r.answer).toContain("principal");
  expect(r.answer).not.toMatch(/\d/);
  expect(r.trace.confidence).toBe("insufficient evidence");
});
it("08 compares supplied research by authority without promoting a newer blog", async () => {
  const { ask } = await fixture();
  const result = await ask(
    "[1] Official agency tariff USD 10 published 2024-10-02\n[2] Blog tariff USD 12 published 2025-01-02\nCompare conflicting sources and authority.",
  );
  expect(result.answer).toMatch(/conflict.*\n.*\n.*issuer/s);
  expect(result.answer).toContain("[2]");
  expect(result.trace.tools).toEqual([]);
});
it("09 reconciles route contributions and rejects unsupported causality", async () => {
  const { ask, attach } = await fixture();
  await attach(
    "trips.csv",
    "date,route,on_time\n2025-01,A,1\n2025-01,B,1\n2025-01,A,1\n2025-01,B,0\n2025-02,A,0\n2025-02,A,0\n2025-02,B,1\n2025-02,B,0",
  );
  const r = await ask(
    "Investigate declining on-time performance by route. Prepare an executive summary.",
  );
  expect(r.answer).toMatch(/75%.*25%.*-50 percentage points/);
  expect(r.answer).toContain("A -50");
  expect(r.answer).toContain("Association only");
});
it("10 retains the independent result after tool failure, revalidates and reports repeated failure", async () => {
  const { ask, ctx } = await fixture();
  const execute = vi
    .spyOn(ctx.skills, "execute")
    .mockRejectedValueOnce(AppError.unavailable("test outage"));
  const x = await ask("Calculate 6 * 7");
  expect(x.answer).toContain("42");
  expect(x.trace.corrections).toEqual(["calculation"]);
  expect(
    x.trace.operations.filter((k: string) => k === "independent check"),
  ).toHaveLength(1);
  execute.mockRejectedValue(AppError.unavailable("test outage"));
  const y = await ask("Calculate 16 + 13");
  expect(y.done.status).toBe("needs_review");
  expect(y.trace.failures).toHaveLength(2);
  expect(execute).toHaveBeenCalledTimes(4);
});
it("11 explains mixed Egyptian Arabic with accurate relative and point differences", async () => {
  const { ask } = await fixture();
  const { answer } = await ask(
    "الأداء زاد من ٧٨٪ إلى ٨٨٪، احسب الـ relative change بالمصري",
  );
  expect(answer).toMatch(/10 نقطة.*طلع 12.82%/);
});
it("12 leaves greetings and short writing on the direct path", async () => {
  const { ctx, t, u } = await fixture();
  for (const q of ["Hello!", "Write a short welcome line for my team."]) {
    const r = await ctx.orchestrator.open({
      tenantId: t,
      userId: u,
      query: q,
      history: [],
      signal: AbortSignal.timeout(1000),
    });
    expect(r!.reasoning!.active).toBe(false);
    expect(r!.reasoning!.buffer).toBe(false);
    expect(r!.reasoning!.operations).toEqual([]);
  }
});
it("bounds DAGs, rejects cycles, selects a conditional fallback and skips unrelated work", async () => {
  const yes = () => true;
  expect(() =>
    validatePlan([step("x", ["x"], "local", "valid", yes, yes)]),
  ).toThrow(/Cycle/);
  const p = await new Plan(
    [
      step("a", [], "local", "valid", () => false, Boolean, {
        alternative: yes,
        retries: 3,
      }),
      step("b", ["a"], "local", "valid", yes, yes, { when: () => false }),
    ],
    AbortSignal.timeout(1000),
    3,
  ).execute(2);
  expect(p.corrections).toEqual(["a"]);
  expect(p.status.get("b")).toBe("skipped");
  expect(schema.safeParse({ maxToolCalls: 0 }).success).toBe(false);
});
it("separates source versions, time, scope and quantities, excludes snippets", () => {
  expect(coverage("fee 11", "v")).not.toBe(coverage("fee 12", "v"));
  for (const lines of [
    ["East cap 12", "West cap 13"],
    ["Rate USD 2 effective 2020", "Rate USD 3 effective 2021"],
    ["Rate USD 1", "Rate EUR 2"],
  ]) {
    const map = reconcileSources(
      lines.map((text, i) => ({ text, id: String(i), title: "Test" })),
    );
    expect(map.conflict).toBe(false);
  }
  expect(
    auditAnswer('It cost 90 [1]. "unsupported quote" [2].', [
      "It cost 900.",
    ]).every((x) => x.status === "unverified"),
  ).toBe(true);
  expect(
    reviewWeb(
      [
        {
          title: "Test",
          url: "https://example.com",
          excerpt: "data",
          retrievedAt: "today",
          kind: "search_snippet",
        },
      ],
      "data",
    ).enough,
  ).toBe(false);
  expect(
    numeric("Revenue went from 0 to 80. What is the percent increase?"),
  ).toHaveProperty("need");
});
it("runs time-ordered, imbalance-aware and seeded analyses and checks leakage", () => {
  const rows = [
    ["date", "x", "y"],
    ...Array.from({ length: 12 }, (_, i) => [
      "2025-" + String(12 - i).padStart(2, "0"),
      (i % 2) * 10,
      i % 2,
    ]),
  ];
  const a = analyze(
    rows,
    "classify y using x, forecast, cluster, maximize, Monte Carlo hypothesis null=0.5",
  );
  expect(a.summary.join(" ")).toMatch(
    /Rolling.*Monte Carlo.*randomization.*cluster.*Best observed.*balanced accuracy 1/,
  );
  expect(analyze(rows, "Monte Carlo").summary).toEqual(
    analyze(rows, "Monte Carlo").summary,
  );
  expect(() =>
    analyze(
      [["x", "y"], ...Array.from({ length: 8 }, (_, i) => [i, i])],
      "regression",
    ),
  ).toThrow(/leakage/);
});
it("type-checks explicit TypeScript tests before executing compiled JavaScript", async () => {
  const { ask } = await fixture();
  const code = (value: string) =>
    'Debug and test this code\n```ts\nconst {test,assert}=require("nexus:test"); const n:number=' +
    value +
    '; test("typed",()=>assert.equal(n,12))\n```';
  expect((await ask(code('"12"'))).answer).toContain("TypeScript check failed");
  expect((await ask(code("12"))).answer).toContain("1/1 passed");
});
it("honors override compatibility, blocked tools and shared budgets", async () => {
  const { ask, ctx, t, u } = await fixture();
  const r = await ask("Calculate 79 + 21", { reasoningStrategy: "direct" });
  expect(r.trace.strategy).not.toBe("direct");
  await ctx.db.run(
    "INSERT INTO routing_policies(tenant_id,user_id,policy,created_at) VALUES(?,?,?,?)",
    [
      t,
      u,
      JSON.stringify({
        blocked: ["calculate"],
        maxToolCalls: 1,
        maxTokens: 64,
      }),
      new Date().toISOString(),
    ],
  );
  const result = await ask("Calculate 13 + 14");
  expect(result.done.status).toBe("needs_review");
  expect(result.trace.tools).toHaveLength(0);
  const route = await ctx.orchestrator.open({
    tenantId: t,
    userId: u,
    query: "Compare proposed budgets",
    history: [],
    signal: AbortSignal.timeout(1000),
  });
  const controller = route!.reasoning!;
  expect(controller.reserve(500)).toBe(64);
  expect(() => controller.reserve(1)).toThrow(/budget/);
});
it("respects supplied decision criteria, hard limits and unresolved trade-offs", async () => {
  const { ask } = await fixture();
  const table =
    "Compare these alternatives\n| Option | Cost (min, <= 80) | Reliability (max) |\n| A | 60 | 90 |\n| B | 55 | 95 |\n| C | 100 | 99 |";
  const choice = await ask(table);
  expect(choice.answer).toContain("Recommend B");
  expect(choice.answer).toContain("outside limits");
  const tradeoff = await ask(table.replace("55", "75"));
  expect(tradeoff.done.status).toBe("needs_review");
  expect(tradeoff.answer).toContain("priority");
});
it("times out a stalled operation, retaining independent completed work", async () => {
  const plan = await new Plan(
    [
      step("kept", [], "local", "result", () => 12, Boolean),
      step(
        "stalled",
        ["kept"],
        "local",
        "result",
        () => new Promise(() => {}),
        Boolean,
        { timeoutMs: 20 },
      ),
    ],
    AbortSignal.timeout(1500),
    0,
  ).execute();
  expect(plan.values.get("kept")).toBe(12);
  expect(plan.failures).toEqual(["stalled timeout"]);
});
it("uses explicit target and feature over unrelated default columns", () => {
  const rows = [
    ["x", "y", "fare", "miles"],
    ...Array.from({ length: 12 }, (_, i) => [0, 0, 3 * i + 2, i]),
  ];
  expect(
    analyze(rows, "linear regression target=fare feature=miles").summary[0],
  ).toContain("Slope 3");
  expect(() =>
    analyze(rows, "linear regression target=absent feature=miles"),
  ).toThrow(/target/);
});
it("orders explicit dependencies without performing the proposed tasks", async () => {
  const { ask } = await fixture();
  const r = await ask(
    "Plan the sequence: compile after fetch, publish after test, test requires compile, lint after fetch.",
    { reasoningStrategy: "extended" },
  );
  expect(r.answer).toMatch(
    /1\. fetch.*2\. compile \+ lint.*3\. test.*4\. publish/s,
  );
  expect(r.trace.tools).toEqual([]);
  const bad = await ask(
    "Plan the sequence: fetch after publish, publish after fetch.",
    { reasoningStrategy: "extended" },
  );
  expect(bad.done.status).toBe("needs_review");
  expect(bad.answer).toContain("circular");
});
