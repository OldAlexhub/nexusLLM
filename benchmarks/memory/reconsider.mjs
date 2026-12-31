import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import { testContext } from "../../tests/helpers.ts";
import assert from "node:assert/strict";
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw Error("Use disposable database");
process.env.NXLLM_LLAMA_SERVER = resolve(
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "6656",
  }),
  { ctx } = env;
try {
  const tenantId = (await ctx.tenants.create("Fictional books")).id,
    userId = (
      await ctx.identity.createUser({
        username: "harbor",
        displayName: "Fictional",
        password: "isolated memory test phrase",
        platformRole: "owner",
      })
    ).id;
  const model = await ctx.models.importLocal(
    resolve(".nxllm-dev/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf"),
    "reference",
  );
  await ctx.models.setDefault("chat", model.id);
  await ctx.settings.set("resources", { maxContext: 4096, chatSlots: 1 });
  const send = async (content, thread) => {
    const conversationId =
      thread ?? (await ctx.chat.createConversation(tenantId, userId, {})).id;
    let answer = "",
      used = [];
    for await (const e of ctx.chat.studioSend({
      tenantId,
      userId,
      conversationId,
      agentConfig: null,
      spoken: true,
      content,
      signal: AbortSignal.timeout(120000),
    })) {
      if (e.event === "delta") answer += e.data.text;
      if (e.event === "start") used = e.data.memories.map((m) => m.content);
      if (e.event === "error") throw Error(e.data.message);
    }
    console.log(content, answer.slice(0, 200));
    return { answer, used, conversationId };
  };
  await send("Remember my business goal is to open a bookshop.");
  await ctx.memory.center.configure(tenantId, userId, {
    ...(await ctx.memory.center.settings(tenantId, userId)),
    sensitive: true,
  });
  const initial = await send(
    "Recommend a low-risk first step for my business plan.",
  );
  assert.doesNotMatch(initial.answer, /could not verify|truncated/i);
  assert.match(
    initial.answer,
    /book|community|customer|demand|store|market|research/i,
  );
  const review = await send(
    "Remember your recommendation.",
    initial.conversationId,
  );
  const [pending] = await ctx.memory.suggestions(tenantId, userId);
  assert.ok(pending?.content.includes(initial.answer.trim()));
  await ctx.memory.decideSuggestion(tenantId, userId, pending.id, "accept");
  await send(
    "Remember we abandoned the original site because foot traffic was too low.",
  );
  await send("Remember my budget is now $200.");
  await send("Remember my priority is now avoiding rent.");
  if ((await import("node:os")).freemem() < 3 * 1024 ** 3)
    await ctx.engine.pool.stopAll();
  const later = await send(
    "Reconsider my business plan. Explain what changed since the previous recommendation. Give a concrete next step within my current budget and avoid renting.",
  );
  const checks = {
    noAbstention: !/could not verify|truncated/i.test(later.answer),
    priorIncluded: later.used.some((s) => s.includes(initial.answer.trim())),
    budget: /200/.test(later.answer),
    constraint: /rent|lease/i.test(later.answer),
    objective: /book/i.test(later.used.join(" ")),
    experience: /foot traffic/i.test(later.used.join(" ")),
  };
  writeFileSync(
    "benchmarks/results/memory-reconsider.json",
    JSON.stringify(
      {
        model: model.name,
        original: initial.answer,
        review: review.answer,
        context: later.used,
        answer: later.answer,
        checks,
      },
      null,
      2,
    ),
  );
  assert.ok(Object.values(checks).every(Boolean));
} finally {
  await env.cleanup();
}
