import { afterEach, it, expect, vi } from "vitest";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { classify } from "../../apps/server/src/modules/orchestration/classify";
import {
  allocate,
  rerank,
} from "../../apps/server/src/modules/orchestration/context";
import {
  profiles,
  runtimeStamp,
} from "../../apps/server/src/modules/orchestration/profiles";
import {
  rank,
  schema,
} from "../../apps/server/src/modules/orchestration/policy";
import { validate } from "../../apps/server/src/modules/orchestration";
import { planTools } from "../../apps/server/src/modules/orchestration/tools";
const clean: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const f of clean.splice(0).reverse()) await f();
});
async function fixture() {
  const env = await testContext({ NXLLM_RAM_BUDGET_MB: "3072" });
  clean.push(env.cleanup);
  const { ctx } = env,
    t = (await ctx.tenants.create("Adaptive")).id;
  const user = async (username: string) =>
    (
      await ctx.identity.createUser({
        username,
        displayName: "Tester",
        password: "fixture password only",
        platformRole: "owner",
      })
    ).id;
  const u = await user("tester"),
    app = await buildServer(ctx);
  clean.push(() => app.close());
  const auth = async (id: string) => ({
    cookies: {
      nxllm_session: (
        await ctx.identity.createSession(id, t, {
          mfa: false,
          ip: null,
          userAgent: null,
        })
      ).token,
    },
    headers: { "x-nexus-llm": "studio" },
  });
  const access = await auth(u);
  const path = "/api/studio/routing";
  const post = (
    suffix: string,
    payload: Record<string, unknown>,
    login = access,
  ) => app.inject({ method: "POST", url: path + suffix, payload, ...login });
  const inspect = async () => {
    const response = await app.inject({ url: path + "/inspect", ...access });
    expect(response.statusCode, response.body).toBe(200);
    return response.json();
  };
  const conv = await ctx.chat.createConversation(t, u, {});
  const send = async (content: string, extra = {}) => {
    const events = [];
    for await (const e of ctx.chat.studioSend({
      tenantId: t,
      userId: u,
      conversationId: conv.id,
      content,
      agentConfig: null,
      signal: AbortSignal.timeout(8000),
      ...extra,
    }))
      events.push(e);
    return events.at(-1)?.data as any;
  };
  const models = async () => {
    vi.spyOn(ctx.engine.runtime, "serverPath").mockReturnValue(
      process.execPath,
    );
    for (const [id, size] of [
      ["small", 50],
      ["large", 500],
    ] as const) {
      const file = join(env.dir, id + ".gguf"),
        octets = Buffer.alloc(size, 29);
      writeFileSync(file, octets);
      await ctx.db.run(
        "INSERT INTO models(id,name,kind,file_path,file_size,sha256,created_at) VALUES(?,?,?,?,?,?,?)",
        [
          id,
          id,
          "chat",
          file,
          size,
          createHash("sha256").update(octets).digest("hex"),
          new Date().toISOString(),
        ],
      );
    }
  };
  const stream = (...answers: (string | {partial:string})[]) => {
    const acquire = vi.spyOn(ctx.engine.pool, "acquire").mockImplementation(
      async (m) =>
        ({
          ctxPerSlot: 8192,
          baseUrl: "http://127.0.0.1",
          workerId: m.id,
          apiKey: "test",
          release: vi.fn(),
        }) as any,
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => {
          const answer = answers.shift() ?? "ok";
          return new Response(
            "data: " +
              JSON.stringify({
                choices: [
                  {
                    delta: { content: typeof answer==="string"?answer:answer.partial },
                    finish_reason: typeof answer==="string"?"stop":"length",
                  },
                ],
                usage:{prompt_tokens:12,completion_tokens:4,total_tokens:16},
              }) +
              "\n\n",
          );
        },
      ),
    );
    return acquire;
  };
  return {
    ctx,
    app,
    conv,
    t,
    u,
    send,
    user,
    inspect,
    auth,
    post,
    models,
    stream,
    access,
    path,
  };
}
it("records linked calculations, isolates owners, replays offline and cascades deletions", async () => {
  const { ctx, app, send, user, inspect, auth, post, conv, path, access } =
    await fixture();
  expect((await app.inject({ url: path })).statusCode).toBe(401);
  expect(
    (
      await app.inject({
        url: path,
        method: "POST",
        cookies: access.cookies,
        payload: {},
      })
    ).statusCode,
  ).toBe(403);
  const d = await send("Calculate 12 * 4 then add 6 then divide it by 2");
  expect(d.execution.verification).toBe("calculated");
  const id = "/" + d.execution.id;
  const data = await inspect();
  expect(data.history).toHaveLength(1);
  expect(data.stats[0].verified).toBe(1);
  expect(JSON.stringify(data.history)).not.toContain("12 * 4");
  expect(
    data.tools.some((x: any) => x.id === "calculate" && x.completionRate === 1),
  ).toBe(true);
  const other = await auth(await user("another"));
  expect(
    (await post(id + "/feedback", { feedback: "approval" }, other)).statusCode,
  ).toBe(404);
  expect((await post(id + "/replay", {}, other)).statusCode).toBe(404);
  expect(
    (await post(id + "/feedback", { feedback: "correction" })).statusCode,
  ).toBe(200);
  expect(
    (await post(id + "/replay", { blocked: ["calculate"] })).json()
      .blockedTools,
  ).toEqual(["calculate"]);
  expect(await ctx.db.all("SELECT * FROM skill_runs")).toHaveLength(3);
  await ctx.db.run("DELETE FROM conversations WHERE id=?", [conv.id]);
  expect((await inspect()).history).toHaveLength(0);
});
it("respects explicit tool, block list, research denial, unavailable inputs and history opt-out", async () => {
  const { ctx, post, send, inspect } = await fixture();
  expect(
    (await post("", { blocked: ["calculate"], history: false })).statusCode,
  ).toBe(200);
  expect((await send("19+3")).status).toBe("needs_review");
  expect(
    (await send("Search the web for news", { allowResearch: false })).status,
  ).toBe("needs_review");
  expect((await send("Describe this image")).status).toBe("needs_review");
  expect(
    (
      await send("Calculate", {
        skill: { id: "calculate", input: { expression: "19+3" } },
      })
    ).execution.verification,
  ).toBe("calculated");
  expect((await inspect()).history).toHaveLength(0);
  expect(await ctx.db.all("SELECT * FROM skill_runs")).toHaveLength(1);
});
it("runs an explicitly requested inline test through the existing isolated JS runner", async () => {
  const { send } = await fixture();
  const done = await send(
    'Run these tests\n```js\nconst {test,assert}=require("nexus:test");test("sum",()=>assert.equal(2+2,4))\n```',
  );
  expect(done.execution.verification).toBe("tests passed");
});
it("matches explicit rates in a real document and table by ID using minor units", async () => {
  const { ctx, t, u, conv, send } = await fixture();
  await ctx.attachments.add(
    t,
    u,
    conv.id,
    "terms.txt",
    Buffer.from("Contract ID A12 payment rate USD 14.37"),
  );
  await ctx.attachments.add(
    t,
    u,
    conv.id,
    "rates.csv",
    Buffer.from("Contract ID,Currency,Payment Rate\nA12,USD,15.20"),
  );
  const done = await send(
    "Compare contract payment rates with Excel and find discrepancies",
  );
  expect(done.execution.verification).toBe("matched amounts");
  expect(done.citations).toHaveLength(2);
  expect((await ctx.chat.messages(t, conv.id)).at(-1)?.content).toContain(
    "difference 0.83",
  );
});
it("uses real workbook and document skills and rejects invented figures before delivering a partial", async () => {
  const { ctx, t, u, conv, models, stream, send } = await fixture();
  await models();
  stream("The amount is 88888", "The amount is 99999");
  await ctx.attachments.add(
    t,
    u,
    conv.id,
    "terms.txt",
    Buffer.from("Payment rate is USD 47."),
  );
  await ctx.attachments.add(
    t,
    u,
    conv.id,
    "last.csv",
    Buffer.from("Payment,Period\n40,August\n50,July"),
  );
  const done = await send(
    "Compare the contract payment rates with the Excel totals and check discrepancies",
  );
  expect(done.execution.tools.sort()).toEqual(["data", "documents"]);
  expect(done.execution.outcome).toBe("partial");
  const result = (await ctx.chat.messages(t, conv.id)).at(-1)!;
  expect(result.content).not.toMatch(/88888|99999/);
  expect(result.content).toContain("Only the table");
});
it("switches after admission failure, keeps pins and never retries an aborted request", async () => {
  const { ctx, send, models, stream, post } = await fixture();
  await models();
  const acquire = stream("Hello");
  acquire.mockRejectedValueOnce(Error("load failure"));
  const done = await send("hello");
  expect(done.execution.model).toBe("large");
  expect(done.execution.fallbacks).toHaveLength(1);
  expect(acquire).toHaveBeenCalledTimes(2);
  acquire.mockRejectedValueOnce(Error("pin failure"));
  await expect(send("hello", { modelId: "small" })).rejects.toThrow(
    "pin failure",
  );
  expect(acquire).toHaveBeenCalledTimes(3);
  await expect(
    send("hello", { signal: AbortSignal.abort() }),
  ).rejects.toThrow();
  await post("", { memoryMB: 1 });
  await expect(send("hello")).rejects.toThrow(/fits/);
  expect(acquire).toHaveBeenCalledTimes(3);
  expect(
    await ctx.db.all("SELECT * FROM routing_decisions WHERE outcome='failed'"),
  ).toHaveLength(2);
  expect(
    await ctx.db.all(
      "SELECT * FROM routing_decisions WHERE outcome='cancelled'",
    ),
  ).toHaveLength(1);
});
it("resumes personal Studio text and saves one reply with cumulative usage", async () => {
  const {ctx,t,conv,models,stream,send}=await fixture();
  await models();
  stream({partial:"The first piece is "},{partial:"a second part "},"and the end.");
  const done=await send("Explain how a file is stored.",{modelId:"small"});
  expect(done.status, JSON.stringify(done)).toBe("complete");
  expect(done.usage).toMatchObject({prompt_tokens:36,completion_tokens:12,total_tokens:48});
  const messages=await ctx.chat.messages(t,conv.id);
  expect(messages.filter(m=>m.role==="assistant").map(m=>m.content)).toEqual(["The first piece is a second part and the end."]);
});

