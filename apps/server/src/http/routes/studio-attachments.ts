import type { FastifyInstance } from "fastify";
import type { AppContext } from "../../context";
import { AppError } from "../../modules/shared";
import {
  actor,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";
export function registerStudioAttachments(
  app: FastifyInstance,
  ctx: AppContext,
) {
  app.get("/api/studio/conversations/:id/attachments", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    return ctx.attachments.list(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
  app.post("/api/studio/conversations/:id/attachments", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const { id } = req.params as { id: string };
    await ctx.attachments.owned(p.tenantId, p.userId, id);
    const file = await req.file({
      limits: { fileSize: 5 * 1024 ** 2, files: 1, fields: 0 },
    });
    if (!file) throw AppError.invalid("Choose one file to attach.");
    const result = await ctx.attachments.add(
      p.tenantId,
      p.userId,
      id,
      file.filename,
      await file.toBuffer(),
    );
    await ctx.audit.record({
      tenantId: p.tenantId,
      actor: actor(p),
      action: "conversation.attachment.add",
      target: { type: "attachment", id: result.id },
    });
    return result;
  });
  app.get(
    "/api/studio/conversations/:id/attachments/:fileId",
    async (req, reply) => {
      const p = await requireUser(ctx, req);
      requirePerm(p, "chat.use");
      const { id, fileId } = req.params as { id: string; fileId: string };
      const file = await ctx.attachments.download(
        p.tenantId,
        p.userId,
        id,
        fileId,
      );
      return reply
        .header("Cache-Control", "no-store")
        .header(
          "Content-Disposition",
          `attachment; filename*=UTF-8''${encodeURIComponent(file.filename).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())}`,
        )
        .type("application/octet-stream")
        .send(file.content);
    },
  );
  app.delete(
    "/api/studio/conversations/:id/attachments/:fileId",
    async (req) => {
      requireStudioHeader(req);
      const p = await requireUser(ctx, req);
      requirePerm(p, "chat.use");
      const { id, fileId } = req.params as { id: string; fileId: string };
      await ctx.attachments.remove(p.tenantId, p.userId, id, fileId);
      return { ok: true };
    },
  );
}
