import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "./api";
import { openCompanion } from "./desktop";
import { KnowledgeUpload } from "./knowledge-upload";
import { Action, Notice, useResource } from "./ui";
import { RichText, SkillRunner } from "./skills";
type Row = Record<string, any>;
type Navigate = (page: string) => void;
const steps = [
  "Purpose",
  "Knowledge",
  "Boundaries",
  "Learning",
  "Test",
  "Publish",
];
const tabs = [
  "Overview",
  "Chat",
  "Instructions",
  "Knowledge",
  "Skills",
  "Memory",
  "Model & Training",
  "Evaluation",
  "API",
  "Activity & Usage",
  "Settings & Versions",
];
const defaults = {
  name: "",
  company: "",
  description: "",
  responsibilities: "",
  audience: "",
  language: "English",
  templateId: "custom",
  learning: "knowledge",
};
function TextField({
  label,
  value,
  onChange,
  large = false,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  large?: boolean;
}) {
  return (
    <label>
      {label}
      {large ? (
        <textarea
          rows={4}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}
function Purpose({ value, change }: { value: Row; change: (v: Row) => void }) {
  return (
    <div className="form">
      {Object.entries({
        name: "Project name",
        company: "Company or organization",
        description: "What should this AI help with?",
        responsibilities: "Responsibilities",
        audience: "Who will use it?",
        language: "Response language",
      }).map(([key, name]) => (
        <TextField
          key={key}
          label={name}
          value={value[key]}
          large={["description", "responsibilities"].includes(key)}
          onChange={(text) => change({ ...value, [key]: text })}
        />
      ))}
    </div>
  );
}
function DeleteProject({
  project,
  onDeleted,
}: {
  project: Row;
  onDeleted: () => unknown | Promise<unknown>;
}) {
  return (
    <Action
      className="danger"
      run={async () => {
        if (
          !window.confirm(
            `Delete "${project.name}"?\n\nThe project, its project memories and coding workspace will be removed.${project.agent_id ? " Its assistant will be archived and its published API disabled." : ""}\n\nConversations and uploaded knowledge sources will be kept. This cannot be undone.`,
          )
        )
          return;
        await api(`/projects/${project.id}`, "DELETE");
        await onDeleted();
      }}
    >
      Delete project
    </Action>
  );
}
export function ProjectList({ navigate }: { navigate: Navigate }) {
  const r = useResource<Row[]>("/projects"),
    [query, setQuery] = useState("");
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>My Projects</h1>
          <p>
            Build, test and publish an AI with its knowledge, tools and
            boundaries in one place.
          </p>
        </div>
        <button
          className="primary"
          onClick={() => navigate("Create AI Project")}
        >
          Create AI Project
        </button>
      </div>
      <label>
        Find a project
        <input value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      {r.error && <Notice error>{r.error}</Notice>}
      {r.data?.length === 0 && (
        <section className="panel">
          <h2>Your first AI project starts here</h2>
          <p>
            Choose a purpose, add sources, review its permissions and test
            before publishing.
          </p>
        </section>
      )}
      <div className="grid two">
        {r.data
          ?.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
          .map((p) => (
            <section className="panel" key={p.id}>
              <h2>{p.name}</h2>
              <p>{p.description}</p>
              <p>
                {p.conversations} conversations · Updated{" "}
                {new Date(p.updated_at).toLocaleString()}
              </p>
              <div className="button-row">
                <button
                  className="primary"
                  onClick={() => navigate(`Project:${p.id}:Overview`)}
                >
                  Open {p.name}
                </button>
                <DeleteProject project={p} onDeleted={r.refresh} />
              </div>
              {!p.agent_id && (
                <p>
                  Existing project · Conversations and coding work are
                  preserved.
                </p>
              )}
            </section>
          ))}
      </div>
    </>
  );
}
export function CreateProject({ navigate }: { navigate: Navigate }) {
  const r = useResource("/project-builder/templates"),
    [purpose, setPurpose] = useState<Row>(defaults),
    [recommendation, setRecommendation] = useState<Row | null>(null),
    [savedConfig, setSavedConfig] = useState<Row | null>(null);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Create AI Project</h1>
          <p>
            1. Purpose → 2. Knowledge → 3. Boundaries → 4. Learning → 5. Test →
            6. Publish
          </p>
        </div>
      </div>
      <section className="panel">
        <h2>Choose a starting point</h2>
        {r.error && <Notice error>{r.error}</Notice>}
        <div className="template-grid">
          {r.data?.builtIn.map((t: Row) => (
            <button
              aria-pressed={purpose.templateId === t.id}
              className={
                purpose.templateId === t.id ? "template selected" : "template"
              }
              key={t.id}
              onClick={() => {
                setPurpose({ ...purpose, templateId: t.id });
                setRecommendation(null);
                setSavedConfig(null);
              }}
            >
              <b>{t.name}</b>
              <small>{t.summary}</small>
            </button>
          ))}
        </div>
        {!!r.data?.saved.length && (
          <label>
            Your saved templates
            <select
              defaultValue=""
              onChange={(e) => {
                const t = r.data.saved.find(
                  (x: Row) => x.id === e.target.value,
                );
                if (t) {
                  setPurpose({
                    ...defaults,
                    ...t.configuration.purpose,
                    name: "",
                  });
                  setSavedConfig(t.configuration.config);
                  setRecommendation(null);
                }
              }}
            >
              <option value="">Choose a saved template</option>
              {r.data.saved.map((t: Row) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>
      <section className="panel">
        <h2>Define the purpose</h2>
        <Purpose
          value={purpose}
          change={(v) => {
            setPurpose(v);
            setRecommendation(null);
          }}
        />
        <Action
          className="primary"
          run={async () => {
            const x = await api("/project-builder/recommend", "POST", purpose);
            setRecommendation({
              ...x,
              config: { ...x.config, ...savedConfig },
            });
          }}
        >
          Review suggested instructions
        </Action>
      </section>
      {recommendation && (
        <section className="panel">
          <h2>Review before creating</h2>
          <TextField
            label="Instructions for this AI"
            value={recommendation.config.instructions}
            large
            onChange={(instructions) =>
              setRecommendation({
                ...recommendation,
                config: { ...recommendation.config, instructions },
              })
            }
          />
          {recommendation.advice.map((a: string) => (
            <p key={a}>{a}</p>
          ))}
          <Action
            className="primary"
            run={async () => {
              const project = await api("/projects/build", "POST", {
                purpose,
                config: recommendation.config,
              });
              navigate(`Build:${project.id}:Knowledge`);
            }}
          >
            Create project and add knowledge
          </Action>
        </section>
      )}
    </>
  );
}
export function ProjectKnowledge({ id }: { id: string }) {
  const [history, setHistory] = useState(false),
    r = useResource(`/knowledge/${id}${history ? "?history=true" : ""}`, 2000),
    [notice, setNotice] = useState(""),
    [replace, setReplace] = useState(""),
    [query, setQuery] = useState(""),
    [hits, setHits] = useState<Row[]>([]),
    [title, setTitle] = useState(""),
    [text, setText] = useState("");
  return (
    <section className="panel">
      <h2>Project knowledge</h2>
      <p>
        Sources are indexed for retrieval; uploading documents does not train
        model weights. Workspace members with knowledge permission can access
        these collections. Use separate client workspaces for confidential
        client data.
      </p>
      {r.error && <Notice error>{r.error}</Notice>}
      {notice && <Notice>{notice}</Notice>}
      <KnowledgeUpload
        key={id}
        kbId={id}
        replaces={replace || undefined}
        changed={async () => {
          await r.refresh();
          setReplace("");
        }}
      />
      {replace && (
        <Notice>
          Replacing a document with a new version.{" "}
          <button onClick={() => setReplace("")}>Cancel replacement</button>
        </Notice>
      )}
      <details>
        <summary>Add text or a policy</summary>
        <TextField label="Source title" value={title} onChange={setTitle} />
        <TextField
          label="Source content"
          value={text}
          onChange={setText}
          large
        />
        <Action
          run={async () => {
            await api(`/knowledge/${id}/text`, "POST", {
              title,
              text,
              ...(replace ? { replaces: replace } : {}),
            });
            setText("");
            setTitle("");
            setReplace("");
            await r.refresh();
          }}
        >
          Add source
        </Action>
      </details>
      <label className="check">
        <input
          type="checkbox"
          checked={history}
          onChange={(e) => setHistory(e.target.checked)}
        />
        Show source version history
      </label>
      {r.data?.documents?.map((d: Row) => (
        <div className="list-row" key={d.id}>
          <div className="grow">
            <b>{d.title}</b>
            <small>
              Version {d.version} · {d.status} · {d.chunkCount} passages{" "}
              {d.error ?? ""}
            </small>
          </div>
          <button
            onClick={() => {
              setReplace(d.id);
              setNotice(`Choose the replacement file for ${d.title}.`);
            }}
          >
            Replace
          </button>
          <Action
            run={async () => {
              if (
                window.confirm(
                  `Remove ${d.title} and its source versions from retrieval?`,
                )
              ) {
                await api(`/knowledge/${id}/documents/${d.id}`, "DELETE");
                await r.refresh();
              }
            }}
          >
            Remove
          </Action>
        </div>
      ))}
      <label>
        Search this project's sources
        <input value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <Action
        run={async () =>
          setHits(
            (await api("/knowledge/search", "POST", { kbIds: [id], query }))
              .hits,
          )
        }
      >
        Search sources
      </Action>
      {hits.map((h, i) => (
        <blockquote key={i}>
          <b>
            {h.title} · version {h.version}
          </b>
          <p>{h.text}</p>
        </blockquote>
      ))}
    </section>
  );
}
function Boundaries({
  config,
  change,
  saveHelpful,
}: {
  config: Row;
  change: (v: Row) => void;
  saveHelpful: (v: Row) => Promise<void>;
}) {
  const models = useResource("/models");
  const b = config.boundaries ?? {},
    set = (key: string, value: unknown) =>
      change({ ...config, boundaries: { ...b, [key]: value } });
  return (
    <section className="panel">
      <h2>Instructions and boundaries</h2>
      <p>
        Let your project answer questions using its documents and explain what
        is missing. Topic restrictions are optional.
      </p>
      <Action
        run={async () => {
          const next = {
            ...config,
            boundaries: {
              ...b,
              mode: "hybrid",
              semanticValidation: false,
              allowedSubjects: [],
            },
          };
          await saveHelpful(next);
          change(next);
        }}
      >
        Use helpful settings
      </Action>
      <p>
        This saves helpful replies without a topic allow-list or scope check.
        Your explicit prohibited topics, tool permissions and source checks
        remain in place.
      </p>
      <TextField
        label="Core instructions"
        value={config.instructions}
        large
        onChange={(instructions) => change({ ...config, instructions })}
      />
      <label>
        Knowledge mode
        <select
          value={b.mode ?? "hybrid"}
          onChange={(e) => set("mode", e.target.value)}
        >
          <option value="strict">
            Source only · answers from project documents
          </option>
          <option value="hybrid">
            Helpful · documents and general explanations
          </option>
          <option value="general">
            General · broad local assistant with these controls
          </option>
        </select>
      </label>
      {b.mode === "strict" && (
        <Notice>
          Source-only replies need relevant document evidence. Select Helpful to
          allow general explanations when your documents do not cover a
          question.
        </Notice>
      )}
      {(b.semanticValidation || b.allowedSubjects?.length > 0) && (
        <Notice>
          Topic restrictions are enabled and may refuse normal questions. Use
          helpful settings to remove the scope check and topic allow-list.
        </Notice>
      )}
      <details className="project-restrictions">
        <summary>Optional topic restrictions</summary>
        <p>
          Semantic validation checks meaning and intent in two local model
          passes. Enable this only when the project must refuse questions
          outside a defined scope. Uncertain or unavailable checks can block
          replies.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={b.semanticValidation ?? false}
            onChange={(e) => set("semanticValidation", e.target.checked)}
          />
          Require semantic scope validation
        </label>
        {b.semanticValidation && (
          <label>
            Scope validation model
            <select
              value={b.semanticModelId ?? ""}
              onChange={(e) => set("semanticModelId", e.target.value || null)}
            >
              <option value="">Use this project's chat model</option>
              {(models.data?.installed ?? [])
                .filter((m: Row) => m.kind === "chat" && m.enabled)
                .map((m: Row) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
            <small>
              Scope decisions and source verification run locally. Test
              representative questions before publishing; uncertain decisions
              are refused.
            </small>
          </label>
        )}
        {!b.semanticValidation && b.mode === "strict" && (
          <Notice>
            Legacy source-excerpt mode uses literal topic controls. Enable
            semantic validation to check paraphrases and multilingual intent. A
            capable installed chat model is required.
          </Notice>
        )}
        {[
          "responsibilities",
          "strictInstructions",
          "tone",
          "responseFormat",
          "outOfScopeResponse",
          "missingInformationResponse",
          "escalationInstructions",
        ].map((k) => (
          <TextField
            key={k}
            label={k
              .replace(/([A-Z])/g, " $1")
              .replace(/^./, (s) => s.toUpperCase())}
            value={b[k]}
            large={k !== "tone"}
            onChange={(v) => set(k, v)}
          />
        ))}
        {["allowedSubjects", "prohibitedSubjects", "prohibitedActions"].map(
          (k) => (
            <TextField
              key={k}
              label={`${k.replace(/([A-Z])/g, " $1")} (one phrase per line)`}
              value={(b[k] ?? []).join("\n")}
              large
              onChange={(v) => set(k, v.split("\n").filter(Boolean))}
            />
          ),
        )}
      </details>
      <label className="check">
        <input
          type="checkbox"
          checked={b.requireCitations ?? true}
          onChange={(e) => set("requireCitations", e.target.checked)}
        />
        Require source citations
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={b.allowExternalResearch ?? false}
          onChange={(e) => set("allowExternalResearch", e.target.checked)}
        />
        Allow explicit public queries through the configured web research
        provider
      </label>
    </section>
  );
}
function ProjectSkills({
  project,
  config,
  change,
}: {
  project: Row;
  config: Row;
  change: (v: Row) => void;
}) {
  const r = useResource("/skills"),
    integrations = useResource<Row[]>("/integrations"),
    mcp = useResource<Row[]>("/mcp"),
    databases = useResource<Row[]>("/database-tools"),
    agents = useResource<Row[]>("/agents");
  const toggle = (key: string, id: string, yes: boolean) =>
    change({
      ...config,
      [key]: yes
        ? [...new Set([...(config[key] ?? []), id])]
        : (config[key] ?? []).filter((x: string) => x !== id),
    });
  return (
    <section className="panel">
      <h2>Project skills and permissions</h2>
      <p>
        Only enabled skills and explicitly selected connections are available to
        this project and its published API. Connection owners must retain
        permission.
      </p>
      <h3>Desktop companion</h3>
      <p>
        Publish changes to update the VS Code companion. Browser routines run on
        your computer. For Talk in Studio, enable Speech transcription and Read
        aloud below.
      </p>
      <div className="grid two">
        {[
          [
            "vscode",
            "VS Code",
            "Ask about selected code and preview suggested edits.",
          ],
          [
            "desktop_apps",
            "Windows apps",
            "Launch Calculator, Notepad, Paint or File Explorer after review.",
          ],
          [
            "browser_read",
            "Browser routines",
            "Visit a public page, follow named links and save read-only routines.",
          ],
        ].map(([id, name, description]) => (
          <label className="check" key={id}>
            <input
              type="checkbox"
              checked={(config.tools ?? []).includes(id)}
              onChange={(e) => toggle("tools", id!, e.target.checked)}
            />
            <span>
              <b>{name}</b>
              <small>{description}</small>
            </span>
          </label>
        ))}
      </div>
      <h3>Server skills</h3>
      <div className="grid two">
        {r.data?.skills.map((s: Row) => (
          <label className="check" key={s.id}>
            <input
              type="checkbox"
              disabled={
                !s.inputSchema ||
                s.availability === "unavailable" ||
                s.availability === "not_authorized"
              }
              checked={(config.tools ?? []).includes(s.id)}
              onChange={(e) => toggle("tools", s.id, e.target.checked)}
            />
            <span>
              <b>{s.name}</b>
              <small>
                {s.availability.replace(/_/g, " ")} · {s.description}
              </small>
            </span>
          </label>
        ))}
      </div>
      {[
        ["integrationIds", "REST connections", integrations.data],
        [
          "mcpToolIds",
          "MCP tools",
          mcp.data?.flatMap((s: Row) =>
            (s.tools ?? []).map((t: Row) => ({
              ...t,
              name: `${s.name}: ${t.name}`,
            })),
          ),
        ],
        ["databaseToolIds", "Database lookups", databases.data],
        [
          "specialistIds",
          "Published collaborators",
          agents.data?.filter(
            (a) => a.status === "published" && a.id !== project.agent_id,
          ),
        ],
      ].map(([key, title, list]) => (
        <details key={key as string}>
          <summary>{title as string}</summary>
          {Array.isArray(list) ? (
            list.map((c: Row) => (
              <label className="check" key={c.id}>
                <input
                  type="checkbox"
                  checked={(config[key as string] ?? []).includes(c.id)}
                  onChange={(e) =>
                    toggle(key as string, c.id, e.target.checked)
                  }
                />
                {c.name}
              </label>
            ))
          ) : (
            <p>Configure connections in Skills &amp; Integrations first.</p>
          )}
        </details>
      ))}
    </section>
  );
}
function ProjectAPI({
  project,
  refresh,
  renderFeature,
}: {
  project: Row;
  refresh: () => Promise<void>;
  renderFeature: (name: string, p: Row) => ReactNode;
}) {
  const [publication, setPublication] = useState<Row | null>(null),
    [note, setNote] = useState(""),
    [key, setKey] = useState(""),
    [prompt, setPrompt] = useState("What do the approved sources say?"),
    [answer, setAnswer] = useState(""),
    docs = useResource(`/agents/${project.agent_id}/docs`);
  const url =
    docs.data?.baseUrl ?? `${location.origin}/agents/${project.agent?.slug}/v1`;
  return (
    <>
      <section className="panel">
        <h2>Publish and connect</h2>
        <p>
          Publishing freezes the saved draft as a version. API keys are scoped
          to this specialist. Test its restrictions before using it with
          customers.
        </p>
        <TextField label="Release note" value={note} onChange={setNote} />
        <Action
          className="primary"
          run={async () => {
            const p = await api(`/agents/${project.agent_id}/publish`, "POST", {
              note,
              createKey: project.agent.status !== "published",
            });
            setPublication(p);
            if (p.key) setKey(p.key);
            await refresh();
            await docs.refresh();
          }}
        >
          Publish saved project
        </Action>
        {project.agent.status === "published" && (
          <div>
            <h3>VS Code companion</h3>
            <p>
              Open this project in Nexus Companion. Paste its key in VS Code
              when prompted. The link only contains the project URL.
            </p>
            <button
              type="button"
              className="secondary"
              onClick={() => openCompanion({ url })}
            >
              Connect to VS Code
            </button>
          </div>
        )}
        {project.agent.status === "published" && (
          <Action
            run={async () => {
              await api(`/agents/${project.agent_id}/unpublish`, "POST");
              await refresh();
            }}
          >
            Unpublish
          </Action>
        )}
        {publication && (
          <Notice>
            <b>Published version {publication.version}</b>
            <p>{publication.baseUrl}</p>
            {publication.key && (
              <>
                <p>Copy this secret now. It is shown only once.</p>
                <code className="secret">{publication.key}</code>
                <Action
                  run={() => navigator.clipboard.writeText(publication.key)}
                >
                  Copy project key
                </Action>
              </>
            )}
            <button
              onClick={() => {
                setPublication(null);
                setKey("");
              }}
            >
              Dismiss publication details
            </button>
          </Notice>
        )}
        <p>
          API base URL: <code>{url}</code>
        </p>
        <details>
          <summary>Integration examples and API reference</summary>
          {docs.data && <RichText text={docs.data.markdown} />}
          <p>
            To explicitly request an enabled skill, add <code>nexus_skill</code>{" "}
            with <code>id</code> and <code>input</code> to the chat request.
            Source citations and downloadable artifacts are returned under{" "}
            <code>nexus</code>. Download artifacts using the same API key.
          </p>
        </details>
      </section>
      <section className="panel">
        <h2>Test the published API</h2>
        <label>
          Scoped API key
          <input
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </label>
        <TextField
          label="API test question"
          value={prompt}
          onChange={setPrompt}
        />
        <Action
          disabled={!key || project.agent.status !== "published"}
          run={async () => {
            const response = await fetch(
              `/agents/${encodeURIComponent(project.agent.slug)}/v1/chat/completions`,
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${key}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  model: project.agent.slug,
                  messages: [{ role: "user", content: prompt }],
                }),
              },
            );
            const data = await response.json();
            if (!response.ok)
              throw new Error(data.error?.message ?? `HTTP ${response.status}`);
            setAnswer(data.choices[0].message.content);
          }}
        >
          Send API test
        </Action>
        {answer && <RichText text={answer} />}
      </section>
      {renderFeature("API Center", project)}
    </>
  );
}
function ProjectActivity({ id }: { id: string }) {
  const r = useResource(`/projects/${id}/activity`, 5000);
  return (
    <section className="panel">
      <h2>Activity &amp; Usage</h2>
      {r.error && <Notice error>{r.error}</Notice>}
      <p>
        Actual recorded requests. Deterministic calculations and source excerpts
        use zero model tokens.
      </p>
      {r.data?.usage.map((u: Row, i: number) => (
        <p key={i}>
          {new Date(u.at).toLocaleString()} · {u.endpoint} · HTTP {u.status} ·{" "}
          {u.prompt_tokens} input / {u.completion_tokens} output tokens ·{" "}
          {u.latency_ms} ms
        </p>
      ))}
      {r.data?.skills.map((s: Row, i: number) => (
        <p key={i}>
          {s.skill_id} · {s.status} · {s.error ?? s.summary}
        </p>
      ))}
    </section>
  );
}
export function ProjectMemory({
  project,
  userId,
}: {
  project: Row;
  userId: string;
}) {
  const mode = project.agent.draft.memory,
    customerRef = `studio:${userId}`,
    r = useResource<Row[]>(
      mode !== "none"
        ? `/memory?scope=${mode}&agentId=${encodeURIComponent(project.agent_id)}${mode === "customer" ? `&customerRef=${encodeURIComponent(customerRef)}` : ""}`
        : null,
    ),
    [text, setText] = useState("");
  if (mode === "none")
    return (
      <Notice>
        Memory is disabled. Review the scope above and save the project draft
        before adding approved information.
      </Notice>
    );
  return (
    <section className="panel">
      <h2>
        Approved {mode === "agent" ? "shared specialist" : "personal project"}{" "}
        memories
      </h2>
      <p>
        {mode === "agent"
          ? "These facts are shared with every caller of this specialist. Only save information approved for that audience."
          : "This view contains only your Studio customer scope. API customers have separate identifiers and cannot read these memories."}{" "}
        Knowledge documents are managed separately.
      </p>
      {r.error && <Notice error>{r.error}</Notice>}
      <TextField
        label="Reviewed information to remember"
        value={text}
        onChange={setText}
        large
      />
      <Action
        disabled={!text.trim()}
        run={async () => {
          await api("/memory", "POST", {
            content: text,
            scope: mode,
            agentId: project.agent_id,
            ...(mode === "customer" ? { customerRef } : {}),
          });
          setText("");
          await r.refresh();
        }}
      >
        Save approved project memory
      </Action>
      {r.data?.map((m) => (
        <div className="list-row" key={m.id}>
          <p className="grow">{m.content}</p>
          <Action
            run={async () => {
              await api(`/memory/${m.id}`, "PATCH", { status: "archived" });
              await r.refresh();
            }}
          >
            Archive memory
          </Action>
        </div>
      ))}
    </section>
  );
}
export function ManagedProject({
  id,
  tab,
  builder,
  navigate,
  renderFeature,
}: {
  id: string;
  tab: string;
  builder: boolean;
  navigate: Navigate;
  renderFeature: (name: string, p: Row) => ReactNode;
}) {
  const r = useResource(`/projects/${id}`),
    [config, setConfig] = useState<Row | null>(null),
    [purpose, setPurpose] = useState<Row | null>(null),
    [notice, setNotice] = useState(""),
    [copyName, setCopyName] = useState("");
  const models = useResource("/models"),
    adapters = useResource<Row[]>("/training/adapters");
  const tabsElement = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const revealSelected = () =>
      tabsElement.current
        ?.querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    revealSelected();
    window.addEventListener("resize", revealSelected);
    return () => window.removeEventListener("resize", revealSelected);
  }, [tab, !!config]);
  useEffect(() => {
    if (r.data) {
      setConfig(r.data.agent?.draft ?? null);
      setPurpose({
        ...defaults,
        ...r.data.configuration,
        name: r.data.name,
        description: r.data.description,
      });
      setCopyName(`${r.data.name} copy`);
    }
  }, [r.data]);
  if (r.error) return <Notice error>{r.error}</Notice>;
  if (!r.data || !purpose) return <Notice>Opening project…</Notice>;
  const p = r.data;
  async function save(nextConfig = config) {
    await api(`/projects/${id}/configuration`, "PUT", {
      purpose,
      config: nextConfig,
    });
    await r.refresh();
    setNotice("Draft saved. Test it before publishing a new version.");
  }
  const go = async (next: string) => {
      try {
        if (
          JSON.stringify(config) !== JSON.stringify(p.agent?.draft) ||
          JSON.stringify(purpose) !==
            JSON.stringify({
              ...defaults,
              ...p.configuration,
              name: p.name,
              description: p.description,
            })
        )
          await save();
        navigate(`${builder ? "Build" : "Project"}:${id}:${next}`);
      } catch (e) {
        setNotice((e as Error).message);
      }
    },
    at = steps.indexOf(tab),
    feature = {
      ...p,
      agent: { ...p.agent, draft: config },
      playgroundTesting: builder && tab === "Test",
    };
  return (
    <section
      className={`project-page ${["Test", "Chat"].includes(tab) ? "project-chat-page" : ""}`}
    >
      <div className="page-heading">
        <div>
          <button
            className="text-button"
            onClick={() => navigate("My Projects")}
          >
            ← My Projects
          </button>
          <h1>{p.name}</h1>
          <p>
            {p.agent?.status ?? "Existing project"}
            {p.agent?.publishedVersion
              ? ` · Published version ${p.agent.publishedVersion}`
              : " · Draft"}
          </p>
        </div>
        <div className="button-row">
          <button
            onClick={() =>
              navigate(
                `${builder ? "Project" : "Build"}:${id}:${builder ? "Overview" : "Purpose"}`,
              )
            }
          >
            {builder ? "Project overview" : "Guided setup"}
          </button>
          <DeleteProject
            project={p}
            onDeleted={() => navigate("My Projects")}
          />
        </div>
      </div>
      {!p.agent_id ? (
        <section className="panel">
          <h2>Continue this existing project</h2>
          <p>
            Add an AI specialist and a source collection while retaining
            conversations and imported repositories.
          </p>
          <Action
            className="primary"
            run={async () => {
              await api(`/projects/${id}/convert`, "POST");
              await r.refresh();
            }}
          >
            Enable guided AI setup
          </Action>
          {renderFeature("Coding Workspace", p)}
        </section>
      ) : (
        config && (
          <>
            <div
              className="project-tabs"
              ref={tabsElement}
              role="tablist"
              aria-label={builder ? "Project setup steps" : "Project sections"}
            >
              {(builder ? steps : tabs).map((name, i) => (
                <button
                  role="tab"
                  aria-selected={tab === name}
                  key={name}
                  onClick={() => go(name)}
                >
                  {builder ? `${i + 1}. ` : ""}
                  {name}
                </button>
              ))}
            </div>
            {notice && <Notice>{notice}</Notice>}
            {tab === "Overview" && (
              <section className="panel">
                <h2>Project readiness</h2>
                <p>{p.description}</p>
                <ul>
                  <li>
                    {
                      p.documents.filter((d: Row) => d.status === "indexed")
                        .length
                    }{" "}
                    ready current sources
                  </li>
                  <li>{config.boundaries?.mode ?? "General"} knowledge mode</li>
                  <li>{config.tools.length} enabled skills</li>
                  <li>
                    {p.agent.publishedVersion
                      ? `Published version ${p.agent.publishedVersion}`
                      : "Not published"}
                  </li>
                </ul>
                <div className="button-row">
                  <button onClick={() => go("Knowledge")}>Add knowledge</button>
                  <button onClick={() => go("Chat")}>Test this AI</button>
                  <button onClick={() => go("API")}>Publish and connect</button>
                </div>
                <h3>Purpose</h3>
                <Purpose value={purpose} change={setPurpose} />
              </section>
            )}
            {tab === "Purpose" && (
              <section className="panel">
                <h2>Purpose</h2>
                <Purpose value={purpose} change={setPurpose} />
                <TextField
                  label="Instructions for this AI"
                  value={config.instructions}
                  large
                  onChange={(instructions) =>
                    setConfig({ ...config, instructions })
                  }
                />
              </section>
            )}
            {tab === "Knowledge" && p.knowledge_base_id && (
              <ProjectKnowledge id={p.knowledge_base_id} />
            )}
            {["Boundaries", "Instructions"].includes(tab) && (
              <Boundaries
                config={config}
                change={setConfig}
                saveHelpful={async (next) => {
                  await save(next);
                  setNotice(
                    "Helpful settings saved. Try your question in Chat or Test. Publish a new version to apply them to the API.",
                  );
                }}
              />
            )}
            {["Boundaries", "Skills"].includes(tab) && (
              <ProjectSkills project={p} config={config} change={setConfig} />
            )}
            {["Learning", "Model & Training"].includes(tab) && (
              <>
                <section className="panel">
                  <h2>How this project learns</h2>
                  <label>
                    Learning method
                    <select
                      value={purpose.learning}
                      onChange={(e) =>
                        setPurpose({ ...purpose, learning: e.target.value })
                      }
                    >
                      <option value="knowledge">
                        Knowledge retrieval · recommended for changing documents
                      </option>
                      <option value="training">
                        Actual model fine-tuning · reviewed examples
                      </option>
                      <option value="combined">
                        Both retrieval and fine-tuning
                      </option>
                    </select>
                  </label>
                  <p>
                    Retrieval uses current documents immediately. Fine-tuning
                    changes model weights and needs compatible training weights,
                    resources, held-out tests and approval. Every adapter
                    remains reversible.
                  </p>
                  <label>
                    Chat model
                    <select
                      aria-label="Chat model"
                      value={config.modelId ?? ""}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          modelId: e.target.value || null,
                          adapterId: null,
                        })
                      }
                    >
                      <option value="">Server default</option>
                      {models.data?.installed
                        .filter((m: Row) => m.kind === "chat" && m.enabled)
                        .map((m: Row) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <details className="route-settings">
                    <summary>Adaptive models · {config.adaptiveModels?.length||"Off"}</summary>
                    <p>Select the models this project may use. Save for Studio and publish to enable API, Desktop and VS Code routing. Clear the list to return to the configured model. An adapter keeps its base model.</p>
                    {models.data?.installed.filter((m:Row)=>m.kind==="chat"&&m.enabled).map((m:Row)=><label key={m.id}><input type="checkbox" checked={!!config.adaptiveModels?.includes(m.id)} onChange={e=>setConfig({...config,adaptiveModels:e.target.checked?[...config.adaptiveModels??[],m.id]:(config.adaptiveModels??[]).filter((id:string)=>id!==m.id)})}/>{m.name}</label>)}
                  </details>
                  <label>
                    Approved adapter
                    <select
                      aria-label="Approved adapter"
                      value={config.adapterId ?? ""}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          adapterId: e.target.value || null,
                        })
                      }
                    >
                      <option value="">Base model</option>
                      {adapters.data
                        ?.filter((a) => a.base_model_id === config.modelId)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                    </select>
                  </label>
                </section>
                {purpose.learning !== "knowledge" &&
                  renderFeature("Training Center", feature)}
              </>
            )}
            {["Test", "Chat"].includes(tab) && (
              <>
                <Notice>
                  {builder
                    ? "Test your saved project draft here. Publish when you’re ready to share it."
                    : "Chat with your saved project draft and connected documents."}
                </Notice>
                {renderFeature("AI Workspace", feature)}
              </>
            )}
            {tab === "Skills" && (
              <SkillRunner projectId={id} enabled={p.agent.draft.tools} />
            )}
            {tab === "Memory" && (
              <>
                <section className="panel">
                  <h2>Memory policy</h2>
                  <label>
                    Memory scope
                    <select
                      value={config.memory}
                      onChange={(e) =>
                        setConfig({ ...config, memory: e.target.value })
                      }
                    >
                      <option value="none">Disabled</option>
                      <option value="customer">
                        Separate memory for each API customer / Studio user
                      </option>
                      <option value="agent">
                        Shared within this specialist
                      </option>
                    </select>
                  </label>
                  <p>
                    API customers require a stable customer identifier. Only
                    reviewed information should be used for ongoing learning.
                  </p>
                </section>
                {renderFeature("Memory", feature)}
              </>
            )}
            {tab === "Evaluation" && renderFeature("Evaluation", feature)}
            {["Publish", "API"].includes(tab) && (
              <ProjectAPI
                project={p}
                refresh={r.refresh}
                renderFeature={renderFeature}
              />
            )}
            {tab === "Activity & Usage" && <ProjectActivity id={id} />}
            {tab === "Settings & Versions" && (
              <section className="panel">
                <h2>Reuse and version history</h2>
                <TextField
                  label="Copy or template name"
                  value={copyName}
                  onChange={setCopyName}
                />
                <div className="button-row">
                  <Action
                    run={async () => {
                      const x = await api(`/projects/${id}/duplicate`, "POST", {
                        name: copyName,
                      });
                      navigate(`Project:${x.id}:Overview`);
                    }}
                  >
                    Duplicate project
                  </Action>
                  <Action
                    run={async () => {
                      await api(`/projects/${id}/template`, "POST", {
                        name: copyName,
                      });
                      setNotice(
                        "Template saved. Select it when creating a project.",
                      );
                    }}
                  >
                    Save as template
                  </Action>
                </div>
                <p>
                  Copies start with independent sources and no borrowed
                  connection credentials. Published versions preserve
                  configuration; current document versions remain managed in
                  Knowledge.
                </p>
                {p.versions.map((v: Row) => (
                  <div className="list-row" key={v.version}>
                    <div className="grow">
                      Version {v.version} · {v.note || v.createdAt}
                    </div>
                    <Action
                      run={async () => {
                        await api(`/agents/${p.agent_id}/rollback`, "POST", {
                          version: v.version,
                        });
                        await r.refresh();
                        setNotice(
                          `Published configuration restored to version ${v.version}.`,
                        );
                      }}
                    >
                      Restore version {v.version}
                    </Action>
                  </div>
                ))}
              </section>
            )}
            {config.tools.includes("coding") &&
              ["Overview", "Chat"].includes(tab) && (
                <details className="panel">
                  <summary>Coding workspace for this project</summary>
                  {renderFeature("Coding Workspace", feature)}
                </details>
              )}
            <div className="project-save">
              <Action run={save}>Save project draft</Action>
              {builder && at < steps.length - 1 && (
                <Action
                  className="primary"
                  run={async () => {
                    await save();
                    go(steps[at + 1]!);
                  }}
                >
                  Save and continue to {steps[at + 1]}
                </Action>
              )}
            </div>
          </>
        )
      )}
    </section>
  );
}
