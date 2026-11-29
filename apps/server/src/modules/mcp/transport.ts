import https from "node:https";
import { Readable } from "node:stream";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  CallToolResultSchema,
  ListToolsResultSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { AppError } from "../shared";
import { endpoint, publicLookup } from "../integrations/transport";

/** SDK transport constrained to one public HTTPS endpoint, bounded streaming, and no credential redirects. */
export function mcpFetch(
  url: URL,
  bearer: string | null,
  lifetime: AbortSignal,
): typeof fetch {
  return async (input, init = {}) => {
    const requested = new URL(
      input instanceof Request ? input.url : String(input),
    );
    if (requested.href !== url.href)
      throw AppError.invalid(
        "MCP cannot redirect or contact another endpoint.",
      );
    const method = init.method ?? "GET";
    // The optional unsolicited server event stream is deliberately not opened.
    if (method === "GET") return new Response(null, { status: 405 });
    if (!["POST", "DELETE"].includes(method))
      throw AppError.invalid("Unsupported MCP transport method.");
    const body = init.body;
    if (
      body !== undefined &&
      (typeof body !== "string" || Buffer.byteLength(body) > 16384)
    )
      throw AppError.invalid("MCP requests are limited to 16 KiB.");
    const signal = AbortSignal.any([
      lifetime,
      ...(init.signal ? [init.signal] : []),
      AbortSignal.timeout(15000),
    ]);
    const lookup = await publicLookup(url.hostname, signal);
    signal.throwIfAborted();
    const source = new Headers(init.headers),
      headers: Record<string, string> = {
        Accept: "application/json, text/event-stream",
        "Accept-Encoding": "identity",
        "User-Agent": "Nexus-LLM/0.2 MCP",
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(body
          ? {
              "Content-Type": "application/json",
              "Content-Length": String(Buffer.byteLength(body)),
            }
          : {}),
      };
    for (const key of ["mcp-session-id", "mcp-protocol-version"])
      if (source.has(key)) {
        const value = source.get(key)!;
        if (!/^[\x21-\x7e]{1,1024}$/.test(value))
          throw AppError.invalid("Invalid MCP session header.");
        headers[key] = value;
      }
    return new Promise<Response>((resolve, reject) => {
      const request = https.request(
        url,
        {
          method,
          headers,
          agent: false,
          lookup,
          signal,
          maxHeaderSize: 8192,
          rejectUnauthorized: true,
        },
        (response) => {
          const status = response.statusCode ?? 0;
          const type = String(response.headers["content-type"] ?? "")
            .split(";")[0]!
            .trim()
            .toLowerCase();
          const session = response.headers["mcp-session-id"];
          if (
            session &&
            (typeof session !== "string" ||
              !/^[\x21-\x7e]{1,1024}$/.test(session))
          ) {
            response.destroy();
            reject(AppError.invalid("Invalid MCP session response."));
            return;
          }
          if (
            status === 202 ||
            status === 204 ||
            (method === "DELETE" && status === 405)
          ) {
            response.destroy();
            resolve(new Response(null, { status }));
            return;
          }
          if (
            status !== 200 ||
            !["application/json", "text/event-stream"].includes(type) ||
            String(response.headers["content-encoding"] ?? "identity") !==
              "identity" ||
            Number(response.headers["content-length"] ?? 0) > 131072
          ) {
            response.destroy();
            reject(
              AppError.unavailable(
                `MCP returned HTTP ${status} or an unsupported/oversized response. Redirects are refused.`,
              ),
            );
            return;
          }
          let bytes = 0;
          const stream = Readable.toWeb(response) as ReadableStream<Uint8Array>;
          const limited = stream.pipeThrough(
            new TransformStream<Uint8Array, Uint8Array>({
              transform(chunk, controller) {
                bytes += chunk.byteLength;
                if (bytes > 131072) {
                  response.destroy();
                  controller.error(
                    AppError.invalid("MCP response exceeds 128 KiB."),
                  );
                } else controller.enqueue(chunk);
              },
            }),
          );
          resolve(
            new Response(limited, {
              status,
              headers: {
                "content-type": type,
                ...(session ? { "mcp-session-id": session } : {}),
              },
            }),
          );
        },
      );
      request.on("error", () =>
        reject(
          AppError.unavailable(
            "MCP transport failed or was cancelled. Check the endpoint, certificate and access.",
          ),
        ),
      );
      request.end(body);
    });
  };
}

/** No roots, sampling, elicitation, OAuth discovery, task creation, shell or filesystem access is advertised. */
export class McpConnection {
  private client = new Client(
    { name: "Nexus-LLM", version: "0.2.0" },
    { capabilities: {} },
  );
  private transport: StreamableHTTPClientTransport;
  private controller = new AbortController();
  private signal: AbortSignal;
  constructor(url: string, token: string | null, signal: AbortSignal) {
    this.signal = AbortSignal.any([
      signal,
      this.controller.signal,
      AbortSignal.timeout(45000),
    ]);
    const target = endpoint(url);
    this.transport = new StreamableHTTPClientTransport(target, {
      fetch: mcpFetch(target, token, this.signal),
      requestInit: { redirect: "error" },
      reconnectionOptions: {
        maxRetries: 0,
        initialReconnectionDelay: 1000,
        maxReconnectionDelay: 1000,
        reconnectionDelayGrowFactor: 1,
      },
    });
  }
  async open() {
    await this.client.connect(this.transport, {
      signal: this.signal,
      timeout: 15000,
    });
    if (!this.client.getServerCapabilities()?.tools)
      throw AppError.invalid("This MCP server does not offer tools.");
  }
  async tools() {
    const tools = [];
    let cursor: string | undefined;
    const cursors = new Set<string>();
    for (let page = 0; page < 4; page++) {
      // Use raw typed requests to avoid compiling untrusted schemas in the SDK's listTools cache.
      const result = await this.client.request(
        { method: "tools/list", params: cursor ? { cursor } : {} },
        ListToolsResultSchema,
        { signal: this.signal, timeout: 15000 },
      );
      tools.push(...result.tools);
      if (tools.length > 100)
        throw AppError.invalid("MCP discovery is limited to 100 tools.");
      cursor = result.nextCursor;
      if (!cursor) return tools;
      if (cursor.length > 2048 || cursors.has(cursor)) break;
      cursors.add(cursor);
    }
    throw AppError.invalid(
      "MCP tool pagination is incomplete or exceeds four pages.",
    );
  }
  async call(name: string, args: Record<string, unknown>) {
    return this.client.request(
      { method: "tools/call", params: { name, arguments: args } },
      CallToolResultSchema,
      { signal: this.signal, timeout: 15000 },
    );
  }
  async close() {
    // Best-effort session termination has the same endpoint, credential and timeout guards.
    if (!this.signal.aborted && this.transport.sessionId)
      await this.transport.terminateSession().catch(() => {});
    this.controller.abort();
    await this.client.close().catch(() => {});
  }
}
