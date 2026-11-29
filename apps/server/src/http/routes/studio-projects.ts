import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { AppError, newId, nowIso } from "../../modules/shared";
import {
  actor,
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";

export function registerStudioProjects(app: FastifyInstance, ctx: AppContext) {
  const input = z.object({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(2000).default(""),
    instructions: z.string().max(12000).default(""),
  });
  app.get("/api/studio/projects", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    return ctx.db.all(
      `SELECT p.*, (SELECT COUNT(*) FROM conversations c WHERE c.project_id=p.id) AS conversations
      FROM projects p WHERE tenant_id=? AND user_id=? ORDER BY updated_at DESC`,
      [p.tenantId, p.userId],
    );
  });
  app.post("/api/studio/projects", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const body = parse(input, req.body);
    const id = newId("prj");
    const now = nowIso();
    await ctx.db.run(
      "INSERT INTO projects (id,tenant_id,user_id,name,description,instructions,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)",
      [
        id,
        p.tenantId,
        p.userId,
        body.name,
        body.description,
        body.instructions,
        now,
        now,
      ],
    );
    await ctx.audit.record({
      actor: actor(p),
      action: "project.create",
      tenantId: p.tenantId,
      target: { type: "project", id },
    });
    return { id, ...body };
  });
  app.patch("/api/studio/projects/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const { id } = req.params as { id: string };
    const body = parse(input, req.body);
    const result = await ctx.db.run(
      "UPDATE projects SET name=?,description=?,instructions=?,updated_at=? WHERE id=? AND tenant_id=? AND user_id=?",
      [
        body.name,
        body.description,
        body.instructions,
        nowIso(),
        id,
        p.tenantId,
        p.userId,
      ],
    );
    if (!result.changes) throw AppError.notFound("Project");
    return { id, ...body };
  });
  app.delete("/api/studio/projects/:id", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const { id } = req.params as { id: string };
    requirePerm(p, "chat.use");
    await ctx.db.transaction(async () => {
      await ctx.db.get("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
        `coding:${p.tenantId}:${p.userId}`,
      ]);
      if (
        !(await ctx.db.get(
          "SELECT id FROM projects WHERE id=? AND tenant_id=? AND user_id=? FOR UPDATE",
          [id, p.tenantId, p.userId],
        ))
      )
        throw AppError.notFound("Project");
      await ctx.db.run(
        "UPDATE conversations SET project_id=NULL WHERE project_id=? AND tenant_id=? AND user_id=?",
        [id, p.tenantId, p.userId],
      );
      const repository = await ctx.db.get<{ id: string }>(
        "SELECT id FROM coding_repositories WHERE project_id=? AND tenant_id=? AND user_id=?",
        [id, p.tenantId, p.userId],
      );
      if (repository)
        await ctx.coding.remove(p.tenantId, p.userId, repository.id);
      await ctx.db.run(
        "DELETE FROM projects WHERE id=? AND tenant_id=? AND user_id=?",
        [id, p.tenantId, p.userId],
      );
    });
    return { ok: true, conversationsPreserved: true };
  });
  app.put("/api/studio/conversations/:id/project", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const { id } = req.params as { id: string };
    const { projectId } = parse(
      z.object({ projectId: z.string().nullable() }),
      req.body,
    );
    await ctx.chat.conversation(p.tenantId, p.userId, id);
    if (
      projectId &&
      !(await ctx.db.get(
        "SELECT id FROM projects WHERE id=? AND tenant_id=? AND user_id=?",
        [projectId, p.tenantId, p.userId],
      ))
    )
      throw AppError.notFound("Project");
    await ctx.db.run(
      "UPDATE conversations SET project_id=?,updated_at=? WHERE id=? AND tenant_id=? AND user_id=?",
      [projectId, nowIso(), id, p.tenantId, p.userId],
    );
    return { ok: true };
  });
}
