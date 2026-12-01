import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { AppError, newId, nowIso } from "../../modules/shared";
import {
  Projects,
  PROJECT_TEMPLATES,
  projectPurposeSchema,
} from "../../modules/projects";
import { agentConfigSchema } from "../../modules/agents";
import { fromJson } from "../../modules/db";
import {
  actor,
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";

export function registerStudioProjects(app: FastifyInstance, ctx: AppContext) {
  const projects = new Projects(ctx);
  app.get("/api/studio/project-builder/templates", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const saved = await ctx.db.all<{
      id: string;
      name: string;
      configuration: string;
    }>(
      "SELECT id,name,configuration FROM project_templates WHERE tenant_id=? AND user_id=? ORDER BY name",
      [p.tenantId, p.userId],
    );
    return {
      builtIn: PROJECT_TEMPLATES,
      saved: saved.map((t) => ({
        ...t,
        configuration: fromJson(t.configuration, {}),
      })),
    };
  });
  app.post("/api/studio/project-builder/recommend", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    return projects.recommend(parse(projectPurposeSchema, req.body));
  });
  app.post("/api/studio/projects/build", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    requirePerm(p, "knowledge.write");
    const body = parse(
      z.object({
        purpose: projectPurposeSchema,
        config: agentConfigSchema.partial().optional(),
      }),
      req.body,
    );
    return projects.create(p.tenantId, p.userId, body.purpose, body.config);
  });
  app.get("/api/studio/projects/:id", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    return projects.require(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
  app.put("/api/studio/projects/:id/configuration", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    const body = parse(
      z.object({
        purpose: projectPurposeSchema,
        config: agentConfigSchema.partial(),
      }),
      req.body,
    );
    return projects.update(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      body.purpose,
      body.config,
    );
  });
  app.post("/api/studio/projects/:id/playground", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    return projects.conversation(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
  app.post("/api/studio/projects/:id/convert", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    requirePerm(p, "knowledge.write");
    return projects.convert(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
  });
  app.get("/api/studio/projects/:id/activity", async (req) => {
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    const project = await projects.require(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
    );
    return {
      usage: await ctx.db.all(
        "SELECT at,endpoint,status,prompt_tokens,completion_tokens,latency_ms,model FROM usage_events WHERE tenant_id=? AND agent_id=? ORDER BY at DESC LIMIT 100",
        [p.tenantId, project.agent_id],
      ),
      skills: await ctx.db.all(
        "SELECT skill_id,status,summary,error,created_at FROM skill_runs WHERE tenant_id=? AND agent_id=? ORDER BY created_at DESC LIMIT 100",
        [p.tenantId, project.agent_id],
      ),
    };
  });
  app.post("/api/studio/projects/:id/duplicate", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    requirePerm(p, "knowledge.write");
    const body = parse(
      z.object({ name: z.string().trim().min(1).max(80) }),
      req.body,
    );
    return projects.duplicate(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      body.name,
    );
  });
  app.post("/api/studio/projects/:id/template", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    const body = parse(
      z.object({ name: z.string().trim().min(1).max(80) }),
      req.body,
    );
    return projects.saveTemplate(
      p.tenantId,
      p.userId,
      (req.params as { id: string }).id,
      body.name,
    );
  });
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
      const project = await ctx.db.get<{ id: string; agent_id: string | null }>(
        "SELECT id,agent_id FROM projects WHERE id=? AND tenant_id=? AND user_id=? FOR UPDATE",
        [id, p.tenantId, p.userId],
      );
      if (!project) throw AppError.notFound("Project");
      if (project.agent_id) {
        requirePerm(p, "agents.write");
        await ctx.db.get(
          "SELECT id FROM agents WHERE id=? AND tenant_id=? FOR UPDATE",
          [project.agent_id, p.tenantId],
        );
        const agent = await ctx.agents.require(p.tenantId, project.agent_id);
        if (agent.status === "published") requirePerm(p, "agents.publish");
        // Removing the project must not leave its published API active.
        await ctx.agents.archive(p.tenantId, project.agent_id);
      }
      await ctx.audit.record({
        tenantId: p.tenantId,
        actor: actor(p),
        action: "project.delete",
        target: { type: "project", id },
        details: {
          archivedAgentId: project.agent_id,
          conversationsPreserved: true,
          knowledgePreserved: true,
        },
      });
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
    return { ok: true, conversationsPreserved: true, knowledgePreserved: true };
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
      "UPDATE conversations SET project_id=?,agent_id=COALESCE((SELECT agent_id FROM projects WHERE id=? AND tenant_id=? AND user_id=?),agent_id),updated_at=? WHERE id=? AND tenant_id=? AND user_id=?",
      [
        projectId,
        projectId,
        p.tenantId,
        p.userId,
        nowIso(),
        id,
        p.tenantId,
        p.userId,
      ],
    );
    return { ok: true };
  });
}
