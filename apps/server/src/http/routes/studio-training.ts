import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { trainingConfigSchema, trainingBases } from "../../modules/training";
import { answerReviewSchema } from "../../modules/training/review";
import {
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";
export function registerStudioTraining(app: FastifyInstance, ctx: AppContext) {
  app.get("/api/studio/training", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "training.manage");
    return {
      ...ctx.training.status(),
      datasets: await ctx.training.datasets(p.tenantId, p.userId),
      runs: await ctx.training.list(p.tenantId, p.userId),
      baseModels: (await ctx.models.list())
        .filter((m) =>
          trainingBases.some((b) => b.ggufCatalogId === m.catalogId),
        )
        .map((m) => ({ id: m.id, name: m.name, catalogId: m.catalogId })),
      jobs: await ctx.jobs.list({
        tenantId: p.tenantId,
        includePlatform: !!p.platformRole,
        privateUserId: p.userId,
        active: true,
      }),
    };
  });
  app.get("/api/studio/training/adapters", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.read");
    return ctx.training.approved(p.tenantId);
  });
  app.get("/api/studio/training/candidates", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "training.manage");
    return ctx.training.candidates(p.tenantId, p.userId);
  });
  app.get("/api/studio/training/runs/:id/review", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "training.manage");
    return ctx.training.review(
      p.tenantId,
      (req.params as { id: string }).id,
      p.userId,
    );
  });
  for (const component of ["runtime", "base"] as const)
    app.post(`/api/studio/training/${component}/install`, async (req) => {
      requireStudioHeader(req);
      const p = await requireUser(ctx, req);
      requirePerm(p, "models.manage");
      const payload =
        component === "runtime"
          ? parse(
              z
                .object({ device: z.enum(["cpu", "cuda"]).default("cpu") })
                .strict(),
              req.body ?? {},
            )
          : parse(
              z
                .object({
                  baseId: z
                    .string()
                    .refine((id) => trainingBases.some((b) => b.id === id))
                    .default(trainingBases[0]!.id),
                })
                .strict(),
              req.body ?? {},
            );
      return {
        job: await ctx.training.queueInstallation(component, payload, p.userId),
      };
    });
  app.post(
    "/api/studio/training/datasets",
    { bodyLimit: 9 * 1024 ** 2 },
    async (req) => {
      requireStudioHeader(req);
      const p = await requireUser(ctx, req);
      requirePerm(p, "training.manage");
      const body = parse(
        z.object({
          name: z.string().trim().min(1).max(100),
          jsonl: z
            .string()
            .min(1)
            .max(8 * 1024 ** 2),
          approved: z.literal(true),
        }),
        req.body,
      );
      return ctx.training.addDataset(
        p.tenantId,
        p.userId,
        body.name,
        body.jsonl,
        body.approved,
      );
    },
  );
  app.post("/api/studio/training/runs", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "training.manage");
    const body = parse(
      z.object({
        name: z.string().trim().min(1).max(100),
        datasetId: z.string(),
        baseModelId: z.string(),
        configuration: trainingConfigSchema.default({
          rank: 4,
          steps: 20,
          learningRate: 0.0002,
          maxLength: 128,
          ramBudgetMb: 4096,
          timeoutSeconds: 1800,
          device: "cpu",
          seed: 42,
          retentionWeight: 0,
          vramBudgetMb: 8192,
        }),
      }),
      req.body,
    );
    return ctx.training.create(p.tenantId, p.userId, body);
  });
  app.post("/api/studio/training/runs/:id/:action", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "training.manage");
    const { id, action } = parse(
      z.object({
        id: z.string(),
        action: z.enum(["cancel", "retry", "approve"]),
      }),
      req.params,
    );
    if (action === "approve") {
      const { acceptRegression, answerReview } = parse(
        z.object({
          confirm: z.literal(true),
          acceptRegression: z.boolean().default(false),
          answerReview: answerReviewSchema,
        }),
        req.body,
      );
      await ctx.training.approve(
        p.tenantId,
        id,
        p.userId,
        acceptRegression,
        answerReview,
      );
    } else if (action === "cancel")
      await ctx.training.cancel(p.tenantId, id, p.userId);
    else await ctx.training.retry(p.tenantId, id, p.userId);
    return { ok: true };
  });
}
