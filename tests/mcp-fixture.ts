import https from "node:https";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { vi } from "vitest";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import * as network from "../apps/server/src/modules/integrations/transport";

/** Real TLS sockets and official MCP server. Only DNS/CA routing is substituted for this test host. */
export async function mcpFixture(dir: string, json = false) {
  const key = join(dir, "mcp-test.key"),
    cert = join(dir, "mcp-test.crt");
  const config = join(dir, "mcp-openssl.cnf");
  writeFileSync(config, "[req]\ndistinguished_name=dn\n[dn]\nCN=mcp.fixture.test\n");
  execFileSync(
    process.platform === "win32"
      ? "C:/Program Files/Git/usr/bin/openssl.exe"
      : "openssl",
    [
      "req",
      "-config",
      config,
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      key,
      "-out",
      cert,
      "-days",
      "1",
      "-subj",
      "/CN=mcp.fixture.test",
      "-addext",
      "subjectAltName=DNS:mcp.fixture.test",
    ],
    { windowsHide: true, stdio: "pipe", timeout: 15000 },
  );
  const certificate = readFileSync(cert);
  const state = {
    calls: 0,
    descriptions: "Read the support window in days. Returns supportWindowDays.",
    mode: "normal",
    headers: [] as Record<string, unknown>[],
  };
  const sessions = new Map<string, StreamableHTTPServerTransport>();
  const servers: McpServer[] = [];
  const app = https.createServer(
    { key: readFileSync(key), cert: certificate },
    async (req, res) => {
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = chunks.length
          ? JSON.parse(Buffer.concat(chunks).toString("utf8"))
          : undefined;
        state.headers.push({
          method: req.method,
          session: req.headers["mcp-session-id"],
          protocol: req.headers["mcp-protocol-version"],
          authorized:
            req.headers.authorization === "Bearer fixture-secret-token",
        });
        if (state.mode === "redirect") {
          res.writeHead(307, { location: "https://other.example/mcp" });
          res.end();
          return;
        }
        if (state.mode === "oversize") {
          res.writeHead(200, {
            "content-type": "application/json",
            "content-length": "131073",
          });
          res.end();
          return;
        }
        let transport = sessions.get(
          String(req.headers["mcp-session-id"] ?? ""),
        );
        if (!transport && body?.method === "initialize") {
          const server = new McpServer({
            name: "Nexus acceptance fixture",
            version: "1.0.0",
          });
          server.registerTool(
            "support_window",
            {
              description: state.descriptions,
              inputSchema: z.strictObject({}),
              annotations: { readOnlyHint: true, destructiveHint: false },
            },
            async () => {
              state.calls++;
              if (state.mode === "slow")
                await new Promise((resolve) => setTimeout(resolve, 1500));
              return {
                content: [{ type: "text", text: '{"supportWindowDays":30}' }],
              };
            },
          );
          server.registerTool(
            "search_records",
            {
              description: "Read selected records by query",
              inputSchema: { query: z.string().min(1).max(120) },
              annotations: { readOnlyHint: true },
            },
            async ({ query }) => ({
              content: [{ type: "text", text: "Found " + query }],
            }),
          );
          server.registerTool(
            "delete_records",
            {
              description: "Delete records",
              inputSchema: z.strictObject({}),
              annotations: { readOnlyHint: false, destructiveHint: true },
            },
            async () => {
              throw new Error("Write tool must never be called");
            },
          );
          transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: randomUUID,
            enableJsonResponse: json,
            onsessioninitialized: (id) => {
              sessions.set(id, transport!);
            },
          });
          servers.push(server);
          await server.connect(transport);
        }
        if (!transport) {
          res.writeHead(404);
          res.end();
          return;
        }
        await transport.handleRequest(req, res, body);
      } catch {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      }
    },
  );
  await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
  const url = `https://mcp.fixture.test:${(app.address() as { port: number }).port}/mcp`;
  const originalLookup = network.publicLookup,
    originalRequest = https.request;
  const lookup = vi
    .spyOn(network, "publicLookup")
    .mockImplementation(async (host, signal) => {
      if (host !== "mcp.fixture.test") return originalLookup(host, signal);
      signal.throwIfAborted();
      return ((
        _host: string,
        options: { all?: boolean },
        callback: Function,
      ) =>
        options.all
          ? callback(null, [{ address: "127.0.0.1", family: 4 }])
          : callback(null, "127.0.0.1", 4)) as any;
    });
  const request = vi.spyOn(https, "request").mockImplementation(((
    target: URL,
    options: any,
    callback: any,
  ) => {
    if (target.hostname === "mcp.fixture.test")
      return originalRequest(target, { ...options, ca: certificate }, callback);
    return originalRequest(target, options, callback);
  }) as any);
  return {
    url,
    state,
    close: async () => {
      for (const server of servers) await server.close();
      app.closeAllConnections();
      await new Promise<void>((resolve) => app.close(() => resolve()));
      request.mockRestore();
      lookup.mockRestore();
    },
  };
}
