import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import { testContext } from "../../tests/helpers.ts";
import { recommend } from "../../apps/server/src/modules/memory/recommend.ts";
import { dot } from "../../apps/server/src/modules/knowledge/embedder.ts";
import { options } from "../../apps/server/src/modules/memory/understand.ts";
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
  const tenantId = (await ctx.tenants.create("Synthetic memory")).id,
    userId = (
      await ctx.identity.createUser({
        username: "harbor",
        displayName: "Fictional",
        password: "isolated memory test phrase",
        platformRole: "owner",
      })
    ).id;
  const other = (
    await ctx.identity.createUser({
      username: "shore",
      displayName: "Shore",
      password: "temporary test account phrase",
      platformRole: "owner",
    })
  ).id;
  const a = { tenantId, userId };
  const report = { cpu: true, extraction: [], answers: [], semantic: [] };
  const save = () =>
    writeFileSync(
      "benchmarks/results/memory-live.json",
      JSON.stringify(report, null, 2),
    );
  const install = async (name, type) => {
    const model = await ctx.models.importLocal(
      resolve(".nxllm-dev/models", name),
      "reference",
      name,
    );
    await ctx.models.setDefault(type, model.id);
    report[type] = model.name;
  };
  await ctx.settings.set("resources", { maxContext: 4096, chatSlots: 1 });
  await install("nomic-embed-text-v1.5.Q4_K_M.gguf", "embedding");
  const sources = [
    "My preferred programming language for statistical analysis is R.",
    "I prefer paper notebooks for weather observations.",
    "My favorite fruit is a pear.",
    "أنا بفضل القهوة في الصبح.",
    "My city is Juniper Bay.",
  ];
  const inputs = Array.from(
    { length: 95 },
    (_, j) => "Catalog entry " + j + " for replacement aircraft components",
  ).concat(sources);
  const start = Date.now();
  const vectors = await ctx.embedder.embed(inputs, "document");
  report.embed100Ms = Date.now() - start;
  for (const content of inputs)
    await ctx.memory.add({
      ...a,
      content,
      scope: "user",
      source: "user_stated",
    });
  for (const [j, q] of [
    "Write a statistics script.",
    "How should I record rainfall?",
    "Which fruit do I enjoy?",
    "What do I drink in the morning?",
    "Where do I live?",
  ].entries()) {
    const time = performance.now();
    const vector = await ctx.embedder.embed([q], "query");
    const order = vectors.vectors
      .map((v, i) => ({ i, score: dot(v, vector.vectors[0]) }))
      .sort((a, b) => b.score - a.score);
    const hybrid = performance.now();
    const hits = await ctx.memory.retrieve(a, q, 3);
    report.semantic.push({
      q,
      vectorRank: order.findIndex((x) => x.i === j + 95) + 1,
      vectorMs: hybrid - time,
      hybridRank: hits.findIndex((x) => x.content === sources[j]) + 1,
      returned: hits.length,
      hybridMs: performance.now() - hybrid,
    });
  }
  report.foreignHits = (
    await ctx.memory.retrieve({ tenantId, userId: other }, "Juniper Bay", 4)
  ).length;
  await ctx.memory.deleteAll(tenantId, { userId });
  await ctx.engine.pool.stopAll();
  await install("Qwen3-4B-Instruct-2507-Q4_K_M.gguf", "chat");
  await ctx.memory.center.configure(
    tenantId,
    userId,
    options.parse({ mode: "automatic" }),
  );
  const send = async (content, expected) => {
    if ((await import("node:os")).freemem() < 3 * 1024 ** 3)
      await ctx.engine.pool.stopAll();
    const conversationId = (
      await ctx.chat.createConversation(tenantId, userId, {})
    ).id;
    let answer = "",
      used = [];
    for await (const e of ctx.chat.studioSend({
      ...a,
      conversationId,
      agentConfig: null,
      spoken: true,
      content,
      signal: AbortSignal.timeout(180000),
    })) {
      if (e.event === "delta") answer += e.data.text;
      if (e.event === "start") used = e.data.memories;
      if (e.event === "error") throw Error(e.data.message);
    }
    console.log(content, answer.slice(0, 150));
    if (expected)
      report.answers.push({
        content,
        answer,
        used: used.map((m) => m.content),
        passes: expected.test(answer),
      });
    save();
  };
  for (const content of [sources[0], sources[1], sources[3]]) {
    const conv = await ctx.chat.createConversation(tenantId, userId, {});
    const id = "source" + report.extraction.length;
    await ctx.db.run(
      "INSERT INTO messages(id,tenant_id,conversation_id,role,content,created_at) VALUES(?,?,?,'user',?,?)",
      [id, tenantId, conv.id, content, new Date().toISOString()],
    );
    report.extraction.push({
      content,
      ...(await recommend(
        ctx,
        tenantId,
        userId,
        id,
        AbortSignal.timeout(120000),
      )),
    });
    save();
  }
  await send(sources[0]);
  await send(
    "Give a one-line statistical analysis script to find a mean. Name the language.",
    /\bR\b/,
  );
  await send("I now prefer Python for statistical analysis.");
  await send(
    "Give a one-line statistical analysis script to find a mean. Name the language.",
    /python/i,
  );
  await send(
    "For this assignment only, use R. Name the language and show the mean function.",
    /\bR\b/,
  );
  await send(
    "For statistical analysis which language should I use?",
    /python/i,
  );
  await send("Remember my business goal is to start a bookstore.");
  await send("Recommend a low-risk first step for my business plan.");
  await send("Remember my budget is now $200.");
  await send("Remember my priority is now avoiding rent.");
  await send(
    "Remember we abandoned the store lease because foot traffic was too low.",
  );
  await send(
    "Reconsider my business plan. Explain what changed and propose a next step.",
    /200|rent|lease/i,
  );
  await send(
    "How do I debug a Python import? Give one command.",
    /import|pip|python/i,
  );
  save();
} finally {
  await env.cleanup();
}
