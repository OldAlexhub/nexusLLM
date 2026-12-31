import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import {
  parse,
  requireUser,
  requireStudioHeader,
  requirePerm,
} from "../helpers";
import { rules, spec, panelSchema } from "../../modules/evolution/policy";
import { summary } from "../../modules/evolution/monitor";
import { schedule } from "../../modules/evolution";
import { AppError } from "../../modules/shared";
const key = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/),
  version = z.number().int().nonnegative(),
  note = z.string().trim().min(3).max(300),
  at = z.number().int().positive().safe();
const body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("dashboard") }),
  z.object({
    op: z.literal("policy"),
    input: rules,
    version,
    note,
    consent: z.boolean(),
  }),
  z.object({
    op: z.literal("seal"),
    category: key,
    label: note,
    items: panelSchema,
  }),
  z.object({ op: z.literal("start"), input: spec }),
  z.object({ op: z.literal("schedule"), input: schedule, at }),
  z.object({ op: z.literal("stop"), id: key }),
  z.object({ op: z.literal("inspect"), id: key }),
  z.object({ op: z.literal("metrics"), id: key }),
  z.object({
    op: z.literal("control"),
    action: z.enum(["pause", "resume", "cancel"]),
    id: key,
  }),
  z.object({
    op: z.literal("review"),
    action: z.enum([
      "shadow",
      "approve",
      "quarantine",
      "defer",
      "more",
      "reject",
      "specialize",
    ]),
    id: key,
    note,
  }),
  z.object({ op: z.literal("activate"), id: key, confirm: z.literal(true) }),
  z.object({
    op: z.literal("advance"),
    slot: key,
    version,
    confirm: z.literal(true),
  }),
  z.object({
    op: z.literal("rollback"),
    slot: key,
    version,
    confirm: z.literal(true),
    note,
    at: at.optional(),
  }),
  z.object({
    op: z.literal("verify"),
    slot: key,
    version,
    request: key,
    passed: z.boolean(),
    note,
  }),
]);
export function registerEvolution(app: FastifyInstance, ctx: AppContext) {
  app.post(
    "/api/studio/evolution",
    { bodyLimit: 8 * 1024 ** 2 },
    async (req, reply) => {
      requireStudioHeader(req);
      const user = await requireUser(ctx, req);
      requirePerm(user, "training.manage");
      reply.header("Cache-Control", "private, no-store");
      const t = user.tenantId,
        u = user.userId,
        e = ctx.evolution;
      await e.owner(t, u);
      const b = parse(body, req.body);
      switch (b.op) {
        case "dashboard":
          return e.board(t, u);
        case "metrics":
          return summary(e, t, u, b.id);
        case "inspect":
          return e.inspect(t, u, b.id);
        case "policy":
          return e.configure(t, u, b.input, b.version, b.note, b.consent);
        case "start":
          return e.start(t, u, b.input);
        case "seal":
          return e.seal(t, u, b.label, b.category, b.items);
        case "schedule":
          return e.schedule(t, u, b.input, b.at);
        case "stop": {
          const ok = await ctx.db.run(
            "UPDATE evolution_schedules SET enabled=false WHERE id=? AND tenant_id=? AND user_id=?",
            [b.id, t, u],
          );
          if (!ok.changes) throw AppError.notFound("Schedule");
          await e.audit(t, u, "schedule disabled", { id: b.id });
          break;
        }
        case "control":
          await e.control(t, u, b.id, b.action);
          break;
        case "review":
          await e.review(t, u, b.id, b.action, b.note);
          break;
        case "activate":
          return (await e.activate(t, u, b.id)) ?? { ok: true };
        case "advance":
          return (await e.advance(t, u, b.slot, b.version)) ?? { ok: true };
        case "verify":
          await e.record(t, u, b.slot, b.version, b.request, b.passed, b.note);
          break;
        case "rollback":
          if (b.at) await e.scheduleRollback(t, u, b.slot, b.version, b.at);
          else return e.rollback(b.slot, b.version, b.note, [t, u]);
      }
      return { ok: true };
    },
  );
}
