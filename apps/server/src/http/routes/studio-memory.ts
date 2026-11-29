import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import type { UserPrincipal } from "../../modules/security";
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

const scopeEnum = z.enum(["user", "agent", "customer", "organization"]);
const kindEnum = z.enum(["semantic", "episodic", "procedural", "preference"]);

/** Personal memories are visible only to their owner; other scopes need memory permissions in the workspace. */
function visibleFilter(p: UserPrincipal, scope: string | undefined) {
  if (scope === "user" || !userCan(p, "memory.write"))
    return { scope: "user" as const, userId: p.userId };
  return scope ? { scope: scope as "agent" | "customer" | "organization" } : {};
}

export function registerStudioMemory(app: FastifyInstance, ctx: AppContext) {
  app.get("/api/studio/memory", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    const q = parse(
      z.object({
        scope: scopeEnum.optional(),
        q: z.string().max(200).optional(),
        agentId: z.string().optional(),
        customerRef: z.string().max(128).optional(),
        status: z.enum(["active", "archived"]).optional(),
      }),
      req.query,
    );
    const f = visibleFilter(p, q.scope);
    const all = await ctx.memory.list(p.tenantId, {
      ...f,
      ...(q.q ? { q: q.q } : {}),
      ...(q.agentId ? { agentId: q.agentId } : {}),
      ...(q.customerRef ? { customerRef: q.customerRef } : {}),
      ...(q.status ? { status: q.status } : {}),
    });
    // Other users' personal memories are never listed, even to administrators.
    return all.filter((m) => m.scope !== "user" || m.userId === p.userId);
  });

  app.post("/api/studio/memory", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const body = parse(
      z.object({
        scope: scopeEnum.default("user"),
        content: z.string().min(1).max(4000),
        kind: kindEnum.default("semantic"),
        agentId: z.string().optional(),
        customerRef: z.string().max(128).optional(),
        importance: z.number().min(0).max(1).default(0.5),
        validUntil: z.string().datetime().nullable().optional(),
      }),
      req.body,
    );
    if (body.scope !== "user") requirePerm(p, "memory.write");
    if (body.agentId) await ctx.agents.require(p.tenantId, body.agentId);
    const m = await ctx.memory.add({
      tenantId: p.tenantId,
      scope: body.scope,
      content: body.content,
      kind: body.kind,
      source: "owner_entered",
      userId: body.scope === "user" ? p.userId : null,
      agentId: body.agentId ?? null,
      customerRef: body.customerRef ?? null,
      importance: body.importance,
      validUntil: body.validUntil ?? null,
    });
    await ctx.audit.record({
      actor: actor(p),
      action: "memory.create",
      tenantId: p.tenantId,
      target: { type: "memory", id: m.id },
      ip: clientIp(req),
      details: { scope: m.scope },
    });
    return m;
  });

  const assertEditable = async (p: UserPrincipal, id: string) => {
    const m = await ctx.memory.require(p.tenantId, id);
    // Someone else's personal memory is reported as missing, not forbidden (no existence leak).
    if (
      m.scope === "user" ? m.userId !== p.userId : !userCan(p, "memory.write")
    )
      throw AppError.notFound("Memory");
    return m;
  };

  app.patch("/api/studio/memory/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const { id } = req.params as { id: string };
    await assertEditable(p, id);
    const body = parse(
      z.object({
        content: z.string().min(1).max(4000).optional(),
        importance: z.number().min(0).max(1).optional(),
        status: z.enum(["active", "archived"]).optional(),
        kind: kindEnum.optional(),
        validUntil: z.string().datetime().nullable().optional(),
      }),
      req.body,
    );
    const m = await ctx.memory.update(p.tenantId, id, body);
    await ctx.audit.record({
      actor: actor(p),
      action: "memory.update",
      tenantId: p.tenantId,
      target: { type: "memory", id },
      ip: clientIp(req),
    });
    return m;
  });

  app.delete("/api/studio/memory/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const { id } = req.params as { id: string };
    await assertEditable(p, id);
    await ctx.memory.delete(p.tenantId, id);
    await ctx.audit.record({
      actor: actor(p),
      action: "memory.delete",
      tenantId: p.tenantId,
      target: { type: "memory", id },
      ip: clientIp(req),
    });
    return { ok: true };
  });

  app.get("/api/studio/memory/export", async (req, reply) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    const mine = await ctx.memory.list(p.tenantId, {
      scope: "user",
      userId: p.userId,
      limit: 500,
    });
    const shared = userCan(p, "memory.write")
      ? (await ctx.memory.list(p.tenantId, { limit: 500 })).filter(
          (m) => m.scope !== "user",
        )
      : [];
    return reply
      .header(
        "Content-Disposition",
        'attachment; filename="nexus-llm-memory.json"',
      )
      .send({
        format: "nexus-llm.memory/v1",
        exportedAt: new Date().toISOString(),
        memories: [...mine, ...shared].map(({ embedded: _e, ...m }) => m),
      });
  });
}
