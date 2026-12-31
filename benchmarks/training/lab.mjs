import { resolve, join } from "node:path";
import { freemem } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { setup } from "../learning/fixture.mjs";
import { Training } from "../../apps/server/src/modules/training/index.ts";
import { agentConfigSchema } from "../../apps/server/src/modules/agents/index.ts";
import { complete } from "../../apps/server/src/modules/chat/inference.ts";
import { scoreAnswer } from "../../apps/server/src/modules/evaluation/scoring.ts";
import { existsSync, readFileSync } from "node:fs";
export const dev = resolve(".nxllm-dev"),
  dataDir = join(dev, "phase8-lab");
export async function lab() {
  process.env.NXLLM_LLAMA_SERVER = join(
    dev,
    "runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
  process.env.NXLLM_RAM_BUDGET_MB = "8192";
  process.env.NXLLM_MAX_THREADS = "4";
  const f = await setup(),
    { ctx, t, u, db } = f;
  try {
    const training = (ctx.training = new Training({
      ...ctx,
      config: {
        ...ctx.config,
        dataDir,
        modelsDir: join(dev, "models"),
        runtimeDir: join(dev, "runtime"),
      },
    }));
    ctx.chat.training = training;
    ctx.continuous.training = training;
    const base = await ctx.models.importLocal(
      join(dev, "models/qwen2.5-0.5b-instruct-q4_k_m.gguf"),
      "reference",
      "Qwen2.5 0.5B Q4_K_M",
    );
    await ctx.models.setDefault("chat", base.id);
    const unload = async () => {
      for (const w of ctx.engine.pool.status())
        await ctx.engine.pool.unload(w.modelId);
    };
    async function answer(c, adapterId) {
      const signal = AbortSignal.timeout(90000),
        start = Date.now();
      const candidate = adapterId
        ? await training.evaluationModel(t, adapterId, base.id, u)
        : null;
      const p = await ctx.chat.prepare({
        tenantId: t,
        config: agentConfigSchema.parse({
          modelId: base.id,
          adapterId,
          instructions: "Answer briefly. Follow the requested output format.",
        }),
        history: [{ role: "user", content: c.prompt }],
        query: c.prompt,
        memoryAccess: null,
        maxTokens: 32,
        temperature: 0,
        signal,
        adapterEvaluation: candidate
          ? { userId: u, sha256: candidate.sha256 }
          : undefined,
      });
      try {
        const a = await complete(p.lease, { ...p.params, seed: 42 }, signal);
        return {
          ...c,
          answer: a.content,
          passed: scoreAnswer(c, a.content.trim()).passed,
          ms: Date.now() - start,
        };
      } finally {
        p.lease.release();
      }
    }
    async function ready() {
      await unload();
      for (let i = 0; freemem() < 4300 * 1024 ** 2; i++) {
        if (i === 300) throw Error("Insufficient idle RAM");
        if (i % 20 === 0)
          console.log("Waiting for RAM", Math.round(freemem() / 1024 ** 2));
        await wait(1000);
      }
    }
    const run = async (id, hook) => {
      for (let i = 0; i < 4000; i++) {
        const r = await db.get("SELECT * FROM training_runs WHERE id=?", [id]);
        if (r.status === "trained") return evidence(r);
        if (!["running", "queued"].includes(r.status))
          throw Error(r.status + " " + r.error);
        const cp = join(r.storage_path, "checkpoint.json");
        if (hook && existsSync(cp)) {
          await hook(r, JSON.parse(readFileSync(cp, "utf8")));
          hook = null;
        }
        await wait(100);
      }
      throw Error("Training wait expired");
    };
    return { ...f, unload, answer, ready, training, base, run };
  } catch (e) {
    await f.env.cleanup();
    throw e;
  }
}
export function evidence(r) {
  return {
    id: r.id,
    job: r.job_id,
    dataset: r.dataset_id,
    sha: r.adapter_sha256,
    config: JSON.parse(r.configuration),
    metrics: JSON.parse(r.metrics),
  };
}
