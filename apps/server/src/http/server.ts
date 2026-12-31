import { registerStudioProjects } from "./routes/studio-projects";
import { registerDesktop } from "./routes/studio-desktop";
import { registerStudioSkills } from "./routes/studio-skills";
import { readiness } from "../modules/diagnostics";
import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AppContext } from "../context";
import { classifySurface } from "../modules/nexus-adapter";
import { AppError, isAppError } from "../modules/shared";
import { registerGateway } from "./routes/gateway";
import { registerStudioAdmin } from "./routes/studio-admin";
import { registerStudioAgents } from "./routes/studio-agents";
import { registerStudioAuth } from "./routes/studio-auth";
import { registerStudioChat } from "./routes/studio-chat";
import { registerAssignments } from "./routes/studio-assignments";
import { registerNvnm } from "./routes/studio-nvnm";
import { registerLifecycle } from "./routes/studio-lifecycle";
import { registerEvolution } from "./routes/studio-evolution";
import { registerAcademy } from "./routes/studio-academy";
import { registerLearning } from "./routes/studio-learning";
import { registerStudioAutomation } from "./routes/studio-automation";
import { registerStudioTraining } from "./routes/studio-training";
import { registerStudioEvaluation } from "./routes/studio-evaluation";
import { registerStudioAttachments } from "./routes/studio-attachments";
import { registerStudioCoding } from "./routes/studio-coding";
import { registerStudioKnowledge } from "./routes/studio-knowledge";
import { registerStudioMemory } from "./routes/studio-memory";
import { registerStudioModels } from "./routes/studio-models";
import { registerStudioSystem } from "./routes/studio-system";
import { registerSystemAssistant } from "./routes/studio-system-assistant";
import { registerIntegrations } from "./routes/studio-integrations";
import { registerDatabaseTools } from "./routes/studio-database-tools";
import { registerMcp } from "./routes/studio-mcp";

/** Paths reachable from the public internet. Everything else is private unless public Studio access is enabled. */
const PUBLIC_PATHS =
  /^\/(health$|ready$|live$|v1\/|agents\/[a-z0-9-]+\/v1(\/|$))/;

const STUDIO_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

