import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import {
  API_SCOPES,
  ROLE_LABELS,
  TENANT_ROLES,
  type ApiScope,
  type TenantRole,
} from "../../modules/security";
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

export function registerStudioAdmin(app: FastifyInstance, ctx: AppContext) {
  // ------------------------------------------------------------------ API keys

  app.get("/api/studio/keys", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "keys.manage");
    const agents = new Map(
      (await ctx.agents.list(p.tenantId)).map((a) => [a.id, a.name]),
    );
    return {
      keys: (await ctx.apiKeys.list(p.tenantId)).map((k) => ({
        ...k,
        agentNames: k.agentIds.map((id) => agents.get(id) ?? "(removed)"),
      })),
      scopes: API_SCOPES,
    };
  });

  app.post("/api/studio/keys", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "keys.manage");
    const body = parse(
      z.object({
        name: z.string().min(1).max(80),
        scopes: z.array(z.enum(API_SCOPES as [ApiScope, ...ApiScope[]])).min(1),
        agentIds: z.array(z.string()).max(50).default([]),
        rateLimitPerMinute: z.number().int().min(1).max(100_000).default(60),
        expiresAt: z.string().datetime().nullable().default(null),
      }),
      req.body,
    );
    // Base-model access bypasses specialists' instructions, so only owners/admins may grant it.
    if (body.scopes.includes("models.invoke") && !p.platformRole)
      throw AppError.forbidden(
        "Only platform administrators can create keys with direct model access.",
      );
    const { key, record } = await ctx.apiKeys.create({
      tenantId: p.tenantId,
      ...body,
      createdBy: p.userId,
    });
    await ctx.audit.record({
      actor: actor(p),
      action: "api_key.create",
      tenantId: p.tenantId,
      target: { type: "api_key", id: record.id },
      ip: clientIp(req),
      details: { scopes: body.scopes, agents: body.agentIds.length },
    });
    return { key, record };
  });

  app.post("/api/studio/keys/:id/rotate", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "keys.manage");
    const { id } = req.params as { id: string };
    const r = await ctx.apiKeys.rotate(p.tenantId, id, p.userId);
    await ctx.audit.record({
      actor: actor(p),
      action: "api_key.rotate",
      tenantId: p.tenantId,
      target: { type: "api_key", id },
      ip: clientIp(req),
      details: { newKey: r.record.id },
    });
    return r;
  });

  app.delete("/api/studio/keys/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "keys.manage");
    const { id } = req.params as { id: string };
    await ctx.apiKeys.revoke(p.tenantId, id);
    await ctx.audit.record({
      actor: actor(p),
      action: "api_key.revoke",
      tenantId: p.tenantId,
      target: { type: "api_key", id },
      ip: clientIp(req),
    });
    return { ok: true };
  });

  // ------------------------------------------------------------------ clients (tenants) and people

  app.get("/api/studio/tenants", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    return await Promise.all(
      (await ctx.tenants.list()).map(async (t) => ({
        ...t,
        members: (await ctx.tenants.members(t.id)).length,
        agents: (await ctx.agents.list(t.id)).length,
        keys: (await ctx.apiKeys.list(t.id)).filter((k) => !k.revokedAt).length,
      })),
    );
  });

  app.post("/api/studio/tenants", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    const { name } = parse(
      z.object({ name: z.string().min(1).max(100) }),
      req.body,
    );
    const t = await ctx.tenants.create(name, "client");
    await ctx.audit.record({
      actor: actor(p),
      action: "tenant.create",
      tenantId: t.id,
      target: { type: "tenant", id: t.id },
      ip: clientIp(req),
    });
    return t;
  });

  app.patch("/api/studio/tenants/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    const body = parse(
      z.object({
        name: z.string().min(1).max(100).optional(),
        status: z.enum(["active", "suspended"]).optional(),
        limits: z
          .object({
            maxConcurrentRequests: z.number().int().min(1).max(64).optional(),
            maxStorageMb: z.number().int().min(10).optional(),
          })
          .optional(),
      }),
      req.body,
    );
    const t = await ctx.tenants.update((req.params as { id: string }).id, body);
    await ctx.audit.record({
      actor: actor(p),
      action: "tenant.update",
      tenantId: t.id,
      target: { type: "tenant", id: t.id },
      ip: clientIp(req),
      details: body,
    });
    return t;
  });

  app.get("/api/studio/members", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "members.manage");
    return {
      members: (await ctx.tenants.members(p.tenantId)).map((m) => ({
        ...m,
        roleLabel: ROLE_LABELS[m.role],
      })),
      roles: TENANT_ROLES.map((r) => ({ id: r, label: ROLE_LABELS[r] })),
    };
  });

  /** Creates a user (if new) and adds them to the current workspace with a role. */
  app.post("/api/studio/members", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "members.manage");
    const body = parse(
      z.object({
        username: z.string().min(3).max(64),
        displayName: z.string().max(100).default(""),
        password: z.string().max(256).optional(),
        role: z.enum(TENANT_ROLES as [TenantRole, ...TenantRole[]]),
      }),
      req.body,
    );
    let u = await ctx.identity.findByUsername(body.username);
    if (!u) {
      if (!body.password)
        throw AppError.invalid("Set an initial password for the new user.");
      u = await ctx.identity.createUser({
        username: body.username,
        displayName: body.displayName || body.username,
        password: body.password,
        platformRole: null,
      });
    } else if (u.platform_role)
      throw AppError.conflict(
        "Platform administrators already have access to every workspace.",
      );
    await ctx.tenants.addMember(p.tenantId, u.id, body.role);
    await ctx.audit.record({
      actor: actor(p),
      action: "member.add",
      tenantId: p.tenantId,
      target: { type: "user", id: u.id },
      ip: clientIp(req),
      details: { role: body.role },
    });
    return { ok: true, userId: u.id };
  });

  app.delete("/api/studio/members/:userId", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "members.manage");
    const { userId } = req.params as { userId: string };
    if (userId === p.userId)
      throw AppError.conflict("You can't remove yourself.");
    await ctx.tenants.removeMember(p.tenantId, userId);
    await ctx.audit.record({
      actor: actor(p),
      action: "member.remove",
      tenantId: p.tenantId,
      target: { type: "user", id: userId },
      ip: clientIp(req),
    });
    return { ok: true };
  });

  // ------------------------------------------------------------------ activity

  app.get("/api/studio/audit", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "audit.read");
    const q = parse(
      z.object({
        before: z.coerce.number().int().optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
        all: z.coerce.boolean().default(false),
      }),
      req.query,
    );
    const tenantId = q.all && p.platformRole ? null : p.tenantId;
    return {
      entries: await ctx.audit.list({
        tenantId,
        limit: q.limit,
        ...(q.before ? { before: q.before } : {}),
      }),
    };
  });

  app.get("/api/studio/audit/verify", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    return await ctx.audit.verify();
  });

  app.get("/api/studio/jobs", async (req) => {
    const p = await requireUser(ctx, req);
    const { active } = parse(
      z.object({ active: z.coerce.boolean().default(false) }),
      req.query,
    );
    return await ctx.jobs.list({
      tenantId: p.tenantId,
      includePlatform: userCan(p, "models.manage"),
      active,
      limit: 100,
      privateUserId: p.userId,
    });
  });

  app.post("/api/studio/jobs/:id/cancel", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const { id } = req.params as { id: string };
    const j = await ctx.jobs.get(id);
    if (j?.type === "specialist.task" || j?.type === "assignments.run" || j?.type === "academy.step")
      throw AppError.notFound("Task");
    if (
      j &&
      [
        "agents.run",
        "training.run",
        "evaluation.run",
        "evaluation.lab",
        "coding.propose",
        "coding.test",
      ].includes(j.type) &&
      j.createdBy !== p.userId
    )
      throw AppError.notFound("Task");
    if (
      !j ||
      (j.tenantId === null
        ? !userCan(p, "models.manage")
        : j.tenantId !== p.tenantId)
    )
      throw AppError.notFound("Task");
    if (j.type === "agents.run") {
      await ctx.automation.cancel(
        p.tenantId,
        String(j.payload.runId),
        p.userId,
      );
      return ctx.jobs.require(id, p.tenantId);
    }
    if (j.type === "training.run") {
      await ctx.training.cancel(p.tenantId, String(j.payload.runId), p.userId);
      return ctx.jobs.require(id, p.tenantId);
    }
    if (j.type === "evaluation.lab") {
      await ctx.evaluation.lab.change(
        p.tenantId,
        p.userId,
        String(j.payload.runId),
        "cancel",
      );
      return ctx.jobs.require(id, p.tenantId);
    }
    if (j.type === "evaluation.run") {
      await ctx.evaluation.cancel(
        p.tenantId,
        String(j.payload.runId),
        p.userId,
      );
      return ctx.jobs.require(id, p.tenantId);
    }
    return await ctx.jobs.cancel(id);
  });
}
