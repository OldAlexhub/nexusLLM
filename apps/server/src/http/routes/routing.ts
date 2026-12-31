import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { AppError, nowIso } from "../../modules/shared";
import { policy } from "../../modules/orchestration";
import { schema, rank, version } from "../../modules/orchestration/policy";
import { inventory } from "../../modules/orchestration/tools";
import { profiles } from "../../modules/orchestration/profiles";
import {
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
  disconnectSignal,
} from "../helpers";
export function registerRouting(app: FastifyInstance, ctx: AppContext) {
  const base = "/api/studio/routing";
  async function owner(req: FastifyRequest) {
    if (req.method !== "GET") requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "chat.use");
    return [p.tenantId, p.userId] as const;
  }
  app.get(base, async (req) => {
    const [t, u] = await owner(req);
    return { version, ...(await policy(ctx, t, u)) };
  });
  app.get(base + "/inspect", async (req, reply) => {
    const [t, u] = await owner(req);
    const rows = await ctx.db.all<{
      decision: string;
      feedback: string;
      created_at: string;
      channel: string;
    }>(
      "SELECT decision,feedback,created_at,channel FROM routing_decisions WHERE tenant_id=? AND user_id=? ORDER BY created_at DESC LIMIT 100",
      [t, u],
    );
    const history = rows.map(({ decision, ...meta }) => ({
      ...JSON.parse(decision),
      ...meta,
    }));
    const stats = await ctx.db.all(
      "SELECT category,count(*)::int AS requests,count(*) FILTER(WHERE verified)::int AS verified,count(*) FILTER(WHERE outcome='failed')::int AS failed,count(*) FILTER(WHERE feedback='approval')::int AS approvals,count(*) FILTER(WHERE feedback='correction')::int AS corrections FROM routing_decisions WHERE tenant_id=? AND user_id=? GROUP BY category ORDER BY category",
      [t, u],
    );
    return {
      history,
      stats,
      models: await profiles(ctx, t, u, disconnectSignal(req, reply).signal),
      tools: await inventory(ctx, t, u, history),
      revisions: await ctx.db.all(
        "SELECT revision,policy,created_at FROM routing_policies WHERE tenant_id=? AND user_id=? ORDER BY revision DESC LIMIT 20",
        [t, u],
      ),
    };
  });
  app.post(base, async (req) => {
    const [t, u] = await owner(req);
    const next = parse(schema, req.body);
    await ctx.db.run(
      "INSERT INTO routing_policies(tenant_id,user_id,policy,created_at) VALUES(?,?,?,?)",
      [t, u, JSON.stringify(next), nowIso()],
    );
    return policy(ctx, t, u);
  });
  app.post(base + "/:id/feedback", async (req) => {
    const [t, u] = await owner(req);
    const { id } = req.params as { id: string };
    const { feedback } = parse(
      z.object({ feedback: z.enum(["approval", "correction"]) }),
      req.body,
    );
    const changed = await ctx.db.run(
      "UPDATE routing_decisions SET feedback=? WHERE id=? AND tenant_id=? AND user_id=?",
      [feedback, id, t, u],
    );
    if (!changed.changes) throw AppError.notFound("Decision");
    return { feedback };
  });
  app.post(base + "/:id/replay", async (req) => {
    const [t, u] = await owner(req);
    const { id } = req.params as { id: string };
    const next = parse(schema, req.body);
    const row = await ctx.db.get<{ decision: string }>(
      "SELECT decision FROM routing_decisions WHERE id=? AND tenant_id=? AND user_id=?",
      [id, t, u],
    );
    if (!row) throw AppError.notFound("Decision");
    const saved = JSON.parse(row.decision);
    return {
      previous: saved.selectedId ?? null,
      ...rank(saved.task, saved.alternatives, next),
      blockedTools: saved.tools.filter((s: string) => next.blocked.includes(s)),
    };
  });
}
