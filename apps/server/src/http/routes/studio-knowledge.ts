import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { SUPPORTED_EXTENSIONS } from "../../modules/knowledge";
import { AppError } from "../../modules/shared";
import { uploadSettingsSchema } from "../../modules/knowledge/uploads";
import {
  actor,
  clientIp,
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
  userCan,
} from "../helpers";

export function registerStudioKnowledge(app: FastifyInstance, ctx: AppContext) {
  app.get("/api/studio/knowledge/upload-settings", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "knowledge.read");
    return {
      ...(await ctx.knowledge.uploadSettings()),
      canManage: userCan(p, "platform.manage"),
    };
  });
  app.put("/api/studio/knowledge/upload-settings", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    const body = parse(uploadSettingsSchema, req.body);
    await ctx.db.transaction(async () => {
      await ctx.settings.set("knowledge.uploads", body);
      await ctx.audit.record({
        actor: actor(p),
        action: "settings.knowledge.uploads",
        tenantId: p.tenantId,
        ip: clientIp(req),
        details: body,
      });
    });
    return body;
  });
  app.get("/api/studio/knowledge", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "knowledge.read");
    return {
      knowledgeBases: await ctx.knowledge.list(p.tenantId),
      supported: SUPPORTED_EXTENSIONS,
      embeddingModel: (await ctx.embedder.model())?.name ?? null,
    };
  });

  app.post("/api/studio/knowledge", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "knowledge.write");
    const body = parse(
      z.object({
        name: z.string().min(1).max(120),
        description: z.string().max(2000).default(""),
      }),
      req.body,
    );
    const kb = await ctx.knowledge.create(
      p.tenantId,
      body.name,
      body.description,
    );
    await ctx.audit.record({
      actor: actor(p),
      action: "knowledge.create",
      tenantId: p.tenantId,
      target: { type: "knowledge_base", id: kb.id },
      ip: clientIp(req),
    });
    return kb;
  });

  app.get("/api/studio/knowledge/:kbId", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "knowledge.read");
    const { kbId } = req.params as { kbId: string };
    const { history } = parse(
      z.object({ history: z.coerce.boolean().default(false) }),
      req.query,
    );
    return {
      knowledgeBase: await ctx.knowledge.require(p.tenantId, kbId),
      documents: await ctx.knowledge.documents(p.tenantId, kbId, history),
    };
  });

  app.patch("/api/studio/knowledge/:kbId", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "knowledge.write");
    const body = parse(
      z.object({
        name: z.string().min(1).max(120).optional(),
        description: z.string().max(2000).optional(),
      }),
      req.body,
    );
    return await ctx.knowledge.update(
      p.tenantId,
      (req.params as { kbId: string }).kbId,
      body,
    );
  });

  app.delete("/api/studio/knowledge/:kbId", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "knowledge.write");
    const { kbId } = req.params as { kbId: string };
    await ctx.knowledge.remove(p.tenantId, kbId);
    await ctx.audit.record({
      actor: actor(p),
      action: "knowledge.delete",
      tenantId: p.tenantId,
      target: { type: "knowledge_base", id: kbId },
      ip: clientIp(req),
    });
    return { ok: true };
  });

  /** Multipart upload: one or more files; optional `replaces` (document id) and `title` fields. */
  app.post("/api/studio/knowledge/:kbId/documents", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "knowledge.write");
    const { kbId } = req.params as { kbId: string };
    await ctx.knowledge.require(p.tenantId, kbId);
    const results: unknown[] = [];
    const fields: Record<string, string> = {};
    const { maxFileMb } = await ctx.knowledge.uploadSettings();
    const multipartOptions = {
      limits: { fileSize: maxFileMb * 1024 ** 2 },
      throwFileSizeLimit: false,
    };
    for await (const part of req.parts(multipartOptions)) {
      if (part.type === "field") {
        fields[part.fieldname] = String(part.value).slice(0, 500);
        continue;
      }
      try {
        const r = await ctx.knowledge.addDocument(
          p.tenantId,
          kbId,
          {
            filename: part.filename,
            mime: part.mimetype,
            stream: part.file,
            truncated: () => part.file.truncated,
          },
          {
            ...(fields.title ? { title: fields.title } : {}),
            ...(fields.replaces ? { replaces: fields.replaces } : {}),
            expiresAt: fields.expiresAt || null,
            createdBy: p.userId,
          },
        );
        results.push({ filename: part.filename, ok: true, ...r });
      } catch (e) {
        // Unsupported files must be consumed so the next multipart file can proceed.
        if (!part.file.destroyed) part.file.resume();
        results.push({
          filename: part.filename,
          ok: false,
          error: e instanceof AppError ? e.message : "Could not add this file.",
          nextStep: e instanceof AppError ? (e.options.nextStep ?? null) : null,
        });
      }
    }
    if (!results.length) throw AppError.invalid("Choose at least one file.");
    await ctx.audit.record({
      actor: actor(p),
      action: "knowledge.upload",
      tenantId: p.tenantId,
      target: { type: "knowledge_base", id: kbId },
      ip: clientIp(req),
      details: { files: results.length },
    });
    return { results };
  });

  /** Paste text directly (FAQs, policies typed in the wizard). */
  app.post("/api/studio/knowledge/:kbId/text", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "knowledge.write");
    const body = parse(
      z.object({
        title: z.string().min(1).max(200),
        text: z.string().min(1).max(2_000_000),
        replaces: z.string().optional(),
      }),
      req.body,
    );
    const r = await ctx.knowledge.addDocument(
      p.tenantId,
      (req.params as { kbId: string }).kbId,
      {
        filename: `${body.title.replace(/[^A-Za-z0-9 _-]/g, "").slice(0, 80) || "note"}.md`,
        mime: "text/markdown",
        data: Buffer.from(body.text, "utf8"),
      },
      {
        title: body.title,
        ...(body.replaces ? { replaces: body.replaces } : {}),
        createdBy: p.userId,
      },
    );
    return r;
  });

  app.delete("/api/studio/knowledge/:kbId/documents/:docId", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "knowledge.write");
    const { docId } = req.params as { kbId: string; docId: string };
    const { allVersions } = parse(
      z.object({ allVersions: z.coerce.boolean().default(true) }),
      req.query,
    );
    await ctx.knowledge.deleteDocument(p.tenantId, docId, allVersions);
    await ctx.audit.record({
      actor: actor(p),
      action: "knowledge.document_delete",
      tenantId: p.tenantId,
      target: { type: "document", id: docId },
      ip: clientIp(req),
    });
    return { ok: true };
  });

  app.post("/api/studio/knowledge/search", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "knowledge.read");
    const body = parse(
      z.object({
        kbIds: z.array(z.string()).min(1).max(20),
        query: z.string().min(1).max(2000),
        k: z.number().int().min(1).max(20).default(6),
      }),
      req.body,
    );
    return {
      hits: await ctx.knowledge.search(
        p.tenantId,
        body.kbIds,
        body.query,
        body.k,
      ),
    };
  });

  app.post("/api/studio/knowledge/:kbId/reembed", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "knowledge.write");
    return {
      jobId: await ctx.knowledge.reembedAll(
        p.tenantId,
        (req.params as { kbId: string }).kbId,
        p.userId,
      ),
    };
  });
}
