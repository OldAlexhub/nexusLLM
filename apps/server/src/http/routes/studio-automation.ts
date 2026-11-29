import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { taskConfigSchema } from "../../modules/automation";
import { AppError } from "../../modules/shared";
import {
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";

export function registerStudioAutomation(
  app: FastifyInstance,
  ctx: AppContext,
) {
  const principal = async (
    req: Parameters<typeof requireStudioHeader>[0],
    write = false,
  ) => {
    if (write) requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    return p;
  };
  app.get("/api/studio/tasks", async (req) => {
    const p = await principal(req);
    return ctx.automation.list(p.tenantId, p.userId);
  });
  app.post("/api/studio/tasks", async (req) => {
    const p = await principal(req, true);
    return ctx.automation.create(
      p.tenantId,
      p.userId,
      parse(taskConfigSchema, req.body),
    );
  });
  app.get("/api/studio/tasks/:id", async (req) => {
    const p = await principal(req),
      { id } = req.params as { id: string };
    const run = await ctx.automation.require(p.tenantId, id);
    if (run.created_by !== p.userId) throw AppError.notFound("Agent task");
    return run;
  });
  app.post("/api/studio/tasks/:id/cancel", async (req) => {
    const p = await principal(req, true),
      { id } = req.params as { id: string };
    await ctx.automation.cancel(p.tenantId, id, p.userId);
    return { ok: true };
  });
  app.post("/api/studio/tasks/:id/steps/:step/decision", async (req) => {
    const p = await principal(req, true),
      { id, step } = parse(
        z.object({
          id: z.string(),
          step: z.coerce.number().int().min(1).max(12),
        }),
        req.params,
      );
    const { approve } = parse(z.object({ approve: z.boolean() }), req.body);
    if (approve) requirePerm(p, "memory.write");
    return ctx.automation.decide(p.tenantId, id, step, p.userId, approve);
  });
  app.get("/api/studio/workflows", async (req) => {
    const p = await principal(req);
    return ctx.automation.workflows(p.tenantId, p.userId);
  });
  app.post("/api/studio/workflows", async (req) => {
    const p = await principal(req, true);
    const input = parse(
      z.object({
        name: z.string().trim().min(1).max(100),
        configuration: taskConfigSchema,
        intervalMinutes: z
          .number()
          .int()
          .min(5)
          .max(525600)
          .nullable()
          .default(null),
      }),
      req.body,
    );
    return ctx.automation.saveWorkflow(p.tenantId, p.userId, input);
  });
  app.post("/api/studio/workflows/:id/:action", async (req) => {
    const p = await principal(req, true),
      { id, action } = parse(
        z.object({
          id: z.string(),
          action: z.enum(["run", "pause", "resume"]),
        }),
        req.params,
      );
    return ctx.automation.workflowAction(p.tenantId, id, p.userId, action);
  });
}
