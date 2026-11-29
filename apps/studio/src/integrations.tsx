import { useState } from "react";
import { api } from "./api";
import { Action, Notice } from "./ui";
export interface ApiIntegration {
  id: string;
  name: string;
  description: string;
  endpoint: string;
  queryKeys: string[];
  authenticated: boolean;
}
export function ApiIntegrations({
  items,
  refresh,
}: {
  items: ApiIntegration[];
  refresh: () => Promise<void>;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState("");
  const [queries, setQueries] = useState<Record<string, string>>({});
  return (
    <details className="panel">
      <summary>My external API tools</summary>
      <p>
        Configure an HTTPS endpoint you are authorized to read. Tools send only
        the query fields you allow. Credentials stay encrypted on the server.
        Use the bearer field for credentials; keep secrets out of the endpoint
        URL. Only use GET endpoints that read data without making changes.
        Private network addresses and redirects are unavailable.
      </p>
      {error && <Notice error>{error}</Notice>}
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          setBusy(true);
          setError("");
          try {
            await api("/integrations", "POST", {
              name: data.get("name"),
              description: data.get("description"),
              endpoint: data.get("endpoint"),
              queryKeys: String(data.get("queryKeys") || "")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
              ...(data.get("token")
                ? { bearerToken: String(data.get("token")) }
                : {}),
              approved: data.get("approved") === "on",
            });
            form.reset();
            await refresh();
          } catch (error) {
            setError((error as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid two">
          <label>
            API tool name
            <input
              aria-label="API tool name"
              name="name"
              maxLength={80}
              required
            />
          </label>
          <label>
            HTTPS endpoint
            <input
              aria-label="HTTPS endpoint"
              name="endpoint"
              type="url"
              maxLength={2000}
              placeholder="https://api.example.com/catalog"
              required
            />
          </label>
        </div>
        <label>
          When should the agent use it?
          <input
            aria-label="API tool purpose"
            name="description"
            maxLength={300}
            required
          />
        </label>
        <label>
          Allowed query fields, separated by commas
          <input
            aria-label="Allowed API query fields"
            name="queryKeys"
            placeholder="q, category"
          />
        </label>
        <label>
          Bearer credential, optional
          <input
            aria-label="API bearer credential"
            name="token"
            type="password"
            autoComplete="off"
            maxLength={4096}
          />
        </label>
        <label className="check">
          <input name="approved" type="checkbox" required />I authorize GET
          requests to this endpoint using the supplied credential and selected
          query fields.
        </label>
        <button className="primary" disabled={busy}>
          {busy ? "Saving…" : "Save API tool"}
        </button>
      </form>
      {items.map((item) => (
        <article className="panel compact" key={item.id}>
          <h3>{item.name}</h3>
          <p>{item.description}</p>
          <p style={{ overflowWrap: "anywhere" }}>{item.endpoint}</p>
          <small>
            {item.authenticated ? "Stored bearer credential" : "No credential"}{" "}
            · Query fields: {item.queryKeys.join(", ") || "none"}
          </small>
          <label>
            Test query JSON
            <textarea
              aria-label={`Test query for ${item.name}`}
              value={queries[item.id] ?? "{}"}
              maxLength={6000}
              onChange={(e) =>
                setQueries({ ...queries, [item.id]: e.target.value })
              }
            />
          </label>
          <div className="row">
            <Action
              run={async () => {
                setResult("");
                const response = await api(
                  `/integrations/${item.id}/test`,
                  "POST",
                  { query: JSON.parse(queries[item.id] ?? "{}") },
                );
                setResult(
                  `${item.name}: HTTP ${response.status}${response.truncated ? " (excerpt)" : ""}\n${response.text}`,
                );
              }}
            >
              Test {item.name}
            </Action>
            <Action
              run={async () => {
                await api(`/integrations/${item.id}`, "DELETE");
                setResult("");
                await refresh();
              }}
            >
              Revoke {item.name}
            </Action>
          </div>
        </article>
      ))}
      {result && (
        <pre
          style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
          aria-label="API test result"
        >
          {result}
        </pre>
      )}
    </details>
  );
}
