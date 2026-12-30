import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { invocationSchema, preferencesSchema } from "../../modules/skills";
import { providerSchema, research } from "../../modules/skills/web";
import { runScience, SCIENCE_MEMORY_MB } from "../../modules/skills/science";
import { STUDIO_RUNTIME_KINDS } from "../../modules/skills/studio-runtime";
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
  app.get("/api/studio/skills/runtimes", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    return {
      runtimes: STUDIO_RUNTIME_KINDS.map((kind) =>
        ctx.studioRuntimes.describe(kind),
      ),
      jobs: await ctx.jobs.list({ type: "studio.runtime.install", limit: 8 }),
    };
  });
  app.post("/api/studio/skills/runtimes/install", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    const body = parse(
      z.object({
        kind: z.enum(STUDIO_RUNTIME_KINDS),
        confirm: z.literal(true),
      }),
      req.body,
    );
    if (ctx.studioRuntimes.describe(body.kind).ready)
      return { alreadyInstalled: true };
    const existing = (
      await ctx.jobs.list({ type: "studio.runtime.install", active: true })
    ).find((j) => j.payload.kind === body.kind);
    if (existing) return { job: existing };
    const job = await ctx.jobs.enqueue(
      "studio.runtime.install",
      `Install ${body.kind} capability`,
      { kind: body.kind },
      { createdBy: p.userId },
    );
    await ctx.audit.record({
      actor: actor(p),
      action: "studio.runtime.install",
      details: { kind: body.kind },
    });
    return { job };
  });
  app.post("/api/studio/skills/runtimes/test", async (req, reply) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    const body = parse(
        z.object({ kind: z.enum(["science", "search"]) }),
        req.body,
      ),
      signal = disconnectSignal(req, reply).signal;
    const wait = ctx.rateLimiter.take(`runtime-test:${p.userId}`, 3);
    if (wait)
      throw AppError.unavailable("Wait before testing the runtime again.");
    if (body.kind === "search") {
      const url = await ctx.managedSearch.ensure();
      const result = await research(
        {
          enabled: true,
          managed: true,
          url,
          allowPrivateProvider: true,
          language: "en",
        },
        { operation: "search", query: "SearXNG documentation" },
        signal,
      );
      return {
        ok: result.sources.length > 0,
        text: result.text,
        sources: result.sources,
      };
    }
    const release = await ctx.engine.reserveExternal(
      SCIENCE_MEMORY_MB * 1024 ** 2,
    );
    try {
      const results = [];
      for (const language of ["python", "r"] as const) {
        const result = await runScience(
          ctx.studioRuntimes,
          {
            language,
            code:
              language === "python"
                ? "print(sum([1,2,3]))"
                : "cat(sum(c(1,2,3)))",
            csv: "x\n1\n2\n3",
          },
          signal,
        );
        if (!result.ok || !/^6\s*$/.test(result.output))
          throw AppError.unavailable(
            `${language} runtime verification failed.`,
          );
        results.push({
          language,
          output: result.output,
          durationMs: result.durationMs,
          peakMemoryBytes: result.peakMemoryBytes,
        });
      }
      return {
        ok: true,
        text: "Python and R both executed the verification calculation successfully.",
        results,
      };
    } finally {
      release();
    }
  });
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
      {
        ...body,
        enabled: true,
        ...(body.managed
          ? {
              url: await ctx.managedSearch.ensure(),
              allowPrivateProvider: true,
            }
          : {}),
      },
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
  // Audio is transient. Use the normal skill permission, rate, audit and resource
  // checks, without creating an attachment or a generated file for each turn.
  app.post("/api/studio/skills/voice", async (req, reply) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const voiceTurn: { recording?: Buffer; reply?: Buffer } = {};
    const { projectId } = parse(
      z.object({ projectId: z.string().min(1).max(100).optional() }),
      req.query,
    );
    const project = projectId
      ? await ctx.db.get<{ agent_id: string | null }>(
          "SELECT agent_id FROM projects WHERE id=? AND tenant_id=? AND user_id=?",
          [projectId, p.tenantId, p.userId],
        )
      : null;
    if (projectId && !project?.agent_id) throw AppError.notFound("Project");
    const config = project?.agent_id
      ? (await ctx.agents.require(p.tenantId, project.agent_id)).draft
      : null;
    if (
      config &&
      !["transcribe", "speak"].every((id) => config.tools.includes(id))
    )
      throw AppError.forbidden(
        "Enable Speech transcription and Read aloud for this project.",
      );
    const scope = {
      tenantId: p.tenantId,
      userId: p.userId,
      projectId,
      agentId: project?.agent_id,
      config,
      voiceTurn,
      signal: disconnectSignal(req, reply).signal,
    };
    if (req.isMultipart()) {
      const file = await req.file({
        limits: { files: 1, fields: 0, fileSize: 44 + 120 * 32000 },
      });
      if (!file) throw AppError.invalid("A voice recording is required.");
      voiceTurn.recording = await file.toBuffer();
      const result = await ctx.skills.respond(scope, "", {
        id: "transcribe",
        input: { language: "en" },
      });
      if (result?.skill !== "transcribe")
        throw AppError.forbidden(
          "Transcription is unavailable for this project.",
        );
      return { text: result.text };
    }
    const body = parse(
      z.object({ text: z.string().trim().min(1).max(2500) }),
      req.body,
    );
    const spoken = await ctx.skills.respond(scope, body.text, {
      id: "speak",
      input: body,
    });
    if (spoken?.skill !== "speak")
      throw AppError.forbidden(
        "This project did not authorize reading that reply aloud.",
      );
    if (!voiceTurn.reply) throw AppError.unavailable("No audio was generated.");
    return reply.type("audio/wav").send(voiceTurn.reply);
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
        body.input.query ??
          body.input.request ??
          body.input.question ??
          body.input.text ??
          "",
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
