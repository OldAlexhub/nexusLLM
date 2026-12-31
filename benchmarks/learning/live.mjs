import { setup } from "./fixture.mjs";
import { complete } from "../../apps/server/src/modules/chat/index.ts";
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
process.env.NXLLM_LLAMA_SERVER = resolve(
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const f = await setup();
const { ctx, l, t, u, db, s, p, pair } = f;
try {
  const name =
    process.env.NEXUS_LEARNING_MODEL ?? "qwen2.5-0.5b-instruct-q4_k_m.gguf";
  const model = await ctx.models.importLocal(
    resolve(".nxllm-dev/models", name),
    "reference",
    name,
  );
  await ctx.models.setDefault("chat", model.id);
  await ctx.settings.set("resources", {
    maxContext: 2048,
    chatSlots: 1,
    threads: 4,
  });
  const start = Date.now(),
    rows = [];
  for (const [a, b] of [
    [3763, 8412],
    [8941, 7253],
    [4371, 9647],
    [3163, 8717],
    [7439, 8791],
    [7564, 3937],
    [6581, 2437],
    [2141, 8789],
    [3519, 6257],
    [6127, 3851],
    [7937, 1903],
    [1937, 3959],
  ]) {
    const prompt = a + " * " + b,
      expected = String(BigInt(a) * BigInt(b));
    const began = Date.now(),
      signal = AbortSignal.timeout(90000);
    const prepared = await ctx.chat.prepare({
      tenantId: t,
      userId: u,
      config: null,
      history: [{ role: "user", content: prompt }],
      query: prompt,
      memoryAccess: null,
      signal,
      maxTokens: 40,
      temperature: 0,
    });
    let text;
    try {
      const answer = await complete(
        prepared.lease,
        {
          ...prepared.params,
          messages: [
            {
              role: "system",
              content:
                "Reply with only one integer. No reasoning, punctuation or units.",
            },
            { role: "user", content: prompt },
          ],
        },
        signal,
      );
      text = answer.content.trim();
    } finally {
      prepared.lease.release();
    }
    const numeric = /^-?\d{1,9}$/.test(text);
    const correction =
      numeric && text !== expected
        ? "The correct answer is " + expected
        : undefined;
    await pair(prompt, text, correction, f.c, name);
    rows.push({ prompt, text, expected, correction, ms: Date.now() - began });
    console.log(rows.at(-1));
  }
  const ts = Date.now();
  await l.drain(100);
  const report = await l.analyze(s, "manual");
  const candidates = await db.all(
    "SELECT status,example,analysis FROM learning_candidates JOIN experiences ON id=experience_id",
  );
  const summary = {
    name,
    elapsed: Date.now() - start,
    processingMs: Date.now() - ts,
    rows,
    counts: report.counts,
    weakness: report.weaknesses[0],
    curriculum: report.curriculum,
    candidates: candidates.map((x) => x.status),
    quality: candidates[0]?.analysis,
    trainingRuns: (await db.get("SELECT count(*) n FROM training_runs")).n,
  };
  console.log(summary.counts, summary.candidates, report.curriculum.length);
  assert.ok(
    candidates.some(
      (c) =>
        c.status === "pending review" &&
        BigInt(c.example.prompt.split("*")[0]) *
          BigInt(c.example.prompt.split("*")[1]) ===
          BigInt(c.example.response),
    ),
  );
  assert.ok(report.curriculum.length);
  assert.equal(summary.trainingRuns, 0);
  writeFileSync(
    "benchmarks/results/learning-live.json",
    JSON.stringify(summary, null, 2),
  );
} finally {
  await f.env.cleanup();
}
