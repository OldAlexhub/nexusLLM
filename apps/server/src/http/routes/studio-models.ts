import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { diskSpace } from "../../modules/engine";
import { catalogEntry, EXCLUDED_MODELS } from "../../modules/models";
import { AppError } from "../../modules/shared";
import { actor, clientIp, parse, requirePerm, requireStudioHeader, requireUser } from "../helpers";

export function registerStudioModels(app: FastifyInstance, ctx: AppContext) {
  app.get("/api/studio/models", async (req) => {
    const p = requireUser(ctx, req);
    const installed = ctx.models.list().map((m) => ({
      ...m,
      filePath: p.platformRole ? m.filePath : undefined,
      facts: m.facts ? { ...m.facts, chatTemplate: undefined } : null,
      isDefault: ctx.settings.get(`models.default.${m.kind}`, null) === m.id,
      loaded: ctx.engine.pool.status().some((w) => w.modelId === m.id && w.state === "ready"),
      fit: ctx.engine.pool.preview(ctx.models.workerModel(m)),
    }));
    return {
      installed,
      defaults: { chat: ctx.models.defaultModel("chat")?.id ?? null, embedding: ctx.models.defaultModel("embedding")?.id ?? null },
      catalog: ctx.models.catalog(),
      excluded: EXCLUDED_MODELS,
      disk: diskSpace(ctx.config.modelsDir),
      engine: ctx.engine.runtime.describe(),
    };
  });

  app.get("/api/studio/engine", async (req) => {
    const p = requireUser(ctx, req);
    requirePerm(p, "models.manage");
    return ctx.engine.status();
  });

  app.post("/api/studio/engine/install", async (req) => {
    requireStudioHeader(req);
    const p = requireUser(ctx, req);
    requirePerm(p, "models.manage");
    const { variant } = parse(z.object({ variant: z.string().max(40) }), req.body);
    const v = ctx.engine.runtime.variants().find((x) => x.key === variant);
    if (!v || !v.supportedHere) throw AppError.invalid("That engine build isn't available for this operating system.");
    if (v.installed) return { alreadyInstalled: true };
    const existing = ctx.jobs.list({ type: "engine.install", active: true });
    if (existing.length) return { job: existing[0] };
    const job = ctx.jobs.enqueue("engine.install", `Install inference engine (${v.label})`, { variant }, { createdBy: p.userId });
    ctx.audit.record({ actor: actor(p), action: "engine.install", ip: clientIp(req), details: { variant } });
    return { job };
  });

  app.post("/api/studio/models/install", async (req) => {
    requireStudioHeader(req);
    const p = requireUser(ctx, req);
    requirePerm(p, "models.manage");
    const { catalogId, confirmLarge } = parse(z.object({ catalogId: z.string().max(80), confirmLarge: z.boolean().default(false) }), req.body);
    const c = catalogEntry(catalogId);
    if (!c) throw AppError.notFound("Catalog model");
    const size = c.files.reduce((a, f) => a + f.size, 0);
    const free = diskSpace(ctx.config.modelsDir)?.freeBytes ?? Number.MAX_SAFE_INTEGER;
    if (size + 2 * 1024 ** 3 > free) throw AppError.invalid(`Not enough disk space: the download needs ${(size / 1024 ** 3).toFixed(1)} GB plus 2 GB headroom.`);
    // Never start a large download without the owner's explicit confirmation.
    if (size > 4 * 1024 ** 3 && !confirmLarge) throw AppError.conflict(`${c.name} is a ${(size / 1024 ** 3).toFixed(1)} GB download. Confirm to continue.`);
    const active = ctx.jobs.list({ type: "models.install", active: true }).find((j) => j.payload.catalogId === catalogId);
    if (active) return { job: active };
    const job = ctx.jobs.enqueue("models.install", `Download ${c.name}`, { catalogId }, { createdBy: p.userId });
    ctx.audit.record({ actor: actor(p), action: "model.install", ip: clientIp(req), details: { catalogId, bytes: size, license: c.license.id } });
    return { job };
  });

  app.post("/api/studio/models/import", async (req) => {
    requireStudioHeader(req);
    const p = requireUser(ctx, req);
    requirePerm(p, "platform.manage");
    const body = parse(z.object({ path: z.string().min(3).max(1000), mode: z.enum(["copy", "reference"]).default("reference"), name: z.string().max(100).optional() }), req.body);
    const m = ctx.models.importLocal(body.path, body.mode, body.name);
    ctx.audit.record({ actor: actor(p), action: "model.import", ip: clientIp(req), target: { type: "model", id: m.id }, details: { mode: body.mode } });
    return m;
  });

  app.patch("/api/studio/models/:id", async (req) => {
    requireStudioHeader(req);
    const p = requireUser(ctx, req);
    requirePerm(p, "models.manage");
    const { id } = req.params as { id: string };
    const body = parse(z.object({ enabled: z.boolean().optional(), default: z.boolean().optional() }), req.body);
    const m = ctx.models.require(id);
    if (body.enabled !== undefined) ctx.models.setEnabled(id, body.enabled);
    if (body.default) ctx.models.setDefault(m.kind, id);
    return ctx.models.require(id);
  });

  app.post("/api/studio/models/:id/unload", async (req) => {
    requireStudioHeader(req);
    const p = requireUser(ctx, req);
    requirePerm(p, "models.manage");
    await ctx.engine.pool.unload((req.params as { id: string }).id);
    return { ok: true };
  });

  app.post("/api/studio/models/:id/load", async (req) => {
    requireStudioHeader(req);
    const p = requireUser(ctx, req);
    requirePerm(p, "models.manage");
    const m = ctx.models.require((req.params as { id: string }).id);
    const lease = await ctx.engine.pool.acquire(ctx.models.workerModel(m));
    lease.release();
    return { ok: true, worker: ctx.engine.pool.status().find((w) => w.modelId === m.id) };
  });

  app.delete("/api/studio/models/:id", async (req) => {
    requireStudioHeader(req);
    const p = requireUser(ctx, req);
    requirePerm(p, "models.manage");
    const { id } = req.params as { id: string };
    const m = ctx.models.require(id);
    const users = ctx.db.all<{ name: string }>("SELECT name FROM agents WHERE json_extract(draft, '$.modelId') = ? AND status != 'archived'", [id]);
    const r = await ctx.models.remove(id);
    ctx.audit.record({ actor: actor(p), action: "model.remove", ip: clientIp(req), target: { type: "model", id }, details: { name: m.name, deletedFiles: r.deletedFiles } });
    return { ...r, affectedSpecialists: users.map((u) => u.name) };
  });

  app.get("/api/studio/models/:id/log", async (req) => {
    const p = requireUser(ctx, req);
    requirePerm(p, "models.manage");
    return { lines: ctx.engine.pool.engineLog((req.params as { id: string }).id) };
  });
}