it("keeps default API behavior until publication and scopes adaptive selection, validates JSON and preserves editor isolation", async () => {
  const { ctx, app, t, u, models, stream } = await fixture();
  await models();
  const a = await ctx.agents.create(
    t,
    {
      name: "Router demo",
      config: { modelId: "small", tools: ["vscode", "calculate"] },
    },
    u,
  );
  await ctx.agents.publish(t, a.id, "First", u);
  const { key } = await ctx.apiKeys.create({
    tenantId: t,
    createdBy: u,
    name: "Fixture",
    scopes: ["agents.invoke"],
    agentIds: [a.id],
  });
  const ask = (q: string, extra = {}) =>
    app.inject({
      method: "POST",
      url: "/agents/" + a.slug + "/v1/chat/completions",
      headers: { authorization: "Bearer " + key },
      payload: {
        nexus_routing: "deep",
        messages: [{ role: "user", content: q }],
        ...extra,
      },
    });
  const config = { adaptiveModels: ["large"] };
  await ctx.agents.update(t, a.id, { config }, u);
  expect((await ask("13+8")).json().nexus.execution).toBeUndefined();
  await ctx.agents.publish(t, a.id, "Opt in", u);
  expect((await ask("13+8")).json().nexus.execution.verification).toBe(
    "calculated",
  );
  const acquire = stream("{}", '{"files":[]}', "ok",{partial:'{"content":"begin'});
  const response = await ask("13+8", {
    nexus_editor: "selection",
    response_format: {
      type: "json_schema",
      json_schema: { schema: { type: "object", required: ["files"] } },
    },
  });
  expect(response.statusCode, response.body).toBe(200);
  expect(response.json().choices[0].message.content).toBe('{"files":[]}');
  expect(response.json().nexus.execution.fallbacks).toHaveLength(1);
  expect(acquire.mock.calls[0]![0].id).toBe("large");
  expect((await ask("hello", { stream: true })).body).toContain('"execution"');
  const piece=await ask("Generate the app file",{
    stream:true,nexus_editor:"selection",
    response_format:{type:"json_schema",json_schema:{name:"workspace",schema:{type:"object",required:["content"]}}}
  });
  expect(piece.body).toContain('"finish_reason":"length"');
  expect(piece.body).toContain("begin");
  expect(
    (await ask("hello", { nexus_routing: "manual" })).json().nexus.execution
      .model,
  ).toBe("small");
  expect(
    (await ask("Search the web for news")).json().nexus.execution.tools,
  ).toEqual([]);
});

