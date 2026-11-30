import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import {
  agentBaseUrl,
  agentConfigSchema,
  agentDocsMarkdown,
  agentOpenApi,
  draftFromDescription,
  TEMPLATES,
} from "../../modules/agents";
import {
  actor,
  clientIp,
  isHttps,
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";

export async function publicBaseUrl(
  ctx: AppContext,
  req: FastifyRequest,
): Promise<string> {
  const configured =
    ctx.config.publicBaseUrl ??
    (await ctx.settings.get<string | null>("gateway.publicBaseUrl", null));
  if (configured) return configured;
  return `${isHttps(req) ? "https" : "http"}://${req.headers.host ?? `127.0.0.1:${ctx.config.port}`}`;
}

export function registerStudioAgents(app: FastifyInstance, ctx: AppContext) {
  app.get("/api/studio/templates", async (req) => {
    await requireUser(ctx, req);
    return TEMPLATES.map((t) => ({
      id: t.id,
      name: t.name,
      summary: t.summary,
      profile: t.profile,
      memory: t.memory,
      evaluationPrompts: t.evaluationPrompts,
      trainingAdvice: t.trainingAdvice,
    }));
  });

  /** Wizard step 1: natural-language description → reviewable draft. */
  app.post("/api/studio/agents/draft", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    const { description } = parse(
      z.object({ description: z.string().min(8).max(4000) }),
      req.body,
    );
    const draft = draftFromDescription(description);
    const chat = await ctx.models.defaultModel("chat");
    return {
      ...draft,
      recommendedModel: chat ? { id: chat.id, name: chat.name } : null,
      modelAdvice: chat
        ? `${chat.name} is the best installed model that fits the memory budget.`
        : "Install a chat model in Model Manager first.",
      embeddingAvailable: !!(await ctx.embedder.model()),
    };
  });

  app.get("/api/studio/agents", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.read");
    return await ctx.agents.list(p.tenantId);
  });

  app.post("/api/studio/agents", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    const body = parse(
      z.object({
        name: z.string().min(1).max(80),
        description: z.string().max(1000).default(""),
        template: z.string().max(40).default("custom"),
        slug: z.string().max(48).optional(),
        config: agentConfigSchema.partial().default({}),
      }),
      req.body,
    );
    const a = await ctx.agents.create(
      p.tenantId,
      {
        name: body.name,
        description: body.description,
        template: body.template,
        ...(body.slug ? { slug: body.slug } : {}),
        config: body.config,
      },
      p.userId,
    );
    await ctx.audit.record({
      actor: actor(p),
      action: "agent.create",
      tenantId: p.tenantId,
      target: { type: "agent", id: a.id },
      ip: clientIp(req),
    });
    return a;
  });

  app.get("/api/studio/agents/:id", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.read");
    const { id } = req.params as { id: string };
    const a = await ctx.agents.require(p.tenantId, id);
    return {
      ...a,
      versions: (await ctx.agents.versions(p.tenantId, id)).map(
        ({ config: _c, ...v }) => v,
      ),
      baseUrl: agentBaseUrl(await publicBaseUrl(ctx, req), a.slug),
      keys: (await ctx.apiKeys.list(p.tenantId)).filter(
        (k) =>
          !k.revokedAt &&
          (k.agentIds.length === 0 || k.agentIds.includes(a.id)),
      ).length,
    };
  });

  app.patch("/api/studio/agents/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    const body = parse(
      z.object({
        name: z.string().min(1).max(80).optional(),
        description: z.string().max(1000).optional(),
        config: agentConfigSchema.partial().optional(),
      }),
      req.body,
    );
    return await ctx.agents.update(
      p.tenantId,
      (req.params as { id: string }).id,
      body,
      p.userId,
    );
  });

  /** Wizard step 5: publish → version + live route + (optionally) an agent-scoped key shown once. */
  app.post("/api/studio/agents/:id/publish", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.publish");
    const { id } = req.params as { id: string };
    const body = parse(
      z.object({
        note: z.string().max(500).default(""),
        createKey: z.boolean().default(false),
        keyName: z.string().max(80).optional(),
        rateLimitPerMinute: z.number().int().min(1).max(100_000).default(60),
      }),
      req.body,
    );
    const { agent, version } = await ctx.agents.publish(
      p.tenantId,
      id,
      body.note,
      p.userId,
    );
    let key: string | null = null;
    if (body.createKey) {
      const created = await ctx.apiKeys.create({
        tenantId: p.tenantId,
        name: body.keyName || `${agent.name} key`,
        scopes: ["agents.invoke", "tasks"],
        agentIds: [agent.id],
        rateLimitPerMinute: body.rateLimitPerMinute,
        createdBy: p.userId,
      });
      key = created.key;
      await ctx.audit.record({
        actor: actor(p),
        action: "api_key.create",
        tenantId: p.tenantId,
        target: { type: "api_key", id: created.record.id },
        ip: clientIp(req),
        details: { agent: agent.slug },
      });
    }
    await ctx.audit.record({
      actor: actor(p),
      action: "agent.publish",
      tenantId: p.tenantId,
      target: { type: "agent", id },
      ip: clientIp(req),
      details: { version },
    });
    return {
      agent,
      version,
      key,
      baseUrl: agentBaseUrl(await publicBaseUrl(ctx, req), agent.slug),
    };
  });

  app.post("/api/studio/agents/:id/unpublish", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.publish");
    const a = await ctx.agents.unpublish(
      p.tenantId,
      (req.params as { id: string }).id,
    );
    await ctx.audit.record({
      actor: actor(p),
      action: "agent.unpublish",
      tenantId: p.tenantId,
      target: { type: "agent", id: a.id },
      ip: clientIp(req),
    });
    return a;
  });

  app.post("/api/studio/agents/:id/rollback", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.publish");
    const { version } = parse(
      z.object({ version: z.number().int().min(1) }),
      req.body,
    );
    const a = await ctx.agents.rollback(
      p.tenantId,
      (req.params as { id: string }).id,
      version,
    );
    await ctx.audit.record({
      actor: actor(p),
      action: "agent.rollback",
      tenantId: p.tenantId,
      target: { type: "agent", id: a.id },
      ip: clientIp(req),
      details: { version },
    });
    return a;
  });

  app.delete("/api/studio/agents/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.publish");
    const { id } = req.params as { id: string };
    await ctx.agents.archive(p.tenantId, id);
    await ctx.audit.record({
      actor: actor(p),
      action: "agent.archive",
      tenantId: p.tenantId,
      target: { type: "agent", id },
      ip: clientIp(req),
    });
    return { ok: true };
  });

  app.get("/api/studio/agents/:id/docs", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.read");
    const a = await ctx.agents.require(
      p.tenantId,
      (req.params as { id: string }).id,
    );
    const keys = (await ctx.apiKeys.list(p.tenantId)).filter(
      (k) =>
        !k.revokedAt && (k.agentIds.length === 0 || k.agentIds.includes(a.id)),
    );
    const input = {
      name: a.name,
      slug: a.slug,
      description: a.description,
      baseUrl: await publicBaseUrl(ctx, req),
      rateLimitPerMinute: keys[0]?.rateLimitPerMinute ?? 60,
      memory: a.draft.memory,
      publishedVersion: a.publishedVersion,
    };
    return {
      markdown: agentDocsMarkdown(input),
      openapi: agentOpenApi(input),
      baseUrl: agentBaseUrl(input.baseUrl, a.slug),
    };
  });

  app.get("/api/studio/agents/:id/export", async (req, reply) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.read");
    const data = await ctx.agents.export(
      p.tenantId,
      (req.params as { id: string }).id,
    );
    return reply
      .header(
        "Content-Disposition",
        `attachment; filename="${data.agent.slug}.nexus-agent.json"`,
      )
      .send(data);
  });
}
