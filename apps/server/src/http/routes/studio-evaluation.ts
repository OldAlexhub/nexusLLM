import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import {
  evaluationCaseSchema,
  evaluationTargetSchema,
} from "../../modules/evaluation";
import {
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";
export function registerStudioEvaluation(
  app: FastifyInstance,
  ctx: AppContext,
) {
  app.get("/api/studio/evaluation", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    return {
      suites: await ctx.evaluation.suites(p.tenantId, p.userId),
      runs: await ctx.evaluation.list(p.tenantId, p.userId),
    };
  });
  app.post("/api/studio/evaluation/suites", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    const body = parse(
      z.object({
        name: z.string().trim().min(1).max(100),
        cases: z.array(evaluationCaseSchema).min(1).max(20),
      }),
      req.body,
    );
    return ctx.evaluation.addSuite(p.tenantId, p.userId, body.name, body.cases);
  });
  app.post("/api/studio/evaluation/runs", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    const body = parse(
      z.object({
        suiteId: z.string(),
        targets: z.array(evaluationTargetSchema).min(1).max(2),
      }),
      req.body,
    );
    return ctx.evaluation.create(
      p.tenantId,
      p.userId,
      body.suiteId,
      body.targets,
    );
  });
  app.post("/api/studio/evaluation/runs/:id/cancel", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    await ctx.evaluation.cancel(
      p.tenantId,
      (req.params as { id: string }).id,
      p.userId,
    );
    return { ok: true };
  });
}
