import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { mcpServerSchema, mcpApprovalSchema } from "../../modules/mcp";
import {
  disconnectSignal,
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";

export function registerMcp(app: FastifyInstance, ctx: AppContext) {
  const principal = async (
    req: Parameters<typeof requireUser>[1],
    write = false,
  ) => {
    if (write) requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    return p;
  };
  app.get("/api/studio/mcp", async (req) => {
    const p = await principal(req);
    return ctx.mcp.list(p.tenantId, p.userId);
  });
  app.post("/api/studio/mcp", async (req, reply) => {
    const p = await principal(req, true);
    return ctx.mcp.create(
      p.tenantId,
      p.userId,
      parse(mcpServerSchema, req.body),
      disconnectSignal(req, reply).signal,
    );
  });
  app.post("/api/studio/mcp/:id/approval", async (req) => {
    const p = await principal(req, true);
    return ctx.mcp.approve(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      parse(mcpApprovalSchema, req.body),
    );
  });
  app.delete("/api/studio/mcp/:id", async (req) => {
    const p = await principal(req, true);
    await ctx.mcp.revoke(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
    return { ok: true };
  });
  app.post("/api/studio/mcp/tools/:id/test", async (req, reply) => {
    const p = await principal(req, true);
    const body = parse(
      z
        .object({
          arguments: z.record(z.string(), z.unknown()),
          confirm: z.literal(true),
        })
        .strict(),
      req.body,
    );
    return ctx.mcp.invoke(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      body.arguments,
      disconnectSignal(req, reply).signal,
    );
  });
}
