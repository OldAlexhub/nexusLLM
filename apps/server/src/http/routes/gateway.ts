import { modeSchema, strategySchema } from "../../modules/orchestration/policy";
import type { Route } from "../../modules/orchestration";
import type { Prepared, PrepareInput } from "../../modules/chat";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { AppContext } from "../../context";
import {
  defaultEscalation,
  agentDocsMarkdown,
  agentOpenApi,
  type Agent,
} from "../../modules/agents";
import {
  complete,
  embed,
  streamCompletion,
  type ChatMessage,
  type CompletionParams,
  type Usage,
} from "../../modules/chat";
import { extractRememberRequest } from "../../modules/memory";
import { mediaKind } from "../../modules/skills/media";
import type { InstalledModel } from "../../modules/models";
import { keyAllowsAgent, type KeyPrincipal } from "../../modules/security";
import { AppError, isAppError } from "../../modules/shared";
import { disconnectSignal, openSse, parse } from "../helpers";
import { publicBaseUrl } from "./studio-agents";
import { invocationSchema, type SkillResult } from "../../modules/skills";
import {
  idempotencySchema,
  specialistTaskSchema,
} from "../../modules/api-tasks";

const contentSchema = z.union([
  z.string().max(200_000),
  z
    .array(
      z
        .object({ type: z.string(), text: z.string().max(200_000).optional() })
        .passthrough(),
    )
    .max(100),
]);

const chatSchema = z
  .object({
    model: z.string().max(200).optional(),
    messages: z
      .array(
        z.object({
          role: z.enum(["system", "developer", "user", "assistant", "tool"]),
          content: contentSchema.nullable().optional(),
          name: z.string().max(64).optional(),
          tool_call_id: z.string().max(200).optional(),
          tool_calls: z.unknown().optional(),
        }),
      )
      .min(1)
      .max(500),
    stream: z.boolean().default(false),
    stream_options: z
      .object({ include_usage: z.boolean().optional() })
      .optional(),
    max_tokens: z.number().int().min(1).max(32_768).optional(),
    max_completion_tokens: z.number().int().min(1).max(32_768).optional(),
    temperature: z.number().min(0).max(2).optional(),
    top_p: z.number().min(0).max(1).optional(),
    stop: z
      .union([z.string().max(200), z.array(z.string().max(200)).max(8)])
      .optional(),
    seed: z.number().int().optional(),
    n: z.number().int().optional(),
    user: z.string().max(128).optional(),
    response_format: z
      .object({ type: z.enum(["text", "json_object", "json_schema"]) })
      .passthrough()
      .optional(),
    reasoning_effort: z.enum(["low", "medium", "high"]).optional(),
    tools: z.array(z.unknown()).max(64).optional(),
    tool_choice: z.unknown().optional(),
    nexus_routing: modeSchema.optional(),
    nexus_strategy: strategySchema.optional(),
    nexus_skill: invocationSchema.optional(),
    nexus_editor: z.enum(["ask", "selection", "image"]).optional(),
    nexus_image: z
      .object({
        format: z.enum(["png", "jpeg", "webp"]),
        base64: z
          .string()
          .min(8)
          .max(2_800_000)
          .regex(/^[A-Za-z0-9+/]+={0,2}$/),
      })
      .strict()
      .optional(),
    nexus_application: z
      .object({
        name: z.string().trim().min(1).max(100),
        instructions: z.string().trim().min(1).max(12000),
      })
      .strict()
      .optional(),
  })
  .passthrough();

type ChatBody = z.infer<typeof chatSchema>;

function textOf(c: ChatBody["messages"][number]["content"]): string {
  if (c == null) return "";
  if (typeof c === "string") return c;
  return c.map((p) => (p.type === "text" ? (p.text ?? "") : "")).join("");
}

function normalizeMessages(body: ChatBody): ChatMessage[] {
  return body.messages.map((m) => ({
    role: m.role === "developer" ? "system" : m.role,
    content: textOf(m.content),
    ...(m.name ? { name: m.name } : {}),
    ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
    ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
  }));
}

