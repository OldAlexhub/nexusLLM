import { modeSchema, strategySchema } from "../../modules/orchestration/policy";
import { registerRouting } from "./routing";
import {
  routingOptions,
  workspaceChoice,
  selectMeasuredModel,
} from "../../modules/evaluation/routing";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { AppError, isAppError } from "../../modules/shared";
import { invocationSchema } from "../../modules/skills";
import {
  disconnectSignal,
  openSse,
  parse,
  requirePerm,
  userCan,
  requireStudioHeader,
  requireUser,
} from "../helpers";

const profileEnum = z.enum([
  "fast",
  "balanced",
  "deep",
  "maximum",
  "experimental",
]);
const effortEnum = z.enum(["automatic", "low", "medium", "high", "maximum"]);

export function registerStudioChat(app: FastifyInstance, ctx: AppContext) {
  registerRouting(app, ctx);
  app.get("/api/studio/chat/automatic", async (req, reply) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const choice = await workspaceChoice(
      ctx.db,
      ctx.models,
      ctx.engine,
      p.tenantId,
      p.userId,
      disconnectSignal(req, reply).signal,
    );
    const runtime = await ctx.skills.runtime(p.tenantId, p.userId);
    const available = await ctx.skills.catalog(p.tenantId, p.userId);
    return {
      modelId: choice?.modelId,
      modelName: choice?.modelName,
      reason: choice?.reason,
      skills: available
        .filter(
          (s) =>
            s.availability === "available" && runtime.skills.includes(s.id),
        )
        .map((s) => s.name),
      research: runtime.researchEnabled,
    };
  });
  app.get("/api/studio/chat/routing", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    return routingOptions(ctx.db, p.tenantId, p.userId);
  });
  app.get("/api/studio/conversation-folders", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const { projectId } = parse(
      z.object({ projectId: z.string().max(100).optional() }),
      req.query,
    );
    const rows = await ctx.db.all<{ folder: string }>(
      "SELECT DISTINCT folder FROM conversations WHERE tenant_id=? AND user_id=? AND source='studio' AND folder<>''" +
        (projectId ? " AND project_id=?" : "") +
        " ORDER BY folder",
      [p.tenantId, p.userId, ...(projectId ? [projectId] : [])],
    );
    return rows.map((r) => r.folder);
  });
  app.get("/api/studio/conversations", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const { q, folder, projectId } = parse(
      z.object({
        q: z.string().max(200).optional(),
        folder: z.string().max(48).optional(),
        projectId: z.string().max(100).optional(),
      }),
      req.query,
    );
    return await ctx.chat.conversations(
      p.tenantId,
      p.userId,
      q,
      folder,
      projectId,
    );
  });

  app.post("/api/studio/conversations", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const body = parse(
      z.object({
        title: z.string().max(120).optional(),
        folder: z.string().trim().max(48).optional(),
        projectId: z.string().min(1).max(100).optional(),
        agentId: z.string().nullable().optional(),
        profile: profileEnum.optional(),
      }),
      req.body,
    );
    return await ctx.chat.createConversation(p.tenantId, p.userId, body);
  });

  app.get("/api/studio/conversations/:id", async (req) => {
    const p = await requireUser(ctx, req);
    const { id } = req.params as { id: string };
    const c = await ctx.chat.conversation(p.tenantId, p.userId, id);
    return { ...c, messages: await ctx.chat.messages(p.tenantId, id) };
  });

  app.patch("/api/studio/conversations/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const body = parse(
      z.union([
        z.object({ title: z.string().trim().min(1).max(120) }).strict(),
        z.object({ pinned: z.boolean() }).strict(),
        z
          .object({ folder: z.string().trim().max(48), pinned: z.boolean() })
          .strict(),
      ]),
      req.body,
    );
    if ("folder" in body) {
      await ctx.chat.organize(
        p.tenantId,
        p.userId,
        (req.params as { id: string }).id,
        body.folder,
        body.pinned,
      );
      return { ok: true };
    }
    if ("pinned" in body) {
      const result = await ctx.db.run(
        "UPDATE conversations SET pinned=? WHERE id=? AND tenant_id=? AND user_id=? AND source='studio'",
        [
          String(body.pinned),
          (req.params as { id: string }).id,
          p.tenantId,
          p.userId,
        ],
      );
      if (!result.changes) throw AppError.notFound("Conversation");
      return { ok: true };
    }
    await ctx.chat.renameConversation(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      body.title,
    );
    return { ok: true };
  });

  app.delete("/api/studio/conversations/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    await ctx.chat.deleteConversation(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
    return { ok: true };
  });

  app.post("/api/studio/conversations/:id/branch", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const { messageId } = parse(z.object({ messageId: z.string() }), req.body);
    return await ctx.chat.branch(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      messageId,
    );
  });

  app.get("/api/studio/conversations/:id/export", async (req, reply) => {
    const p = await requireUser(ctx, req);
    const md = await ctx.chat.exportMarkdown(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
    return reply
      .header("Content-Disposition", 'attachment; filename="conversation.md"')
      .type("text/markdown; charset=utf-8")
      .send(md);
  });

  /** Streams the assistant's reply as Server-Sent Events. Closing the connection cancels generation. */
  app.post("/api/studio/conversations/:id/messages", async (req, reply) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const { id } = req.params as { id: string };
    const body = parse(
      z.object({
        content: z.string().max(100_000).optional(),
        regenerate: z.boolean().default(false),
        spoken: z.boolean().default(false),
        profile: profileEnum.optional(),
        effort: effortEnum.optional(),
        modelId: z.string().nullable().optional(),
        temporary: z.boolean().optional(),
        routingMode: modeSchema.optional(),
        reasoningStrategy: strategySchema.optional(),
        evaluationRunId: z.string().max(100).nullable().optional(),
        kbIds: z.array(z.string()).max(10).default([]),
        skill: invocationSchema.optional(),
        allowResearch: z.boolean().optional(),
      }),
      req.body,
    );
    const conv = await ctx.chat.conversation(p.tenantId, p.userId, id);
    // Playground conversations use the specialist's working draft so changes can be tested before publishing.
    const agentConfig = conv.agentId
      ? (await ctx.agents.require(p.tenantId, conv.agentId)).draft
      : null;
    if (body.kbIds.length) requirePerm(p, "knowledge.read");

    const ctl = disconnectSignal(req, reply);
    if (body.evaluationRunId && (body.modelId || conv.agentId))
      throw AppError.invalid(
        "Choose evaluation routing for the general assistant without an explicit model override.",
      );
    const routing = body.evaluationRunId
      ? await selectMeasuredModel(
          ctx.db,
          ctx.models,
          ctx.engine,
          p.tenantId,
          p.userId,
          body.evaluationRunId,
          ctl.signal,
        )
      : undefined;
    if (routing) {
      const current = await requireUser(ctx, req);
      requirePerm(current, "chat.use");
      if (current.tenantId !== p.tenantId || current.userId !== p.userId)
        throw AppError.forbidden("The routing session changed.");
    }
    const sse = openSse(reply);
    try {
      for await (const ev of await ctx.chat.studioSend({
        tenantId: p.tenantId,
        userId: p.userId,
        conversationId: id,
        ...(body.content !== undefined ? { content: body.content } : {}),
        regenerate: body.regenerate,
        spoken: body.spoken,
        ...(body.profile ? { profile: body.profile } : {}),
        ...(body.effort ? { effort: body.effort } : {}),
        modelId: routing?.modelId ?? body.modelId ?? null,
        routing,
        temporary: body.temporary,
        memoryAllowed: userCan(p, "memory.read"),
        routingMode: body.routingMode,
        reasoningStrategy: body.reasoningStrategy,
        kbIds: body.kbIds,
        agentConfig,
        ...(body.skill ? { skill: body.skill } : {}),
        ...(body.allowResearch !== undefined
          ? { allowResearch: body.allowResearch }
          : {}),
        signal: ctl.signal,
      })) {
        sse.event(ev.event, ev.data);
      }
    } catch (e) {
      const message = isAppError(e)
        ? e.message
        : "Something went wrong while answering.";
      if (!isAppError(e)) ctx.log.error("chat failed", { err: e as Error });
      sse.event("error", {
        message,
        nextStep: isAppError(e) ? (e.options.nextStep ?? null) : null,
      });
    } finally {
      sse.end();
    }
  });

  app.post("/api/studio/feedback", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const body = parse(
      z.object({
        messageId: z.string(),
        rating: z.number().int().min(-1).max(1),
        correction: z.string().max(20_000).optional(),
      }),
      req.body,
    );
    const msg = await ctx.db.get<{ conversation_id: string }>(
      "SELECT conversation_id FROM messages WHERE id = ? AND tenant_id = ?",
      [body.messageId, p.tenantId],
    );
    if (!msg) throw AppError.notFound("Message");
    const conv = await ctx.chat.conversation(
      p.tenantId,
      p.userId,
      msg.conversation_id,
    );
    const id = `fb_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    await ctx.db.run(
      "INSERT INTO feedback (id, tenant_id, agent_id, message_id, rating, correction, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)",
      [
        id,
        p.tenantId,
        conv.agentId,
        body.messageId,
        body.rating,
        body.correction ?? null,
        p.userId,
        new Date().toISOString(),
      ],
    );
    return { id, status: "pending" };
  });
}
