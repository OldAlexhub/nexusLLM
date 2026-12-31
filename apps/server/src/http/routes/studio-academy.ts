import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import {
  parse,
  requireUser,
  requireStudioHeader,
  requirePerm,
} from "../helpers";
import { spec } from "../../modules/academy/plan";
import type { Scope } from "../../modules/learning/report";
import { AppError } from "../../modules/shared";
const body = z
  .object({
    op: z.enum([
      "dashboard",
      "draft",
      "start",
      "pause",
      "resume",
      "cancel",
      "stop",
      "delete",
      "disable",
      "approve",
      "reject",
      "invalid",
      "export",
    ]),
    scope: z.string().max(160).default(""),
    id: z.string().min(1).max(160).optional(),
    input: spec.optional(),
    ordinal: z.number().int().positive().optional(),
    note: z.string().max(300).optional(),
    cap: z.number().int().min(1).max(10).default(4),
  })
  .strict();
export function registerAcademy(app: FastifyInstance, ctx: AppContext) {
  app.post("/api/studio/academy", async (req, reply) => {
    requireStudioHeader(req);
    const user = await requireUser(ctx, req);
    requirePerm(user, "chat.use");
    requirePerm(user, "memory.write");
    requirePerm(user, "agents.write");
    reply.header("Cache-Control", "private, no-store");
    const b = parse(body, req.body),
      s: Scope = [user.tenantId, user.userId, b.scope],
      a = ctx.academy;
    if (b.op === "dashboard") return a.dashboard(s, b.id);
    if (b.op === "draft" && b.input)
      return { id: await a.draft(s, b.input, b.id) };
    if ((!b.id && b.op !== "stop") || b.op === "draft")
      throw AppError.invalid("Select a study or enter an objective.");
    if (b.op === "export") {
      requirePerm(user, "training.manage");
      return a.export(s, b.id!, b.cap);
    }
    await a.control(s, b.id ?? "", b.op, b.ordinal, b.note);
    return { ok: true };
  });
}
