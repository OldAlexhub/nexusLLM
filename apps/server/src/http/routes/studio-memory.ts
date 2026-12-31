import { centerRoutes } from "./memory-center";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Readable } from "node:stream";
import type { AppContext } from "../../context";
import type { UserPrincipal } from "../../modules/security";
import { AppError } from "../../modules/shared";
import { assessMemoryPair } from "../../modules/memory/assessment";
import {
  actor,
  clientIp,
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
  disconnectSignal,
  userCan,
} from "../helpers";

const scopeEnum = z.enum([
  "user",
  "project",
  "agent",
  "customer",
  "organization",
]);
const kindEnum = z.enum(["semantic", "episodic", "procedural", "preference"]);

/** Personal memories are visible only to their owner; other scopes need memory permissions in the workspace. */
function visibleFilter(p: UserPrincipal, scope: string | undefined) {
  if (scope === "project")
    return { scope: "project" as const, userId: p.userId };
  if (scope === "user" || !userCan(p, "memory.write"))
    return { scope: "user" as const, userId: p.userId };
  return scope ? { scope: scope as "agent" | "customer" | "organization" } : {};
}

export function registerStudioMemory(app: FastifyInstance, ctx: AppContext) {
  centerRoutes(app, ctx);
  app.post("/api/studio/memory/compare", async (req, reply) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    const body = parse(
      z
        .object({
          projectId: z.string().max(100).nullable().default(null),
          ids: z.array(z.string().min(1).max(100)).length(2),
          revision: z.string().regex(/^[a-f0-9]{64}$/),
          modelId: z.string().min(1).max(100).optional(),
        })
        .strict(),
      req.body,
    );
    const retry = ctx.rateLimiter.take(
      `memory-compare:${p.tenantId}:${p.userId}`,
      4,
    );
    if (retry)
      throw new AppError(
        "rate_limited",
        "Wait before another memory comparison.",
        { retryAfterSeconds: retry },
      );
    const result = await assessMemoryPair(
      ctx,
      p.tenantId,
      p.userId,
      body,
      disconnectSignal(req, reply).signal,
    );
    const current = await requireUser(ctx, req);
    requirePerm(current, "memory.read");
    if (current.userId !== p.userId || current.tenantId !== p.tenantId)
      throw AppError.forbidden("The memory comparison session changed.");
    await ctx.audit.record({
      actor: actor(p),
      tenantId: p.tenantId,
      action: "memory.compare",
      details: {
        sources: body.ids,
        revision: body.revision,
        modelId: result.modelId,
        relation: result.relation,
      },
    });
    return result;
  });
  app.post("/api/studio/memory/semantic-review", async (req, reply) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    const body = parse(
      z.object({ projectId: z.string().nullable().default(null) }).strict(),
      req.body,
    );
    const retry = ctx.rateLimiter.take(
      `memory-review:${p.tenantId}:${p.userId}`,
      4,
    );
    if (retry)
      throw new AppError(
        "rate_limited",
        "Wait before another semantic memory scan.",
        { retryAfterSeconds: retry },
      );
    const result = await ctx.memory.semanticReview(
      p.tenantId,
      p.userId,
      body.projectId,
      disconnectSignal(req, reply).signal,
    );
    const current = await requireUser(ctx, req);
    requirePerm(current, "memory.read");
    if (current.userId !== p.userId || current.tenantId !== p.tenantId)
      throw AppError.forbidden("The memory review session changed.");
    return result;
  });
  app.post("/api/studio/memory/reconcile", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    const body = parse(
      z
        .object({
          projectId: z.string().nullable().default(null),
          ids: z.array(z.string().max(100)).length(2),
          revision: z.string().regex(/^[a-f0-9]{64}$/),
          content: z.string().trim().min(1).max(4000),
          confirm: z.literal(true),
        })
        .strict(),
      req.body,
    );
    return ctx.db.transaction(async () => {
      const result = await ctx.memory.reconcile(
        p.tenantId,
        p.userId,
        body.projectId,
        body.ids,
        body.revision,
        body.content,
      );
      await ctx.audit.record({
        actor: actor(p),
        tenantId: p.tenantId,
        action: "memory.reconcile",
        target: { type: "memory", id: result.memory.id },
        details: { sources: body.ids, reviewId: result.id },
      });
      return result;
    });
  });
  app.get("/api/studio/memory/reconciliations", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    const query = parse(
      z.object({ projectId: z.string().optional() }).strict(),
      req.query,
    );
    return ctx.memory.reconciliations(
      p.tenantId,
      p.userId,
      query.projectId ?? null,
    );
  });
  app.get("/api/studio/memory", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    const q = parse(
      z.object({
        scope: scopeEnum.optional(),
        q: z.string().max(200).optional(),
        agentId: z.string().optional(),
        projectId: z.string().optional(),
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
      ...(q.projectId ? { projectId: q.projectId } : {}),
      ...(q.customerRef ? { customerRef: q.customerRef } : {}),
      ...(q.status ? { status: q.status } : {}),
    });
    // Other users' personal memories are never listed, even to administrators.
    return all.filter(
      (m) => !["user", "project"].includes(m.scope) || m.userId === p.userId,
    );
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
        projectId: z.string().optional(),
        customerRef: z.string().max(128).optional(),
        importance: z.number().min(0).max(1).default(0.5),
        validUntil: z.string().datetime().nullable().optional(),
      }),
      req.body,
    );
    requirePerm(p, "memory.read");
    if (!["user", "project"].includes(body.scope))
      requirePerm(p, "memory.write");
    if (body.agentId) await ctx.agents.require(p.tenantId, body.agentId);
    const m = await ctx.memory.add({
      tenantId: p.tenantId,
      scope: body.scope,
      content: body.content,
      kind: body.kind,
      source: "owner_entered",
      userId: ["user", "project"].includes(body.scope) ? p.userId : null,
      projectId: body.projectId ?? null,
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
      ["user", "project"].includes(m.scope)
        ? m.userId !== p.userId
        : !userCan(p, "memory.write")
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
    return reply
      .type("application/json; charset=utf-8")
      .header("Cache-Control", "no-store")
      .header(
        "Content-Disposition",
        'attachment; filename="nexus-llm-memory.json"',
      )
      .send(
        Readable.from(
          (async function* () {
            yield `{"format":"nexus-llm.memory/v1","exportedAt":${JSON.stringify(new Date().toISOString())},"memories":[`;
            let first = true;
            for await (const memory of ctx.memory.exportForUser(
              p.tenantId,
              p.userId,
              userCan(p, "memory.write"),
            )) {
              yield (first ? "" : ",") + JSON.stringify(memory);
              first = false;
            }
            yield "]}";
          })(),
        ),
      );
  });

  app.get("/api/studio/memory/preferences", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    return ctx.memory.learningPreference(p.tenantId, p.userId);
  });
  app.put("/api/studio/memory/preferences", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    const body = parse(
      z.object({ autoSuggest: z.boolean() }).strict(),
      req.body,
    );
    return ctx.memory.setLearningPreference(
      p.tenantId,
      p.userId,
      body.autoSuggest,
    );
  });
  app.get("/api/studio/memory/suggestions", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    return ctx.memory.suggestions(p.tenantId, p.userId);
  });
  app.post("/api/studio/memory/suggestions/:id/decision", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    const { id } = req.params as { id: string };
    const body = parse(
      z
        .object({
          decision: z.enum(["accept", "replace", "reject"]),
          revision: z.string().max(64).optional(),
        })
        .strict(),
      req.body,
    );
    return ctx.db.transaction(async () => {
      const result = await ctx.memory.decideSuggestion(
        p.tenantId,
        p.userId,
        id,
        body.decision,
        body.revision,
      );
      await ctx.audit.record({
        actor: actor(p),
        tenantId: p.tenantId,
        action: "memory.suggestion." + body.decision,
        target: { type: "memory_suggestion", id },
      });
      return result;
    });
  });
  app.post("/api/studio/memory/consolidate", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    const body = parse(
      z.object({ projectId: z.string().nullable().default(null) }).strict(),
      req.body,
    );
    const result = await ctx.memory.consolidate(
      p.tenantId,
      p.userId,
      body.projectId,
    );
    await ctx.audit.record({
      actor: actor(p),
      tenantId: p.tenantId,
      action: "memory.consolidate",
      details: result,
    });
    return result;
  });
}