it("uses comparable owner-only raw Phase 1 results and discards stale runtime/parameter comparisons", async () => {
  const { ctx, t, u, models, user } = await fixture();
  await models();
  const all = await ctx.models.list(),
    now = new Date().toISOString();
  const cases = Array.from({ length: 10 }, (_, i) => ({
    category: "Logical reasoning",
    subcategory: "family" + i,
    method: "number",
  }));
  const suite = await ctx.evaluation.addSuite(
    t,
    u,
    "private",
    cases.map((_, i) => ({
      prompt: "Return " + i,
      expected: String(i),
      rule: "number",
    })),
  );
  const targets = all.map((m) => ({
    modelId: m.id,
    identity: { sha256: m.sha256, fileSize: m.fileSize },
    mode: "raw",
    tools: [],
    temperature: 0.5,
    maxTokens: 1024,
    topP: 1,
  }));
  await ctx.db.run("UPDATE evaluation_suites SET cases=? WHERE id=?", [
    JSON.stringify(cases),
    suite.id,
  ]);
  await ctx.db.run(
    "INSERT INTO evaluation_runs(id,tenant_id,created_by,suite_id,targets,status,lab_config,created_at,updated_at) VALUES(?,?,?,?,?,'succeeded','{}',?,?)",
    ["r", t, u, suite.id, JSON.stringify(targets), now, now],
  );
  for (const [target, m] of all.entries()) {
    const plan = (await ctx.engine.pool.preview(ctx.models.workerModel(m)))
      .plan!;
    for (const [index] of cases.entries()) {
      const payload = {
        target,
        index,
        trial: 0,
        attempt: 1,
        score: m.id === "small" ? 1 : 0,
        evidence: {},
        latencyMs: 100,
        outcome: "passed",
        trace: {
          runtime: await runtimeStamp(ctx.engine),
          contextLength: plan.ctxPerSlot,
          threads: plan.threads,
          slots: plan.slots,
          maxTokens: 1024,
          temperature: 0.5,
        },
      };
      await ctx.db.run(
        "INSERT INTO evaluation_observations VALUES(?,?,?,?,?,?,?)",
        ["r", target, index, 0, 1, JSON.stringify(payload), now],
      );
    }
  }
  const task = classify("Solve this logic puzzle");
  const get = async (owner: string, temp = 0.5) =>
    rank(
      task,
      (
        await profiles(ctx, t, owner, AbortSignal.timeout(5000), {
          task,
          limits: {
            temperature: temp,
            topP: 1,
            maxTokens: 1024,
            minimum: 30,
            structured: false,
            thinking: false,
          },
        })
      ).map((m) => m.candidate),
      schema.parse({ mode: "deep" }),
    );
  const evidence = await get(u);
  expect(evidence.measured).toBe(true);
  expect(evidence.scores[0]?.id).toBe("small");
  expect((await get(await user("another"))).measured).toBe(false);
  expect((await get(u, 0.3)).measured).toBe(false);
  await ctx.db.run(
    "UPDATE evaluation_observations SET payload=replace(payload,'runtime','oldRuntime')",
  );
  await ctx.db.run("UPDATE evaluation_runs SET updated_at='2027-01-01'");
  expect((await get(u)).measured).toBe(false);
});
it("recognizes multi-part requests and referenced objectives without carrying tool authority", () => {
  const t = classify(
    "Read these contracts, extract their payment rates, compare them against last month's Excel file, identify discrepancies and prepare an executive summary.",
  );
  expect(t.level).toBe(5);
  expect(t.capabilities).toEqual(
    expect.arrayContaining([
      "contract",
      "document",
      "spreadsheet",
      "numeric verification",
      "structured extraction",
      "communication",
    ]),
  );
  for (const q of [
    "Do the same for November.",
    "Compare it with last year.",
    "Make that into a PDF.",
    "Explain the second issue.",
    "Now calculate it using the other assumption.",
    "طب قارنهم بالسنة اللي فاتت.",
  ]) {
    const follow = classify(q, ["Research the contract online"]);
    expect(follow.labels).toContain("contract");
    expect(planTools(follow, q, [])).not.toContain("research");
  }
  expect(classify("Hello").level).toBe(1);
  expect(classify("Calculate 2+2").level).toBe(2);
  expect(classify("Write a Python script").level).toBe(3);
  expect(classify("Prove this theorem").level).toBe(4);
  expect(classify("explain photosynthesis").labels).not.toContain("image");
  expect(
    validate('{"value":0}', {
      type: "json_schema",
      json_schema: { schema: { required: ["value"] } },
    }),
  ).toBe(true);
  expect(validate("false", { type: "json_object" })).toBe(false);
});
it("keeps constraints, numbers and protected roles or reports overflow", () => {
  const turns = [
    {
      role: "user" as const,
      content: "Only use Mira's price of 14 USD on May 1.",
    },
    { role: "assistant" as const, content: "stale ".repeat(1000) },
    { role: "user" as const, content: "Compare it" },
  ];
  expect(allocate([], turns, 80, "Compare it").messages).toEqual([
    turns[0],
    turns[2],
  ]);
  expect(() => allocate([], turns, 5, "Compare it")).toThrow(/Essential/);
  const hit: any = {
    text: "old",
    title: "document",
    kbId: "attachment",
    documentId: "d",
  };
  expect(
    rerank([hit, hit, { ...hit, text: "new cost" }], "cost").map((h) => h.text),
  ).toEqual(["new cost", "old"]);
});

