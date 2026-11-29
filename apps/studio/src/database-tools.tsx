import { useState, type FormEvent } from "react";
import { api } from "./api";
import { Action, Notice } from "./ui";
export type DatabaseLookup = {
  id: string;
  name: string;
  description: string;
  lookup: {
    schema: string;
    table: string;
    columns: string[];
    filterColumns: string[];
    fixedFilters: Record<string, string>;
    maxRows: number;
  };
};
export function DatabaseIntegrations({
  items,
  refresh,
}: {
  items: DatabaseLookup[];
  refresh: () => Promise<void>;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      values = Object.fromEntries(new FormData(form));
    const names = (key: string) =>
      String(values[key] || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    setBusy(true);
    setError("");
    try {
      await api("/database-tools", "POST", {
        name: values.name,
        description: values.description,
        connectionUrl: values.connectionUrl,
        transport: values.transport,
        approved: values.approved === "on",
        lookup: {
          schema: values.schema,
          table: values.table,
          columns: names("columns"),
          filterColumns: names("filterColumns"),
          fixedFilters: values.fixedColumn
            ? { [String(values.fixedColumn)]: String(values.fixedValue || "") }
            : {},
          maxRows: Number(values.maxRows),
        },
      });
      form.reset();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>Approved database lookups</h2>
      <p>
        Give this workspace bounded read access to selected PostgreSQL columns.
        Use a dedicated database login with SELECT permissions only. The
        connection stays private to you; agents receive approved filter names
        and returned values.
      </p>
      <details>
        <summary>Connect a read-only database</summary>
        <form className="form" onSubmit={save}>
          <label>
            Lookup name
            <input name="name" required maxLength={80} />
          </label>
          <label>
            When should an agent use it?
            <input name="description" required maxLength={300} />
          </label>
          <label>
            Private PostgreSQL connection URL
            <input
              name="connectionUrl"
              type="password"
              required
              maxLength={5000}
              autoComplete="off"
              placeholder="postgresql://reader:password@server/database"
            />
          </label>
          <label>
            Connection protection
            <select name="transport" defaultValue="tls">
              <option value="tls">Verified TLS</option>
              <option value="loopback">
                Local server only (127.0.0.1 or ::1)
              </option>
            </select>
          </label>
          <div className="grid two">
            <label>
              Schema
              <input name="schema" defaultValue="public" required />
            </label>
            <label>
              Table
              <input name="table" required />
            </label>
          </div>
          <label>
            Columns to return (comma separated)
            <input name="columns" required placeholder="sku, stock" />
          </label>
          <label>
            Agent filter columns (comma separated, optional)
            <input name="filterColumns" placeholder="sku" />
          </label>
          <div className="grid two">
            <label>
              Fixed workspace column (optional)
              <input name="fixedColumn" placeholder="company_id" />
            </label>
            <label>
              Required workspace value
              <input name="fixedValue" placeholder="This client's ID" />
            </label>
          </div>
          <label>
            Maximum rows
            <input
              name="maxRows"
              type="number"
              min={1}
              max={20}
              defaultValue={10}
              required
            />
          </label>
          <Notice>
            Fixed filters always apply and cannot be overridden by the agent.
            Each read has time, row and output limits. Views, write-capable
            logins and this application's own database are refused.
          </Notice>
          <label className="check">
            <input type="checkbox" name="approved" required />I authorize this
            database connection and every selected row/column for this
            workspace.
          </label>
          {error && <Notice error>{error}</Notice>}
          <button className="primary" disabled={busy}>
            {busy ? "Checking read permissions…" : "Verify and approve lookup"}
          </button>
        </form>
      </details>
      {items.map((item) => (
        <LookupCard key={item.id} item={item} refresh={refresh} />
      ))}
    </section>
  );
}
function LookupCard({
  item,
  refresh,
}: {
  item: DatabaseLookup;
  refresh: () => Promise<void>;
}) {
  const [query, setQuery] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{
    rows: Record<string, string | null>[];
    truncated: boolean;
    observedAt: string;
  } | null>(null);
  return (
    <section className="panel">
      <h3>{item.name}</h3>
      <p>{item.description}</p>
      <p>
        {item.lookup.schema}.{item.lookup.table}:{" "}
        {item.lookup.columns.join(", ")} · up to {item.lookup.maxRows} rows
      </p>
      {Object.entries(item.lookup.fixedFilters).map(([key, value]) => (
        <p key={key}>
          Required: {key} = {value}
        </p>
      ))}
      {item.lookup.filterColumns.map((key) => (
        <label key={key}>
          {key}
          <input
            value={query[key] || ""}
            maxLength={1000}
            onChange={(e) => setQuery({ ...query, [key]: e.target.value })}
          />
        </label>
      ))}
      <div className="button-row">
        <Action
          run={async () =>
            setResult(
              await api(`/database-tools/${item.id}/test`, "POST", {
                query: Object.fromEntries(
                  Object.entries(query).filter(([, value]) => value !== ""),
                ),
              }),
            )
          }
        >
          Test lookup
        </Action>
        <Action
          run={async () => {
            if (
              !window.confirm(
                "Revoke this lookup and remove its saved credentials?",
              )
            )
              return;
            await api(`/database-tools/${item.id}`, "DELETE");
            await refresh();
          }}
        >
          Revoke lookup
        </Action>
      </div>
      {result && (
        <>
          <p>
            {result.rows.length} rows · {result.observedAt}
          </p>
          {result.truncated && (
            <Notice>
              Result truncated by the approved row or field limits.
            </Notice>
          )}
          <div className="markdown" style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  {item.lookup.columns.map((key) => (
                    <th key={key}>{key}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, index) => (
                  <tr key={index}>
                    {item.lookup.columns.map((key) => (
                      <td key={key}>{row[key] ?? "NULL"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
