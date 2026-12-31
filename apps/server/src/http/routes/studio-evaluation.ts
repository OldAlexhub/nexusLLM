import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import {
  actions,
  packSchema,
  reviewSchema,
} from "../../modules/evaluation/lab";
import { protocol } from "../../modules/evaluation/protocol";
import type { FastifyRequest } from "fastify";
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
  const lab = ctx.evaluation.lab,
    root = "/api/studio/evaluation/lab";
  const owner = async (req: FastifyRequest) => {
    if (req.method !== "GET") requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "training.manage");
    return [p.tenantId, p.userId] as const;
  };
  const id = (r: FastifyRequest) => (r.params as { id: string }).id;
  app.get(root, async (req) => lab.inventory(...(await owner(req))));
  app.get(root + "/packs/:id", async (req) =>
    lab.exportPack(...(await owner(req)), id(req)),
  );
  app.post(root + "/packs", { bodyLimit: 32 * 1024 ** 2 }, async (req) =>
    lab.savePack(...(await owner(req)), parse(packSchema, req.body)),
  );
  app.get(root + "/runs", async (req) => lab.list(...(await owner(req))));
  app.post(root + "/runs", async (req) =>
    lab.start(...(await owner(req)), parse(protocol, req.body)),
  );
  app.get(root + "/runs/:id", async (req) =>
    lab.detail(...(await owner(req)), id(req)),
  );
  app.post(root + "/runs/:id/review", async (req) =>
    lab.review(...(await owner(req)), id(req), parse(reviewSchema, req.body)),
  );
  app.post(root + "/runs/:id/state", async (req) =>
    lab.change(
      ...(await owner(req)),
      id(req),
      parse(z.object({ action: actions }), req.body).action,
    ),
  );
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