it("accepts equivalent models and changes priorities without giving one-sided evidence a quality bonus", () => {
  const cheap = {
    id: "A",
    name: "A",
    sha: null,
    bytes: 1048576,
    active: 10,
    context: 4096,
    warm: true,
    busy: 0,
    loadMs: null,
    metric: null,
  };
  const equivalent = { ...cheap, id: "B", name: "B" };
  const task = classify("Help me choose");
  const tied = rank(task, [equivalent, cheap], schema.parse({}));
  expect(tied.scores[0]?.score).toBe(tied.scores[1]?.score);
  expect(["A", "B"]).toContain(tied.scores[0]?.id);
  const larger = {
    ...equivalent,
    bytes: 5242880,
    active: 80,
    warm: false,
    metric: {
      run: "single",
      families: 20,
      n: 100,
      lower: 0.8,
      completion: 1,
      latency: 50,
      adherence: null,
      citations: null,
    },
  };
  for (const [mode, expected] of [
    ["fast", "A"],
    ["deep", "B"],
  ]) {
    const result = rank(task, [larger, cheap], schema.parse({ mode }));
    expect(result.measured).toBe(false);
    expect(result.scores[0]?.id).toBe(expected);
  }
  expect(
    rank(
      task,
      [larger, cheap],
      schema.parse({ mode: "deep", memoryMB: 1 }),
    ).scores.map((x) => x.id),
  ).toEqual(["A"]);
});
