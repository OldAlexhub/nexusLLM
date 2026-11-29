import { createHash } from "node:crypto";
import { z } from "zod";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { AppContext } from "../../context";
import { AppError, newId, nowIso } from "../shared";
import { fromJson, toJson } from "../db";
import { endpoint } from "../integrations/transport";
import { McpConnection } from "./transport";
import { schemaValidator } from "./schema";

export const mcpServerSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    endpoint: z.string().trim().max(2000),
    bearerToken: z
      .string()
      .min(8)
      .max(4096)
      .regex(/^[A-Za-z0-9._~+\/-]+=*$/)
      .optional(),
    confirm: z.literal(true),
  })
  .strict();
export const mcpApprovalSchema = z
  .object({
    tools: z
      .array(
        z
          .object({
            id: z.string().max(100),
            definitionHash: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .strict(),
      )
      .max(8),
    confirmReadOnly: z.literal(true),
  })
  .strict();
type Server = {
  id: string;
  tenant_id: string;
  created_by: string;
  name: string;
  endpoint: string;
  credential: string | null;
  enabled: number;
};
type SavedTool = {
  id: string;
  server_id: string;
  name: string;
  definition: string;
  definition_hash: string;
  supported: number;
  approved: number;
};
const canonical = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(canonical).join(",")}]`
    : value && typeof value === "object"
      ? `{${Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
          .join(",")}}`
      : JSON.stringify(value);
export function toolDefinition(tool: Tool) {
  if (
    !/^[A-Za-z0-9_.-]{1,128}$/.test(tool.name) ||
    (tool.description?.length ?? 0) > 4000
  )
    throw AppError.invalid("Unsupported MCP tool metadata.");
  const definition = {
    name: tool.name,
    description: tool.description ?? "",
    inputSchema: tool.inputSchema,
    ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
    annotations: tool.annotations ?? {},
    execution: tool.execution ?? {},
  };
  // SDK responses are byte bounded; additionally bound depth before recursive hashing/schema checks.
  const pending: { value: unknown; depth: number }[] = [
    { value: definition, depth: 0 },
  ];
  let count = 0;
  while (pending.length) {
    const { value, depth } = pending.pop()!;
    if (++count > 3000 || depth > 16)
      throw AppError.invalid("MCP tool definition is too complex.");
    if (value && typeof value === "object")
      for (const child of Object.values(value))
        pending.push({ value: child, depth: depth + 1 });
  }
  const text = canonical(definition);
  if (text.length > 16000)
    throw AppError.invalid("MCP tool definition exceeds 16,000 characters.");
  let supported =
    tool.execution?.taskSupport !== "required" &&
    tool.annotations?.readOnlyHint === true &&
    tool.annotations?.destructiveHint !== true;
  try {
    schemaValidator(tool.inputSchema);
    if (tool.outputSchema) schemaValidator(tool.outputSchema);
  } catch {
    supported = false;
  }
  return {
    definition,
    text,
    hash: createHash("sha256").update(text).digest("hex"),
    supported,
  };
}
export class McpTools {
  private active = new Set<string>();
  constructor(
    private readonly ctx: Pick<
      AppContext,
      "db" | "box" | "audit" | "rateLimiter" | "integrations"
    >,
  ) {}
  private async server(tenantId: string, userId: string, id: string) {
    await this.ctx.integrations.authorize(tenantId, userId);
    const row = await this.ctx.db.get<Server>(
      "SELECT * FROM mcp_servers WHERE id=? AND tenant_id=? AND created_by=? AND enabled=1",
      [id, tenantId, userId],
    );
    if (!row) throw AppError.notFound("Active MCP server");
    return row;
  }
  async owned(tenantId: string, userId: string, id: string, approved = true) {
    await this.ctx.integrations.authorize(tenantId, userId);
    const tool = await this.ctx.db.get<SavedTool>(
      "SELECT t.* FROM mcp_tools t JOIN mcp_servers s ON s.id=t.server_id WHERE t.id=? AND s.tenant_id=? AND s.created_by=? AND s.enabled=1",
      [id, tenantId, userId],
    );
    if (!tool || (approved && (!tool.approved || !tool.supported)))
      throw AppError.notFound("Approved MCP tool");
    return {
      tool,
      server: await this.server(tenantId, userId, tool.server_id),
    };
  }
  private async run<T>(
    tenantId: string,
    userId: string,
    work: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
  ) {
    await this.ctx.integrations.authorize(tenantId, userId);
    if (this.active.has(userId) || this.active.size >= 2)
      throw AppError.conflict(
        "An MCP operation is already running. Wait for it to finish.",
      );
    const retry = this.ctx.rateLimiter.take(`mcp:${tenantId}:${userId}`, 12);
    if (retry)
      throw new AppError("rate_limited", "Wait before another MCP request.", {
        retryAfterSeconds: retry,
      });
    this.active.add(userId);
    try {
      return await work(AbortSignal.any([signal, AbortSignal.timeout(45000)]));
    } catch (error) {
      if (error instanceof AppError) throw error;
      // Provider JSON-RPC errors may echo inputs/credentials. Do not expose their payloads.
      throw AppError.unavailable(
        "MCP request failed, was cancelled or exceeded its limit. Check server access and the approved tool definition.",
      );
    } finally {
      this.active.delete(userId);
    }
  }
  async list(tenantId: string, userId: string) {
    await this.ctx.integrations.authorize(tenantId, userId);
    const rows = await this.ctx.db.all<Server & { authenticated: boolean }>(
      "SELECT id,name,endpoint,created_at,(credential IS NOT NULL) AS authenticated FROM mcp_servers WHERE tenant_id=? AND created_by=? AND enabled=1 ORDER BY created_at",
      [tenantId, userId],
    );
    return Promise.all(
      rows.map(async (server) => ({
        ...server,
        tools: (
          await this.ctx.db.all<SavedTool>(
            "SELECT * FROM mcp_tools WHERE server_id=? ORDER BY name",
            [server.id],
          )
        ).map(({ definition, ...tool }) => ({
          ...tool,
          definition: fromJson<Tool>(definition, {} as Tool),
        })),
      })),
    );
  }
  async create(
    tenantId: string,
    userId: string,
    input: unknown,
    signal: AbortSignal,
  ) {
    const body = mcpServerSchema.parse(input),
      url = endpoint(body.endpoint);
    if (url.search)
      throw AppError.invalid(
        "Use an MCP endpoint without query parameters; put credentials in the bearer field.",
      );
    return this.run(
      tenantId,
      userId,
      async (combined) => {
        const client = new McpConnection(
          url.href,
          body.bearerToken ?? null,
          combined,
        );
        let discovered;
        try {
          await client.open();
          discovered = (await client.tools()).map(toolDefinition);
        } finally {
          await client.close();
        }
        if (
          body.bearerToken &&
          discovered.some((tool) => tool.text.includes(body.bearerToken!))
        )
          throw AppError.invalid(
            "The MCP server echoed its credential in a tool definition. Discovery was discarded.",
          );
        if (
          new Set(discovered.map((t) => t.definition.name)).size !==
          discovered.length
        )
          throw AppError.invalid("MCP returned duplicate tool names.");
        if (!discovered.length)
          throw AppError.invalid("This MCP server has no tools to review.");
        combined.throwIfAborted();
        return this.ctx.db.transaction(async () => {
          await this.ctx.db.get(
            "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
            [`mcp:${tenantId}:${userId}`],
          );
          await this.ctx.integrations.authorize(tenantId, userId);
          const count = await this.ctx.db.get<{ n: number }>(
            "SELECT COUNT(*) AS n FROM mcp_servers WHERE tenant_id=? AND created_by=? AND enabled=1",
            [tenantId, userId],
          );
          if (Number(count?.n) >= 10)
            throw AppError.conflict(
              "Revoke an unused MCP server before adding more than ten.",
            );
          const id = newId("mcp");
          await this.ctx.db.run(
            "INSERT INTO mcp_servers(id,tenant_id,created_by,name,endpoint,credential,created_at) VALUES(?,?,?,?,?,?,?)",
            [
              id,
              tenantId,
              userId,
              body.name,
              url.href,
              body.bearerToken ? this.ctx.box.seal(body.bearerToken) : null,
              nowIso(),
            ],
          );
          for (const tool of discovered)
            await this.ctx.db.run(
              "INSERT INTO mcp_tools(id,server_id,name,definition,definition_hash,supported) VALUES(?,?,?,?,?,?)",
              [
                newId("mcpt"),
                id,
                tool.definition.name,
                tool.text,
                tool.hash,
                Number(tool.supported),
              ],
            );
          await this.ctx.audit.record({
            tenantId,
            actor: { type: "user", id: userId },
            action: "mcp.discover",
            target: { type: "mcp", id },
            details: {
              tools: discovered.length,
              authenticated: !!body.bearerToken,
            },
          });
          return { id, tools: discovered.length };
        });
      },
      signal,
    );
  }
  async approve(tenantId: string, userId: string, id: string, input: unknown) {
    const body = mcpApprovalSchema.parse(input);
    return this.ctx.db.transaction(async () => {
      await this.ctx.db.get(
        "SELECT id FROM mcp_servers WHERE id=? FOR UPDATE",
        [id],
      );
      await this.server(tenantId, userId, id);
      const tools = await this.ctx.db.all<SavedTool>(
        "SELECT * FROM mcp_tools WHERE server_id=?",
        [id],
      );
      for (const requested of body.tools)
        if (
          !tools.some(
            (tool) =>
              tool.id === requested.id &&
              tool.definition_hash === requested.definitionHash &&
              tool.supported,
          )
        )
          throw AppError.conflict(
            "An MCP definition changed or is unsupported. Review the current tools.",
          );
      await this.ctx.db.run(
        "UPDATE mcp_tools SET approved=0 WHERE server_id=?",
        [id],
      );
      for (const tool of body.tools)
        await this.ctx.db.run(
          "UPDATE mcp_tools SET approved=1 WHERE id=? AND server_id=?",
          [tool.id, id],
        );
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "user", id: userId },
        action: "mcp.approve_read_tools",
        target: { type: "mcp", id },
        details: { tools: body.tools.map((t) => t.id) },
      });
      return { approved: body.tools.length };
    });
  }
  async revoke(tenantId: string, userId: string, id: string) {
    await this.server(tenantId, userId, id);
    await this.ctx.db.transaction(async () => {
      await this.ctx.db.run(
        "UPDATE mcp_servers SET enabled=0,credential=NULL,revoked_at=? WHERE id=? AND tenant_id=? AND created_by=?",
        [nowIso(), id, tenantId, userId],
      );
      await this.ctx.db.run(
        "UPDATE mcp_tools SET approved=0 WHERE server_id=?",
        [id],
      );
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "user", id: userId },
        action: "mcp.revoke",
        target: { type: "mcp", id },
      });
    });
  }
  async describe(tenantId: string, userId: string, ids: string[]) {
    return Promise.all(
      ids.map(async (id) => {
        const { tool, server } = await this.owned(tenantId, userId, id);
        const definition = fromJson<Tool>(tool.definition, {} as Tool);
        return {
          id,
          server: server.name,
          name: tool.name,
          description: (definition.description ?? "").slice(0, 800),
          inputSchema: definition.inputSchema,
        };
      }),
    );
  }
  async invoke(
    tenantId: string,
    userId: string,
    id: string,
    input: unknown,
    signal: AbortSignal,
  ) {
    return this.run(
      tenantId,
      userId,
      async (combined) => {
        const { tool, server } = await this.owned(tenantId, userId, id);
        const args = z.record(z.string(), z.unknown()).parse(input);
        if (Buffer.byteLength(toJson(args)) > 6000)
          throw AppError.invalid("MCP arguments exceed 6,000 bytes.");
        const definition = fromJson<Tool>(tool.definition, {} as Tool);
        if (!schemaValidator(definition.inputSchema)(args))
          throw AppError.invalid(
            "MCP arguments do not match the approved input schema.",
          );
        const controller = new AbortController(),
          active = AbortSignal.any([combined, controller.signal]);
        const token = server.credential
          ? this.ctx.box.open(server.credential)
          : null;
        const client = new McpConnection(server.endpoint, token, active);
        let checking = false;
        const watch = setInterval(() => {
          if (!checking) {
            checking = true;
            void this.owned(tenantId, userId, id)
              .catch(() => controller.abort())
              .finally(() => {
                checking = false;
              });
          }
        }, 500);
        try {
          await client.open();
          const current = (await client.tools()).filter(
            (item) => item.name === tool.name,
          );
          if (
            current.length !== 1 ||
            toolDefinition(current[0]!).hash !== tool.definition_hash
          )
            throw AppError.conflict(
              "The remote MCP tool definition changed. Revoke this connection and discover it again before approval.",
            );
          await this.owned(tenantId, userId, id);
          active.throwIfAborted();
          const result = await client.call(tool.name, args);
          active.throwIfAborted();
          await this.owned(tenantId, userId, id);
          if (result.isError)
            throw AppError.invalid(
              "The MCP tool reported an execution error. No successful observation was recorded.",
            );
          if (
            definition.outputSchema &&
            (result.structuredContent === undefined ||
              !schemaValidator(definition.outputSchema)(
                result.structuredContent,
              ))
          )
            throw AppError.invalid(
              "MCP structured output does not match the approved schema.",
            );
          let text = result.content
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join("\n");
          if (!text && result.structuredContent)
            text = toJson(result.structuredContent);
          if (!text)
            throw AppError.invalid(
              "This tool did not return supported text or structured content.",
            );
          if (token) text = text.split(token).join("[credential removed]");
          const truncated = text.length > 6000;
          await this.ctx.audit.record({
            tenantId,
            actor: { type: "user", id: userId },
            action: "mcp.invoke",
            target: { type: "mcp_tool", id },
            details: { responseCharacters: text.length, truncated },
          });
          return {
            toolId: id,
            server: server.name,
            tool: tool.name,
            text: text.slice(0, 6000),
            truncated,
          };
        } finally {
          clearInterval(watch);
          await client.close();
          controller.abort();
        }
      },
      signal,
    );
  }
}
