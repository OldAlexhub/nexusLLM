import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { requireUser, requireStudioHeader, parse } from "../helpers";
import { AppError } from "../../modules/shared";
import {
  policy,
  campaign,
  allocation,
  stopAreas,
  key,
} from "../../modules/lifecycle/plan";
import { preview } from "../../modules/lifecycle/backup";
const timestamp = z.number().int().safe().nonnegative();
const consent = z.literal(true);
const input = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("board"),
    start: timestamp.optional(),
    end: timestamp.optional(),
  }),
  z.strictObject({
    op: z.literal("configure"),
    value: policy,
    revision: timestamp,
    consent: z.boolean(),
  }),
  z.strictObject({
    op: z.literal("control"),
    area: z.enum(stopAreas),
    resume: z.boolean(),
    consent,
  }),
  z.strictObject({ op: z.literal("tomorrow"), consent }),
  z.strictObject({
    op: z.literal("ask"),
    text: z.string().trim().min(1).max(500),
  }),
  z.strictObject({
    op: z.literal("report"),
    period: z.enum(["daily", "weekly", "monthly", "quarterly", "annual"]),
  }),
  z.strictObject({
    op: z.literal("allocate"),
    id: key,
    version: timestamp,
    value: allocation,
    consent,
  }),
  z.strictObject({ op: z.literal("campaign"), value: campaign, consent }),
  z.strictObject({
    op: z.literal("change"),
    id: key,
    state: z.enum(["active", "paused", "archived", "terminated"]),
    consent,
  }),
  z.strictObject({ op: z.literal("replay"), id: timestamp, consent }),
  z.strictObject({
    op: z.literal("task"),
    id: key,
    action: z.enum(["pause", "resume", "cancel"]),
    revision: timestamp,
    consent,
  }),
  z.strictObject({ op: z.literal("inventory") }),
  z.strictObject({ op: z.literal("cleanup"), consent }),
  z.strictObject({ op: z.literal("backup"), models: z.boolean(), consent }),
  z.strictObject({ op: z.literal("preview"), id: key }),
]);
export function registerLifecycle(app: FastifyInstance, ctx: AppContext) {
  app.post(
    "/api/studio/lifecycle",
    { bodyLimit: 256 * 1024 },
    async (req, reply) => {
      requireStudioHeader(req);
      const user = await requireUser(ctx, req),
        t = user.tenantId,
        u = user.userId,
        l = ctx.lifecycle;
      reply.header("Cache-Control", "private, no-store");
      await l.owner(t, u);
      const b = parse(input, req.body);
      switch (b.op) {
        case "board":
          return l.board(t, u, b.start, b.end);
        case "configure":
          return l.configure(t, u, b.value, b.revision, b.consent);
        case "control":
          return l.stop(t, u, b.area, b.resume);
        case "tomorrow":
          return l.tomorrow(t, u);
        case "ask":
          return l.ask(t, u, b.text);
        case "report":
          return l.report(await l.current(t, u), b.period, Date.now(), true);
        case "allocate":
          await l.allocate(t, u, b.id, b.version, b.value);
          return { updated: true };
        case "campaign":
          return l.create(t, u, b.value, b.consent);
        case "change":
          await l.change(t, u, b.id, b.state);
          return { updated: true };
        case "replay":
          await l.replay(t, u, b.id);
          return { queued: true };
        case "task":
          await ctx.assignments.control(t, u, b.id, {
            op: b.action,
            revision: b.revision,
          });
          return { updated: true };
        case "inventory":
          return {
            inventory: await l.inventory(t, u),
            eligible: await l.cleanup(await l.current(t, u), Date.now()),
          };
        case "cleanup":
          return l.cleanup(await l.current(t, u), Date.now(), true);
        case "backup":
          return l.requestBackup(t, u, b.models);
        case "preview":
          if (
            !(await ctx.db.get(
              "SELECT 1 FROM lifecycle_backups WHERE tenant_id=? AND user_id=? AND id=? AND state='verified'",
              [t, u, b.id],
            ))
          )
            throw AppError.invalid("Verified backup unavailable.");
          return preview(b.id).catch(() => {
            throw AppError.invalid(
              "Archive verification failed. Check the key, files and integrity.",
            );
          });
      }
    },
  );
}