const completionId = () => `chatcmpl-${randomBytes(12).toString("base64url")}`;

export function registerGateway(
  app: FastifyInstance,
  ctx: AppContext,
  desktop: ReturnType<typeof import("./studio-desktop").registerDesktop>,
) {
  const inflight = new Map<string, number>();

  async function authenticate(req: FastifyRequest): Promise<KeyPrincipal> {
    const header = req.headers.authorization;
    const presented = header?.startsWith("Bearer ")
      ? header.slice(7).trim()
      : (req.headers["x-api-key"] as string | undefined);
    const p = await ctx.apiKeys.verify(presented);
    if (!p)
      throw AppError.unauthorized(
        "A valid Nexus API key is required (Authorization: Bearer nx_live_…).",
      );
    const wait = ctx.rateLimiter.take(`key:${p.keyId}`, p.rateLimitPerMinute);
    if (wait > 0)
      throw new AppError("rate_limited", "Rate limit reached for this key.", {
        retryAfterSeconds: wait,
      });
    return p;
  }

  /** Per-tenant concurrency guard so one client can't starve others. */
  async function withTenantSlot<T>(
    tenantId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const limit =
      (await ctx.tenants.get(tenantId))?.limits.maxConcurrentRequests ?? 4;
    const n = inflight.get(tenantId) ?? 0;
    if (n >= limit)
      throw new AppError(
        "rate_limited",
        "Too many simultaneous requests for this workspace.",
        { retryAfterSeconds: 2 },
      );
    inflight.set(tenantId, n + 1);
    try {
      return await fn();
    } finally {
      inflight.set(tenantId, (inflight.get(tenantId) ?? 1) - 1);
    }
  }

  async function resolveAgent(key: KeyPrincipal, slug: string): Promise<Agent> {
    const a = await ctx.agents.bySlug(slug);
    // Another tenant's agent is reported as missing, not forbidden, so its existence isn't revealed.
    if (!a || a.tenantId !== key.tenantId)
      throw new AppError(
        "not_found",
        "No published specialist at this address.",
      );
    if (!keyAllowsAgent(key, a))
      throw AppError.forbidden(
        "This key isn't allowed to use this specialist.",
      );
    return a;
  }

  async function baseModelFor(
    key: KeyPrincipal,
    name: string,
  ): Promise<InstalledModel | null> {
    if (!key.scopes.includes("models.invoke")) return null;
    return (
      (await ctx.models.list()).find(
        (m) =>
          m.kind === "chat" &&
          m.enabled &&
          (m.id === name || m.catalogId === name || m.name === name),
      ) ?? null
    );
  }

  async function sendChat(
    req: FastifyRequest,
    reply: FastifyReply,
    key: KeyPrincipal,
    body: ChatBody,
    target: { agent: Agent } | { model: InstalledModel },
  ) {
    if (body.n && body.n > 1) throw AppError.invalid("n > 1 is not supported.");
    if ((body.nexus_editor === "image") !== !!body.nexus_image)
      throw AppError.invalid(
        "Editor image requests require exactly one image.",
      );
    if (
      body.nexus_editor &&
      (!("agent" in target) ||
        body.nexus_skill ||
        body.nexus_application ||
        body.tools?.length)
    )
      throw AppError.invalid(
        "Editor requests require a published project and cannot include tool calls.",
      );
    if (
      body.nexus_application &&
      (body.response_format?.type !== "json_schema" ||
        body.nexus_skill ||
        body.tools?.length)
    )
      throw AppError.invalid(
        "Application responses require response_format json_schema and cannot execute Nexus skills or native tools.",
      );
    if (body.nexus_application && !("agent" in target))
      throw AppError.invalid(
        "Application responses require a published specialist.",
      );
    if (
      body.nexus_application &&
      !(body.response_format?.json_schema as any)?.schema
    )
      throw AppError.invalid(
        "Application responses require a JSON response schema.",
      );
    const started = Date.now();
    const ctl = disconnectSignal(req, reply);
    const messages = normalizeMessages(body);
    const lastUser =
      [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const maxTokens = body.max_completion_tokens ?? body.max_tokens ?? null;
    const modelName =
      "agent" in target
        ? target.agent.slug
        : (target.model.catalogId ?? target.model.id);
    const agentId = "agent" in target ? target.agent.id : null;
    let route: Route | undefined, adaptive: Prepared | undefined;
    try {
      const sendDirect = async (result: SkillResult) => {
        const id = completionId(),
          created = Math.floor(Date.now() / 1000);
        const usage = result.usage ?? {
          prompt_tokens: 0,
          completion_tokens: 0,
          total_tokens: 0,
        };
        route?.record(result);
        const nexus = {
          execution: await route?.finish(result.status ?? "complete"),
          status: result.status ?? "complete",
          citations: result.citations ?? [],
          files: result.files ?? [],
          skill: result.skill,
          skill_run_id: result.runId ?? null,
          next_action: result.nextAction ?? null,
        };
        await ctx.chat.recordUsage({
          tenantId: key.tenantId,
          apiKeyId: key.keyId,
          agentId,
          model: result.model ?? `Nexus skill: ${result.skill ?? "project"}`,
          endpoint: "chat.completions",
          status: 200,
          usage,
          latencyMs: Date.now() - started,
        });
        if (body.stream) {
          const sse = openSse(reply);
          sse.data({
            id,
            object: "chat.completion.chunk",
            created,
            model: modelName,
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: result.text },
                finish_reason: null,
              },
            ],
          });
          sse.data({
            id,
            object: "chat.completion.chunk",
            created,
            model: modelName,
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            nexus,
          });
          if (body.stream_options?.include_usage)
            sse.data({
              id,
              object: "chat.completion.chunk",
              created,
              model: modelName,
              choices: [],
              usage,
            });
          sse.data("[DONE]");
          sse.end();
          return;
        }
        return reply.send({
          id,
          object: "chat.completion",
          created,
          model: modelName,
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: result.text },
              finish_reason: "stop",
            },
          ],
          usage,
          nexus,
        });
      };

      let lease: import("../../modules/engine").WorkerLease;
      let params: CompletionParams;
      let citations: unknown[] = [];
      let modelLabel: string;
      if ("agent" in target) {
        const config = await ctx.agents.publishedConfig(target.agent);
        if (!config)
          throw new AppError(
            "not_found",
            "No published specialist at this address.",
          );
        if (body.tools?.length)
          throw AppError.invalid(
            "Tool calling isn't available on specialist routes yet.",
          );
        if (body.nexus_editor && !config.tools.includes("vscode"))
          throw AppError.forbidden(
            "VS Code is disabled for this published project.",
          );
        const customerRef = body.user?.trim() || null;
        const memoryAccess =
          config.memory === "customer" && customerRef
            ? { tenantId: key.tenantId, agentId: target.agent.id, customerRef }
            : config.memory === "agent"
              ? { tenantId: key.tenantId, agentId: target.agent.id }
              : null;
        const project = config.skillOwnerId
          ? await ctx.db.get<{ id: string }>(
              "SELECT id FROM projects WHERE tenant_id=? AND user_id=? AND agent_id=?",
              [key.tenantId, config.skillOwnerId, target.agent.id],
            )
          : undefined;
        // Application callers own their records/reminders. Studio shortcuts must
        // not intercept their user intent. prepare() still applies every published
        // phrase/semantic boundary and rejects unsupported strict-source mode.
        // Selection text may contain URLs or web-search instructions. Never route
        // code through automatic skills or persist it as a memory request.
        const selection = body.nexus_editor === "selection";
        if (
          config.adaptiveModels?.length &&
          config.skillOwnerId &&
          !body.nexus_application
        ) {
          route = await ctx.orchestrator.open({
            api: true,
            tenantId: key.tenantId,
            userId: config.skillOwnerId,
            agentId: target.agent.id,
            config,
            query: lastUser,
            history: messages,
            mode: body.nexus_routing,
            strategy: body.nexus_strategy,
            signal: ctl.signal,
            selection,
          });
        }
        if (body.nexus_image) {
          if (!config.tools.includes("vision"))
            throw AppError.forbidden(
              "Image understanding is disabled for this project.",
            );
          const filename = "attachment." + body.nexus_image.format;
          const content = Buffer.from(body.nexus_image.base64, "base64");
          if (
            content.length > 2 * 1024 ** 2 ||
            mediaKind(filename, content) !== "image"
          )
            throw AppError.invalid("Choose a PNG, JPEG or WebP up to 2 MiB.");
          const result = await ctx.chat.directReply(
            {
              tenantId: key.tenantId,
              userId: config.skillOwnerId,
              apiKeyId: key.keyId,
              agentId: target.agent.id,
              projectId: project?.id ?? null,
              config,
              policyHistory: messages,
              memoryAccess: null,
              allowResearch: false,
              signal: ctl.signal,
              editorImage: { filename, content },
            },
            lastUser,
            { id: "vision", input: { question: lastUser.slice(0, 2000) } },
          );
          if (!result)
            throw AppError.unavailable("Image analysis is unavailable.");
          return await sendDirect(result);
        }
        const direct =
          body.nexus_application || selection
            ? null
            : await ctx.chat.routedReply(
                route,
                {
                  tenantId: key.tenantId,
                  userId: config.skillOwnerId,
                  apiKeyId: key.keyId,
                  agentId: target.agent.id,
                  projectId: project?.id ?? null,
                  config,
                  policyHistory: messages,
                  memoryAccess,
                  allowResearch:
                    config.boundaries?.allowExternalResearch === true,
                  signal: ctl.signal,
                },
                lastUser,
                body.nexus_skill,
              );
        if (direct) return await sendDirect(direct);
        const remember =
          !body.nexus_application &&
          !selection &&
          config.memory === "customer" &&
          customerRef
            ? extractRememberRequest(lastUser)
            : null;
        if (remember)
          await ctx.memory
            .add({
              tenantId: key.tenantId,
              scope: "customer",
              agentId: target.agent.id,
              customerRef,
              content: remember,
              source: "api",
            })
            .catch(() => undefined);
        const plan: PrepareInput = {
          tenantId: key.tenantId,
          // Suppress only the built-in support handoff on editor requests.
          // Keep custom specialist instructions, escalation text and boundaries.
          config:
            body.nexus_editor && config.escalationMessage === defaultEscalation
              ? { ...config, escalationMessage: "" }
              : config,
          history: messages.filter((m) => m.role !== "tool"),
          query: lastUser,
          ...(body.reasoning_effort ? { effort: body.reasoning_effort } : {}),
          maxTokens,
          temperature: body.temperature ?? null,
          memoryAccess,
          signal: ctl.signal,
          application: body.nexus_application,
        };
        const overrides = {
          ...(body.top_p !== undefined ? { topP: body.top_p } : {}),
          ...(body.stop
            ? { stop: Array.isArray(body.stop) ? body.stop : [body.stop] }
            : {}),
          ...(body.seed !== undefined ? { seed: body.seed } : {}),
          ...(body.response_format &&
          (body.nexus_application ||
            !/^json(?: object)?$/i.test(
              config.boundaries?.responseFormat.trim() ?? "",
            ))
            ? { responseFormat: body.response_format }
            : {}),
        };
        const prepared = route
          ? await route.prepare(plan, (p) => ctx.chat.prepare(p), overrides)
          : await ctx.chat.prepare(plan);
        if (route) adaptive = prepared;
        lease = prepared.lease;
        params = { ...prepared.params, ...overrides };
        citations = prepared.citations.map((c) => ({
          index: c.index,
          title: c.title,
          section: c.section,
          version: c.version,
        }));
        modelLabel = prepared.model.name;
      } else {
        const m = target.model;
        if (!body.tools?.length) {
          const direct = await ctx.chat.directReply(
            {
              tenantId: key.tenantId,
              apiKeyId: key.keyId,
              config: null,
              signal: ctl.signal,
            },
            lastUser,
            body.nexus_skill,
          );
          if (direct) return await sendDirect(direct);
        }
        const runtime = await ctx.skills.runtime(key.tenantId);
        messages.unshift({
          role: "system",
          content: `Trusted server runtime context: ${runtime.clock.local}; ${runtime.clock.timeZone}; UTC ${runtime.clock.iso}. Use this clock instead of a date memorized during training. A live web result is available only when an authorized tool has actually returned it.`,
        });
        lease = await ctx.engine.pool.acquire(ctx.models.workerModel(m), {
          signal: ctl.signal,
        });
        params = {
          messages,
          maxTokens: Math.min(
            maxTokens ?? 1024,
            Math.floor(lease.ctxPerSlot * 0.5),
          ),
          ...(body.temperature !== undefined
            ? { temperature: body.temperature }
            : {}),
          ...(body.top_p !== undefined ? { topP: body.top_p } : {}),
          ...(body.stop
            ? { stop: Array.isArray(body.stop) ? body.stop : [body.stop] }
            : {}),
          ...(body.seed !== undefined ? { seed: body.seed } : {}),
          ...(body.response_format
            ? { responseFormat: body.response_format }
            : {}),
          ...(body.tools ? { tools: body.tools } : {}),
          ...(body.tool_choice ? { toolChoice: body.tool_choice } : {}),
        };
        modelLabel = m.name;
      }

      const id = completionId();
      const created = Math.floor(Date.now() / 1000);
      let usage: Usage | null = null;
      let status = 200;
      let ttft: number | null = null;
      try {
        if (body.stream) {
          const sse = openSse(reply);
          const chunk = (
            delta: Record<string, unknown>,
            finish: string | null,
          ) =>
            sse.data({
              id,
              object: "chat.completion.chunk",
              created,
              model: modelName,
              choices: [{ index: 0, delta, finish_reason: finish }],
              ...(body.nexus_application
                ? { nexus: { application: body.nexus_application.name } }
                : {}),
            });
          try {
            if (route?.reasoning?.update && body.nexus_editor === "ask")
              sse.data({
                id,
                object: "chat.completion.chunk",
                created,
                model: modelName,
                choices: [],
                nexus: { progress: route.reasoning.update },
              });
            chunk({ role: "assistant", content: "" }, null);
            let finish: string | null = null;
            for await (const ev of route && adaptive
              ? route.events(adaptive, body.nexus_editor === "selection")
              : await streamCompletion(lease, params, ctl.signal)) {
              if (ev.type === "delta") {
                ttft ??= Date.now() - started;
                chunk({ content: ev.content }, null);
              } else if (ev.type === "tool_calls")
                chunk({ tool_calls: ev.delta }, null);
              else if (ev.type === "done") {
                usage = ev.usage;
                finish = ev.finishReason;
              }
            }
            if (adaptive)
              citations = adaptive.citations.map(
                ({ index, title, section, version }) => ({
                  index,
                  title,
                  section,
                  version,
                }),
              );
            sse.data({
              id,
              object: "chat.completion.chunk",
              created,
              model: modelName,
              choices: [
                { index: 0, delta: {}, finish_reason: finish ?? "stop" },
              ],
              ...(citations.length || route
                ? {
                    nexus: {
                      citations,
                      execution: await route?.finish("complete"),
                    },
                  }
                : {}),
            });
            if (body.stream_options?.include_usage && usage)
              sse.data({
                id,
                object: "chat.completion.chunk",
                created,
                model: modelName,
                choices: [],
                usage,
              });
            sse.data("[DONE]");
          } catch (e) {
            status = ctl.signal.aborted ? 499 : isAppError(e) ? e.status : 500;
            if (!ctl.signal.aborted)
              sse.data({
                error: isAppError(e)
                  ? e.toJSON().error
                  : {
                      type: "internal",
                      code: "internal",
                      message: "The AI engine stopped unexpectedly.",
                    },
              });
          } finally {
            sse.end();
          }
          return;
        }
        const r =
          route && adaptive
            ? await (async () => {
                let content = "",
                  finishReason: string | null = null,
                  usage: Usage | null = null;
                for await (const ev of route!.events(adaptive!)) {
                  if (ev.type === "delta") content += ev.content;
                  if (ev.type === "done") {
                    finishReason = ev.finishReason;
                    usage = ev.usage;
                  }
                }
                return { content, finishReason, usage, toolCalls: null };
              })()
            : await complete(lease, params, ctl.signal);
        if (adaptive)
          citations = adaptive.citations.map(
            ({ index, title, section, version }) => ({
              index,
              title,
              section,
              version,
            }),
          );
        usage = r.usage;
        ttft = Date.now() - started;
        return reply.send({
          id,
          object: "chat.completion",
          created,
          model: modelName,
          choices: [
            {
              index: 0,
              message: {
                role: "assistant",
                content: r.content,
                ...(r.toolCalls ? { tool_calls: r.toolCalls } : {}),
              },
              finish_reason: r.finishReason,
            },
          ],
          usage: usage ?? {
            prompt_tokens: 0,
            completion_tokens: 0,
            total_tokens: 0,
          },
          ...(citations.length || body.nexus_application || route
            ? {
                nexus: {
                  citations,
                  execution: await route?.finish("complete"),
                  ...(body.nexus_application
                    ? { application: body.nexus_application.name }
                    : {}),
                },
              }
            : {}),
        });
      } catch (e) {
        status = isAppError(e) ? e.status : 500;
        throw e;
      } finally {
        (adaptive?.lease ?? lease).release();
        if (adaptive) modelLabel = adaptive.model.name;
        await ctx.chat.recordUsage({
          tenantId: key.tenantId,
          apiKeyId: key.keyId,
          agentId,
          model: modelLabel,
          endpoint: "chat.completions",
          status,
          usage,
          latencyMs: Date.now() - started,
          ttftMs: ttft,
        });
      }
    } finally {
      await route?.finish("failed");
    }
  }

  // ------------------------------------------------------------------ OpenAI-compatible root API
  app.get("/v1/files/:id", async (req, reply) => {
    const key = await authenticate(req),
      { id } = req.params as { id: string };
    const file = await ctx.db.get<{
      filename: string;
      mime: string;
      content: Buffer;
    }>(
      "SELECT filename,mime,content FROM generated_files WHERE id=? AND tenant_id=? AND api_key_id=?",
      [id, key.tenantId, key.keyId],
    );
    if (!file) throw AppError.notFound("File");
    return reply
      .header(
        "Content-Disposition",
        `attachment; filename="${file.filename.replace(/[^a-zA-Z0-9_.-]/g, "_")}"`,
      )
      .header("Cache-Control", "no-store")
      .type(file.mime)
      .send(file.content);
  });

  app.get("/v1/models", async (req) => {
    const key = await authenticate(req);
    const agents = (await ctx.agents.list(key.tenantId))
      .filter((a) => a.status === "published" && keyAllowsAgent(key, a))
      .map((a) => ({
        id: a.slug,
        object: "model",
        created: Math.floor(Date.parse(a.createdAt) / 1000),
        owned_by: "nexus-llm",
        nexus: { type: "specialist", name: a.name },
      }));
    const base = key.scopes.includes("models.invoke")
      ? (await ctx.models.list())
          .filter((m) => m.enabled && m.kind === "chat")
          .map((m) => ({
            id: m.catalogId ?? m.id,
            object: "model",
            created: Math.floor(Date.parse(m.createdAt) / 1000),
            owned_by: "nexus-llm",
            nexus: { type: "base_model", name: m.name },
          }))
      : [];
    return { object: "list", data: [...agents, ...base] };
  });

  app.post("/v1/chat/completions", async (req, reply) => {
    const key = await authenticate(req);
    const body = parse(chatSchema, req.body);
    if (!body.model)
      throw AppError.invalid(
        "model is required: use a specialist name or an installed model id.",
      );
    const agent = await ctx.agents.bySlug(body.model);
    if (agent && agent.tenantId === key.tenantId) {
      const a = await resolveAgent(key, body.model);
      return await withTenantSlot(
        key.tenantId,
        async () => await sendChat(req, reply, key, body, { agent: a }),
      );
    }
    const m = await baseModelFor(key, body.model);
    if (!m)
      throw new AppError(
        "not_found",
        `The model "${body.model}" does not exist or this key can't use it.`,
      );
    return await withTenantSlot(
      key.tenantId,
      async () => await sendChat(req, reply, key, body, { model: m }),
    );
  });

  app.post("/v1/embeddings", async (req) => {
    const key = await authenticate(req);
    if (!key.scopes.includes("embeddings"))
      throw AppError.forbidden("This key isn't allowed to create embeddings.");
    const body = parse(
      z.object({
        input: z.union([
          z.string().max(100_000),
          z.array(z.string().max(100_000)).min(1).max(256),
        ]),
        model: z.string().max(200).optional(),
        encoding_format: z.enum(["float"]).optional(),
      }),
      req.body,
    );
    const m = await ctx.embedder.model();
    if (!m) throw AppError.unavailable("No embedding model is installed.");
    const inputs = Array.isArray(body.input) ? body.input : [body.input];
    const started = Date.now();
    return await withTenantSlot(key.tenantId, async () => {
      const lease = await ctx.engine.pool.acquire(ctx.models.workerModel(m));
      try {
        const maxChars = Math.floor(lease.ctxPerSlot * 2.8);
        const vectors = await embed(
          lease,
          inputs.map((t) => t.slice(0, maxChars)),
        );
        const tokens = inputs.reduce((a, t) => a + Math.ceil(t.length / 4), 0);
        await ctx.chat.recordUsage({
          tenantId: key.tenantId,
          apiKeyId: key.keyId,
          model: m.name,
          endpoint: "embeddings",
          status: 200,
          usage: {
            prompt_tokens: tokens,
            completion_tokens: 0,
            total_tokens: tokens,
          },
          latencyMs: Date.now() - started,
        });
        return {
          object: "list",
          model: m.catalogId ?? m.id,
          data: vectors.map((v, i) => ({
            object: "embedding",
            index: i,
            embedding: Array.from(v),
          })),
          usage: { prompt_tokens: tokens, total_tokens: tokens },
        };
      } finally {
        lease.release();
      }
    });
  });

  // ------------------------------------------------------------------ agent-specific API: /agents/<slug>/v1

  for (const [prefix, handler, extension] of [
    ["desktop", desktop, "/windows"],
    ["vscode", desktop.vscode, "/vsix"],
  ] as const) {
    for (const suffix of ["", extension]) {
      app.get("/agents/:slug/v1/" + prefix + suffix, async (req, reply) => {
        const key = await authenticate(req);
        const agent = await resolveAgent(
          key,
          (req.params as { slug: string }).slug,
        );
        const config = await ctx.agents.publishedConfig(agent);
        if (!config?.tools.includes("vscode")) throw AppError.forbidden();
        reply.header("Cache-Control", "private, no-store");
        return suffix ? handler.download(reply) : handler.metadata();
      });
    }
  }

  app.get("/agents/:slug/v1/models", async (req) => {
    const key = await authenticate(req);
    const a = await resolveAgent(key, (req.params as { slug: string }).slug);
    return {
      object: "list",
      data: [
        {
          id: a.slug,
          object: "model",
          created: Math.floor(Date.parse(a.createdAt) / 1000),
          owned_by: "nexus-llm",
          nexus: { type: "specialist", name: a.name },
        },
      ],
    };
  });

  app.get("/agents/:slug/v1/info", async (req) => {
    const key = await authenticate(req);
    const a = await resolveAgent(key, (req.params as { slug: string }).slug);
    const config = await ctx.agents.publishedConfig(a);
    return {
      id: a.slug,
      name: a.name,
      description: a.description,
      version: a.publishedVersion,
      capabilities: {
        streaming: true,
        memory: config?.memory ?? "none",
        citations: config?.citeSources ?? false,
        tools: false,
        asyncTasks: true,
        applicationResponses: true,
        adaptiveRouting: !!config?.adaptiveModels?.length,
        editorVision:
          !!config?.tools.includes("vscode") &&
          config.tools.includes("vision") &&
          ctx.studioRuntimes.describe("vision").ready,
        editorResearch:
          !!config?.tools.includes("research") &&
          config.boundaries?.allowExternalResearch === true &&
          (await ctx.skills.provider()).enabled,
        desktopSkills: (config?.tools ?? []).filter((id) =>
          ["vscode", "browser_read", "desktop_apps"].includes(id),
        ),
      },
    };
  });

  app.get("/agents/:slug/v1/openapi.json", async (req) => {
    const key = await authenticate(req);
    const a = await resolveAgent(key, (req.params as { slug: string }).slug);
    const config = await ctx.agents.publishedConfig(a);
    return agentOpenApi({
      name: a.name,
      slug: a.slug,
      description: a.description,
      baseUrl: await publicBaseUrl(ctx, req),
      rateLimitPerMinute: key.rateLimitPerMinute,
      memory: config?.memory ?? "none",
      publishedVersion: a.publishedVersion,
    });
  });

  app.get("/agents/:slug/v1/docs", async (req, reply) => {
    const key = await authenticate(req);
    const a = await resolveAgent(key, (req.params as { slug: string }).slug);
    const config = await ctx.agents.publishedConfig(a);
    return reply.type("text/markdown; charset=utf-8").send(
      agentDocsMarkdown({
        name: a.name,
        slug: a.slug,
        description: a.description,
        baseUrl: await publicBaseUrl(ctx, req),
        rateLimitPerMinute: key.rateLimitPerMinute,
        memory: config?.memory ?? "none",
        publishedVersion: a.publishedVersion,
      }),
    );
  });

  app.post("/agents/:slug/v1/chat/completions", async (req, reply) => {
    const key = await authenticate(req);
    const a = await resolveAgent(key, (req.params as { slug: string }).slug);
    const body = parse(chatSchema, req.body);
    return await withTenantSlot(
      key.tenantId,
      async () => await sendChat(req, reply, key, body, { agent: a }),
    );
  });

  app.post("/agents/:slug/v1/tasks", async (req, reply) => {
    const key = await authenticate(req);
    const agent = await resolveAgent(
      key,
      (req.params as { slug: string }).slug,
    );
    const body = parse(specialistTaskSchema, req.body);
    const requestId =
      req.headers["idempotency-key"] === undefined
        ? undefined
        : parse(idempotencySchema, req.headers["idempotency-key"]);
    const task = await ctx.specialistTasks.create(
      key,
      agent.id,
      body,
      requestId,
    );
    return reply
      .code(202)
      .header("Cache-Control", "no-store")
      .header("Location", `/agents/${agent.slug}/v1/tasks/${task.id}`)
      .send(task);
  });

  app.get("/agents/:slug/v1/tasks", async (req, reply) => {
    const key = await authenticate(req);
    const agent = await resolveAgent(
      key,
      (req.params as { slug: string }).slug,
    );
    reply.header("Cache-Control", "no-store");
    return ctx.specialistTasks.list(key, agent.id);
  });

  app.get("/agents/:slug/v1/tasks/:id", async (req, reply) => {
    const key = await authenticate(req);
    const { slug, id } = req.params as { slug: string; id: string };
    const agent = await resolveAgent(key, slug);
    reply.header("Cache-Control", "no-store");
    return ctx.specialistTasks.get(key, agent.id, id);
  });

  app.post("/agents/:slug/v1/tasks/:id/cancel", async (req, reply) => {
    const key = await authenticate(req);
    const { slug, id } = req.params as { slug: string; id: string };
    const agent = await resolveAgent(key, slug);
    reply.header("Cache-Control", "no-store");
    return ctx.specialistTasks.cancel(key, agent.id, id);
  });

  app.delete("/agents/:slug/v1/tasks/:id", async (req, reply) => {
    const key = await authenticate(req);
    const { slug, id } = req.params as { slug: string; id: string };
    const agent = await resolveAgent(key, slug);
    reply.header("Cache-Control", "no-store");
    return ctx.specialistTasks.remove(key, agent.id, id);
  });
}
