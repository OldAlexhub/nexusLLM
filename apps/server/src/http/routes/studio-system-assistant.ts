import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import {
  assistantSnapshot,
  explainSystem,
} from "../../modules/diagnostics/assistant";
import { AppError } from "../../modules/shared";
import {
  disconnectSignal,
  parse,
  requirePerm,
  requireStudioHeader,
  requireUser,
} from "../helpers";

export function registerSystemAssistant(app: FastifyInstance, ctx: AppContext) {
  const active = new Set<string>();
  app.get("/api/studio/system/assistant", async (req) => {
    const user = await requireUser(ctx, req);
    requirePerm(user, "models.manage");
    return assistantSnapshot(ctx);
  });
  app.post("/api/studio/system/assistant", async (req, reply) => {
    requireStudioHeader(req);
    const user = await requireUser(ctx, req);
    requirePerm(user, "models.manage");
    const { question } = parse(
      z.object({ question: z.string().trim().min(1).max(1000) }).strict(),
      req.body,
    );
    if (active.has(user.userId) || active.size >= 2)
      throw AppError.conflict(
        "An administrative explanation is already running. Wait for it to finish or cancel it.",
      );
    const retry = ctx.rateLimiter.take(`system-assistant:${user.userId}`, 6);
    if (retry)
      throw new AppError(
        "rate_limited",
        "Wait before requesting another explanation.",
        { retryAfterSeconds: retry },
      );
    active.add(user.userId);
    const controller = disconnectSignal(req, reply);
    const timer = setTimeout(() => controller.abort(), 120000);
    try {
      return await explainSystem(
        ctx,
        user.tenantId,
        user.userId,
        question,
        controller.signal,
      );
    } catch (error) {
      if (controller.signal.aborted)
        throw AppError.conflict(
          "The explanation was cancelled or reached its two-minute limit. The diagnostic checks remain available.",
        );
      throw error;
    } finally {
      clearTimeout(timer);
      active.delete(user.userId);
    }
  });
}
