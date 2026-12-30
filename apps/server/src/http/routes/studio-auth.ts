import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { can, ROLE_LABELS, type Permission } from "../../modules/security";
import { AppError } from "../../modules/shared";
import {
  actor,
  clientIp,
  isHttps,
  parse,
  requireStudioHeader,
  requireUser,
  SESSION_COOKIE,
} from "../helpers";

const PERMISSIONS: Permission[] = [
  "platform.manage",
  "models.manage",
  "training.manage",
  "members.manage",
  "chat.use",
  "agents.read",
  "agents.write",
  "agents.publish",
  "knowledge.read",
  "knowledge.write",
  "memory.read",
  "memory.write",
  "keys.manage",
  "usage.read",
  "audit.read",
];

export function registerStudioAuth(app: FastifyInstance, ctx: AppContext) {
  const setCookie = (
    reply: import("fastify").FastifyReply,
    req: import("fastify").FastifyRequest,
    token: string,
    expiresAt: string,
  ) =>
    reply.setCookie(SESSION_COOKIE, token, {
      path: "/",
      httpOnly: true,
      sameSite: "strict",
      secure: isHttps(req),
      expires: new Date(expiresAt),
    });

  // Use the same clock as the authenticator check, even behind a proxy.
  // A client clock is never an input to verification.
  app.get("/api/studio/time", async () => ({ serverTimeMs: Date.now() }));

  app.get("/api/studio/session", async (req) => {
    if (await ctx.identity.needsSetup())
      return { setupRequired: true, setupAllowed: req.surface === "private" };
    const p = await ctx.identity.resolveSession(req.cookies[SESSION_COOKIE]);
    if (!p) return { setupRequired: false, user: null, surface: req.surface };
    const tenant = (await ctx.tenants.get(p.tenantId))!;
    const workspaces = p.platformRole
      ? (await ctx.tenants.list()).filter((t) => t.status === "active")
      : (await ctx.tenants.forUser(p.userId)).filter(
          (t) => t.status === "active",
        );
    return {
      setupRequired: false,
      surface: req.surface,
      mfaRequiredHere: req.surface === "public",
      user: {
        id: p.userId,
        username: p.username,
        displayName: p.displayName,
        platformRole: p.platformRole,
        tenantRole: p.tenantRole,
        roleLabel: ROLE_LABELS[p.platformRole ?? p.tenantRole ?? "member"],
        totpEnabled: p.totpEnabled,
      },
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        kind: tenant.kind,
      },
      workspaces: workspaces.map((t) => ({
        id: t.id,
        name: t.name,
        kind: t.kind,
      })),
      permissions: PERMISSIONS.filter((x) =>
        can(p.platformRole, p.tenantRole, x),
      ),
      warnings: p.platformRole ? ctx.config.warnings : [],
    };
  });

  app.post("/api/studio/setup", async (req, reply) => {
    requireStudioHeader(req);
    if (req.surface !== "private")
      throw AppError.forbidden(
        "First-time setup is only available from the server or the private network.",
      );
    if (!(await ctx.identity.needsSetup()))
      throw AppError.conflict("Nexus LLM is already set up.");
    const body = parse(
      z.object({
        setupCode: z.string().min(5).max(20),
        username: z.string().min(3).max(64),
        displayName: z.string().max(100).default(""),
        password: z.string().min(1).max(256),
        workspaceName: z.string().min(1).max(100),
      }),
      req.body,
    );
    const gate = ctx.loginGuard.check("setup", clientIp(req));
    if (!gate.allowed)
      throw new AppError(
        "rate_limited",
        "Too many attempts. Wait a few minutes.",
        { retryAfterSeconds: gate.retryAfterSeconds },
      );
    if (!(await ctx.identity.checkSetupCode(body.setupCode))) {
      ctx.loginGuard.fail("setup", clientIp(req));
      throw AppError.invalid(
        "That setup code is not correct or has expired. Find the current code in the application log (Nexus › Applications › Nexus LLM › Logs).",
      );
    }
    const s = await ctx.db.transaction(async () => {
      await ctx.db.get("SELECT pg_advisory_xact_lock(781634093)");
      if (!(await ctx.identity.needsSetup()))
        throw AppError.conflict("Nexus LLM is already set up.");
      if (!(await ctx.identity.checkSetupCode(body.setupCode)))
        throw AppError.invalid("The setup code has expired.");
      const user = await ctx.identity.createUser({
        username: body.username,
        displayName: body.displayName || body.username,
        password: body.password,
        platformRole: "owner",
      });
      const tenant = await ctx.tenants.create(body.workspaceName, "owner");
      await ctx.identity.consumeSetupCode();
      await ctx.audit.record({
        actor: { type: "user", id: user.id, name: user.username },
        action: "platform.setup",
        tenantId: tenant.id,
        ip: clientIp(req),
      });
      return await ctx.identity.createSession(user.id, tenant.id, {
        mfa: false,
        ip: clientIp(req),
        userAgent: String(req.headers["user-agent"] ?? ""),
      });
    });
    setCookie(reply, req, s.token, s.expiresAt);
    return { ok: true };
  });

  app.post("/api/studio/login", async (req, reply) => {
    requireStudioHeader(req);
    const body = parse(
      z.object({
        username: z.string().trim().min(1).max(64),
        password: z.string().min(1).max(256),
        code: z.string().max(12).optional(),
      }),
      req.body,
    );
    const ip = clientIp(req);
    const gate = ctx.loginGuard.check(body.username, ip);
    if (!gate.allowed)
      throw new AppError(
        "rate_limited",
        `Five unsuccessful attempts from this address. Try again in ${Math.floor(gate.retryAfterSeconds / 60)}m ${gate.retryAfterSeconds % 60}s.`,
        { retryAfterSeconds: gate.retryAfterSeconds },
      );
    const user = await ctx.identity.verifyCredentials(
      body.username,
      body.password,
    );
    if (!user) {
      ctx.loginGuard.fail(body.username, ip);
      await ctx.audit.record({
        actor: { type: "user", name: body.username.slice(0, 64) },
        action: "auth.login_failed",
        ip,
      });
      throw AppError.unauthorized("That username and password don't match.");
    }
    if (user.totp_enabled && !body.code)
      return reply.status(200).send({ ok: false, mfaRequired: true });
    if (!ctx.identity.checkTotp(user, body.code)) {
      ctx.loginGuard.fail(body.username, ip);
      throw AppError.unauthorized(
        "Verification failed. Check the Nexus LLM entry in your authenticator and sync the clocks on your phone and server before trying a fresh code.",
      );
    }
    if (req.surface === "public" && !user.totp_enabled)
      throw AppError.forbidden(
        "Remote access to Studio requires two-step verification. Sign in from the private network and enable it first.",
      );
    const tenant = await ctx.identity.resolveTenantAccess(user, null);
    if (!tenant)
      throw AppError.forbidden(
        "Your account isn't a member of any active workspace.",
      );
    ctx.loginGuard.succeed(body.username, ip);
    const s = await ctx.identity.createSession(user.id, tenant.tenantId, {
      mfa: !!user.totp_enabled,
      ip,
      userAgent: String(req.headers["user-agent"] ?? ""),
    });
    await ctx.audit.record({
      actor: { type: "user", id: user.id, name: user.username },
      action: "auth.login",
      tenantId: tenant.tenantId,
      ip,
      details: { surface: req.surface, mfa: !!user.totp_enabled },
    });
    setCookie(reply, req, s.token, s.expiresAt);
    return { ok: true };
  });

  app.post("/api/studio/logout", async (req, reply) => {
    requireStudioHeader(req);
    const p = await ctx.identity.resolveSession(req.cookies[SESSION_COOKIE]);
    if (p) await ctx.identity.revokeSession(p.sessionId);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.post("/api/studio/password", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const body = parse(
      z.object({
        current: z.string().min(1),
        next: z.string().min(1).max(256),
      }),
      req.body,
    );
    await ctx.identity.changePassword(p.userId, body.current, body.next);
    await ctx.audit.record({
      actor: actor(p),
      action: "auth.password_changed",
      tenantId: p.tenantId,
      ip: clientIp(req),
    });
    return { ok: true, signedOut: true };
  });

  app.post("/api/studio/totp/begin", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    return await ctx.identity.beginTotp(p.userId);
  });

  app.post("/api/studio/totp/confirm", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const { code } = parse(
      z.object({ code: z.string().min(6).max(12) }),
      req.body,
    );
    await ctx.identity.confirmTotp(p.userId, code);
    await ctx.audit.record({
      actor: actor(p),
      action: "auth.totp_enabled",
      tenantId: p.tenantId,
      ip: clientIp(req),
    });
    return { ok: true };
  });

  app.post("/api/studio/totp/disable", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const { password } = parse(
      z.object({ password: z.string().min(1) }),
      req.body,
    );
    if (!(await ctx.identity.verifyCredentials(p.username, password)))
      throw AppError.invalid("Your password is not correct.");
    if (
      (await ctx.settings.get("security.publicStudio", false)) &&
      p.platformRole === "owner"
    )
      throw AppError.conflict(
        "Turn off remote Studio access before disabling two-step verification.",
      );
    await ctx.identity.disableTotp(p.userId);
    await ctx.audit.record({
      actor: actor(p),
      action: "auth.totp_disabled",
      tenantId: p.tenantId,
      ip: clientIp(req),
    });
    return { ok: true };
  });

  app.post("/api/studio/workspace", async (req) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    const { tenantId } = parse(z.object({ tenantId: z.string() }), req.body);
    await ctx.identity.switchTenant(
      p.sessionId,
      await ctx.identity.requireUser(p.userId),
      tenantId,
    );
    return { ok: true };
  });
}
