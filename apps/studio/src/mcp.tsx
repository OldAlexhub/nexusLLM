import { useState } from "react";
import { api } from "./api";
import { Action, Notice } from "./ui";

export type McpTool = {
  id: string;
  name: string;
  definition_hash: string;
  supported: number;
  approved: number;
  definition: {
    description: string;
    inputSchema: unknown;
    annotations?: Record<string, unknown>;
  };
};
export type McpServer = {
  id: string;
  name: string;
  endpoint: string;
  authenticated: boolean;
  tools: McpTool[];
};

function ServerTools({
  server,
  refresh,
}: {
  server: McpServer;
  refresh: () => Promise<void>;
}) {
  const [selected, setSelected] = useState(
    server.tools.filter((t) => t.approved).map((t) => t.id),
  );
  const [confirmed, setConfirmed] = useState(false);
  const [argumentsText, setArgumentsText] = useState<Record<string, string>>(
    {},
  );
  const [result, setResult] = useState("");
  return (
    <article className="panel compact">
      <h3>{server.name}</h3>
      <p style={{ overflowWrap: "anywhere" }}>{server.endpoint}</p>
      <small>
        {server.authenticated ? "Stored bearer credential" : "No credential"} ·{" "}
        {server.tools.filter((t) => t.approved).length} approved tools
      </small>
      {server.tools.map((tool) => (
        <div className="panel compact" key={tool.id}>
          <label className="check">
            <input
              type="checkbox"
              aria-label={`Select MCP ${tool.name}`}
              disabled={!tool.supported}
              checked={selected.includes(tool.id)}
              onChange={() => {
                setSelected(
                  selected.includes(tool.id)
                    ? selected.filter((id) => id !== tool.id)
                    : [...selected, tool.id],
                );
                setConfirmed(false);
              }}
            />
            {tool.name}
          </label>
          <p>{tool.definition.description}</p>
          {!tool.supported && (
            <small>
              This tool has not declared read-only behavior, or needs unsupported schema features or background execution. It cannot be approved.
            </small>
          )}
          <details>
            <summary>Review input definition</summary>
            <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {JSON.stringify(tool.definition.inputSchema, null, 2)}
            </pre>
          </details>
          {!!tool.approved && (
            <details>
              <summary>Test {tool.name}</summary>
              <label>
                Arguments as JSON
                <textarea
                  aria-label={`MCP arguments for ${tool.name}`}
                  maxLength={6000}
                  value={argumentsText[tool.id] ?? "{}"}
                  onChange={(e) =>
                    setArgumentsText({
                      ...argumentsText,
                      [tool.id]: e.target.value,
                    })
                  }
                />
              </label>
              <Action
                run={async () => {
                  setResult("");
                  const response = await api(
                    `/mcp/tools/${tool.id}/test`,
                    "POST",
                    {
                      arguments: JSON.parse(argumentsText[tool.id] ?? "{}"),
                      confirm: true,
                    },
                  );
                  setResult(
                    `${tool.name}${response.truncated ? " (excerpt)" : ""}\n${response.text}`,
                  );
                }}
              >
                Run approved {tool.name}
              </Action>
            </details>
          )}
        </div>
      ))}
      <label className="check">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        I trust this server and authorize the selected tools to read data using
        this credential. I have checked that these tools do not make changes.
      </label>
      <small>
        Server descriptions and “read only” labels are claims from the provider.
        Use a credential restricted to reading the data you intend to share.
        Tasks send their generated arguments to this server.
      </small>
      <div className="row">
        <Action
          disabled={!confirmed || selected.length > 8}
          run={async () => {
            await api(`/mcp/${server.id}/approval`, "POST", {
              tools: server.tools
                .filter((t) => selected.includes(t.id))
                .map((t) => ({ id: t.id, definitionHash: t.definition_hash })),
              confirmReadOnly: true,
            });
            await refresh();
          }}
        >
          Approve selected read tools
        </Action>
        <Action
          run={async () => {
            await api(`/mcp/${server.id}`, "DELETE");
            await refresh();
          }}
        >
          Revoke {server.name}
        </Action>
      </div>
      <small>
        Approve up to eight tools per server; select which ones each agent task
        may use.
      </small>
      {result && (
        <pre
          aria-label="MCP test result"
          style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
        >
          {result}
        </pre>
      )}
    </article>
  );
}

export function McpIntegrations({
  servers,
  refresh,
}: {
  servers: McpServer[];
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <details className="panel">
      <summary>My MCP tools</summary>
      <p>
        Connect a trusted public HTTPS MCP server, review its tools, then
        approve the read operations you need. Discovery does not call tools.
        Credentials stay encrypted on the server. Local executables, private
        network endpoints and write tools are unavailable.
      </p>
      {error && <Notice error>{error}</Notice>}
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget,
            data = new FormData(form);
          setBusy(true);
          setError("");
          try {
            await api("/mcp", "POST", {
              name: data.get("name"),
              endpoint: data.get("endpoint"),
              ...(data.get("token") ? { bearerToken: data.get("token") } : {}),
              confirm: data.get("confirm") === "on",
            });
            form.reset();
            await refresh();
          } catch (error) {
            setError((error as Error).message);
          } finally {
            const field = form.elements.namedItem(
              "token",
            ) as HTMLInputElement | null;
            if (field) field.value = "";
            setBusy(false);
          }
        }}
      >
        <div className="grid two">
          <label>
            MCP server name
            <input name="name" required maxLength={80} />
          </label>
          <label>
            MCP HTTPS endpoint
            <input
              name="endpoint"
              type="url"
              required
              maxLength={2000}
              placeholder="https://learn.microsoft.com/api/mcp"
            />
          </label>
        </div>
        <label>
          MCP bearer credential, optional
          <input
            name="token"
            type="password"
            autoComplete="off"
            maxLength={4096}
          />
        </label>
        <label className="check">
          <input name="confirm" type="checkbox" required />I authorize
          connecting to this server to discover its tools.
        </label>
        <button className="primary" disabled={busy}>
          {busy ? "Discovering…" : "Discover MCP tools"}
        </button>
      </form>
      {servers.map((server) => (
        <ServerTools
          key={
            server.id +
            server.tools
              .filter((t) => t.approved)
              .map((t) => t.id)
              .join(",")
          }
          server={server}
          refresh={refresh}
        />
      ))}
    </details>
  );
}
