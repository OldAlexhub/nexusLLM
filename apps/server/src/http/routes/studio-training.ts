import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { programSchema } from "../../modules/training/plan";
import { trainingConfigSchema, trainingBases } from "../../modules/training";
import { answerReviewSchema } from "../../modules/training/review";
import {
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";
export function registerStudioTraining(app: FastifyInstance, ctx: AppContext) {
  app.get("/api/studio/training/continuous", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "training.manage");
    return ctx.continuous.board(p.tenantId, p.userId);
  });
  app.post(
    "/api/studio/training/continuous/import",
    { bodyLimit: 46 * 1048576 },
    async (req) => {
      requireStudioHeader(req);
      const p = await requireUser(ctx, req);
      requirePerm(p, "training.manage");
      const input = parse(
        z.object({ base: z.string().max(128), bundle: z.unknown() }),
        req.body,
      );
      return ctx.training.receive(
        p.tenantId,
        p.userId,
        input.base,
        input.bundle,
      );
    },
  );
  for (const action of [
    "preview",
    "enable",
    "stop",
    "inspect",
    "archive",
    "export",
    "pause",
  ] as const)
    app.post("/api/studio/training/continuous/" + action, async (req) => {
      requireStudioHeader(req);
      const p = await requireUser(ctx, req);
      requirePerm(p, "training.manage");
      const t = p.tenantId,
        u = p.userId;
      if (
        action === "inspect" ||
        action === "stop" ||
        action === "archive" ||
        action === "export" ||
        action === "pause"
      ) {
        const { id } = parse(
          z.object({ id: z.string().min(1).max(128) }),
          req.body,
        );
        if (action === "pause") return ctx.training.pause(t, u, id);
        if (action === "archive") return ctx.training.archive(t, u, id);
        if (action === "export") return ctx.training.pack(t, u, id);
        if (action === "inspect")
          return (await ctx.training.inspect(t, u, id)).slice(0, 100);
        await ctx.continuous.stop(t, u, id);
        return { ok: true };
      }
      const input = parse(
        z.object({ spec: programSchema, consent: z.boolean().optional() }),
        req.body,
      );
      if (action === "preview") return ctx.continuous.preview(t, u, input.spec);
      return ctx.continuous.enable(t, u, input.spec, input.consent === true);
    });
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
