import React, { useState, useEffect, useRef } from "react";
import { api } from "./api";
import "./academy.css";
type Row = Record<string, any>;
export const studyIntent = { request: "" };
const sections = [
  "Learning Overview",
  "Current Studies",
  "Learning Objectives",
  "Curriculum",
  "Knowledge Library",
  "Research Sources",
  "Practice Laboratories",
  "Exercise Explorer",
  "Examination Center",
  "Mistake Review",
  "Retention Calendar",
  "Capability Progress",
  "Training Dataset Factory",
  "Learning Schedule",
  "Resource Utilization",
  "Learning Reports",
  "Settings",
];
const labs = [
  "mathematics",
  "programming",
  "statistics",
  "sql",
  "documents",
  "arabic",
  "logic",
  "business",
  "transportation",
  "tools",
];
const when = (v: number) => (v ? new Date(v).toLocaleString() : "—");
const pct = (v: number | null) =>
  v === null ? "—" : Math.round(v * 100) + "%";
const seconds = (v: number) => (v == null ? "—" : (v / 1000).toFixed(1) + " s");
const stats = (v: Row) => (
  <div className="lc-grid">
    {Object.entries(v).map(([k, n]) => (
      <div className="lc-box" key={k}>
        <small>{k}</small>
        <span className="lc-number">{n}</span>
      </div>
    ))}
  </div>
);
const initial = () => ({
  request: studyIntent.request,
  priority: 4,
  maxSources: 4,
  retries: 1,
  kind: "owner",
  allowed: [],
  max: 8,
  minimum: 5,
  accuracy: 0.85,
  sources: [],
  intervals: [],
});
function Editor({
  form,
  edit,
  submit,
  busy,
  state,
  scope,
}: {
  form: Row;
  edit: (v: Row) => void;
  submit: () => void;
  busy: boolean;
  state: Row;
  scope: string;
}) {
  const set = (k: string, v: any) => edit({ ...form, [k]: v });
  const field = (
    k: string,
    name: string,
    type = "text",
    min = 0,
    max = 86400,
  ) => (
    <label>
      {name}
      <input
        type={type}
        min={min}
        max={max}
        step={k === "accuracy" ? 0.01 : 1}
        value={form[k] ?? ""}
        onChange={(e) =>
          set(
            k,
            e.target.value === ""
              ? undefined
              : type === "number"
                ? +e.target.value
                : e.target.value,
          )
        }
      />
    </label>
  );
  const choose = (k: string, name: string, items: string[]) => (
    <label>
      {name}
      <select
        value={form[k] ?? ""}
        onChange={(e) => set(k, e.target.value || undefined)}
      >
        {k !== "kind" && <option value="">Automatic</option>}
        {items.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="lc-box"
    >
      <h2>What should NEXUS study?</h2>
      <p>
        Describe the skill in English or Arabic. Review the proposed scope
        before any work starts.
      </p>
      <textarea
        aria-label="Study request"
        dir="auto"
        required
        maxLength={320}
        placeholder="Study percentages for transport planning every night"
        value={form.request ?? ""}
        onChange={(e) => set("request", e.target.value)}
      />
      <div className="lc-grid">
        {choose("kind", "Selection", ["owner", "reactive", "proactive"])}
        {field("application", "Intended application")}
        {choose("language", "Preferred language", ["en", "ar"])}
        {field("starting", "Prior experience")}
      </div>
      {form.kind !== "owner" ? (
        <fieldset>
          <legend>Approved subjects</legend>
          {labs.map((l) => (
            <label key={l}>
              <input
                type="checkbox"
                checked={form.allowed.includes(l)}
                onChange={(e) =>
                  set(
                    "allowed",
                    e.target.checked
                      ? [...form.allowed, l]
                      : form.allowed.filter((v: string) => v !== l),
                  )
                }
              />
              {l}{" "}
            </label>
          ))}
        </fieldset>
      ) : (
        <small>Supported labs · {labs.join(", ")}</small>
      )}
      <h3>Resources and evidence</h3>
      <div className="lc-grid">
        <label>
          Local model
          <select
            value={form.model ?? ""}
            onChange={(e) => set("model", e.target.value || undefined)}
          >
            <option value="">Default chat model</option>
            {state.models?.map((m: Row) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        {choose("code", "Runtime", ["python", "r", "javascript", "typescript"])}
        {field("max", "Practice limit", "number", 3, 100)}
        {field(
          "seconds",
          "Seconds · cap " + state.budget,
          "number",
          5,
          state.budget,
        )}
        {field("priority", "Priority · 2 high to 5 low", "number", 2, 5)}
        {field("maxSources", "Source limit", "number", 0, 4)}
        {field("retries", "Retries", "number", 0, 2)}
        {field("target", "Target level 1–6", "number", 1, 6)}
        {field("minimum", "Minimum evidence", "number", 3, 50)}
        {field("accuracy", "Target accuracy 0.6–1", "number", 0.6, 1)}
        {["start", "deadline"].map((k) => (
          <label key={k}>
            {k === "start" ? "Start after" : "Deadline"}
            <input
              type="datetime-local"
              value={
                form[k]
                  ? new Date(
                      form[k] - new Date(form[k]).getTimezoneOffset() * 60000,
                    )
                      .toISOString()
                      .slice(0, 16)
                  : ""
              }
              onChange={(e) =>
                set(
                  k,
                  e.target.value
                    ? new Date(e.target.value).getTime()
                    : undefined,
                )
              }
            />
          </label>
        ))}
      </div>
      <div className="lc-grid">
        {Object.entries({
          night: "Night window only",
          daily: "One practice item per day",
          tools: "Allow calculator assistance",
          ...(!scope ? { factory: "Prepare synthetic candidates" } : {}),
        }).map(([k, title]) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={form[k] ?? false}
              onChange={(e) => set(k, e.target.checked)}
            />
            {title}
          </label>
        ))}
      </div>
      <div className="lc-actions">
        <strong>Review intervals</strong>
        {[1, 3, 7, 14, 30, 90].map((n) => (
          <label key={n}>
            <input
              type="checkbox"
              checked={form.intervals.includes(n)}
              onChange={(e) =>
                set(
                  "intervals",
                  e.target.checked
                    ? [...form.intervals, n].sort((a, b) => a - b)
                    : form.intervals.filter((v: number) => v !== n),
                )
              }
            />
            {n}d
          </label>
        ))}
      </div>
      <p>
        <small>
          Timing words in the request can suggest a night or daily schedule.
          Check the preview. Each selected review adds one assessment.
        </small>
      </p>
      <details open={form.sources.length > 0}>
        <summary>Approved sources · {form.sources.length} of 4</summary>
        <p>
          Original lesson cards are included. Add only material you may study.
          External text stays out of exports.
        </p>
        {form.sources.map((src: Row, i: number) => {
          const update = (k: string, v: string) =>
            set(
              "sources",
              form.sources.map((r: Row, j: number) =>
                i === j ? { ...r, [k]: v || undefined } : r,
              ),
            );
          return (
            <div className="lc-line" key={i}>
              <div className="lc-grid">
                <label>
                  Source type
                  <select
                    value={src.kind}
                    onChange={(e) => update("kind", e.target.value)}
                  >
                    <option value="local">Paste text</option>
                    {scope ? (
                      <option value="project">Indexed project document</option>
                    ) : (
                      <option value="web">Approved HTTPS page</option>
                    )}
                  </select>
                </label>
                <label>
                  Title
                  <input
                    required
                    value={src.name}
                    onChange={(e) => update("name", e.target.value)}
                  />
                </label>
                <label>
                  Rights
                  <select
                    value={src.rights}
                    onChange={(e) => update("rights", e.target.value)}
                  >
                    {[
                      "original",
                      "licensed",
                      "public domain",
                      "study permission",
                    ].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Publisher
                  <input
                    value={src.publisher ?? ""}
                    onChange={(e) => update("publisher", e.target.value)}
                  />
                </label>
                <label>
                  Published
                  <input
                    type="date"
                    value={src.published ?? ""}
                    onChange={(e) => update("published", e.target.value)}
                  />
                </label>
                <label>
                  Edition
                  <input
                    value={src.edition ?? ""}
                    onChange={(e) => update("edition", e.target.value)}
                  />
                </label>
              </div>
              <textarea
                required
                aria-label="Source material"
                placeholder={
                  src.kind === "local"
                    ? "Chapter 1 …"
                    : src.kind === "web"
                      ? "Public HTTPS address"
                      : "Document ID"
                }
                value={src.value}
                onChange={(e) => update("value", e.target.value)}
              />
              <button
                type="button"
                onClick={() =>
                  set(
                    "sources",
                    form.sources.filter((_: Row, j: number) => j !== i),
                  )
                }
              >
                Remove source
              </button>
            </div>
          );
        })}
        {form.sources.length < 4 && (
          <button
            type="button"
            onClick={() =>
              set("sources", [
                ...form.sources,
                { name: "", kind: "local", rights: "original", value: "" },
              ])
            }
          >
            Add source
          </button>
        )}
      </details>
      <button className="lc-main" disabled={busy || !state.enabled}>
        Preview curriculum
      </button>
    </form>
  );
}
export function Academy({
  scope,
  projects,
  back,
  change,
}: {
  scope: string;
  projects: Row[];
  back: (settings?: boolean) => void;
  change: (x: string) => void;
}) {
  const [tab, go] = useState(studyIntent.request ? 2 : 0),
    [form, edit] = useState<Row>(initial),
    [data, set] = useState<Row>({}),
    [err, error] = useState(""),
    [busy, working] = useState(false),
    [parent, revise] = useState<string>(),
    [cap, limit] = useState(4);
  const serial = useRef(0),
    x = data.x,
    d = x?.data,
    p = d?.plan,
    r = data.report,
    rows: Row[] = data.attempts ?? [];
  const post = (op: string, args: Row = {}) =>
    api<Row>("/academy", "POST", { scope, op, ...args });
  async function refresh(id?: string) {
    const n = ++serial.current;
    try {
      const result = await post("dashboard", { id });
      if (n === serial.current) set(result);
    } catch (e) {
      if (n === serial.current) error((e as Error).message);
    }
  }
  useEffect(() => {
    studyIntent.request = "";
    void refresh();
    return () => {
      serial.current++;
    };
  }, []);
  useEffect(() => {
    if (x?.status !== "active" || busy) return;
    const id = setTimeout(() => void refresh(x.id), 2300);
    return () => clearTimeout(id);
  }, [data, busy]);
  async function act(op: string, args: Row = {}) {
    working(true);
    error("");
    serial.current++;
    try {
      const result = await post(op, {
        id: op === "draft" ? parent : x?.id,
        ...args,
      });
      if (op === "export") {
        for (const [name, body] of [
          ["jsonl", result.jsonl],
          ["manifest.json", JSON.stringify(result.manifest, null, 2)],
        ] as const) {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(
            new Blob([body], { type: "application/octet-stream" }),
          );
          a.download =
            "academy-" + result.manifest.digest.slice(0, 10) + "." + name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        }
      }
      await refresh(op === "delete" ? undefined : (result.id ?? x?.id));
      if (op === "draft") go(3);
      if (op === "start" || op === "delete") go(0);
    } catch (e) {
      error((e as Error).message);
    } finally {
      working(false);
    }
  }
  const action = (op: string, title: string, danger = false) => (
    <button
      disabled={busy}
      className={danger ? "lc-danger" : op === "start" ? "lc-main" : ""}
      onClick={() => {
        if (!danger || confirm(title + "?")) void act(op);
      }}
    >
      {title}
    </button>
  );
  const fresh = () => {
    edit(initial());
    revise(undefined);
    go(2);
  };
  const controls = x && (
    <div className="lc-actions">
      {x.status === "draft" && action("start", "Approve and start")}
      {x.status === "active" && action("pause", "Pause")}
      {x.status === "paused" && action("resume", "Resume")}
      {["draft", "active", "paused"].includes(x.status) &&
        action("cancel", "Cancel study", true)}
      <button
        onClick={() => {
          revise(x.id);
          edit(d.spec);
          go(2);
        }}
      >
        Revise plan
      </button>
    </div>
  );
  const scores = r && (
    <article className="lc-box">
      <h2>Performance by condition</h2>
      {r.scores.map((v: Row) => (
        <div className="ac-score" key={v.mode}>
          <strong>{v.mode}</strong>
          <span>
            {v.correct} / {v.n}
          </span>
          <meter min="0" max="1" value={v.accuracy ?? 0} />
          <b>{pct(v.accuracy)}</b>
          <small>
            {v.status}
            {v.n > 0 && " · 95% interval " + v.ci.map(pct).join("–")}
          </small>
        </div>
      ))}
      <small>
        {d.model} · Target level {p.target} · {when(x.updated)} · Each row
        describes this study only.
      </small>
    </article>
  );
  const list = (items: Row[]) =>
    items.length ? (
      items
        .slice()
        .reverse()
        .map((a) => {
          const v = a.data,
            e = v.exercise,
            g = v.grade;
          return (
            <details key={a.ordinal}>
              <summary>
                #{a.ordinal} · {e.mode} · {g.outcome} · {a.decision}
              </summary>
              <p dir="auto">{e.prompt}</p>
              <small>
                {e.family} · Level {e.level} · {v.tool} · {v.inference} ms
              </small>
              <h3>Submission</h3>
              <pre dir="auto">{v.answer || "Empty"}</pre>
              <h3>Reference</h3>
              <pre>{e.key || "Human review required"}</pre>
              <small>
                {g.method} · {g.version} · {pct(g.score)}
              </small>
              <p>{g.feedback}</p>
              <p>
                {v.diagnosis} · {v.strategy}
              </p>
              {v.correction && <p>Correction · {v.correction}</p>}
              <div className="lc-actions">
                {a.decision === "pending" && (
                  <button
                    disabled={busy}
                    onClick={() => act("approve", { ordinal: a.ordinal })}
                  >
                    Approve example
                  </button>
                )}
                {["pending", "approved", "linguistic review"].includes(
                  a.decision,
                ) && (
                  <button
                    disabled={busy}
                    onClick={() => act("reject", { ordinal: a.ordinal })}
                  >
                    Reject example
                  </button>
                )}
                {a.decision !== "invalid" && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      const note = prompt(
                        "Exclude from scores and exports. Add an optional correction for review.",
                      );
                      if (note !== null)
                        void act("invalid", { ordinal: a.ordinal, note });
                    }}
                  >
                    Flag invalid
                  </button>
                )}
              </div>
            </details>
          );
        })
    ) : (
      <p>No matching exercises yet.</p>
    );
  return (
    <div className="ac">
      <header>
        <div>
          <div className="lc-kicker">Learning Center / Study</div>
          <h1>Learning Academy</h1>
        </div>
        <div className="lc-actions">
          <select
            aria-label="Academy scope"
            value={scope}
            onChange={(e) => change(e.target.value)}
          >
            <option value="">Personal workspace</option>
            {projects.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <button onClick={() => back()}>Learning Center</button>
          <button className="lc-main" onClick={fresh}>
            New objective
          </button>
        </div>
      </header>
      <div className="ac-layout">
        <nav aria-label="Academy sections">
          {sections.map((v, i) => (
            <button aria-current={i === tab} key={v} onClick={() => go(i)}>
              {v}
            </button>
          ))}
        </nav>
        <div className="ac-page">
          <div className="lc-row">
            <h2>{sections[tab]}</h2>
            {tab !== 2 && x && (
              <select
                aria-label="Current study"
                value={x.id}
                onChange={(e) => refresh(e.target.value)}
              >
                {data.studies?.map((v: Row) => (
                  <option value={v.id} key={v.id}>
                    {v.lab} · {v.request.slice(0, 33)} · {v.status}
                  </option>
                ))}
              </select>
            )}
          </div>
          {err && (
            <p className="lc-error" role="alert">
              {err}
            </p>
          )}
          {data.enabled === false && (
            <article className="lc-box">
              <p>
                Enable collection and synthetic preparation in this scope to
                study.
              </p>
              <button onClick={() => back(true)}>
                Review privacy settings
              </button>
            </article>
          )}
          {tab === 2 ? (
            <Editor
              {...{ form, edit, busy, scope }}
              state={data}
              submit={() => act("draft", { input: form })}
            />
          ) : tab === 1 ? (
            <>
              {data.studies?.map((v: Row) => (
                <article key={v.id} className="lc-box lc-row">
                  <div>
                    <strong>{v.request}</strong>
                    <small>
                      {v.stage} · {v.attempts} attempts
                    </small>
                  </div>
                  <button
                    onClick={() => {
                      void refresh(v.id);
                      go(0);
                    }}
                  >
                    Inspect
                  </button>
                </article>
              ))}
              {action("stop", "Stop all studies across scopes", true)}
            </>
          ) : tab === 6 ? (
            <div className="lc-grid">
              {labs.map((l) => (
                <article className="lc-box" key={l}>
                  <h3>{l}</h3>
                  <button
                    onClick={() => {
                      fresh();
                      edit({
                        ...initial(),
                        request:
                          "Study " + (l === "documents" ? "contracts" : l),
                      });
                    }}
                  >
                    Study {l}
                  </button>
                </article>
              ))}
            </div>
          ) : tab === 16 ? (
            <article className="lc-box">
              <h3>Learning permissions</h3>
              {data.quarantine?.map((q: Row) => (
                <small key={q.digest}>
                  {when(q.at)} · {q.reason} · {q.digest.slice(0, 10)}
                </small>
              ))}
              <p>Disabled subjects · {data.excluded?.join(", ") || "None"}</p>
              <p>
                Study content stays in this scope. Deleting a study removes its
                sources, attempts and associated candidates. Local downloads
                remain on your device.
              </p>
              <div className="lc-actions">
                <button onClick={() => back(true)}>Privacy and settings</button>
                {x && action("disable", "Disable " + p.lab, true)}
                {x && action("delete", "Delete selected study", true)}
                {action("stop", "Stop all studies across scopes", true)}
              </div>
            </article>
          ) : !x ? (
            <article className="lc-box lc-banner">
              <h2>Start with a skill</h2>
              <p>
                Choose a subject, review the lessons and decide when your local
                model can practice.
              </p>
              <button onClick={fresh}>Create learning objective</button>
            </article>
          ) : (
            <>
              <article className="lc-box lc-banner">
                <small>
                  {p.lab} · {x.status} · Revision {d.revision}
                </small>
                <h2>{d.spec.request}</h2>
                <p>{d.stage}</p>
                <progress
                  max={d.spec.max + d.spec.intervals.length}
                  value={d.attempts}
                />
                <small>
                  {d.attempts} of {d.spec.max + d.spec.intervals.length} planned
                  · Level {d.level} of {p.target} · {seconds(d.used)} used
                </small>
                {controls}
              </article>
              {tab === 0 && (
                <>
                  {stats({
                    "Generated & submitted": r.total,
                    Verified: r.verified,
                    Correct: r.correct,
                    Incorrect: r.incorrect,
                    "Pending review": r.pending,
                    "Approved after sampling": r.ready,
                    "Sources inspected": r.sources,
                    Inference: seconds(r.inference),
                  })}
                  {scores}
                  <p>
                    These measurements show performance on the listed exercises.
                    No weights changed. Lasting improvement is unproven.
                  </p>
                </>
              )}
              {tab === 3 && (
                <>
                  <article className="lc-box">
                    <h3>{p.skill}</h3>
                    <p>
                      {p.reason} · {p.baseline} prior observations
                    </p>
                    <p>{p.criteria}</p>
                    {d.spec.application && (
                      <p>Application · {d.spec.application}</p>
                    )}
                    <p>{p.action}</p>
                    {d.spec.sources.map((source: Row, i: number) => (
                      <details key={i}>
                        <summary>
                          {source.kind} · {source.name} · {source.rights}
                        </summary>
                        <small>
                          {source.publisher} · {source.edition} ·{" "}
                          {source.published ?? "Date unknown"}
                        </small>
                        <pre dir="auto">{source.value}</pre>
                      </details>
                    ))}
                    <small>
                      Start ·{" "}
                      {d.spec.start ? when(d.spec.start) : "Upon approval"} ·
                      Deadline ·{" "}
                      {d.spec.deadline ? when(d.spec.deadline) : "None"} ·{" "}
                      {d.spec.max} practice cases · {d.spec.intervals.length}{" "}
                      reviews
                    </small>
                    <small>
                      {p.language} ·{" "}
                      {["programming", "statistics"].includes(p.lab)
                        ? p.code + " · "
                        : ""}
                      {data.models.find((m: Row) => m.id === d.model)?.name ??
                        d.model}{" "}
                      · {p.seconds} seconds ·{" "}
                      {p.night ? "Night window" : "Any time"} ·{" "}
                      {p.daily ? "Daily" : "Continuous"} ·{" "}
                      {d.spec.sources.length} added sources ·{" "}
                      {d.spec.factory ? "Prepare candidates" : "No dataset"}
                    </small>
                  </article>
                  {p.modules.map((m: Row, i: number) => (
                    <details key={i} open>
                      <summary>
                        {i + 1} · {m.name}
                      </summary>
                      <small>
                        {m.waived
                          ? "Prior evidence available"
                          : m.depends
                            ? "Prerequisite · " + m.depends
                            : "Foundation"}
                      </small>
                      <ol>
                        {m.lessons.map((v: string) => (
                          <li key={v}>{v}</li>
                        ))}
                      </ol>
                    </details>
                  ))}
                </>
              )}
              {[4, 5].includes(tab) && (
                <>
                  <article className="lc-box">
                    <h3>{p.skill}</h3>
                    <p>{p.lesson}</p>
                    <small>
                      Original study card · {d.reading ? "Loaded" : "Planned"}
                    </small>
                  </article>
                  {d.reading?.records.map((v: Row) => (
                    <details key={v.id}>
                      <summary>
                        {v.title} · {v.status}
                      </summary>
                      <p>
                        {v.location} · {v.publisher} · {v.edition} · {v.rights}{" "}
                        · {when(v.at)} · Review by {when(v.expires)} ·{" "}
                        {v.technicalReview}
                      </p>
                      <small>{v.id}</small>
                      {v.chapters.map((c: Row, i: number) => (
                        <div key={i}>
                          <h3>{c.title}</h3>
                          {[
                            ...c.concepts.map((q: Row) => q.passage),
                            ...c.prerequisites,
                            ...c.examples,
                            ...c.formulas,
                            ...c.exceptions,
                          ].map((z: string, j: number) => (
                            <p key={j}>{z}</p>
                          ))}
                        </div>
                      ))}
                    </details>
                  ))}
                  {d.reading?.facts.map((v: Row) => (
                    <p key={v.term}>
                      {v.term} · {v.status}
                    </p>
                  ))}
                  <small>
                    Inspecting a source establishes neither accuracy nor
                    understanding. Remove retained sources by deleting this
                    study under Settings.
                  </small>
                </>
              )}
              {tab === 7 && list(rows)}
              {tab === 8 &&
                list(
                  rows.filter(
                    (a) =>
                      !["guided", "assisted"].includes(a.data.exercise.mode),
                  ),
                )}
              {tab === 9 && list(rows.filter((a) => a.data.grade.score !== 1))}
              {tab === 10 && (
                <>
                  <p>
                    Review gaps · {d.spec.intervals.join(", ") || "None"} days
                  </p>
                  <p>
                    Next review ·{" "}
                    {d.assessmentAt && x.status === "active"
                      ? when(x.due)
                      : "No pending date"}
                  </p>
                  {list(
                    rows.filter((a) => a.data.exercise.mode === "retention"),
                  )}
                </>
              )}
              {tab === 11 && scores}
              {tab === 12 && (
                <>
                  <p>
                    Personal synthetic examples only ·{" "}
                    {data.exportable
                      ? "Export permitted"
                      : "Local export unavailable"}
                  </p>
                  {stats({ ...r.decisions, Duplicates: r.duplicates })}
                  <article className="lc-box">
                    <h3>{p.lab} · Review coverage</h3>
                    <p>
                      {r.ready} eligible after default sampling ·{" "}
                      {r.decisions.approved
                        ? pct(r.duplicates / r.decisions.approved)
                        : "—"}{" "}
                      overlap among approvals
                    </p>
                    <small>
                      Submissions by difficulty ·{" "}
                      {Object.entries(r.levels)
                        .map(([level, count]) => "L" + level + " × " + count)
                        .join(" · ") || "None"}
                    </small>
                    <small>
                      Languages and runtimes ·{" "}
                      {Object.entries(r.languages)
                        .map(([l, n]) => l + " × " + n)
                        .join(" · ") || "None"}
                    </small>
                    <small>
                      Exports contain only synthetic references from this study.
                      Privacy, assessment overlap and independent verification
                      are checked again before download.
                    </small>
                  </article>
                  <div className="lc-actions">
                    <label>
                      Family cap{" "}
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={cap}
                        onChange={(e) => limit(+e.target.value)}
                      />
                    </label>
                    <button
                      disabled={!data.exportable || !r.ready || busy}
                      onClick={() => act("export", { cap })}
                    >
                      Export reviewed JSONL
                    </button>
                  </div>
                  {list(rows)}
                </>
              )}
              {tab === 13 && (
                <article className="lc-box">
                  <p>
                    Next eligible ·{" "}
                    {x.status === "active" ? when(x.due) : "Inactive"}
                  </p>
                  <p>Deadline · {when(d.spec.deadline)}</p>
                  {data.rules.map((v: Row, i: number) => (
                    <p key={i}>
                      {v.zone} · {v.night.start} – {v.night.end} ·{" "}
                      {v.night.modelSeconds} model seconds
                    </p>
                  ))}
                  <small>
                    Night and resource limits inherit Task Center settings.
                    Revise this plan to change the schedule.
                  </small>
                </article>
              )}
              {tab === 14 && (
                <>
                  {stats({
                    CPU: data.resources.cpu + "%",
                    "Free MiB": data.resources.freeMB,
                    "Disk MiB": data.resources.diskMB,
                    "Model MiB": data.resources.modelMB,
                    GPU: data.resources.gpu
                      ? data.resources.gpu.use + "%"
                      : "No reading",
                    Calls: d.calls,
                    "Web requests": d.research,
                    "Remaining estimate": seconds(r.estimate),
                  })}
                  <button onClick={() => refresh(x.id)}>
                    Refresh resources
                  </button>
                </>
              )}
              {tab === 15 && (
                <>
                  <p>{r.advice}</p>
                  <p>
                    {r.correct} correct across {r.verified} verified attempts ·{" "}
                    {seconds(r.used)} of active work
                  </p>
                  {scores}
                  {r.chapters?.map((c: Row, i: number) => (
                    <p key={i}>
                      {c.title} · {c.correct} correct of {c.tested} checks ·{" "}
                      {c.definitions} definitions
                    </p>
                  ))}
                  <small>
                    Last update · {when(r.updated)} · {r.ready} approved after
                    sampling · No training performed
                  </small>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
