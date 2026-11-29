import { readiness } from "../../modules/diagnostics";
import { RESOURCE_SETTINGS_LOCK } from "../../modules/diagnostics/configuration";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import {
  DEFAULT_RESOURCE_SETTINGS,
  diskSpace,
  processMemoryBytes,
  type ResourceSettings,
} from "../../modules/engine";
import { NexusAppClient } from "../../modules/nexus-adapter";
import { AppError } from "../../modules/shared";
import {
  actor,
  clientIp,
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
  userCan,
} from "../helpers";

export function registerStudioSystem(app: FastifyInstance, ctx: AppContext) {
  app.get("/api/studio/dashboard", async (req) => {
    const p = await requireUser(ctx, req);
    const t = p.tenantId;
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const usage = (await ctx.db.get<{
      requests: number;
      prompt: number;
      completion: number;
      errors: number;
    }>(
      "SELECT COUNT(*) AS requests, COALESCE(SUM(prompt_tokens),0) AS prompt, COALESCE(SUM(completion_tokens),0) AS completion, COALESCE(SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END),0) AS errors FROM usage_events WHERE tenant_id = ? AND at > ?",
      [t, since],
    ))!;
    const apiRequests = (await ctx.db.get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM usage_events WHERE tenant_id = ? AND at > ? AND api_key_id IS NOT NULL",
      [t, since],
    ))!.n;
    const engine = await ctx.engine.status();
    return {
      conversations: (await ctx.chat.conversations(t, p.userId)).slice(0, 6),
      agents: (await ctx.agents.list(t)).map((a) => ({
        id: a.id,
        name: a.name,
        slug: a.slug,
        status: a.status,
        publishedVersion: a.publishedVersion,
      })),
      knowledgeBases: (await ctx.knowledge.list(t)).length,
      jobs: await ctx.jobs.list({
        tenantId: t,
        includePlatform: userCan(p, "models.manage"),
        active: true,
        privateUserId: p.userId,
      }),
      usage24h: { ...usage, apiRequests },
      models: (await ctx.models.list())
        .filter((m) => m.enabled)
        .map((m) => ({ id: m.id, name: m.name, kind: m.kind })),
      engine: {
        installed: !!engine.engine.installedVariant,
        workers: engine.workers,
        budget: engine.budget,
      },
      hardware: {
        cpuModel: engine.hardware.cpuModel,
        logicalCpus: engine.hardware.logicalCpus,
        totalMemoryBytes: engine.hardware.totalMemoryBytes,
        availableMemoryBytes: engine.hardware.availableMemoryBytes,
      },
      alerts: [
        ...(userCan(p, "models.manage")
          ? ctx.config.warnings.map((w) => ({ level: "warning", message: w }))
          : []),
        ...(!engine.engine.installedVariant
          ? [
              {
                level: "info",
                message:
                  "The inference engine isn't installed yet. Open Model Manager to install it.",
              },
            ]
          : []),
        ...((await ctx.models.list()).filter((m) => m.kind === "chat")
          .length === 0
          ? [{ level: "info", message: "No chat model is installed yet." }]
          : []),
        ...(engine.hardware.availableMemoryBytes < 2 * 1024 ** 3
          ? [
              {
                level: "warning",
                message:
                  "The server is low on free memory; large models may not load.",
              },
            ]
          : []),
      ],
    };
  });

  app.get("/api/studio/system", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "models.manage");
    const engine = await ctx.engine.status();
    const workersWithMemory = await Promise.all(
      engine.workers.map(async (w) => ({
        ...w,
        measuredBytes: w.pid ? await processMemoryBytes(w.pid) : null,
      })),
    );
    return {
      readiness: await readiness(ctx),
      database: {
        engine: "postgresql",
        migrations: await ctx.db.all(
          "SELECT id, applied_at FROM schema_migrations ORDER BY id",
        ),
      },
      version: ctx.config.version,
      uptimeSeconds: Math.round((Date.now() - ctx.startedAt) / 1000),
      nexus: {
        ...ctx.config.nexus,
        mode: ctx.config.nexus.managed
          ? "Nexus-managed"
          : ctx.config.dev
            ? "Development"
            : "Standalone",
      },
      paths: {
        data: ctx.config.dataDir,
        models: ctx.config.modelsDir,
        runtime: ctx.config.runtimeDir,
      },
      disk: {
        models: diskSpace(ctx.config.modelsDir),
        data: diskSpace(ctx.config.dataDir),
      },
      usage: {
        modelsBytes: await ctx.models.diskUsageBytes(),
        engineBytes: ctx.engine.runtime.diskUsageBytes(),
      },
      engine: {
        ...engine,
        workers: workersWithMemory,
        serverMemoryBytes: process.memoryUsage().rss,
      },
      resources: await ctx.engine.resourceSettings(),
      security: {
        publicStudio: await ctx.settings.get("security.publicStudio", false),
        masterKeySource: ctx.config.masterKeySource,
        telemetry: "none",
      },
      jobsLeader: ctx.jobs.isLeader,
      warnings: ctx.config.warnings,
      publicBaseUrl:
        ctx.config.publicBaseUrl ??
        (await ctx.settings.get<string | null>("gateway.publicBaseUrl", null)),
    };
  });

  app.get("/api/studio/system/nexus", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "models.manage");
    const client = NexusAppClient.fromEnv();
    if (!client)
      return {
        connected: false,
        reason: ctx.config.nexus.managed
          ? "Nexus did not provide an app token."
          : "Not running under Nexus Server.",
      };
    try {
      return { connected: true, health: await client.health() };
    } catch (e) {
      return { connected: false, reason: (e as Error).message };
    }
  });

  app.put("/api/studio/settings/resources", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "models.manage");
    const body = parse(
      z.object({
        ramBudgetMb: z
          .number()
          .int()
          .min(512)
          .max(1_048_576)
          .nullable()
          .optional(),
        threads: z.number().int().min(1).max(256).nullable().optional(),
        idleUnloadMinutes: z
          .number()
          .int()
          .min(1)
          .max(1440)
          .nullable()
          .optional(),
        maxContext: z.number().int().min(2048).max(131_072).optional(),
        chatSlots: z.number().int().min(1).max(8).optional(),
        allowOversized: z.boolean().optional(),
        accelerator: z.enum(["cpu", "vulkan", "cuda"]).optional(),
      }),
      req.body,
    );
    return ctx.db.transaction(async () => {
      await ctx.db.get("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
        RESOURCE_SETTINGS_LOCK,
      ]);
      const next: ResourceSettings = {
        ...DEFAULT_RESOURCE_SETTINGS,
        ...(await ctx.engine.resourceSettings()),
        ...body,
      };
      await ctx.settings.set("resources", next);
      await ctx.audit.record({
        actor: actor(p),
        action: "settings.resources",
        tenantId: p.tenantId,
        ip: clientIp(req),
        details: body,
      });
      return next;
    });
  });

  app.put("/api/studio/settings/security", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    const body = parse(
      z.object({
        publicStudio: z.boolean().optional(),
        publicBaseUrl: z.string().url().max(200).nullable().optional(),
      }),
      req.body,
    );
    if (body.publicStudio && !p.totpEnabled)
      throw AppError.conflict(
        "Turn on two-step verification for your account before allowing Studio on public addresses.",
      );
    if (body.publicStudio !== undefined)
      await ctx.settings.set("security.publicStudio", body.publicStudio);
    if (body.publicBaseUrl !== undefined)
      await ctx.settings.set(
        "gateway.publicBaseUrl",
        body.publicBaseUrl?.replace(/\/+$/, "") ?? null,
      );
    await ctx.audit.record({
      actor: actor(p),
      action: "settings.security",
      tenantId: p.tenantId,
      ip: clientIp(req),
      details: body,
    });
    return { ok: true };
  });

  app.get("/api/studio/usage", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "usage.read");
    const { days } = parse(
      z.object({ days: z.coerce.number().int().min(1).max(90).default(7) }),
      req.query,
    );
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const byDay = await ctx.db.all(
      'SELECT substr(at,1,10) AS day, COUNT(*) AS requests, SUM(prompt_tokens) AS prompt, SUM(completion_tokens) AS completion, SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END) AS errors, ROUND(AVG(latency_ms)) AS "avgLatencyMs" FROM usage_events WHERE tenant_id = ? AND at > ? GROUP BY day ORDER BY day',
      [p.tenantId, since],
    );
    const byKey = await ctx.db.all(
      'SELECT u.api_key_id AS "keyId", k.name AS "keyName", COUNT(*) AS requests, SUM(u.completion_tokens) AS completion, MAX(u.at) AS "lastAt" FROM usage_events u LEFT JOIN api_keys k ON k.id = u.api_key_id WHERE u.tenant_id = ? AND u.at > ? AND u.api_key_id IS NOT NULL GROUP BY u.api_key_id, k.name ORDER BY requests DESC',
      [p.tenantId, since],
    );
    const byAgent = await ctx.db.all(
      'SELECT u.agent_id AS "agentId", a.name AS "agentName", COUNT(*) AS requests, ROUND(AVG(u.latency_ms)) AS "avgLatencyMs", ROUND(AVG(u.ttft_ms)) AS "avgTtftMs" FROM usage_events u LEFT JOIN agents a ON a.id = u.agent_id WHERE u.tenant_id = ? AND u.at > ? AND u.agent_id IS NOT NULL GROUP BY u.agent_id, a.name ORDER BY requests DESC',
      [p.tenantId, since],
    );
    return { days, byDay, byKey, byAgent };
  });
}
