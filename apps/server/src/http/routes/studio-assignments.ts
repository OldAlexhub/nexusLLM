import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { AppContext } from "../../context";
import { AppError } from "../../modules/shared";
import {
  openSse,
  disconnectSignal,
  requireUser,
  requirePerm,
  requireStudioHeader,
  parse,
} from "../helpers";
import { action } from "../../modules/automation/task-store";
import { rules, spec } from "../../modules/automation/plan";
import { schedule } from "../../modules/automation/schedule";
export function registerAssignments(app: FastifyInstance, ctx: AppContext) {
  const a = ctx.assignments,
    path = "/api/studio/assignments",
    key = z.string().min(1).max(160);
  const owner = async (
    req: FastifyRequest,
    reply: FastifyReply,
    header = true,
  ) => {
    if (header) requireStudioHeader(req);
    reply.header("Cache-Control", "private, no-store");
    const p = await requireUser(ctx, req);
    requirePerm(p, "agents.write");
    requirePerm(p, "chat.use");
    return [p.tenantId, p.userId] as const;
  };
  const task = (req: FastifyRequest) =>
    parse(z.object({ id: key }), req.params).id;
  app.get(path, async (req, reply) =>
    a.dashboard(...(await owner(req, reply))),
  );
  app.get(path + "/:id", async (req, reply) =>
    a.details(...(await owner(req, reply)), task(req)),
  );
  app.post(path, async (req, reply) => {
    const p = await owner(req, reply);
    parse(spec, req.body);
    return a.create(...p, req.body);
  });
  app.post(path + "/settings", async (req, reply) => {
    const p = await owner(req, reply),
      b = parse(
        z.object({ project: key.optional(), policy: rules.optional() }),
        req.body,
      );
    if (b.policy) return a.configure(...p, b.project ?? "", b.policy);
    return (await a.settings(...p, b.project)).at(-1);
  });
  app.post(path + "/series/:id", async (req, reply) => {
    const p = await owner(req, reply);
    return a.seriesAction(
      ...p,
      task(req),
      parse(
        z.object({
          op: z.enum(["pause", "resume", "cancel", "edit"]),
          schedule: schedule.optional(),
        }),
        req.body,
      ),
    );
  });
  app.post(path + "/:id/control", async (req, reply) => {
    const p = await owner(req, reply);
    parse(action, req.body);
    return a.control(...p, task(req), req.body);
  });
  app.get(path + "/:id/files/:file", async (req, reply) => {
    const p = await owner(req, reply, false);
    const f = await a.download(
      ...p,
      task(req),
      parse(z.object({ file: key }), req.params).file,
    );
    return reply
      .header("Content-Security-Policy", "sandbox; default-src 'none'")
      .header("X-Content-Type-Options", "nosniff")
      .header(
        "Content-Disposition",
        'attachment; filename="' + f.name.replace(/[^\w.-]/g, "_") + '"',
      )
      .type(f.mime)
      .send(f.bytes);
  });
  app.post(path + "/watch", async (req, reply) => {
    const [t, u] = await owner(req, reply);
    const ctl = disconnectSignal(req, reply),
      sse = openSse(reply);
    try {
      let last = "";
      for (let i = 0; i < 30 && !ctl.signal.aborted; i++) {
        const row = await ctx.db.get(
          "SELECT max(updated_at) changed,count(*) total FROM assignments WHERE tenant_id=? AND user_id=?",
          [t, u],
        );
        const next = JSON.stringify(row);
        if (last !== next || i % 5 === 0) sse.event("update", {});
        last = next;
        await wait(1000, undefined, { signal: ctl.signal });
      }
    } catch (e) {
      if (!ctl.signal.aborted) ctx.log.warn("Assignment stream stopped");
    } finally {
      sse.end();
    }
  });
  app.post("/api/assignment-client/:id/control", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const token = req.headers.authorization?.match(
      /^Bearer ([a-f0-9]{64})$/,
    )?.[1];
    if (!token) throw AppError.forbidden("Link an active assignment first.");
    return a.remote(
      task(req),
      token,
      parse(
        z
          .object({ op: z.enum(["status", "pause", "resume", "cancel"]) })
          .strict(),
        req.body,
      ).op,
    );
  });
  app.post("/api/assignment-client/:id", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const token = req.headers.authorization?.match(
      /^Bearer ([a-f0-9]{64})$/,
    )?.[1];
    if (!token) throw AppError.forbidden("Pair a waiting client first.");
    return a.client(
      task(req),
      token,
      parse(
        z
          .object({
            client: z.enum(["desktop", "vscode"]),
            entries: z
              .array(
                z
                  .string()
                  .min(1)
                  .max(220)
                  .regex(/^[^\\/\x00-\x1f]+$/),
              )
              .max(200),
          })
          .strict(),
        req.body,
      ),
    );
  });
}
