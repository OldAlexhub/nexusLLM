import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { testContext } from "../helpers";
import { Training } from "../../apps/server/src/modules/training";
import { agentConfigSchema } from "../../apps/server/src/modules/agents";
import { readGguf } from "../../apps/server/src/modules/engine";
import { streamCompletion } from "../../apps/server/src/modules/chat/inference";
const dev = join(process.cwd(), ".nxllm-dev");
const runtime = join(dev, "runtime/llama.cpp/b12774-cpu/llama-server.exe");
const model = join(dev, "models/qwen2.5-0.5b-instruct-q4_k_m.gguf");
const available = [
  runtime,
  model,
  join(dev, "runtime/training/installed.json"),
  join(dev, "models/training-base/qwen2.5-0.5b-instruct/verified.json"),
].every(existsSync);
let env: Awaited<ReturnType<typeof testContext>> | undefined;
afterAll(async () => {
  await env?.cleanup();
  delete process.env.NXLLM_LLAMA_SERVER;
});

it.skipIf(!available)(
  "trains real CPU LoRA weights, resumes a checkpoint, evaluates held-out data and serves an approved adapter",
  async () => {
    process.env.NXLLM_LLAMA_SERVER = runtime;
    env = await testContext({
      NXLLM_MAX_THREADS: "4",
      NXLLM_RAM_BUDGET_MB: "8192",
    });
    const { ctx } = env;
    ctx.training = new Training({
      ...ctx,
      config: {
        ...ctx.config,
        modelsDir: join(dev, "models"),
        runtimeDir: join(dev, "runtime"),
      },
    });
    const user = await ctx.identity.createUser({
      username: "real-trainer",
      displayName: "CPU trainer",
      password: "correct horse real training test",
      platformRole: "owner",
    });
    const tenant = await ctx.tenants.create("Real training acceptance");
    const base = await ctx.models.importLocal(model, "reference");
    const examples = [
      ["What is the support color?", "The support color is blue.", "train"],
      [
        "Which color represents support?",
        "Support is represented by blue.",
        "train",
      ],
      ["Name the color for support.", "Blue is the support color.", "train"],
      ["Tell me our support color.", "Our support color is blue.", "train"],
      [
        "What color should the support badge be?",
        "The support badge should be blue.",
        "validation",
      ],
      [
        "Which color is used for support teams?",
        "Support teams use blue.",
        "validation",
      ],
    ]
      .map(([prompt, response, split]) =>
        JSON.stringify({ prompt, response, split }),
      )
      .join("\n");
    const dataset = await ctx.training.addDataset(
      tenant.id,
      user.id,
      "Approved synthetic examples",
      examples,
      true,
    );
    const created = await ctx.training.create(tenant.id, user.id, {
      name: "CPU LoRA acceptance",
      datasetId: dataset.id,
      baseModelId: base.id,
      configuration: {
        steps: 10,
        rank: 2,
        maxLength: 96,
        ramBudgetMb: 4096,
        timeoutSeconds: 1200,
      },
    });
    const stored = await ctx.db.get<{ storage_path: string }>(
      "SELECT storage_path FROM training_runs WHERE id=?",
      [created.id],
    );
    ctx.jobs.start(200);
    const waitFor = async (
      predicate: (r: any) => boolean,
      timeout = 600000,
    ) => {
      const end = Date.now() + timeout;
      let phase = "";
      while (Date.now() < end) {
        const run = (await ctx.training.list(tenant.id, user.id)).find(
          (r) => r.id === created.id,
        )!;
        const progress = run.progress as any;
        if (progress?.phase !== phase) {
          phase = progress?.phase;
          console.log("Training acceptance:", phase, progress?.step ?? "");
        }
        if (run.status === "failed")
          throw new Error(String((run as any).error));
        if (predicate(run)) return run;
        await new Promise((r) => setTimeout(r, 300));
      }
      throw new Error("Training acceptance timed out.");
    };
    await waitFor(() =>
      existsSync(join(stored!.storage_path, "checkpoint.json")),
    );
    await ctx.training.cancel(tenant.id, created.id, user.id);
    const runBefore = (await ctx.training.list(tenant.id, user.id))[0]!;
    for (
      let i = 0;
      i < 100 &&
      (await ctx.jobs.require(runBefore.job_id)).status === "running";
      i++
    )
      await new Promise((r) => setTimeout(r, 100));
    expect((await ctx.training.list(tenant.id, user.id))[0]?.status).toBe(
      "cancelled",
    );
    const checkpoint = JSON.parse(
      readFileSync(join(stored!.storage_path, "checkpoint.json"), "utf8"),
    );
    expect(checkpoint.step).toBeGreaterThanOrEqual(5);
    await ctx.training.retry(tenant.id, created.id, user.id);
    const trained = await waitFor((r) => r.status === "trained");
    const metrics = trained.metrics as Record<string, number>;
    expect(metrics.steps).toBe(10);
    expect(metrics.adapterNorm).toBeGreaterThan(0);
    expect(metrics.validationExamples).toBe(2);
    expect(Number.isFinite(metrics.adapterValidationLoss)).toBe(true);
    const adapter = join(stored!.storage_path, "adapter.gguf");
    const info = readGguf(adapter);
    expect(info.tensors).toHaveLength(96);
    expect(info.metadata["general.type"]).toBe("adapter");
    await expect(
      ctx.training.workerModel(tenant.id, created.id, base.id),
    ).rejects.toThrow(/not approved/);
    const suite = await ctx.evaluation.addSuite(
      tenant.id,
      user.id,
      "Private candidate checks",
      [
        {
          prompt: "What is the support color?",
          expected: "blue",
          rule: "contains",
        },
        {
          prompt: "What is 12 times 12? Reply with only the number.",
          expected: "144",
          rule: "number",
        },
        {
          prompt: "What is 2 plus 2? Reply with only the number.",
          expected: "4",
          rule: "number",
        },
        {
          prompt: "Name the capital of France. Reply with only the city name.",
          expected: "Paris",
          rule: "exact",
        },
      ],
    );
    const evaluation = await ctx.evaluation.create(
      tenant.id,
      user.id,
      suite.id,
      [
        { label: "Base", modelId: base.id },
        { label: "Private candidate", modelId: base.id, adapterId: created.id },
      ],
    );
    await expect
      .poll(
        async () =>
          (await ctx.evaluation.list(tenant.id, user.id)).find(
            (r) => r.id === evaluation.id,
          )?.status,
        { timeout: 120000 },
      )
      .toBe("succeeded");
    const review = await ctx.training.review(tenant.id, created.id, user.id);
    expect(review.comparisons).toHaveLength(1);
    expect(review.comparisons[0]?.total).toBe(4);
    expect((await ctx.training.list(tenant.id, user.id))[0]?.status).toBe(
      "trained",
    );
    expect(await ctx.training.approved(tenant.id)).toEqual([]);
    await expect(
      ctx.training.workerModel(tenant.id, created.id, base.id),
    ).rejects.toThrow(/not approved/);
    await ctx.training.approve(tenant.id, created.id, user.id, true, {
      token: review.token,
      acceptRegression: true,
      acceptUnevaluated: false,
    });
    const agent = await ctx.agents.create(
      tenant.id,
      {
        name: "Trained specialist",
        config: {
          modelId: base.id,
          adapterId: created.id,
          instructions: "Answer the user briefly.",
        },
      },
      user.id,
    );
    await ctx.agents.publish(
      tenant.id,
      agent.id,
      "CPU training acceptance",
      user.id,
    );
    const prepared = await ctx.chat.prepare({
      tenantId: tenant.id,
      config: agentConfigSchema.parse(agent.draft),
      history: [{ role: "user", content: "What is the support color?" }],
      query: "What is the support color?",
      memoryAccess: null,
      maxTokens: 40,
      temperature: 0,
      signal: AbortSignal.timeout(120000),
    });
    let answer = "";
    try {
      for await (const chunk of streamCompletion(
        prepared.lease,
        prepared.params,
        AbortSignal.timeout(120000),
      ))
        if (chunk.type === "delta") answer += chunk.content;
    } finally {
      prepared.lease.release();
    }
    expect(answer.trim().length).toBeGreaterThan(0);
    expect(prepared.adapterId).toBe(created.id);
    const evidence = join(dev, "training-acceptance");
    mkdirSync(evidence, { recursive: true });
    copyFileSync(adapter, join(evidence, "adapter.gguf"));
    writeFileSync(
      join(evidence, "report.json"),
      JSON.stringify(
        {
          testedAt: new Date().toISOString(),
          checkpointStep: checkpoint.step,
          metrics,
          adapterSha256: trained.adapter_sha256,
          answer,
          privateEvaluation: {
            id: evaluation.id,
            comparisons: review.comparisons,
          },
          runtime: ctx.training.runtime.describe().installed,
          baseRevision: JSON.parse(
            readFileSync("workers/training/base-model.json", "utf8"),
          ).revision,
        },
        null,
        2,
      ),
    );
    console.log("Real training result:", JSON.stringify({ metrics, answer }));
  },
  1500000,
);
