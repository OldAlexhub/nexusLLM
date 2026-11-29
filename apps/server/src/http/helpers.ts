import type { FastifyReply, FastifyRequest } from "fastify";
import type { z } from "zod";
import type { AppContext } from "../context";
import type { Surface } from "../modules/nexus-adapter";
import { can, type Permission, type UserPrincipal } from "../modules/security";
import { AppError } from "../modules/shared";

declare module "fastify" {
  interface FastifyRequest {
    surface: Surface;
  }
}

export const SESSION_COOKIE = "nxllm_session";
export const CSRF_HEADER = "x-nexus-llm";

export function clientIp(req: FastifyRequest): string {
  return req.ip || req.socket.remoteAddress || "unknown";
}

export function isHttps(req: FastifyRequest): boolean {
  return (
    String(req.headers["x-forwarded-proto"] ?? "")
      .split(",")[0]
      ?.trim() === "https"
  );
}

/** Session principal or 401. On the public surface, accounts must use two-step verification. */
export async function requireUser(
  ctx: AppContext,
  req: FastifyRequest,
): Promise<UserPrincipal> {
  const p = await ctx.identity.resolveSession(req.cookies[SESSION_COOKIE]);
  if (!p) throw AppError.unauthorized();
  if (req.surface === "public" && !(p.totpEnabled && p.mfa)) {
    throw AppError.forbidden(
      "Remote access to Studio requires two-step verification. Sign in from the private network and enable it under System Settings › Security.",
    );
  }
  return p;
}

export function requirePerm(p: UserPrincipal, perm: Permission): void {
  if (!can(p.platformRole, p.tenantRole, perm)) throw AppError.forbidden();
}

export function userCan(p: UserPrincipal, perm: Permission): boolean {
  return can(p.platformRole, p.tenantRole, perm);
}

/** CSRF defence for cookie-authenticated state changes: browsers can't send custom headers cross-site without CORS. */
export function requireStudioHeader(req: FastifyRequest): void {
  if (req.headers[CSRF_HEADER] !== "studio")
    throw AppError.forbidden("This request must come from Nexus LLM Studio.");
}

export function parse<T extends z.ZodTypeAny>(
  schema: T,
  value: unknown,
): z.infer<T> {
  const r = schema.safeParse(value ?? {});
  if (!r.success) {
    const first = r.error.issues[0];
    throw AppError.invalid(
      first
        ? `${first.path.join(".") || "request"}: ${first.message}`
        : "The request is invalid.",
    );
  }
  return r.data;
}

export function actor(p: UserPrincipal) {
  return { type: "user" as const, id: p.userId, name: p.username };
}

/** Server-Sent Events writer on a hijacked reply. */
export function openSse(
  reply: FastifyReply,
  extraHeaders: Record<string, string> = {},
) {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  res.flushHeaders?.();
  const heartbeat = setInterval(
    () => res.writable && res.write(": keep-alive\n\n"),
    15_000,
  );
  return {
    event(name: string, data: unknown) {
      if (res.writable)
        res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    data(data: unknown) {
      if (res.writable)
        res.write(
          `data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`,
        );
    },
    end() {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    },
  };
}

/** AbortSignal that fires when the client disconnects. */
export function disconnectSignal(
  req: FastifyRequest,
  reply: FastifyReply,
): AbortController {
  const ctl = new AbortController();
  const onClose = () => {
    if (!reply.raw.writableFinished) ctl.abort();
  };
  reply.raw.on("close", onClose);
  req.raw.on("aborted", () => ctl.abort());
  return ctl;
}

export function errorBody(e: AppError) {
  return e.toJSON();
}
