import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { codingRequestSchema, editSchema } from "../../modules/coding";
import { AppError } from "../../modules/shared";
import {
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";

export function registerStudioCoding(app: FastifyInstance, ctx: AppContext) {
  app.delete("/api/studio/coding/:id/tests", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    return ctx.coding.clearTests(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
  app.get("/api/studio/coding/:id/tests", async (req) => {
    const p = await requireUser(ctx, req);
    return ctx.coding.tests(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
  app.post("/api/studio/coding/:id/tests", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    return ctx.coding.requestTests(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      req.body,
    );
  });
  app.post("/api/studio/projects/:id/repository/github", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    return ctx.codingRemotes.import(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      req.body,
    );
  });
  app.get("/api/studio/coding/:id/remote", async (req) => {
    const p = await requireUser(ctx, req);
    return ctx.codingRemotes.info(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
  app.post("/api/studio/coding/:id/remote/preview", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    return ctx.codingRemotes.preview(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
  app.post("/api/studio/coding/:id/remote/publish", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    return ctx.codingRemotes.publish(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      req.body,
    );
  });
  app.put("/api/studio/coding/:id/remote/credential", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    return ctx.codingRemotes.credential(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      req.body,
    );
  });
  app.get("/api/studio/coding", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    return ctx.coding.list(p.tenantId, p.userId);
  });
  app.post("/api/studio/projects/:id/repository", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const file = await req.file({
      limits: { fileSize: 10 * 1024 ** 2, files: 1, fields: 0 },
    });
    if (!file || !file.filename.toLowerCase().endsWith(".zip"))
      throw AppError.invalid("Upload a source repository ZIP.");
    return ctx.coding.importZip(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      file.filename,
      await file.toBuffer(),
    );
  });
  app.get("/api/studio/coding/:id", async (req) => {
    const p = await requireUser(ctx, req);
    return ctx.coding.files(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
  app.get("/api/studio/coding/:id/file", async (req) => {
    const p = await requireUser(ctx, req),
      { path } = parse(
        z.object({ path: z.string().min(1).max(240) }),
        req.query,
      );
    return ctx.coding.file(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      path,
    );
  });
  app.get("/api/studio/coding/:id/search", async (req) => {
    const p = await requireUser(ctx, req),
      { q } = parse(z.object({ q: z.string().min(1).max(200) }), req.query);
    return ctx.coding.search(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      q,
    );
  });
  app.get("/api/studio/coding/:id/changes", async (req) => {
    const p = await requireUser(ctx, req);
    return ctx.coding.changes(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
  app.post("/api/studio/coding/:id/changes", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const body = parse(
      z
        .object({
          revision: z.number().int().positive(),
          instruction: z.string().max(3000).default("Manual edit"),
          edits: z.array(editSchema).min(1).max(10),
        })
        .strict(),
      req.body,
    );
    return ctx.coding.propose(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      body.revision,
      body.instruction,
      body.edits,
    );
  });
  app.get("/api/studio/coding/:id/changes/:changeId", async (req) => {
    const p = await requireUser(ctx, req);
    const { id, changeId } = req.params as { id: string; changeId: string };
    return ctx.coding.change(p.tenantId, p.userId, id, changeId);
  });
  app.post("/api/studio/coding/:id/changes/:changeId/decision", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req),
      { id, changeId } = req.params as { id: string; changeId: string };
    const { apply } = parse(
      z.object({ apply: z.boolean() }).strict(),
      req.body,
    );
    return ctx.coding.decide(p.tenantId, p.userId, id, changeId, apply);
  });
  app.get(
    "/api/studio/coding/:id/changes/:changeId/diff",
    async (req, reply) => {
      const p = await requireUser(ctx, req),
        { id, changeId } = req.params as { id: string; changeId: string };
      const diff = await ctx.coding.exportPatch(
        p.tenantId,
        p.userId,
        id,
        changeId,
      );
      return reply
        .type("text/x-diff; charset=utf-8")
        .header("Cache-Control", "no-store")
        .header(
          "Content-Disposition",
          'attachment; filename="nexus-changes.patch"',
        )
        .send(diff);
    },
  );
  app.delete("/api/studio/coding/:id/changes/:changeId", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req),
      { id, changeId } = req.params as { id: string; changeId: string };
    return ctx.coding.removeChange(p.tenantId, p.userId, id, changeId);
  });
  app.get("/api/studio/coding/:id/conversation", async (req) => {
    const p = await requireUser(ctx, req);
    return ctx.coding.conversation(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
  app.post("/api/studio/coding/:id/ask", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    return ctx.coding.request(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      parse(codingRequestSchema, req.body),
    );
  });
  app.post("/api/studio/coding/:id/context", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    return ctx.coding.context(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      req.body,
    );
  });
  app.delete("/api/studio/coding/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    return ctx.coding.remove(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
}
