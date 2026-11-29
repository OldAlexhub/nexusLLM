import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  type ReactNode,
  type FormEvent,
} from "react";
import { createRoot } from "react-dom/client";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { api, stream, bytes } from "./api";
import "./style.css";

type Row = Record<string, any>;
const nav = [
  "Home",
  "AI Workspace",
  "Projects",
  "Specialists",
  "Knowledge Bases",
  "Memory",
  "Model Manager",
  "Training Center",
  "Agents",
  "Automations",
  "API Center",
  "Clients",
  "Evaluation",
  "Activity",
  "System Settings",
];
const symbols = [
  "◈",
  "✦",
  "▣",
  "◇",
  "▤",
  "◎",
  "▦",
  "△",
  "⊞",
  "↻",
  "⌘",
  "▥",
  "✓",
  "≡",
  "⚙",
];
function useResource<T = any>(path: string | null, poll = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    if (!path) return;
    const request = ++generation.current;
    try {
      const result = await api<T>(path);
      if (request !== generation.current) return;
      setData(result);
      setError("");
    } catch (e) {
      if (request === generation.current) setError((e as Error).message);
    }
  }, [path]);
  useEffect(() => {
    setData(null);
    void refresh();
    const timer = poll ? setInterval(() => void refresh(), poll) : undefined;
    return () => {
      generation.current++;
      clearInterval(timer);
    };
  }, [refresh, poll]);
  return { data, error, refresh };
}
function Notice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <div
      className={`notice ${error ? "error" : ""}`}
      role={error ? "alert" : "status"}
    >
      {children}
    </div>
  );
}
function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">◇</div>
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  );
}
function Badge({ children }: { children: ReactNode }) {
  return <span className="badge">{children}</span>;
}
function Markdown({ text }: { text: string }) {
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
function Action({
  children,
  run,
  className = "secondary",
}: {
  children: ReactNode;
  run: () => unknown | Promise<unknown>;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <span className="action">
      <button
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await run();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Working…" : children}
      </button>
      {error && (
        <span role="alert" className="inline-error">
          {error}
        </span>
      )}
    </span>
  );
}
function Form({
  children,
  submit,
  label = "Save",
  className = "form",
}: {
  children: ReactNode;
  submit: (values: Row, form: HTMLFormElement) => Promise<unknown>;
  label?: string;
  className?: string;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      await submit(Object.fromEntries(new FormData(form)), form);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={className} onSubmit={send}>
      {children}
      {error && <Notice error>{error}</Notice>}
      <button className="primary" disabled={busy}>
        {busy ? "Working…" : label}
      </button>
    </form>
  );
}
function Field({
  label,
  name,
  type = "text",
  value,
  placeholder,
  required = true,
}: {
  label: string;
  name: string;
  type?: string;
  value?: string | number;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        defaultValue={value}
        placeholder={placeholder}
        required={required}
        autoComplete={type === "password" ? "current-password" : "off"}
      />
    </label>
  );
}
function JsonDetails({
  data,
  label = "Details",
}: {
  data: unknown;
  label?: string;
}) {
  return (
    <details>
      <summary>{label}</summary>
      <pre>{JSON.stringify(data, null, 2)}</pre>
    </details>
  );
}

function Auth({
  session,
  refresh,
}: {
  session: Row;
  refresh: () => Promise<void>;
}) {
  const setup = session.setupRequired;
  return (
    <main className="auth">
      <div className="auth-brand">
        <span className="brand-mark">N</span>
        <b>
          NEXUS <span>LLM</span>
        </b>
      </div>
      <div className="auth-panel">
        <Badge>{setup ? "FIRST-TIME SETUP" : "YOUR PRIVATE AI PLATFORM"}</Badge>
        <h1>{setup ? "Make this space yours." : "Welcome back."}</h1>
        <p>
          {setup
            ? "Create your administrator account. Your data and models stay on your server."
            : "Sign in to your workspace, specialists, and knowledge."}
        </p>
        {setup && !session.setupAllowed ? (
          <Notice error>
            Open Studio through Nexus’s private network to complete setup.
          </Notice>
        ) : (
          <Form
            label={setup ? "Create workspace" : "Sign in"}
            submit={async (values) => {
              const result = await api(
                setup ? "/setup" : "/login",
                "POST",
                values,
              );
              if (result.mfaRequired)
                throw new Error(
                  "Enter the current six-digit verification code below.",
                );
              await refresh();
            }}
          >
            {setup && (
              <>
                <Field
                  label="Setup code from Nexus application logs"
                  name="setupCode"
                  placeholder="XXXXX-XXXXX"
                />
                <Field
                  label="Workspace name"
                  name="workspaceName"
                  placeholder="Old Alex Hub"
                />
                <Field label="Your name" name="displayName" />
              </>
            )}
            <Field label="Username" name="username" />
            <Field label="Password" name="password" type="password" />
            {!setup && (
              <Field
                label="Verification code (if enabled)"
                name="code"
                required={false}
              />
            )}
          </Form>
        )}
        <p className="small">
          Self-hosted. Open source. No cloud AI account required.
        </p>
      </div>
    </main>
  );
}

function Home({
  navigate,
  session,
}: {
  navigate: (page: string) => void;
  session: Row;
}) {
  const { data, error } = useResource("/dashboard", 10000);
  if (error) return <Notice error>{error}</Notice>;
  if (!data) return <Notice>Reading your workspace…</Notice>;
  return (
    <>
      <div className="welcome">
        <div>
          <Badge>YOUR LOCAL INTELLIGENCE</Badge>
          <h1>Welcome, {session.user.displayName}.</h1>
          <p>A place to think, build, and put your knowledge to work.</p>
        </div>
        <button className="primary" onClick={() => navigate("AI Workspace")}>
          Start a conversation
        </button>
      </div>
      {data.alerts.map((a: Row, i: number) => (
        <Notice key={i}>
          {a.message}{" "}
          <button
            className="text-button"
            onClick={() => navigate("Model Manager")}
          >
            Open Model Manager
          </button>
        </Notice>
      ))}
      <div className="stats">
        {[
          ["Requests today", data.usage24h.requests],
          ["Specialists", data.agents.length],
          ["Knowledge bases", data.knowledgeBases],
          ["Available memory", bytes(data.hardware.availableMemoryBytes)],
        ].map(([label, value]) => (
          <article className="stat" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>
      <div className="grid two">
        <section className="panel">
          <div className="section-title">
            <h2>Continue your work</h2>
            <button
              className="text-button"
              onClick={() => navigate("AI Workspace")}
            >
              Open workspace
            </button>
          </div>
          {data.conversations.length ? (
            data.conversations.map((c: Row) => (
              <button
                className="list-row"
                key={c.id}
                onClick={() => {
                  sessionStorage.setItem("conversation", c.id);
                  navigate("AI Workspace");
                }}
              >
                <span>✦</span>
                <div>
                  <b>{c.title}</b>
                  <small>{new Date(c.updatedAt).toLocaleString()}</small>
                </div>
                <Badge>{c.profile}</Badge>
              </button>
            ))
          ) : (
            <Empty title="Your first idea starts here">
              Ask a question, draft something, or explore your knowledge.
            </Empty>
          )}
        </section>
        <section className="panel">
          <h2>Your inference server</h2>
          <dl>
            <dt>Processor</dt>
            <dd>{data.hardware.cpuModel}</dd>
            <dt>Memory</dt>
            <dd>{bytes(data.hardware.totalMemoryBytes)}</dd>
            <dt>Runtime</dt>
            <dd>
              {data.engine.installed ? "Installed" : "Installation required"}
            </dd>
            <dt>Loaded workers</dt>
            <dd>{data.engine.workers.length}</dd>
            <dt>Models available</dt>
            <dd>{data.models.length}</dd>
          </dl>
          <button
            className="secondary"
            onClick={() => navigate("System Settings")}
          >
            View diagnostics
          </button>
        </section>
      </div>
      <div className="grid three">
        {[
          [
            "Specialists",
            "Build an assistant around your company’s knowledge.",
          ],
          [
            "Knowledge Bases",
            "Give your AI documents it can reference and cite.",
          ],
          ["Memory", "Keep the preferences and facts you choose to remember."],
        ].map(([title, text]) => (
          <button
            className="feature-card"
            key={title}
            onClick={() => navigate(title!)}
          >
            <h2>{title}</h2>
            <p>{text}</p>
            <span>Open {title?.toLowerCase()}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Workspace() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const history = useResource<Row[]>(
    `/conversations?q=${encodeURIComponent(search)}`,
  );
  const models = useResource("/models");
  const agents = useResource<Row[]>("/agents");
  const knowledge = useResource<{ knowledgeBases: Row[] }>("/knowledge");
  const [id, setId] = useState(sessionStorage.getItem("conversation") || "");
  const [messages, setMessages] = useState<Row[]>([]);
  const [text, setText] = useState("");
  const [modelId, setModel] = useState("");
  const [agentId, setAgent] = useState("");
  const [profile, setProfile] = useState("balanced");
  const [kbIds, setKbIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const controller = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 250);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    let active = true;
    if (id) {
      sessionStorage.setItem("conversation", id);
      if (busy) return;
      api(`/conversations/${id}`)
        .then((data) => {
          if (!active) return;
          setMessages(data.messages);
          setAgent(data.agentId || "");
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    } else {
      setMessages([]);
      sessionStorage.removeItem("conversation");
    }
    return () => {
      active = false;
    };
  }, [id, busy]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);
  useEffect(() => () => controller.current?.abort(), []);
  async function send(regenerate = false) {
    if (busy || (!regenerate && !text.trim())) return;
    setBusy(true);
    setError("");
    setStatus("Preparing your response…");
    const ctl = new AbortController();
    controller.current = ctl;
    let current = id;
    const prompt = text;
    let reply = "";
    try {
      if (!current) {
        const c = await api("/conversations", "POST", {
          title: prompt.slice(0, 80),
          agentId: agentId || null,
          profile,
        });
        current = c.id;
        setId(current);
      }
      if (!regenerate) {
        setMessages((prev) => [
          ...prev,
          { role: "user", content: prompt },
          { role: "assistant", content: "", temporary: true },
        ]);
        setText("");
      } else
        setMessages((prev) => [
          ...prev.filter(
            (m, i) => i !== prev.length - 1 || m.role !== "assistant",
          ),
          { role: "assistant", content: "", temporary: true },
        ]);
      await stream(
        `/conversations/${current}/messages`,
        {
          content: regenerate ? undefined : prompt,
          regenerate,
          profile,
          modelId: modelId || null,
          kbIds,
        },
        ctl.signal,
        (event, data) => {
          if (event === "delta") {
            reply += data.text;
            setStatus("");
            setMessages((prev) => [
              ...prev.filter((m) => !m.temporary),
              { role: "assistant", content: reply, temporary: true },
            ]);
          }
          if (event === "status") setStatus(data.message);
          if (event === "error") setError(data.message);
        },
      );
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      setBusy(false);
      setStatus("");
      await history.refresh();
    }
  }
  return (
    <div className="workspace">
      <aside className="conversation-list">
        <button className="primary" disabled={busy} onClick={() => setId("")}>
          New conversation
        </button>
        <input
          aria-label="Search conversations"
          placeholder="Search conversations"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {history.error && <Notice error>{history.error}</Notice>}
        {history.data?.map((c) => (
          <button
            className={`conversation ${id === c.id ? "selected" : ""}`}
            disabled={busy}
            key={c.id}
            onClick={() => setId(c.id)}
          >
            <b>{c.title}</b>
            <small>{new Date(c.updatedAt).toLocaleDateString()}</small>
          </button>
        ))}
      </aside>
      <section className="chat">
        <div className="chat-options">
          <select
            aria-label="Model"
            value={modelId}
            onChange={(e) => setModel(e.target.value)}
          >
            <option value="">Automatic model</option>
            {models.data?.installed
              .filter((m: Row) => m.kind === "chat")
              .map((m: Row) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
          <select
            aria-label="Specialist"
            value={agentId}
            disabled={!!id}
            onChange={(e) => setAgent(e.target.value)}
          >
            <option value="">General assistant</option>
            {agents.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Reasoning profile"
            value={profile}
            onChange={(e) => setProfile(e.target.value)}
          >
            {["fast", "balanced", "deep", "maximum"].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          {id && (
            <a
              className="button-link"
              href={`/api/studio/conversations/${id}/export`}
            >
              Export
            </a>
          )}
        </div>
        <div className="messages">
          {!messages.length && (
            <div className="chat-welcome">
              <span className="large-mark">✦</span>
              <h1>What’s on your mind?</h1>
              <p>Your models. Your knowledge. A little more room to think.</p>
              <div className="suggestions">
                {[
                  "Help me plan a project",
                  "Explain a difficult concept",
                  "Review a piece of code",
                ].map((s) => (
                  <button
                    className="secondary"
                    key={s}
                    onClick={() => setText(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <article className={`message ${m.role}`} key={m.id || i}>
              <span className="avatar">{m.role === "user" ? "You" : "N"}</span>
              <div>
                <div className="message-label">
                  {m.role === "user" ? "You" : "Nexus"}
                  {m.status && m.status !== "complete" && (
                    <Badge>{m.status}</Badge>
                  )}
                </div>
                <Markdown text={m.content} />
                {m.meta?.citations?.map((c: Row, j: number) => (
                  <small className="citation" key={j}>
                    {c.title} · {c.heading || "Source document"}
                  </small>
                ))}
                {m.content && (
                  <div className="message-actions">
                    <Action
                      run={() => navigator.clipboard.writeText(m.content)}
                    >
                      Copy
                    </Action>
                    {m.id && (
                      <Action
                        run={async () => {
                          const c = await api(
                            `/conversations/${id}/branch`,
                            "POST",
                            { messageId: m.id },
                          );
                          setId(c.id);
                          await history.refresh();
                        }}
                      >
                        Branch here
                      </Action>
                    )}
                  </div>
                )}
              </div>
            </article>
          ))}
          {status && <p className="thinking">{status}</p>}
          <div ref={bottom} />
        </div>
        <div className="composer-area">
          {error && <Notice error>{error}</Notice>}
          <details className="knowledge-picker">
            <summary>
              Knowledge sources{kbIds.length ? ` (${kbIds.length})` : ""}
            </summary>
            {knowledge.data?.knowledgeBases.map((k) => (
              <label className="check" key={k.id}>
                <input
                  type="checkbox"
                  checked={kbIds.includes(k.id)}
                  onChange={(e) =>
                    setKbIds((prev) =>
                      e.target.checked
                        ? [...prev, k.id]
                        : prev.filter((x) => x !== k.id),
                    )
                  }
                />
                {k.name}
              </label>
            ))}
          </details>
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              aria-label="Message"
              placeholder="Ask, explore, or create something…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            {busy ? (
              <button
                type="button"
                className="secondary"
                onClick={() => controller.current?.abort()}
              >
                Stop
              </button>
            ) : (
              <button className="primary" disabled={!text.trim()}>
                Send
              </button>
            )}
          </form>
          <div className="composer-footer">
            <small>
              Responses are generated locally. Check important information.
            </small>
            {id && !busy && messages.some((m) => m.role === "assistant") && (
              <button className="text-button" onClick={() => void send(true)}>
                Regenerate
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function Jobs({ compact = false }: { compact?: boolean }) {
  const { data, error, refresh } = useResource<Row[]>(
    `/jobs${compact ? "?active=true" : ""}`,
    2000,
  );
  if (error) return <Notice error>{error}</Notice>;
  if (!data?.length)
    return compact ? null : (
      <Empty title="No background tasks yet">
        Downloads and indexing tasks appear here.
      </Empty>
    );
  return (
    <section className="panel">
      <h2>{compact ? "Active tasks" : "Background tasks"}</h2>
      {data.map((j) => (
        <div className="job" key={j.id}>
          <div>
            <b>{j.title}</b>
            <small>
              {j.error ||
                (j.progress.totalBytes
                  ? `${bytes(j.progress.receivedBytes)} / ${bytes(j.progress.totalBytes)}`
                  : JSON.stringify(j.progress))}
            </small>
            {j.progress.totalBytes > 0 && (
              <progress
                value={j.progress.receivedBytes}
                max={j.progress.totalBytes}
              />
            )}
          </div>
          <Badge>{j.status}</Badge>
          {["queued", "running"].includes(j.status) && (
            <Action
              run={async () => {
                await api(`/jobs/${j.id}/cancel`, "POST");
                await refresh();
              }}
            >
              Cancel
            </Action>
          )}
        </div>
      ))}
    </section>
  );
}
function Models() {
  const { data, error, refresh } = useResource("/models", 5000);
  const engine = useResource("/engine", 5000);
  const [discovered, setDiscovered] = useState<Row[]>([]);
  if (error) return <Notice error>{error}</Notice>;
  if (!data) return <Notice>Reading models…</Notice>;
  async function mutate(path: string, method = "POST", body?: Row) {
    await api(path, method, body);
    await refresh();
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Model Manager</h1>
          <p>Choose the intelligence that runs on your hardware.</p>
        </div>
        <Badge>{bytes(data.disk?.freeBytes)} free</Badge>
      </div>
      {!data.engine.installedVariant && (
        <section className="panel">
          <h2>Install the inference runtime</h2>
          <p>The CPU runtime runs locally and is shared by your models.</p>
          {engine.data?.variants
            .filter((v: Row) => v.supportedHere && v.accelerator === "cpu")
            .map((v: Row) => (
              <Action
                key={v.key}
                className="primary"
                run={() =>
                  mutate("/engine/install", "POST", { variant: v.key })
                }
              >
                Install {v.label} · {bytes(v.downloadBytes)}
              </Action>
            ))}
        </section>
      )}
      <Jobs compact />
      <section className="panel">
        <div className="section-title">
          <h2>Installed models</h2>
          <Action
            run={async () =>
              setDiscovered((await api("/models/discover")).files)
            }
          >
            Discover files
          </Action>
        </div>
        {!data.installed.length && (
          <Empty title="Give your workspace a model">
            Download a model below, or discover files already on the server.
          </Empty>
        )}
        {data.installed.map((m: Row) => (
          <div className="model-row" key={m.id}>
            <div className="model-icon">▦</div>
            <div className="grow">
              <h3>{m.name}</h3>
              <p>
                {bytes(m.fileSize)} · {m.kind} ·{" "}
                {m.license || "License not verified"}
              </p>
              {m.fit.reason && <small>{m.fit.reason}</small>}
              <div>
                {m.isDefault && <Badge>Default</Badge>}
                <Badge>{m.loaded ? "Loaded" : "On disk"}</Badge>
              </div>
            </div>
            <div className="button-row">
              {!m.isDefault && (
                <Action
                  run={() =>
                    mutate(`/models/${m.id}`, "PATCH", { default: true })
                  }
                >
                  Use as default
                </Action>
              )}
              <Action
                run={() =>
                  mutate(`/models/${m.id}/${m.loaded ? "unload" : "load"}`)
                }
              >
                {m.loaded ? "Unload" : "Load"}
              </Action>
              <Action
                run={async () => {
                  if (
                    window.confirm(
                      `Remove ${m.name}? This can delete its model file. Private knowledge and conversations remain.`,
                    )
                  )
                    await mutate(`/models/${m.id}`, "DELETE");
                }}
              >
                Remove
              </Action>
            </div>
          </div>
        ))}
        {discovered.length > 0 && (
          <div>
            <h3>Discovered files</h3>
            {discovered.map((f) => (
              <div className="list-row" key={f.path}>
                <div className="grow">
                  <b>{f.name}</b>
                  <small>
                    {f.path} · {bytes(f.size)}
                  </small>
                </div>
                {f.registered ? (
                  <Badge>Registered</Badge>
                ) : (
                  <Action
                    run={async () => {
                      await mutate("/models/import", "POST", {
                        path: f.path,
                        mode: "reference",
                      });
                      setDiscovered((prev) =>
                        prev.map((x) =>
                          x.path === f.path ? { ...x, registered: true } : x,
                        ),
                      );
                    }}
                  >
                    Verify and import
                  </Action>
                )}
              </div>
            ))}
          </div>
        )}
        <details>
          <summary>Import a server-local GGUF path</summary>
          <Form
            label="Verify and import"
            submit={async (values) =>
              mutate("/models/import", "POST", {
                path: values.path,
                mode: "reference",
              })
            }
          >
            <Field
              label="Path on the inference server"
              name="path"
              placeholder="C:/models/llm/model.gguf"
            />
          </Form>
        </details>
      </section>
      <h2 className="spaced">Model library</h2>
      <p className="muted">
        Pinned releases with file size, checksum, and license verification.
      </p>
      <div className="grid three">
        {data.catalog.map((c: Row) => (
          <article className="panel catalog" key={c.id}>
            <Badge>{c.kind}</Badge>
            <h2>{c.name}</h2>
            <p>{c.description || c.summary}</p>
            <dl>
              <dt>Download</dt>
              <dd>{bytes(c.downloadBytes)}</dd>
              <dt>License</dt>
              <dd>{c.license.id}</dd>
              <dt>Hardware fit</dt>
              <dd>
                {c.fitsBudget ? "Within budget" : "Exceeds current budget"}
              </dd>
            </dl>
            {c.installedModelId ? (
              <Badge>Installed</Badge>
            ) : (
              <Action
                className="primary"
                run={async () => {
                  if (
                    c.downloadBytes > 4 * 1024 ** 3 &&
                    !window.confirm(
                      `Download ${bytes(c.downloadBytes)} onto the server?`,
                    )
                  )
                    return;
                  await mutate("/models/install", "POST", {
                    catalogId: c.id,
                    confirmLarge: true,
                  });
                }}
              >
                Download
              </Action>
            )}
          </article>
        ))}
      </div>
    </>
  );
}

function Knowledge() {
  const bases = useResource<{ knowledgeBases: Row[] }>("/knowledge");
  const [id, setId] = useState("");
  const docs = useResource(id ? `/knowledge/${id}` : null, 3000);
  const [hits, setHits] = useState<Row[] | null>(null);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Knowledge Bases</h1>
          <p>Living company knowledge, with sources your AI can cite.</p>
        </div>
      </div>
      <div className="grid two">
        <section className="panel">
          <h2>Your collections</h2>
          {bases.error && <Notice error>{bases.error}</Notice>}
          {bases.data?.knowledgeBases.map((k) => (
            <button
              className={`list-row ${id === k.id ? "selected" : ""}`}
              key={k.id}
              onClick={() => {
                setId(k.id);
                setHits(null);
              }}
            >
              <span>▤</span>
              <div>
                <b>{k.name}</b>
                <small>
                  {k.documents} documents · {k.chunks} passages
                </small>
              </div>
            </button>
          ))}
          <details open={!bases.data?.knowledgeBases.length}>
            <summary>Create a knowledge base</summary>
            <Form
              label="Create collection"
              submit={async (values) => {
                const k = await api("/knowledge", "POST", values);
                setId(k.id);
                await bases.refresh();
              }}
            >
              <Field label="Name" name="name" />
              <Field label="Description" name="description" required={false} />
            </Form>
          </details>
        </section>
        <section className="panel">
          {id ? (
            <>
              <h2>{docs.data?.knowledgeBase?.name || "Documents"}</h2>
              {docs.error && <Notice error>{docs.error}</Notice>}
              <Form
                label="Upload documents"
                submit={async (_values, form) => {
                  const r = await api(
                    `/knowledge/${id}/documents`,
                    "POST",
                    new FormData(form),
                  );
                  const failed = r.results.filter((x: Row) => !x.ok);
                  if (failed.length)
                    throw new Error(
                      failed
                        .map((x: Row) => `${x.filename}: ${x.error}`)
                        .join("; "),
                    );
                  form.reset();
                  await docs.refresh();
                  await bases.refresh();
                }}
              >
                <label>
                  Choose files
                  <input name="files" type="file" multiple required />
                </label>
              </Form>
              <details>
                <summary>Add text or a policy</summary>
                <Form
                  label="Add document"
                  submit={async (values) => {
                    await api(`/knowledge/${id}/text`, "POST", values);
                    await docs.refresh();
                  }}
                >
                  <Field label="Document title" name="title" />
                  <label>
                    Content
                    <textarea name="text" rows={6} required />
                  </label>
                </Form>
              </details>
              {docs.data?.documents?.map((d: Row) => (
                <div className="list-row" key={d.id}>
                  <div className="grow">
                    <b>{d.title}</b>
                    <small>
                      Version {d.version} · {d.chunkCount} passages{" "}
                      {d.error && `· ${d.error}`}
                    </small>
                  </div>
                  <Badge>{d.status}</Badge>
                  <Action
                    run={async () => {
                      if (
                        window.confirm(
                          `Delete ${d.title} and its indexed content?`,
                        )
                      ) {
                        await api(
                          `/knowledge/${id}/documents/${d.id}`,
                          "DELETE",
                        );
                        await docs.refresh();
                      }
                    }}
                  >
                    Delete
                  </Action>
                </div>
              ))}
              <Form
                label="Search this collection"
                submit={async (values) =>
                  setHits(
                    (
                      await api("/knowledge/search", "POST", {
                        kbIds: [id],
                        query: values.query,
                      })
                    ).hits,
                  )
                }
              >
                <Field
                  label="Test retrieval"
                  name="query"
                  placeholder="What is our refund policy?"
                />
              </Form>
              {hits?.map((h, i) => (
                <blockquote key={i}>
                  <b>{h.title}</b>
                  <p>{h.text}</p>
                </blockquote>
              ))}
              {hits && !hits.length && (
                <Notice>No matching sources found.</Notice>
              )}
            </>
          ) : (
            <Empty title="Choose a knowledge base">
              Upload documents, review indexing, and test retrieval.
            </Empty>
          )}
        </section>
      </div>
      <Jobs compact />
    </>
  );
}

function Memory() {
  const [scope, setScope] = useState("user");
  const resource = useResource<Row[]>(`/memory?scope=${scope}`);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Memory</h1>
          <p>Keep useful facts. Correct or remove them whenever you need.</p>
        </div>
        <a className="button-link" href="/api/studio/memory/export">
          Export memories
        </a>
      </div>
      <div className="toolbar">
        <select
          aria-label="Memory scope"
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        >
          <option value="user">My personal memory</option>
          <option value="organization">Organization memory</option>
        </select>
      </div>
      <section className="panel">
        <Form
          label="Remember this"
          submit={async (v, f) => {
            await api("/memory", "POST", { content: v.content, scope });
            f.reset();
            await resource.refresh();
          }}
        >
          <label>
            A verified fact or preference
            <textarea
              name="content"
              required
              maxLength={4000}
              placeholder="For example: use concise explanations and TypeScript examples."
            />
          </label>
        </Form>
      </section>
      {resource.error && <Notice error>{resource.error}</Notice>}
      <div className="grid two">
        {resource.data?.map((m) => (
          <article className="panel" key={m.id}>
            <Badge>{m.kind}</Badge>
            <p>{m.content}</p>
            <small>
              {m.source} · {new Date(m.updatedAt).toLocaleDateString()}
            </small>
            <div className="button-row">
              <Action
                run={async () => {
                  const content = window.prompt(
                    "Correct this memory",
                    m.content,
                  );
                  if (content) {
                    await api(`/memory/${m.id}`, "PATCH", { content });
                    await resource.refresh();
                  }
                }}
              >
                Edit
              </Action>
              <Action
                run={async () => {
                  await api(`/memory/${m.id}`, "PATCH", { status: "archived" });
                  await resource.refresh();
                }}
              >
                Archive
              </Action>
              <Action
                run={async () => {
                  if (window.confirm("Permanently delete this memory?")) {
                    await api(`/memory/${m.id}`, "DELETE");
                    await resource.refresh();
                  }
                }}
              >
                Delete
              </Action>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

function Specialists({ navigate }: { navigate: (page: string) => void }) {
  const resource = useResource<Row[]>("/agents");
  const knowledge = useResource<{ knowledgeBases: Row[] }>("/knowledge");
  const models = useResource("/models");
  const [draft, setDraft] = useState<Row | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);
  const [publication, setPublication] = useState<Row | null>(null);
  const [docs, setDocs] = useState("");
  const edit = selected?.draft || draft?.config;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Specialists</h1>
          <p>
            Build, test, and publish an assistant for a specific responsibility.
          </p>
        </div>
        <button
          className="primary"
          onClick={() => {
            setSelected(null);
            setDraft(null);
            setPublication(null);
          }}
        >
          New specialist
        </button>
      </div>
      {resource.error && <Notice error>{resource.error}</Notice>}
      <div className="grid two">
        <section className="panel">
          <h2>Your specialists</h2>
          {resource.data?.map((a) => (
            <button
              key={a.id}
              className="list-row"
              onClick={() => {
                setSelected(a);
                setPublication(null);
                setDocs("");
              }}
            >
              <div className="grow">
                <b>{a.name}</b>
                <small>{a.description}</small>
              </div>
              <Badge>{a.status}</Badge>
            </button>
          ))}
          {!resource.data?.length && (
            <Empty title="Your expertise, made accessible">
              Start with a description, add knowledge, then test before
              publishing.
            </Empty>
          )}
        </section>
        <section className="panel">
          <h2>
            {selected ? "Configure specialist" : "Describe your specialist"}
          </h2>
          {!edit ? (
            <Form
              label="Prepare draft"
              submit={async (values) =>
                setDraft(await api("/agents/draft", "POST", values))
              }
            >
              <label>
                What should this specialist help with?
                <textarea
                  name="description"
                  required
                  minLength={8}
                  rows={5}
                  placeholder="Create a customer service specialist for ABC Company that understands our products and refund policies."
                />
              </label>
            </Form>
          ) : (
            <Form
              key={selected?.id || "draft"}
              label={selected ? "Save changes" : "Create specialist"}
              submit={async (v, form) => {
                const config = {
                  ...edit,
                  instructions: v.instructions,
                  modelId: v.modelId || null,
                  knowledgeBaseIds: new FormData(form).getAll("kbIds"),
                  profile: v.profile,
                  memory: v.memory,
                };
                const result = await api(
                  selected ? `/agents/${selected.id}` : "/agents",
                  selected ? "PATCH" : "POST",
                  {
                    name: v.name,
                    description:
                      selected?.description || draft?.description || "",
                    config,
                  },
                );
                setSelected(result);
                await resource.refresh();
              }}
            >
              <Field
                label="Specialist name"
                name="name"
                value={selected?.name || draft?.name}
              />
              <label>
                Instructions
                <textarea
                  name="instructions"
                  defaultValue={edit.instructions}
                  rows={8}
                  required
                />
              </label>
              <label>
                Base model
                <select name="modelId" defaultValue={edit.modelId || ""}>
                  <option value="">Automatic</option>
                  {models.data?.installed
                    .filter((m: Row) => m.kind === "chat")
                    .map((m: Row) => (
                      <option value={m.id} key={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Reasoning budget
                <select name="profile" defaultValue={edit.profile}>
                  {["fast", "balanced", "deep", "maximum"].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label>
                Memory policy
                <select name="memory" defaultValue={edit.memory}>
                  {["none", "customer", "agent"].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <fieldset>
                <legend>Company knowledge</legend>
                {knowledge.data?.knowledgeBases.map((k) => (
                  <label className="check" key={k.id}>
                    <input
                      type="checkbox"
                      name="kbIds"
                      value={k.id}
                      defaultChecked={edit.knowledgeBaseIds?.includes(k.id)}
                    />
                    {k.name}
                  </label>
                ))}
              </fieldset>
              <Notice>
                Knowledge and instructions specialize behavior. They do not
                change model weights.
              </Notice>
            </Form>
          )}
          {selected && (
            <div className="button-row">
              <Action
                run={async () => {
                  const c = await api("/conversations", "POST", {
                    agentId: selected.id,
                    title: `Test: ${selected.name}`,
                  });
                  sessionStorage.setItem("conversation", c.id);
                  navigate("AI Workspace");
                }}
              >
                Test in playground
              </Action>
              <Action
                className="primary"
                run={async () => {
                  setPublication(
                    await api(`/agents/${selected.id}/publish`, "POST", {
                      createKey: true,
                    }),
                  );
                  await resource.refresh();
                }}
              >
                Publish and create key
              </Action>
              <Action
                run={async () =>
                  setDocs((await api(`/agents/${selected.id}/docs`)).markdown)
                }
              >
                API documentation
              </Action>
              {selected.status === "published" && (
                <Action
                  run={async () => {
                    await api(`/agents/${selected.id}/unpublish`, "POST");
                    await resource.refresh();
                  }}
                >
                  Unpublish
                </Action>
              )}
            </div>
          )}
          {publication && (
            <Notice>
              <b>Published version {publication.version}</b>
              <p>{publication.baseUrl}</p>
              <p>Copy this key now. It is shown only once.</p>
              <code className="secret">{publication.key}</code>
              <Action
                run={() => navigator.clipboard.writeText(publication.key)}
              >
                Copy key
              </Action>
              <button
                className="text-button"
                onClick={() => setPublication(null)}
              >
                Dismiss key
              </button>
            </Notice>
          )}
        </section>
      </div>
      {docs && (
        <section className="panel">
          <Markdown text={docs} />
        </section>
      )}
    </>
  );
}

function Projects({ navigate }: { navigate: (page: string) => void }) {
  const resource = useResource<Row[]>("/projects");
  const conversations = useResource<Row[]>("/conversations");
  const [selected, setSelected] = useState<Row | null>(null);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Projects</h1>
          <p>
            Organize related conversations and reusable project instructions.
          </p>
        </div>
        <button className="primary" onClick={() => setSelected(null)}>
          New project
        </button>
      </div>
      <div className="grid two">
        <section className="panel">
          <h2>Your projects</h2>
          {resource.error && <Notice error>{resource.error}</Notice>}
          {resource.data?.map((project) => (
            <button
              className="list-row"
              key={project.id}
              onClick={() => setSelected(project)}
            >
              <div className="grow">
                <b>{project.name}</b>
                <small>{project.description}</small>
              </div>
              <Badge>{project.conversations} conversations</Badge>
            </button>
          ))}
          {!resource.data?.length && (
            <Empty title="Give your work a home">
              Group conversations around an idea, team, or ongoing project.
            </Empty>
          )}
        </section>
        <section className="panel">
          <h2>{selected ? "Project settings" : "Create a project"}</h2>
          <Form
            key={selected?.id || "new"}
            label={selected ? "Save project" : "Create project"}
            submit={async (values) => {
              const project = await api(
                selected ? `/projects/${selected.id}` : "/projects",
                selected ? "PATCH" : "POST",
                values,
              );
              setSelected(project);
              await resource.refresh();
            }}
          >
            <Field label="Project name" name="name" value={selected?.name} />
            <Field
              label="Description"
              name="description"
              required={false}
              value={selected?.description}
            />
            <label>
              Project instructions
              <textarea
                name="instructions"
                defaultValue={selected?.instructions}
                placeholder="Context and preferences for conversations in this project."
              />
            </label>
          </Form>
          {selected && (
            <>
              <h3>Conversations</h3>
              {conversations.data?.map((c) => (
                <div className="list-row" key={c.id}>
                  <div className="grow">
                    <b>{c.title}</b>
                  </div>
                  <Action
                    run={async () => {
                      await api(`/conversations/${c.id}/project`, "PUT", {
                        projectId: selected.id,
                      });
                      await resource.refresh();
                    }}
                  >
                    Add to project
                  </Action>
                  <button
                    className="text-button"
                    onClick={() => {
                      sessionStorage.setItem("conversation", c.id);
                      navigate("AI Workspace");
                    }}
                  >
                    Open
                  </button>
                </div>
              ))}
              <Action
                run={async () => {
                  if (
                    window.confirm(
                      "Remove this project? Its conversations will be kept.",
                    )
                  ) {
                    await api(`/projects/${selected.id}`, "DELETE");
                    setSelected(null);
                    await resource.refresh();
                  }
                }}
              >
                Remove project
              </Action>
            </>
          )}
        </section>
      </div>
    </>
  );
}

function ApiCenter() {
  const resource = useResource("/keys");
  const agents = useResource<Row[]>("/agents");
  const [key, setKey] = useState("");
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>API Center</h1>
          <p>Connect your applications with scoped, revocable access.</p>
        </div>
      </div>
      {key && (
        <Notice>
          <b>Copy your new key. It won’t be shown again.</b>
          <code className="secret">{key}</code>
          <Action run={() => navigator.clipboard.writeText(key)}>Copy</Action>
          <button className="text-button" onClick={() => setKey("")}>
            Dismiss
          </button>
        </Notice>
      )}
      <section className="panel">
        <Form
          label="Create access key"
          submit={async (values) => {
            const r = await api("/keys", "POST", {
              name: values.name,
              scopes: values.agentId ? ["agents.invoke"] : ["models.invoke"],
              agentIds: values.agentId ? [values.agentId] : [],
              rateLimitPerMinute: Number(values.rateLimit),
            });
            setKey(r.key);
            await resource.refresh();
          }}
        >
          <div className="grid three">
            <Field name="name" label="Key name" />
            <label>
              Access
              <select name="agentId">
                <option value="">Direct model access (administrator)</option>
                {agents.data?.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <Field
              name="rateLimit"
              label="Requests per minute"
              type="number"
              value={60}
            />
          </div>
        </Form>
      </section>
      {resource.error && <Notice error>{resource.error}</Notice>}
      <section className="panel">
        <h2>Access keys</h2>
        {resource.data?.keys.map((k: Row) => (
          <div className="list-row" key={k.id}>
            <div className="grow">
              <b>{k.name}</b>
              <small>
                {k.prefix}… · {k.agentNames.join(", ") || "Direct models"}
              </small>
            </div>
            <Badge>{k.revokedAt ? "Revoked" : "Active"}</Badge>
            {!k.revokedAt && (
              <>
                <Action
                  run={async () => {
                    const r = await api(`/keys/${k.id}/rotate`, "POST");
                    setKey(r.key);
                    await resource.refresh();
                  }}
                >
                  Rotate
                </Action>
                <Action
                  run={async () => {
                    if (window.confirm(`Revoke ${k.name} immediately?`)) {
                      await api(`/keys/${k.id}`, "DELETE");
                      await resource.refresh();
                    }
                  }}
                >
                  Revoke
                </Action>
              </>
            )}
          </div>
        ))}
      </section>
      <Notice>
        Specialist-specific integration examples are available in Specialists →
        API documentation. Keep long-lived keys on your application server.
      </Notice>
    </>
  );
}

function Clients({ refreshSession }: { refreshSession: () => Promise<void> }) {
  const resource = useResource<Row[]>("/tenants");
  const members = useResource("/members");
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Clients</h1>
          <p>
            Independent workspaces with separate knowledge, specialists, and
            access.
          </p>
        </div>
      </div>
      {resource.error && <Notice error>{resource.error}</Notice>}
      <section className="panel">
        <Form
          label="Create client workspace"
          submit={async (v) => {
            await api("/tenants", "POST", v);
            await resource.refresh();
            await refreshSession();
          }}
        >
          <Field name="name" label="Organization name" />
        </Form>
        {resource.data?.map((t) => (
          <div className="list-row" key={t.id}>
            <div className="grow">
              <b>{t.name}</b>
              <small>
                {t.agents} specialists · {t.members} members · {t.keys} active
                keys
              </small>
            </div>
            <Badge>{t.status}</Badge>
            {t.kind !== "owner" && (
              <Action
                run={async () => {
                  await api(`/tenants/${t.id}`, "PATCH", {
                    status: t.status === "active" ? "suspended" : "active",
                  });
                  await resource.refresh();
                }}
              >
                {" "}
                {t.status === "active" ? "Suspend" : "Activate"}
              </Action>
            )}
          </div>
        ))}
      </section>
      <section className="panel">
        <h2>Members of the current workspace</h2>
        {members.data?.members.map((m: Row) => (
          <div className="list-row" key={m.user_id}>
            <b>{m.display_name}</b>
            <Badge>{m.roleLabel}</Badge>
          </div>
        ))}
        <details>
          <summary>Add a member</summary>
          <Form
            label="Add member"
            submit={async (v) => {
              await api("/members", "POST", v);
              await members.refresh();
            }}
          >
            <Field label="Username" name="username" />
            <Field label="Display name" name="displayName" />
            <Field
              label="Initial password for a new user"
              name="password"
              type="password"
              required={false}
            />
            <label>
              Role
              <select name="role">
                {members.data?.roles.map((r: Row) => (
                  <option value={r.id} key={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
          </Form>
        </details>
      </section>
    </>
  );
}

function Settings({
  session,
  refreshSession,
}: {
  session: Row;
  refreshSession: () => Promise<void>;
}) {
  const resource = useResource("/system", 10000);
  const [totp, setTotp] = useState<Row | null>(null);
  const [nexus, setNexus] = useState<Row | null>(null);
  if (resource.error) return <Notice error>{resource.error}</Notice>;
  if (!resource.data) return <Notice>Checking your server…</Notice>;
  const d = resource.data;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>System Settings</h1>
          <p>Understand your server and keep resource use in your control.</p>
        </div>
        <Badge>Version {d.version}</Badge>
      </div>
      <div className="grid two">
        <section className="panel">
          <h2>Readiness and persistence</h2>
          <dl>
            <dt>Database</dt>
            <dd>
              {d.readiness.database.engine} ·{" "}
              {d.readiness.database.connected ? "Connected" : "Unavailable"}
            </dd>
            <dt>Migrations</dt>
            <dd>
              {d.readiness.database.migrationsCurrent
                ? "Current"
                : "Incomplete"}
            </dd>
            <dt>Persistent data</dt>
            <dd>{d.paths.data}</dd>
            <dt>Models</dt>
            <dd>{d.paths.models}</dd>
            <dt>Model directory</dt>
            <dd>
              {d.readiness.modelsDirectory
                ? "Readable and writable"
                : "Unavailable"}
            </dd>
            <dt>Free model storage</dt>
            <dd>{bytes(d.disk.models?.freeBytes)}</dd>
            <dt>Runtime</dt>
            <dd>{d.readiness.runtime ? "Installed" : "Not installed"}</dd>
            <dt>Chat model</dt>
            <dd>{d.readiness.chatModel ? "Available" : "Not available"}</dd>
            <dt>Hosting</dt>
            <dd>{d.nexus.mode}</dd>
          </dl>
          <Action run={async () => setNexus(await api("/system/nexus"))}>
            Check Nexus connection
          </Action>
          {nexus && <JsonDetails data={nexus} />}
          <JsonDetails data={d.database.migrations} label="Migration history" />
        </section>
        <section className="panel">
          <h2>Resource limits</h2>
          <p>{d.engine.hardware.cpuModel}</p>
          <p>
            {bytes(d.engine.hardware.availableMemoryBytes)} available of{" "}
            {bytes(d.engine.hardware.totalMemoryBytes)}
          </p>
          <Form
            label="Save resource limits"
            submit={async (v) => {
              await api("/settings/resources", "PUT", {
                threads: Number(v.threads),
                ramBudgetMb: Number(v.ramBudgetMb),
                idleUnloadMinutes: Number(v.idleUnloadMinutes),
                chatSlots: Number(v.chatSlots),
                maxContext: Number(v.maxContext),
                allowOversized: false,
                accelerator: "cpu",
              });
              await resource.refresh();
            }}
          >
            <div className="grid two">
              <Field
                label="CPU threads"
                name="threads"
                type="number"
                value={d.engine.budget.threads}
              />
              <Field
                label="AI memory budget (MB)"
                name="ramBudgetMb"
                type="number"
                value={Math.floor(d.engine.budget.ramBytes / 1024 ** 2)}
              />
              <Field
                label="Idle unload (minutes)"
                name="idleUnloadMinutes"
                type="number"
                value={d.engine.budget.idleUnloadMs / 60000}
              />
              <Field
                label="Concurrent chat slots"
                name="chatSlots"
                type="number"
                value={d.engine.budget.chatSlots}
              />
              <Field
                label="Maximum context"
                name="maxContext"
                type="number"
                value={d.engine.budget.maxContext}
              />
            </div>
          </Form>
        </section>
      </div>
      <section className="panel">
        <h2>Account security</h2>
        <p>
          Two-step verification:{" "}
          {session.user.totpEnabled ? "Enabled" : "Not enabled"}
        </p>
        {!session.user.totpEnabled && (
          <Action run={async () => setTotp(await api("/totp/begin", "POST"))}>
            Set up two-step verification
          </Action>
        )}
        {totp && (
          <>
            <Notice>
              Add this secret to your authenticator, then enter the verification
              code.<code className="secret">{totp.secret}</code>
            </Notice>
            <Form
              label="Verify and enable"
              submit={async (v) => {
                await api("/totp/confirm", "POST", v);
                setTotp(null);
                await refreshSession();
              }}
            >
              <Field label="Verification code" name="code" />
            </Form>
          </>
        )}
        <details>
          <summary>Remote Studio access</summary>
          <Form
            label="Save access settings"
            submit={async (v) => {
              await api("/settings/security", "PUT", {
                publicStudio: v.publicStudio === "on",
                publicBaseUrl: v.publicBaseUrl || null,
              });
              await resource.refresh();
            }}
          >
            <label className="check">
              <input
                type="checkbox"
                name="publicStudio"
                defaultChecked={d.security.publicStudio}
              />
              Allow remote Studio access with two-step verification
            </label>
            <Field
              label="Public base URL configured in Nexus"
              name="publicBaseUrl"
              type="url"
              value={d.publicBaseUrl || ""}
              required={false}
            />
          </Form>
        </details>
        <details>
          <summary>Change password</summary>
          <Form
            label="Change password and sign out"
            submit={async (v) => {
              await api("/password", "POST", v);
              await refreshSession();
            }}
          >
            <Field label="Current password" name="current" type="password" />
            <Field label="New password" name="next" type="password" />
          </Form>
        </details>
      </section>
      {d.warnings.map((w: string) => (
        <Notice key={w}>{w}</Notice>
      ))}
      <section className="panel">
        <h2>Inference workers</h2>
        <JsonDetails
          data={d.engine.workers}
          label={`${d.engine.workers.length} active workers`}
        />
      </section>
    </>
  );
}

function Activity() {
  const audit = useResource("/audit", 10000);
  const usage = useResource("/usage");
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Activity</h1>
          <p>Background work, API usage, and your security audit trail.</p>
        </div>
      </div>
      <Jobs />
      {audit.error && <Notice error>{audit.error}</Notice>}
      <section className="panel">
        <h2>Audit trail</h2>
        {audit.data?.entries.map((e: Row) => (
          <div className="list-row" key={e.seq}>
            <div className="grow">
              <b>{e.action}</b>
              <small>
                {e.actor.name || e.actor.type} ·{" "}
                {new Date(e.at).toLocaleString()}
              </small>
            </div>
            <Badge>{e.target?.type || "Platform"}</Badge>
          </div>
        ))}
      </section>
      {usage.error && <Notice error>{usage.error}</Notice>}
      {usage.data && (
        <section className="panel">
          <h2>API usage · last 7 days</h2>
          <JsonDetails
            data={usage.data}
            label="Usage by day, key, and specialist"
          />
        </section>
      )}
    </>
  );
}
function Unavailable({ page }: { page: string }) {
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{page}</h1>
          <p>This capability is not available in this development build.</p>
        </div>
        <Badge>Not implemented</Badge>
      </div>
      <section className="panel">
        <Empty title="Implementation in progress">
          {page === "Training Center"
            ? "Actual model-weight training requires a verified training worker, dataset validation, and held-out evaluation. Knowledge uploads are not fine-tuning."
            : "This section is explicitly unavailable until its execution, persistence, and security checks are implemented and tested."}
        </Empty>
      </section>
    </>
  );
}

function App() {
  const session = useResource<Row>("/session");
  const [page, setPage] = useState("Home");
  const [mobile, setMobile] = useState(false);
  function navigate(next: string) {
    setPage(next);
    setMobile(false);
  }
  if (session.error)
    return (
      <main className="auth">
        <section className="auth-panel">
          <h1>Unable to connect to Studio</h1>
          <Notice error>{session.error}</Notice>
          <p>
            Check the application health and PostgreSQL connection in Nexus.
          </p>
          <Action run={session.refresh}>Try again</Action>
        </section>
      </main>
    );
  if (!session.data)
    return (
      <main className="auth">
        <Notice>Opening Nexus LLM Studio…</Notice>
      </main>
    );
  if (session.data.setupRequired || !session.data.user)
    return <Auth session={session.data} refresh={session.refresh} />;
  const s = session.data;
  return (
    <div className={`shell ${mobile ? "nav-open" : ""}`}>
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate("Home");
          }}
        >
          <span className="brand-mark">N</span>
          <b>
            NEXUS <span>LLM</span>
          </b>
        </a>
        <div className="workspace-switch">
          <small>WORKSPACE</small>
          <select
            aria-label="Switch workspace"
            value={s.tenant.id}
            onChange={async (e) => {
              await api("/workspace", "POST", { tenantId: e.target.value });
              await session.refresh();
              navigate("Home");
            }}
          >
            {s.workspaces.map((w: Row) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <nav aria-label="Main navigation">
          {nav.map((item, i) => (
            <React.Fragment key={item}>
              {i === 10 && <div className="nav-divider">MANAGE</div>}
              <button
                className={page === item ? "active" : ""}
                onClick={() => navigate(item)}
              >
                <span aria-hidden="true">{symbols[i]}</span>
                {item}
              </button>
            </React.Fragment>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="avatar">{s.user.displayName.slice(0, 1)}</span>
          <div>
            <b>{s.user.displayName}</b>
            <small>{s.user.roleLabel}</small>
          </div>
          <button
            aria-label="Sign out"
            onClick={async () => {
              await api("/logout", "POST");
              await session.refresh();
            }}
          >
            ⏻
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button
            className="menu-button"
            aria-label="Toggle navigation"
            onClick={() => setMobile(!mobile)}
          >
            ☰
          </button>
          <span>
            Studio <span className="breadcrumb">/ {page}</span>
          </span>
          <div>
            <Badge>LOCAL AI</Badge>
            <span className="workspace-label">{s.tenant.name}</span>
          </div>
        </header>
        <main
          className={`content ${page === "AI Workspace" ? "workspace-content" : ""}`}
          key={s.tenant.id + page}
        >
          {page === "Home" ? (
            <Home navigate={navigate} session={s} />
          ) : page === "AI Workspace" ? (
            <Workspace />
          ) : page === "Projects" ? (
            <Projects navigate={navigate} />
          ) : page === "Model Manager" ? (
            <Models />
          ) : page === "Knowledge Bases" ? (
            <Knowledge />
          ) : page === "Memory" ? (
            <Memory />
          ) : page === "Specialists" ? (
            <Specialists navigate={navigate} />
          ) : page === "API Center" ? (
            <ApiCenter />
          ) : page === "Clients" ? (
            <Clients refreshSession={session.refresh} />
          ) : page === "System Settings" ? (
            <Settings session={s} refreshSession={session.refresh} />
          ) : page === "Activity" ? (
            <Activity />
          ) : (
            <Unavailable page={page} />
          )}
        </main>
      </div>
    </div>
  );
}
class ErrorBoundary extends React.Component<
  { children: ReactNode },
  { error: string }
> {
  override state = { error: "" };
  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }
  override render() {
    return this.state.error ? (
      <main className="auth">
        <section className="auth-panel">
          <h1>Studio could not display this view</h1>
          <Notice error>{this.state.error}</Notice>
          <button className="primary" onClick={() => window.location.reload()}>
            Reload Studio
          </button>
        </section>
      </main>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
