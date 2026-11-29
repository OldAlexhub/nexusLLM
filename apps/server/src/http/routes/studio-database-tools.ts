import type { FastifyInstance } from "fastify";
import type { AppContext } from "../../context";
import { z } from "zod";
import { databaseToolSchema } from "../../modules/database-tools";
import {
  disconnectSignal,
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";
export function registerDatabaseTools(app: FastifyInstance, ctx: AppContext) {
  const principal = async (
    req: Parameters<typeof requireUser>[1],
    write = false,
  ) => {
    if (write) requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "models.manage");
    return p;
  };
  app.get("/api/studio/database-tools", async (req) => {
    const p = await principal(req);
    return ctx.databaseTools.list(p.tenantId, p.userId);
  });
  app.post("/api/studio/database-tools", async (req, reply) => {
    const p = await principal(req, true);
    return ctx.databaseTools.create(
      p.tenantId,
      p.userId,
      parse(databaseToolSchema, req.body),
      disconnectSignal(req, reply).signal,
    );
  });
  app.delete("/api/studio/database-tools/:id", async (req) => {
    const p = await principal(req, true);
    await ctx.databaseTools.revoke(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
    return { ok: true };
  });
  app.post("/api/studio/database-tools/:id/test", async (req, reply) => {
    const p = await principal(req, true);
    const body = parse(
      z
        .object({ query: z.record(z.string(), z.string()).default({}) })
        .strict(),
      req.body,
    );
    return ctx.databaseTools.invoke(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      body.query,
      disconnectSignal(req, reply).signal,
    );
  });
}
