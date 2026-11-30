import { useEffect, useState, type ReactNode } from "react";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { api, bytes } from "./api";
import { Action, Notice, useResource } from "./ui";
type Row = Record<string, any>;
export function RichText({ text }: { text: string }) {
  return (
    <div
      className="markdown"
      dangerouslySetInnerHTML={{
        __html: DOMPurify.sanitize(
          marked.parse(text, { async: false }) as string,
        ),
      }}
    />
  );
}
export function ExportMessage({
  text,
  conversationId,
  projectId,
}: {
  text: string;
  conversationId: string;
  projectId?: string;
}) {
  const [format, setFormat] = useState("pdf"),
    [files, setFiles] = useState<Row[]>([]);
  return (
    <details className="message-export">
      <summary>Download as a file</summary>
      <label>
        File format
        <select value={format} onChange={(e) => setFormat(e.target.value)}>
          {["pdf", "docx", "pptx", "md", "txt"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <Action
        run={async () => {
          const result = await api("/skills/execute", "POST", {
            id: "export",
            input: { format, title: "Nexus report", text },
            conversationId,
            projectId,
          });
          if (!result.files?.length) throw new Error(result.text);
          setFiles(result.files);
        }}
      >
        Create download
      </Action>
      <FileResults files={files} />
    </details>
  );
}
export function FileResults({ files = [] }: { files?: Row[] }) {
  return (
    <div className="generated-files">
      {files.map((f) => (
        <div key={f.id}>
          <a
            className="button-link"
            href={f.url ?? `/api/studio/skills/files/${f.id}`}
            download
          >
            {f.filename} · {bytes(Number(f.size))}
          </a>
          {f.mime === "image/svg+xml" && <ChartPreview file={f} />}
        </div>
      ))}
    </div>
  );
}
function ChartPreview({ file }: { file: Row }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true,
      objectUrl = "";
    const ctl = new AbortController();
    void fetch(file.url ?? `/api/studio/skills/files/${file.id}`, {
      signal: ctl.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw new Error("Chart unavailable");
        objectUrl = URL.createObjectURL(await r.blob());
        if (active) setUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      ctl.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id]);
  return url ? (
    <img
      className="result-chart"
      src={url}
      alt="Frequency chart computed from the uploaded table"
    />
  ) : null;
}
export function Reminders({ compact = false }: { compact?: boolean }) {
  const r = useResource<Row[]>("/reminders", 15000),
    [title, setTitle] = useState(""),
    [when, setWhen] = useState(""),
    [notice, setNotice] = useState("");
  const rows = (r.data ?? []).filter(
    (x) => !compact || Date.parse(x.due_at) <= Date.now(),
  );
  if (compact && !rows.length) return null;
  return (
    <section className="panel reminders">
      <h2>{compact ? "Reminders due" : "Reminders"}</h2>
      {!compact && (
        <>
          <p>
            In-app reminders persist across restarts. They appear when you open
            Studio after their due time. No email or desktop permission is
            needed.
          </p>
          <label>
            Remind me to
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            Reminder time ({Intl.DateTimeFormat().resolvedOptions().timeZone})
            <input
              aria-label="Reminder time"
              type="datetime-local"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            />
          </label>
          <Action
            disabled={!title || !when}
            run={async () => {
              await api("/reminders", "POST", {
                title,
                dueAt: new Date(when).toISOString(),
                confirm: true,
              });
              await r.refresh();
              setNotice("Reminder saved.");
              setTitle("");
              setWhen("");
            }}
          >
            Save reviewed reminder
          </Action>
        </>
      )}
      {(r.error || notice) && (
        <Notice error={!!r.error}>{r.error || notice}</Notice>
      )}
      {rows.map((x) => (
        <div className="list-row" key={x.id}>
          <div className="grow">
            <b>{x.title}</b>
            <small>{new Date(x.due_at).toLocaleString()}</small>
          </div>
          <Action
            run={async () => {
              await api(`/reminders/${x.id}`, "DELETE");
              await r.refresh();
            }}
          >
            {Date.parse(x.due_at) <= Date.now()
              ? "Dismiss reminder"
              : "Cancel reminder"}
          </Action>
        </div>
      ))}
    </section>
  );
}
const label = (name: string) =>
  name.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
/** Bounded declarative inputs from registered schemas. No executable plugins or model-generated forms. */
export function SchemaFields({
  schema,
  value,
  onChange,
  depth = 0,
}: {
  schema: Row;
  value: Row;
  onChange: (v: Row) => void;
  depth?: number;
}) {
  return (
    <>
      {Object.entries(schema.properties ?? {}).map(([key, raw]) => {
        const s = raw as Row,
          v = value[key] ?? s.default,
          change = (next: unknown) => onChange({ ...value, [key]: next }),
          required = (schema.required ?? []).includes(key);
        if (depth > 3) return null;
        const operation =
          value.operation ?? schema.properties?.operation?.default;
        const hidden: Record<string, string[]> = {
          now: ["date", "endDate", "days"],
          add_days: ["endDate"],
          calendar: ["endDate", "days"],
          difference: ["days"],
          expression: ["value", "from", "to", "values"],
          convert: ["expression", "values"],
          statistics: ["expression", "value", "from", "to"],
          search: ["urls"],
          open: ["query", "timeRange"],
          compare: ["query", "timeRange"],
        };
        if (operation && (hidden[operation] ?? []).includes(key)) return null;
        if (key === "target") return null;
        if (s.type === "object")
          return (
            <details key={key}>
              <summary>{label(key)}</summary>
              <SchemaFields
                schema={s}
                value={v ?? {}}
                onChange={change}
                depth={depth + 1}
              />
              {!s.properties && (
                <p>
                  Choose a configured connection to display its approved input
                  fields.
                </p>
              )}
            </details>
          );
        if (s.type === "boolean")
          return (
            <label className="check" key={key}>
              <input
                type="checkbox"
                checked={v ?? false}
                onChange={(e) => change(e.target.checked)}
              />
              {label(key)}
            </label>
          );
        if (s.enum)
          return (
            <label key={key}>
              {label(key)}
              <select
                value={v ?? ""}
                onChange={(e) => change(e.target.value)}
                required={required}
              >
                <option value="" disabled={required}>
                  Choose…
                </option>
                {s.enum.map((x: string) => (
                  <option key={x} value={x}>
                    {label(x.replace(/_/g, " "))}
                  </option>
                ))}
              </select>
            </label>
          );
        if (s.type === "array")
          return (
            <label key={key}>
              {key === "rows"
                ? "Table (paste tab-separated rows, including headers)"
                : `${label(key)} (one per line)`}
              <textarea
                rows={4}
                value={
                  Array.isArray(v)
                    ? v
                        .map((x: any) => (Array.isArray(x) ? x.join("\t") : x))
                        .join("\n")
                    : ""
                }
                onChange={(e) =>
                  change(
                    e.target.value
                      ? e.target.value
                          .split("\n")
                          .map((x) =>
                            key === "rows"
                              ? x.split("\t")
                              : s.items?.type === "number"
                                ? Number(x)
                                : x,
                          )
                      : undefined,
                  )
                }
              />
            </label>
          );
        const number = s.type === "number" || s.type === "integer",
          long = !number && (s.maxLength ?? 0) > 250;
        return (
          <label key={key}>
            {label(key)}
            {long ? (
              <textarea
                rows={key === "text" ? 6 : 3}
                value={v ?? ""}
                maxLength={s.maxLength}
                required={required}
                onChange={(e) => change(e.target.value || undefined)}
              />
            ) : (
              <input
                type={
                  number
                    ? "number"
                    : key.toLowerCase().includes("date")
                      ? "date"
                      : "text"
                }
                value={v ?? ""}
                min={s.minimum}
                max={s.maximum}
                step={s.type === "integer" ? 1 : "any"}
                required={required}
                onChange={(e) =>
                  change(
                    e.target.value === ""
                      ? undefined
                      : number
                        ? Number(e.target.value)
                        : e.target.value,
                  )
                }
              />
            )}
          </label>
        );
      })}
    </>
  );
}
export function SkillRunner({
  conversationId,
  projectId,
  enabled,
  onResult,
}: {
  conversationId?: string;
  projectId?: string;
  enabled?: string[];
  onResult?: (result: Row) => void;
}) {
  const resource = useResource("/skills"),
    [id, setId] = useState("time"),
    [input, setInput] = useState<Row>({}),
    [result, setResult] = useState<Row | null>(null),
    [consent, setConsent] = useState(false);
  const choices = (resource.data?.skills ?? []).filter(
      (s: Row) =>
        s.inputSchema &&
        s.availability !== "unavailable" &&
        (!enabled || enabled.includes(s.id)),
    ),
    skill = choices.find((s: Row) => s.id === id);
  useEffect(() => {
    if (choices.length && !choices.some((s: Row) => s.id === id)) {
      setId(choices[0].id);
      setInput({});
    }
  }, [resource.data, enabled?.join(",")]);
  return (
    <section className="skill-runner">
      <h3>Use a skill</h3>
      {resource.error && <Notice error>{resource.error}</Notice>}
      <label>
        Skill
        <select
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            setInput({});
            setResult(null);
          }}
        >
          {choices.map((s: Row) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.availability.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </label>
      {skill && (
        <>
          <p>{skill.description}</p>
          <div className="form">
            <SchemaFields
              schema={skill.inputSchema}
              value={input}
              onChange={setInput}
            />
            {["http", "mcp", "database", "specialist"].includes(id) && (
              <ConnectionInputs id={id} input={input} change={setInput} />
            )}
          </div>
          {id === "research" && (
            <label className="check">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Allow this explicit public query or URL to leave the server.
              History and company documents are not appended.
            </label>
          )}
          <Action
            disabled={
              skill.availability !== "available" ||
              (id === "research" && !consent)
            }
            run={async () => {
              const r = await api("/skills/execute", "POST", {
                id,
                input,
                ...(conversationId ? { conversationId } : {}),
                ...(projectId ? { projectId } : {}),
                allowResearch: consent,
              });
              setResult(r);
              onResult?.(r);
            }}
          >
            Run skill
          </Action>
        </>
      )}
      {result && (
        <div className="skill-result" role="status">
          <RichText text={result.text} />
          <FileResults files={result.files} />
          {result.nextAction && (
            <a href={`#${encodeURIComponent(result.nextAction.page)}`}>
              {result.nextAction.label}
            </a>
          )}
        </div>
      )}
    </section>
  );
}
function ConnectionInputs({
  id,
  input,
  change,
}: {
  id: string;
  input: Row;
  change: (v: Row) => void;
}) {
  const r = useResource(
    id === "http"
      ? "/integrations"
      : id === "mcp"
        ? "/mcp"
        : id === "database"
          ? "/database-tools"
          : "/agents",
  );
  const raw = r.data,
    rows: Row[] = Array.isArray(raw)
      ? raw
      : (raw?.integrations ?? raw?.servers ?? raw?.lookups ?? []);
  const choices =
    id === "mcp"
      ? rows.flatMap((s) =>
          (s.tools ?? []).map((t: Row) => ({
            ...t,
            name: `${s.name}: ${t.name}`,
          })),
        )
      : rows;
  const selected = choices.find((c) => c.id === input.target),
    schema =
      selected?.inputSchema ??
      selected?.input_schema ??
      selected?.configuration?.inputSchema ??
      selected?.definition?.inputSchema ??
      (selected?.queryKeys
        ? {
            type: "object",
            properties: Object.fromEntries(
              selected.queryKeys.map((k: string) => [k, { type: "string" }]),
            ),
          }
        : selected?.lookup?.filterColumns
          ? {
              type: "object",
              properties: Object.fromEntries(
                selected.lookup.filterColumns.map((k: string) => [
                  k,
                  { type: "string" },
                ]),
              ),
            }
          : null);
  return (
    <>
      <label>
        Approved connection
        <select
          value={input.target ?? ""}
          onChange={(e) =>
            change({ ...input, target: e.target.value, arguments: {} })
          }
        >
          <option value="">Select a connection</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {schema && (
        <SchemaFields
          schema={schema}
          value={input.arguments ?? {}}
          onChange={(arguments_) => change({ ...input, arguments: arguments_ })}
        />
      )}
    </>
  );
}
export function SkillsCenter({ integrations }: { integrations: ReactNode }) {
  const r = useResource("/skills"),
    runs = useResource<Row[]>("/skills/runs", 5000),
    files = useResource<Row[]>("/skills/files"),
    [provider, setProvider] = useState<Row | null>(null),
    [zone, setZone] = useState(""),
    [research, setResearch] = useState(false),
    [notice, setNotice] = useState("");
  useEffect(() => {
    if (r.data) {
      setProvider(r.data.provider);
      setZone(r.data.preferences.timeZone);
      setResearch(r.data.preferences.researchEnabled);
    }
  }, [r.data]);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Skills &amp; Integrations</h1>
          <p>Practical tools, explicit permissions and recorded results.</p>
        </div>
      </div>
      {r.error && <Notice error>{r.error}</Notice>}
      {notice && <Notice>{notice}</Notice>}
      <section className="panel">
        <h2>Time and research preferences</h2>
        {!r.data && !r.error && <Notice>Loading your preferences...</Notice>}
        <label>
          Your time zone
          <input
            list="timezones"
            disabled={!provider || !!r.error}
            value={zone}
            onChange={(e) => setZone(e.target.value)}
          />
          <datalist id="timezones">
            {[
              Intl.DateTimeFormat().resolvedOptions().timeZone,
              "UTC",
              "America/New_York",
              "Europe/London",
              "Africa/Cairo",
            ].map((z, i) => (
              <option key={i} value={z} />
            ))}
          </datalist>
        </label>
        <label className="check">
          <input
            type="checkbox"
            disabled={!provider || !!r.error}
            checked={research}
            onChange={(e) => setResearch(e.target.checked)}
          />
          Allow explicit web searches in ordinary chat
        </label>
        <Action
          disabled={!provider || !!r.error || !zone.trim()}
          run={async () => {
            await api("/skills/preferences", "PUT", {
              timeZone: zone,
              researchEnabled: research,
            });
            setNotice("Preferences saved.");
          }}
        >
          Save preferences
        </Action>
        <p>
          Project research has its own permission. Search sends the explicit
          query only.
        </p>
      </section>
      {r.data?.canConfigureProvider && provider && (
        <section className="panel">
          <h2>Web research · SearXNG</h2>
          <p>
            Connect a free SearXNG instance with JSON search enabled. A provider
            is required; model memory is not live research.
          </p>
          <label>
            Search endpoint
            <input
              placeholder="https://search.example.org/search"
              value={provider.url ?? ""}
              onChange={(e) =>
                setProvider({ ...provider, url: e.target.value })
              }
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={provider.enabled}
              onChange={(e) =>
                setProvider({ ...provider, enabled: e.target.checked })
              }
            />
            Enable provider
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={provider.allowPrivateProvider}
              onChange={(e) =>
                setProvider({
                  ...provider,
                  allowPrivateProvider: e.target.checked,
                })
              }
            />
            Allow this fixed private IP as my search provider
          </label>
          <p>
            Private access applies only to this reviewed provider. Result pages
            must be public HTTPS addresses.
          </p>
          <div className="button-row">
            <Action
              run={async () => {
                const x = await api("/skills/research/test", "POST", {
                  ...provider,
                  confirm: true,
                });
                setNotice(
                  `Provider test succeeded: ${x.sources.length} supported results. ${x.disclosure}`,
                );
              }}
            >
              Test provider
            </Action>
            <Action
              run={async () => {
                await api("/skills/research/provider", "PUT", {
                  ...provider,
                  confirm: true,
                });
                setNotice("Research provider saved.");
                await r.refresh();
              }}
            >
              Save provider
            </Action>
          </div>
        </section>
      )}
      <section className="panel">
        <SkillRunner
          onResult={() => {
            void files.refresh();
            void runs.refresh();
          }}
        />
      </section>
      <section className="panel">
        <h2>Skill directory</h2>
        <div className="grid two">
          {r.data?.skills.map((s: Row) => (
            <article className="skill-card" key={s.id}>
              <h3>{s.name}</h3>
              <span className="badge">{s.availability.replace(/_/g, " ")}</span>
              <p>{s.description}</p>
              <details>
                <summary>Permissions and limits</summary>
                <p>{s.approval}</p>
                <p>{s.configurationRequirements?.join(" · ")}</p>
                <p>
                  {s.permissions?.join(", ")} ·{" "}
                  {s.executionLimits?.timeoutMs / 1000 || 0} seconds maximum
                </p>
              </details>
            </article>
          ))}
        </div>
      </section>
      <details className="panel">
        <summary>Manage API, MCP and database connections</summary>
        {integrations}
      </details>
      <section className="panel">
        <h2>Your generated files</h2>
        <FileResults files={files.data ?? []} />
        {files.data?.map((f) => (
          <Action
            key={f.id}
            run={async () => {
              await api(`/skills/files/${f.id}`, "DELETE");
              await files.refresh();
            }}
          >
            Delete {f.filename}
          </Action>
        ))}
      </section>
      <details className="panel">
        <summary>Recent skill activity</summary>
        {runs.data?.map((x) => (
          <p key={x.id}>
            {new Date(x.created_at).toLocaleString()} · {x.skill_id} ·{" "}
            {x.status} {x.error ?? ""}
          </p>
        ))}
      </details>
    </>
  );
}
export function SkillSchedule() {
  const r = useResource("/skills"),
    [id, setId] = useState("time"),
    [input, setInput] = useState<Row>({}),
    [name, setName] = useState("Daily clock check"),
    [interval, setInterval] = useState(1440),
    [consent, setConsent] = useState(false),
    [notice, setNotice] = useState("");
  const skill = r.data?.skills.find((s: Row) => s.id === id);
  return (
    <details className="panel">
      <summary>Schedule an authorized skill</summary>
      <p>
        Runs the selected tool directly, without asking a model to plan actions.
        Review the inputs and interval before saving.
      </p>
      <label>
        Automation name
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Scheduled skill
        <select
          aria-label="Scheduled skill"
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            setInput({});
          }}
        >
          {r.data?.skills
            .filter((s: Row) =>
              ["time", "calculate", "research", "export"].includes(s.id),
            )
            .map((s: Row) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </select>
      </label>
      {skill && (
        <SchemaFields
          schema={skill.inputSchema}
          value={input}
          onChange={setInput}
        />
      )}
      <label>
        Repeat every (minutes)
        <input
          type="number"
          min={5}
          max={10080}
          value={interval}
          onChange={(e) => setInterval(Number(e.target.value))}
        />
      </label>
      {id === "research" && (
        <label className="check">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          Authorize this public query for scheduled external research
        </label>
      )}
      <Action
        disabled={id === "research" && !consent}
        run={async () => {
          await api("/workflows", "POST", {
            name,
            configuration: {
              objective: name,
              directSkill: { id, input },
              tools: [id],
              allowResearch: consent,
            },
            intervalMinutes: interval,
          });
          setNotice(
            "Schedule saved. It appears in Saved workflows; run it now or pause it there.",
          );
        }}
      >
        Save reviewed schedule
      </Action>
      {notice && <Notice>{notice}</Notice>}
    </details>
  );
}
