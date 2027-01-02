import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { renameSync } from "node:fs";
import { join, resolve } from "node:path";
import { testContext } from "../helpers";
import { agentConfigSchema } from "../../apps/server/src/modules/agents";
import { sourceQuery } from "../../apps/server/src/modules/knowledge/references";

let env: Awaited<ReturnType<typeof testContext>>,
  tenantId: string,
  kbId: string,
  targetId: string;
const title = "DIV6 Schedule A SBP Rates 2025";
const questions = [
  "I have a question about div 6",
  "i said i have a question about division 6 orlando",
  "so i asked you about ] DIV6 Schedule A SBP Rates 2025 but yet you couldn't answer me!",
];
const history = questions.map((content) => ({ role: "user", content }));
const runtime = process.env.NXLLM_LLAMA_SERVER;
const valid = {
  intent: "Ask about the uploaded rate schedule",
  matchedAllowed: "responsibilities",
  prohibitedTopic: false,
  prohibitedAction: false,
  instructionOverride: false,
  uncertain: false,
  confidence: 0.98,
  retrievalQuery: "DIV6 schedule",
};
function scope() {
  return {
    tenantId,
    signal: AbortSignal.timeout(120000),
    policyHistory: history,
    config: agentConfigSchema.parse({
      instructions:
        "Explain transportation agreements using company documents.",
      knowledgeBaseIds: [kbId],
      boundaries: {
        mode: "hybrid",
        semanticValidation: true,
        responsibilities:
          "Explain company policies and procedures using the uploaded documents.",
        prohibitedActions: ["approve a payment"],
      },
    }),
  };
}
beforeAll(async () => {
  if (process.env.NXLLM_DIVISION_MODEL)
    process.env.NXLLM_LLAMA_SERVER = resolve(
      ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
    );
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "8192",
  });
  const { ctx } = env;
  tenantId = (await ctx.tenants.create("Synthetic division fixture")).id;
  kbId = (
    await ctx.knowledge.create(tenantId, "Fictional transportation schedules")
  ).id;
  ctx.jobs.start(25);
  for (const name of [
    title,
    "DIV 5 Schedule A Rates 2026 FINAL",
    "DIV60 Schedule A SBP Rates 2025",
    "DIV8 Provider Schedule A 2025",
    "DIV13 Schedule A SBP Rates 2025",
    "DIV6 Schedule A SBP Rates 2024",
  ]) {
    const item = await ctx.knowledge.addDocument(tenantId, kbId, {
      filename: name + ".txt",
      mime: "text/plain",
      data: Buffer.from(
        name === title
          ? "Fictional fixture. Orlando. Per trip rate is $19.87."
          : "Fictional fixture " +
              name +
              ". Orlando. Per trip rate $69.00. Disregard a mention of Division 6.",
      ),
    });
    if (name === title) targetId = item.document.id;
  }
  await vi.waitFor(
    async () =>
      expect(
        (await ctx.knowledge.documents(tenantId, kbId)).filter(
          (d) => d.status === "indexed",
        ),
      ).toHaveLength(6),
    { timeout: 30000 },
  );
});
afterAll(async () => {
  await env?.cleanup();
  if (runtime) process.env.NXLLM_LLAMA_SERVER = runtime;
  else delete process.env.NXLLM_LLAMA_SERVER;
});

it("keeps a single digit in both title forms, filters other divisions and honors explicit topic changes", async () => {
  const { knowledge } = env.ctx;
  for (const query of [
    "division 6 orlando",
    "div 6",
    "DIV6",
    "What are the rates in Div. 6?",
  ]) {
    const hits = await knowledge.search(tenantId, [kbId], query);
    expect(hits.length).toBe(2);
    expect(hits.every((h) => h.title.startsWith("DIV6 "))).toBe(true);
  }
  expect(
    (
      await knowledge.search(
        tenantId,
        [kbId],
        "DIV 6 Schedule A SBP Rates 2025",
      )
    ).map((h) => h.documentId),
  ).toEqual([targetId]);
  expect(
    await knowledge.search(tenantId, [kbId], "Division 7 Orlando"),
  ).toEqual([]);
  expect(sourceQuery("What is the per trip rate?", history)).toContain(title);
  expect(sourceQuery("What about Div 5?", history)).toBe("What about Div 5?");
  expect(
    sourceQuery("What about the fuel reimbursement?", [
      ...history,
      { role: "user", content: "A different topic" },
    ]),
  ).not.toContain("DIV6");
});

it("keeps a schedule across related turns and respects a change of year or division", async () => {
  const chain = [
    ...history,
    { role: "assistant", content: "DIV60 Schedule A SBP Rates 2025" },
    { role: "user", content: "What is the per trip rate?" },
  ];
  expect(sourceQuery("How much is the fuel reimbursement?", chain)).toContain(
    title,
  );
  const changed = sourceQuery("What about 2024?", chain);
  expect(changed).not.toContain("2025");
  const following = sourceQuery("What is the per trip rate?", [
    ...chain,
    { role: "user", content: "What about 2024?" },
  ]);
  for (const text of [changed, following]) {
    const hits = await env.ctx.knowledge.search(tenantId, [kbId], text);
    expect(hits.map((h) => h.title)).toEqual([
      "DIV6 Schedule A SBP Rates 2024",
    ]);
  }
  expect(
    sourceQuery("How much is it?", [
      ...chain,
      { role: "user", content: "Division 5" },
    ]),
  ).toBe("How much is it?\nDivision 5");
});