export async function buildServer(ctx: AppContext): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    // Only Nexus's gateway (on loopback) may set X-Forwarded-For.
    trustProxy: ["127.0.0.1", "::1"],
    bodyLimit: 4 * 1024 * 1024,
    requestTimeout: 0,
  });

  // Accept empty JSON bodies (e.g. DELETE with a JSON content type) instead of failing with 400.
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser(
    "application/json",
    { parseAs: "string" },
    (_req, body, done) => {
      const text = String(body ?? "");
      if (!text.trim()) return done(null, undefined);
      try {
        done(null, JSON.parse(text));
      } catch {
        done(
          AppError.invalid("The request body is not valid JSON."),
          undefined,
        );
      }
    },
  );

  await app.register(cookie);
  await app.register(multipart, {
    limits: { fileSize: 50 * 1024 * 1024, files: 10, fields: 20 },
  });

  app.decorateRequest("surface", "private");
  app.addHook("onRequest", async (req, reply) => {
    req.surface = classifySurface(req.headers.host);
    if (req.surface === "public") {
      const path = req.url.split("?")[0]!;
      if (PUBLIC_PATHS.test(path)) return;
      const publicStudio = await ctx.settings.get<boolean>(
        "security.publicStudio",
        false,
      );
      if (!PUBLIC_PATHS.test(path) && !publicStudio) {
        // Management stays private: answer as if nothing were here.
        return reply
          .status(404)
          .type("application/json")
          .send({
            error: {
              type: "not_found",
              code: "not_found",
              message: "Not found.",
            },
          });
      }
    }
  });

  app.addHook("onSend", async (req, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    const type = String(reply.getHeader("content-type") ?? "");
    if (type.startsWith("text/html"))
      reply.header("Content-Security-Policy", STUDIO_CSP);
    if (req.url.startsWith("/api/")) reply.header("Cache-Control", "no-store");
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    if (isAppError(err)) {
      if (err.options.retryAfterSeconds)
        reply.header("Retry-After", String(err.options.retryAfterSeconds));
      return reply.status(err.status).send(err.toJSON());
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      const message =
        status === 413
          ? "The upload is too large."
          : (err as Error).message || "The request is invalid.";
      return reply
        .status(status)
        .send(
          new AppError(
            status === 413
              ? "invalid_request"
              : status === 404
                ? "not_found"
                : "invalid_request",
            message,
          ).toJSON(),
        );
    }
    ctx.log.error("request failed", {
      method: req.method,
      path: req.url.split("?")[0],
      err: err as Error,
    });
    return reply
      .status(500)
      .send(
        new AppError(
          "internal",
          "Something went wrong on the server. The details are in the application log.",
        ).toJSON(),
      );
  });

  // Fast liveness for Nexus's health monitor: no model loading, no database writes.
  app.get("/live", async () => ({
    status: "ok",
    service: "nexus-llm",
    version: ctx.config.version,
  }));
  app.get("/health", async (_req, reply) => {
    const state = await readiness(ctx);
    return reply.status(state.ready ? 200 : 503).send({
      status: state.ready ? "ok" : "unavailable",
      service: "nexus-llm",
      version: ctx.config.version,
      ...state,
    });
  });
  app.get("/ready", async (_req, reply) => {
    const state = await readiness(ctx);
    return reply.status(state.ready ? 200 : 503).send(state);
  });

  registerStudioAuth(app, ctx);
  registerStudioSystem(app, ctx);
  registerSystemAssistant(app, ctx);
  registerIntegrations(app, ctx);
  registerDatabaseTools(app, ctx);
  registerMcp(app, ctx);
  registerStudioModels(app, ctx);
  registerStudioChat(app, ctx);
  registerStudioAutomation(app, ctx);
  registerAssignments(app, ctx);
  registerLearning(app, ctx);
  registerAcademy(app, ctx);
  registerEvolution(app, ctx);
  registerLifecycle(app, ctx);
  registerNvnm(app, ctx);
  registerStudioTraining(app, ctx);
  registerStudioEvaluation(app, ctx);
  registerStudioAttachments(app, ctx);
  registerStudioCoding(app, ctx);
  registerStudioProjects(app, ctx);
  const desktop = registerDesktop(app, ctx);
  registerStudioSkills(app, ctx);
  registerStudioKnowledge(app, ctx);
  registerStudioMemory(app, ctx);
  registerStudioAgents(app, ctx);
  registerStudioAdmin(app, ctx);
  registerGateway(app, ctx, desktop);

  const studioDir = ctx.config.studioDir;
  if (studioDir && existsSync(join(studioDir, "index.html"))) {
    await app.register(fastifyStatic, {
      root: studioDir,
      prefix: "/",
      index: ["index.html"],
      wildcard: false,
      cacheControl: false,
      setHeaders: (res, path) => {
        res.header(
          "Cache-Control",
          /\/assets\//.test(path.replace(/\\/g, "/"))
            ? "public, max-age=31536000, immutable"
            : "no-cache",
        );
      },
    });
  }

  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split("?")[0]!;
    if (
      path.startsWith("/api/") ||
      path.startsWith("/v1/") ||
      path.startsWith("/agents/")
    ) {
      return reply
        .status(404)
        .send(AppError.notFound("This endpoint").toJSON());
    }
    if (
      req.method === "GET" &&
      studioDir &&
      existsSync(join(studioDir, "index.html"))
    ) {
      return reply.type("text/html; charset=utf-8").sendFile("index.html");
    }
    return reply
      .status(404)
      .type("text/plain")
      .send(
        studioDir
          ? "Not found"
          : "Nexus LLM is running. The Studio has not been built (run npm run build).",
      );
  });

  return app;
}
