import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { invocationSchema, preferencesSchema } from "../../modules/skills";
import { providerSchema, research } from "../../modules/skills/web";
import { AppError, newId, nowIso } from "../../modules/shared";
import {
  actor,
  disconnectSignal,
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
  userCan,
} from "../helpers";

export function registerStudioSkills(app: FastifyInstance, ctx: AppContext) {
  app.get("/api/studio/reminders", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    return ctx.db.all(
      "SELECT id,title,due_at,created_at FROM reminders WHERE tenant_id=? AND user_id=? AND dismissed_at IS NULL ORDER BY due_at LIMIT 100",
      [p.tenantId, p.userId],
    );
  });
  app.post("/api/studio/reminders", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const body = parse(
      z.object({
        title: z.string().trim().min(1).max(500),
        dueAt: z.iso.datetime(),
        confirm: z.literal(true),
      }),
      req.body,
    );
    const time = Date.parse(body.dueAt);
    if (time <= Date.now() || time > Date.now() + 366 * 86400000)
      throw AppError.invalid("Choose a future reminder within the next year.");
    const id = newId("rem"),
      at = new Date(time).toISOString();
    await ctx.db.transaction(async () => {
      await ctx.db.get("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
        `reminders:${p.tenantId}:${p.userId}`,
      ]);
      const count = await ctx.db.get<{ n: number }>(
        "SELECT COUNT(*)::integer AS n FROM reminders WHERE tenant_id=? AND user_id=? AND dismissed_at IS NULL",
        [p.tenantId, p.userId],
      );
      if ((count?.n ?? 0) >= 100)
        throw AppError.invalid(
          "Dismiss old reminders before adding more; the limit is 100.",
        );
      await ctx.db.run(
        "INSERT INTO reminders(id,tenant_id,user_id,title,due_at,created_at) VALUES(?,?,?,?,?,?)",
        [id, p.tenantId, p.userId, body.title, at, nowIso()],
      );
      await ctx.audit.record({
        tenantId: p.tenantId,
        actor: actor(p),
        action: "reminder.create",
        target: { type: "reminder", id },
        details: { dueAt: at },
      });
    });
    return { id, title: body.title, due_at: at };
  });
  app.delete("/api/studio/reminders/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const { id } = req.params as { id: string };
    const result = await ctx.db.run(
      "UPDATE reminders SET dismissed_at=? WHERE id=? AND tenant_id=? AND user_id=? AND dismissed_at IS NULL",
      [nowIso(), id, p.tenantId, p.userId],
    );
    if (!result.changes) throw AppError.notFound("Reminder");
    await ctx.audit.record({
      tenantId: p.tenantId,
      actor: actor(p),
      action: "reminder.dismiss",
      target: { type: "reminder", id },
    });
    return { ok: true };
  });
  app.get("/api/studio/skills", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const provider = await ctx.skills.provider();
    return {
      skills: await ctx.skills.catalog(p.tenantId, p.userId),
      preferences: await ctx.skills.preferences(p.tenantId, p.userId),
      provider: userCan(p, "platform.manage")
        ? provider
        : { enabled: provider.enabled },
      canConfigureProvider: userCan(p, "platform.manage"),
    };
  });
  app.put("/api/studio/skills/preferences", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    return ctx.skills.savePreferences(
      p.tenantId,
      p.userId,
      parse(preferencesSchema, req.body),
    );
  });
  app.put("/api/studio/skills/research/provider", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    const body = parse(
      providerSchema.extend({ confirm: z.literal(true) }),
      req.body,
    );
    const result = await ctx.skills.configureProvider(body);
    await ctx.audit.record({
      tenantId: p.tenantId,
      actor: actor(p),
      action: "research.configure",
      target: { type: "setting", id: "skills.research.provider" },
      details: {
        enabled: result.enabled,
        privateProvider: result.allowPrivateProvider,
      },
    });
    return result;
  });
  app.post("/api/studio/skills/research/test", async (req, reply) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    const retry = ctx.rateLimiter.take(`research-test:${p.userId}`, 5);
    if (retry)
      throw new AppError(
        "rate_limited",
        "Wait before testing the provider again.",
        { retryAfterSeconds: retry },
      );
    const body = parse(
      providerSchema.extend({ confirm: z.literal(true) }),
      req.body,
    );
    const result = await research(
      { ...body, enabled: true },
      { operation: "search", query: "SearXNG open source search" },
      disconnectSignal(req, reply).signal,
    );
    await ctx.audit.record({
      tenantId: p.tenantId,
      actor: actor(p),
      action: "research.test",
      target: { type: "provider", id: "searxng" },
      details: { results: result.sources.length },
    });
    return {
      ok: true,
      sources: result.sources,
      disclosure:
        "The test sends only the public query 'SearXNG open source search'.",
    };
  });
  app.get("/api/studio/skills/runs", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    return ctx.db.all(
      "SELECT id,skill_id,status,summary,error,created_at,completed_at FROM skill_runs WHERE tenant_id=? AND user_id=? ORDER BY created_at DESC LIMIT 100",
      [p.tenantId, p.userId],
    );
  });
  app.post("/api/studio/skills/execute", async (req, reply) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const body = parse(
      invocationSchema.extend({
        conversationId: z.string().max(100).optional(),
        projectId: z.string().max(100).optional(),
        kbIds: z.array(z.string().max(100)).max(20).default([]),
        allowResearch: z.boolean().default(false),
      }),
      req.body,
    );
    let config = null,
      agentId: string | null = null,
      projectId = body.projectId ?? null;
    if (body.conversationId) {
      const c = await ctx.chat.conversation(
        p.tenantId,
        p.userId,
        body.conversationId,
      );
      agentId = c.agentId;
      projectId = c.projectId;
    }
    if (projectId) {
      const row = await ctx.db.get<{ agent_id: string | null }>(
        "SELECT agent_id FROM projects WHERE id=? AND tenant_id=? AND user_id=?",
        [projectId, p.tenantId, p.userId],
      );
      if (!row) throw AppError.notFound("Project");
      agentId = row.agent_id ?? agentId;
    }
    if (agentId) config = (await ctx.agents.require(p.tenantId, agentId)).draft;
    if (body.kbIds.length) requirePerm(p, "knowledge.read");
    const memoryAccess = agentId
      ? config?.memory === "none"
        ? null
        : {
            tenantId: p.tenantId,
            agentId,
            ...(config?.memory === "customer"
              ? { customerRef: `studio:${p.userId}` }
              : {}),
          }
      : { tenantId: p.tenantId, userId: p.userId, projectId };
    const scope = {
      tenantId: p.tenantId,
      userId: p.userId,
      agentId,
      projectId,
      conversationId: body.conversationId ?? null,
      config,
      memoryAccess,
      kbIds: body.kbIds,
      allowResearch: body.allowResearch,
      signal: disconnectSignal(req, reply).signal,
    };
    // Use the same boundary guard as chat; arbitrary skill arguments do not bypass a project policy.
    return ctx.skills.respond(
      scope,
      String(
        body.input.query ?? body.input.request ?? body.input.question ?? "",
      ),
      { id: body.id, input: body.input },
    );
  });
  app.get("/api/studio/skills/files", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    return ctx.db.all(
      "SELECT id,filename,mime,octet_length(content) AS size,sha256,created_at FROM generated_files WHERE tenant_id=? AND user_id=? ORDER BY created_at DESC LIMIT 100",
      [p.tenantId, p.userId],
    );
  });
  app.get("/api/studio/skills/files/:id", async (req, reply) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const file = await ctx.db.get<{
      filename: string;
      mime: string;
      content: Buffer;
    }>(
      "SELECT filename,mime,content FROM generated_files WHERE id=? AND tenant_id=? AND user_id=?",
      [(req.params as { id: string }).id, p.tenantId, p.userId],
    );
    if (!file) throw AppError.notFound("Generated file");
    return reply
      .header(
        "Content-Disposition",
        `attachment; filename="${file.filename.replace(/[^a-zA-Z0-9_.-]/g, "_")}"`,
      )
      .header("Content-Security-Policy", "default-src 'none'; sandbox")
      .type(file.mime)
      .send(file.content);
  });
  app.delete("/api/studio/skills/files/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const { id } = req.params as { id: string };
    const result = await ctx.db.run(
      "DELETE FROM generated_files WHERE id=? AND tenant_id=? AND user_id=?",
      [id, p.tenantId, p.userId],
    );
    if (!result.changes) throw AppError.notFound("Generated file");
    await ctx.audit.record({
      tenantId: p.tenantId,
      actor: actor(p),
      action: "generated_file.delete",
      target: { type: "file", id },
    });
    return { ok: true };
  });
}