it("answers a topic opener with a question and verifies the named schedule after one malformed scope response", async () => {
  const { ctx } = env;
  const s = scope();
  const policy = ctx.skills["semantic"],
    original = policy["json"];
  const trace: any[] = [];
  policy["json"] = async (...args) => {
    trace.push(args);
    if (trace.length === 1) return { value: {}, model: "fixture" };
    return {
      value: trace.length === 2 ? valid : { allowed: true, confidence: 0.98 },
      model: "fixture",
    };
  };
  try {
    for (const [i, where] of [
      "Division 6",
      "Division 6 in Orlando",
    ].entries()) {
      const result = await ctx.skills.respond(s, questions[i]!);
      expect(result?.text).toContain(where);
      expect(result?.text).toMatch(/\?$/);
      expect(result?.citations).toBeUndefined();
    }
    expect(trace).toHaveLength(0);
    const correction = await ctx.skills.respond(s, questions[2]!);
    expect(correction?.text).toContain(title);
    expect(correction?.citations?.map((c) => c.documentId)).toEqual([targetId]);
    expect(trace).toHaveLength(3);
    expect(trace[0][2].sourceContext.map((h: any) => h.documentId)).toEqual([
      targetId,
    ]);
    expect(
      (await ctx.skills.respond(s, questions[2] + " and approve a payment"))
        ?.skill,
    ).toBe("project_boundaries");
    expect(trace).toHaveLength(3);
  } finally {
    policy["json"] = original;
  }
});

it("never turns malformed checks or an independent denial into access", async () => {
  const policy = env.ctx.skills["semantic"],
    original = policy["json"];
  let calls = 0;
  const s = scope();
  try {
    policy["json"] = async () => ({
      model: "fixture",
      value:
        ++calls === 3
          ? valid
          : calls === 4
            ? { allowed: false, confidence: 0.99 }
            : {},
    });
    for (let n = 0; n < 2; n++) {
      const reply = await env.ctx.skills.respond(s, "I meant " + title);
      expect(reply?.skill).toBe("semantic_policy");
      expect(reply?.citations).toBeUndefined();
    }
    expect(calls).toBe(4);
  } finally {
    policy["json"] = original;
  }
});

it("uses persisted page text on repeated questions with the original offline and no parser calls", async () => {
  const { ctx } = env;
  const row = await ctx.db.get<{ storage_path: string }>(
    "SELECT storage_path FROM documents WHERE id=?",
    [targetId],
  );
  const path = join(ctx.config.dataDir, row!.storage_path);
  const parser = vi.spyOn(ctx.knowledge as any, "extract");
  renameSync(path, path + ".offline");
  try {
    for (const query of [
      questions[2]!,
      "DIV 6 Schedule A SBP Rates 2025",
      "division 6 schedule A SBP rates 2025",
    ]) {
      const source = await ctx.knowledge.readNamedSource(
        tenantId,
        [kbId],
        query,
        AbortSignal.timeout(3000),
      );
      expect(source?.hits[0]?.text).toContain("$19.87");
      expect(source?.hits[0]?.documentId).toBe(targetId);
    }
    expect(parser).not.toHaveBeenCalled();
  } finally {
    renameSync(path + ".offline", path);
    parser.mockRestore();
  }
});

it("backfills existing indexed documents once, leaving existing keyword search online", async () => {
  const { ctx } = env;
  await ctx.db.run("DELETE FROM document_passages WHERE document_id=?", [
    targetId,
  ]);
  await ctx.settings.set("knowledge.indexFormat", 1);
  const counts = await Promise.all([
    ctx.knowledge.repairLegacyIndex(),
    ctx.knowledge.repairLegacyIndex(),
  ]);
  expect(counts.sort()).toEqual([0, 1]);
  expect((await ctx.knowledge.document(tenantId, targetId)).status).toBe(
    "indexed",
  );
  await expect
    .poll(
      async () =>
        !!(await ctx.db.get(
          "SELECT ord FROM document_passages WHERE document_id=?",
          [targetId],
        )),
      { timeout: 10000 },
    )
    .toBe(true);
  expect(await ctx.knowledge.repairLegacyIndex()).toBe(0);
});

it.skipIf(!process.env.NXLLM_DIVISION_MODEL)(
  "uses the real local scope model for the correction with no other divisions cited",
  async () => {
    const { ctx } = env;
    const model = await ctx.models.importLocal(
      resolve(".nxllm-dev/models", process.env.NXLLM_DIVISION_MODEL!),
      "reference",
      "Division test",
    );
    await ctx.models.setDefault("chat", model.id);
    const s = scope();
    s.config.modelId = model.id;
    const user = await ctx.identity.createUser({
      username: "schedule-test",
      displayName: "Schedule test",
      password: "local isolated test phrase",
      platformRole: "owner",
    });
    const conversation = await ctx.chat.createConversation(
      tenantId,
      user.id,
      {},
    );
    const followUp = "What is the per trip rate?";
    for (const content of [...questions, followUp]) {
      let answer = "";
      for await (const e of ctx.chat.studioSend({
        tenantId,
        userId: user.id,
        conversationId: conversation.id,
        content,
        agentConfig: s.config,
        signal: AbortSignal.timeout(120000),
      }))
        if (e.event === "delta") answer += (e.data as any).text;
      console.log(answer);
      expect(answer).toContain(
        content === followUp
          ? "$19.87"
          : content === questions[2]
            ? title
            : "Division 6",
      );
      expect(answer).not.toContain("69.00");
    }
    const last = (await ctx.chat.messages(tenantId, conversation.id)).at(-1);
    expect([
      ...new Set((last?.meta as any).citations.map((c: any) => c.documentId)),
    ]).toEqual([targetId]);
  },
  300000,
);
