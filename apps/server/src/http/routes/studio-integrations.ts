import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { integrationSchema } from "../../modules/integrations";
import {
  disconnectSignal,
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";

export function registerIntegrations(app: FastifyInstance, ctx: AppContext) {
  const principal = async (
    req: Parameters<typeof requireUser>[1],
    write = false,
  ) => {
    if (write) requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    return p;
  };
  app.get("/api/studio/integrations", async (req) => {
    const p = await principal(req);
    return ctx.integrations.list(p.tenantId, p.userId);
  });
  app.post("/api/studio/integrations", async (req) => {
    const p = await principal(req, true);
    return ctx.integrations.create(
      p.tenantId,
      p.userId,
      parse(integrationSchema, req.body),
    );
  });
  app.delete("/api/studio/integrations/:id", async (req) => {
    const p = await principal(req, true);
    await ctx.integrations.revoke(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
    return { ok: true };
  });
  app.post("/api/studio/integrations/:id/test", async (req, reply) => {
    const p = await principal(req, true);
    const body = parse(
      z
        .object({ query: z.record(z.string(), z.string()).default({}) })
        .strict(),
      req.body,
    );
    return ctx.integrations.invoke(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      body.query,
      disconnectSignal(req, reply).signal,
    );
  });
}
