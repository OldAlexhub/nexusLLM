import React, { useEffect, useState } from "react";
import { api, bytes } from "./api";
import "./memory-center.css";
type Row = Record<string, any>;
const tabs = [
  "Overview",
  "About Me",
  "Preferences",
  "Timeline",
  "Knowledge",
  "Projects",
  "Goals",
  "Relationships",
  "Learned Procedures",
  "Lessons Learned",
  "Pending Review",
  "Memory History",
  "Privacy and Settings",
];
const kinds = [
  "",
  "identity",
  "preference",
  "",
  "semantic",
  "project",
  "goal",
  "relational",
  "procedural",
  "reflective",
  "",
  "",
  "",
];
const categories = [...kinds.filter(Boolean), "behavioral", "episodic"];
const modes = ["disabled", "explicit", "suggest", "automatic"];
const fields: Record<string, string[]> = {
  goal: [
    "motivation",
    "domain",
    "criteria",
    "target",
    "dependencies",
    "progress",
    "reviewed",
    "nextReview",
  ],
  procedural: [
    "trigger",
    "inputs",
    "steps",
    "tools",
    "output",
    "validation",
    "successes",
    "limitations",
    "permissions",
  ],
  reflective: [
    "objective",
    "approach",
    "outcome",
    "success",
    "failure",
    "correction",
    "lesson",
    "recommendation",
    "evidence",
    "conditions",
  ],
  relational: ["subject", "relation", "object"],
};
const list = [
  "dependencies",
  "progress",
  "inputs",
  "steps",
  "tools",
  "successes",
  "permissions",
];
const call = (op: string, body: Row = {}) =>
  api<Row>("/memory/center", "POST", { op, ...body });
function date(v: string) {
  return v
    ? new Date(v).toLocaleDateString(undefined, {
        month: "short",
        year: "numeric",
        day: "numeric",
      })
    : "Never";
}
function select(
  options: string[],
  value: string,
  onChange: (s: string) => void,
  label: string,
  blank?: string,
) {
  return (
    <select
      aria-label={label}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
    >
      {blank && <option value="">{blank}</option>}
      {options.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
  );
}
function Form({ r, save }: { r: Row; save: (x: Row) => void }) {
  const [data, set] = useState<Row>(r.details ?? {}),
    [category, kind] = useState(r.category || "semantic");
  const update = (key: string, v: unknown) => set({ ...data, [key]: v });
  const steps: Row[] = data.milestones ?? [];
  return (
    <form
      className="mc-form"
      onSubmit={(e) => {
        e.preventDefault();
        const extra = Object.fromEntries(
          [
            ...(fields[category] ?? []),
            ...(category === "goal" ? ["milestones", "stage", "priority"] : []),
          ].map((k) => [k, data[k]]),
        );
        save({
          category,
          extra,
          content: new FormData(e.currentTarget).get("summary"),
        });
      }}
    >
      {!r.id && select(categories, category, kind, "New category")}
      <label>
        Summary
        <textarea
          name="summary"
          maxLength={4000}
          required
          defaultValue={r.content}
        />
      </label>
      {category === "goal" && (
        <>
          <div className="mc-line">
            {select(
              [
                "proposed",
                "active",
                "paused",
                "completed",
                "abandoned",
                "superseded",
                "archived",
              ],
              data.stage ?? "active",
              (s) => update("stage", s),
              "Goal status",
            )}
            <label>
              Priority{" "}
              <input
                type="number"
                min="1"
                max="5"
                value={data.priority ?? 3}
                onChange={(e) => update("priority", Number(e.target.value))}
              />
            </label>
          </div>
          <strong>Milestones</strong>
          {steps.map((m, j) => (
            <div className="mc-line" key={j}>
              {["title", "evidence"].map((k) => (
                <input
                  key={k}
                  aria-label={k + " " + (j + 1)}
                  placeholder={
                    k === "title" ? "Milestone" : "Completion evidence"
                  }
                  required={k === "title"}
                  value={m[k] ?? ""}
                  onChange={(e) =>
                    update(
                      "milestones",
                      steps.map((a, i) =>
                        i === j ? { ...a, [k]: e.target.value } : a,
                      ),
                    )
                  }
                />
              ))}
              <button
                type="button"
                onClick={() =>
                  update(
                    "milestones",
                    steps.filter((_, i) => i !== j),
                  )
                }
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => update("milestones", [...steps, { title: "" }])}
          >
            Add milestone
          </button>
        </>
      )}
      <div className="mc-grid">
        {fields[category]?.map((k) => (
          <label key={k}>
            {k.replace("nextReview", "Next review")}
            {list.includes(k) ? (
              <textarea
                placeholder="One per line"
                value={data[k]?.join("\n") ?? ""}
                onChange={(e) => update(k, e.target.value.split("\n"))}
              />
            ) : (
              <input
                maxLength={500}
                value={data[k] ?? ""}
                onChange={(e) => update(k, e.target.value)}
              />
            )}
          </label>
        ))}
      </div>
      <button className="primary">Save record</button>
    </form>
  );
}
export function MemoryCenter({
  changed,
  review,
}: {
  changed: () => Promise<unknown>;
  review: React.ReactNode;
}) {
  const [tab, switchTo] = useState(0),
    [filter, setFilter] = useState<Row>({}),
    [offset, page] = useState(0),
    [data, show] = useState<Row>({}),
    [s, settings] = useState<Row>({}),
    [selected, choose] = useState(""),
    [info, inspect] = useState<Row>({}),
    [notice, say] = useState(""),
    [adding, add] = useState(false),
    [zoom, scale] = useState(100),
    [refresh, load] = useState(0),
    [working, lock] = useState(false);
  useEffect(() => {
    let live = true;
    call("view", { filter, offset })
      .then((d) => {
        if (live) {
          show(d);
          settings((current) => (current.mode ? current : d.settings));
        }
      })
      .catch((e) => live && say(e.message));
    return () => {
      live = false;
    };
  }, [filter, offset, refresh]);
  useEffect(() => {
    let live = true;
    inspect({});
    if (selected)
      call("inspect", { id: selected })
        .then((d) => {
          if (live) inspect(d);
        })
        .catch((e) => live && say(e.message));
    return () => {
      live = false;
    };
  }, [selected, refresh]);
  const run = async (op: string, body: Row) => {
    if (working) return;
    lock(true);
    say("");
    try {
      const result = await call(op, body);
      if (op === "settings") settings(result);
      say(
        result.removed !== undefined
          ? result.removed + " removed. Original chats are unchanged."
          : result.busy
            ? "Maintenance is already running."
            : "Saved.",
      );
      add(false);
      choose("");
      load(refresh + 1);
      await changed();
    } catch (e) {
      say((e as Error).message);
    } finally {
      lock(false);
    }
  };
  const update = (k: string, v: string) => {
    setFilter({ ...filter, [k]: v || undefined });
    page(0);
    choose("");
  };
  const changeTab = (j: number) => {
    switchTo(j);
    show({});
    settings({});
    setFilter({ category: kinds[j] || undefined });
    page(0);
    choose("");
    say("");
    add(false);
  };
  const rows: Row[] = data.rows ?? [],
    projects: Row[] = data.projects ?? [],
    stats = data.stats,
    q = data.quality;
  const projectSelect = (
    v: string,
    set: (s: string) => void,
    label: string,
  ) => (
    <select
      aria-label={label}
      value={v ?? ""}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">All scopes</option>
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
  const controls = (
    <div className="mc-filters">
      {select(
        categories,
        filter.category,
        (v) => update("category", v),
        "Filter by category",
        "All categories",
      )}
      {projectSelect(
        filter.project,
        (v) => update("project", v),
        "Filter by project",
      )}
      <input
        type="date"
        aria-label="From date"
        value={filter.from ?? ""}
        onChange={(e) => update("from", e.target.value)}
      />
      <input
        type="date"
        aria-label="Through date"
        value={filter.to ?? ""}
        onChange={(e) => update("to", e.target.value)}
      />
      {tab !== 12 && (
        <>
          <input
            placeholder="Person, goal or keyword"
            value={filter.search ?? ""}
            onChange={(e) => update("search", e.target.value)}
          />
          {select(
            ["user_stated", "owner_entered", "approved_correction", "api"],
            filter.source,
            (v) => update("source", v),
            "Filter source",
            "Any source",
          )}
        </>
      )}
    </div>
  );
  return (
    <section className="mc" aria-label="Memory Center">
      <aside>
        {tabs.map((name, i) => (
          <button
            key={name}
            aria-current={tab === i ? "page" : undefined}
            onClick={() => changeTab(i)}
          >
            {name}
            {i === 10 && stats?.pending > 0 ? " · " + stats.pending : ""}
          </button>
        ))}
      </aside>
      <div className="mc-body">
        <div className="mc-heading">
          <div>
            <small>MEMORY CENTER</small>
            <h2>{tabs[tab]}</h2>
          </div>
          {tab < 10 && (
            <button className="primary" onClick={() => add(!adding)}>
              {adding ? "Cancel" : "+ New record"}
            </button>
          )}
        </div>
        {notice && <p role="status">{notice}</p>}
        {!stats ? (
          <p>Loading memories…</p>
        ) : (
          <>
            {tab === 0 && (
              <>
                <div className="mc-metrics">
                  {[
                    [stats.active, "Active"],
                    [stats.recent, "New this week"],
                    [stats.changed, "Revised"],
                    [stats.pending, "Pending"],
                    [stats.conflicts, "Disputed records"],
                    [stats.goals, "Active goals"],
                    [bytes(Number(stats.bytes)), "Record size"],
                    [
                      q.searches ? q.hits + " / " + q.searches : "—",
                      "Searches with hits",
                    ],
                  ].map(([v, k]) => (
                    <div key={k}>
                      <b>{v}</b>
                      {k}
                    </div>
                  ))}
                </div>
                <p>
                  Last consolidation · {date(q.consolidated)} &nbsp; · &nbsp;{" "}
                  {q.incorrect} incorrect recalls &nbsp; · &nbsp; {q.irrelevant}{" "}
                  irrelevant
                </p>
                {data.completed?.length > 0 && (
                  <>
                    <h3>Recently completed milestones</h3>
                    {data.completed.map((m: Row, j: number) => (
                      <p key={j}>
                        ✓ {m.title} · {m.evidence}
                      </p>
                    ))}
                  </>
                )}
                <h3>Recent memories</h3>
              </>
            )}
            {tab === 10 && (
              <>
                {review}
                <p>Check conflicting, aging and review-only memories below.</p>
              </>
            )}
            {tab === 12 ? (
              <>
                <div className="mc-form">
                  <label>
                    Acquisition{" "}
                    {select(
                      modes,
                      s.mode,
                      (v) => settings({ ...s, mode: v }),
                      "Acquisition",
                    )}
                  </label>
                  <p>
                    Explicit saves only direct requests. Suggest waits for
                    approval. Automatic saves eligible personal statements for
                    review. Disabled stops chat recall and acquisition.
                  </p>
                  <details>
                    <summary>Choose by category</summary>
                    <div className="mc-grid">
                      {categories.map((k) => (
                        <label key={k}>
                          {k}
                          {select(
                            modes,
                            s.categories?.[k],
                            (v) =>
                              settings({
                                ...s,
                                categories: {
                                  ...s.categories,
                                  [k]: v || undefined,
                                },
                              }),
                            k,
                            "Use default",
                          )}
                        </label>
                      ))}
                    </div>
                  </details>
                  <label>
                    Retention{" "}
                    {select(
                      [
                        "persistent",
                        "temporary",
                        "short",
                        "long",
                        "review",
                        "pinned",
                      ],
                      s.retention,
                      (v) => settings({ ...s, retention: v }),
                      "Retention",
                    )}
                  </label>
                  <p>
                    Temporary expires in one day. Short expires in 30 days.
                    Other records stay until you remove them.
                  </p>
                  <label>
                    Retrieval{" "}
                    {select(
                      ["balanced", "strict"],
                      s.policy,
                      (v) => settings({ ...s, policy: v }),
                      "Retrieval",
                    )}
                  </label>
                  {Object.entries({
                    sensitive: "Allow sensitive statements in chat memory",
                    behavior: "Suggest patterns after three conversations",
                    training:
                      "Allow reviewed arithmetic examples for future training",
                    nightly: "Nightly consolidation",
                    weekly: "Weekly review report",
                  }).map(([k, label]) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        checked={!!s[k]}
                        onChange={() => settings({ ...s, [k]: !s[k] })}
                      />{" "}
                      {label}
                    </label>
                  ))}
                  <label>
                    Maintenance hour on server{" "}
                    <input
                      type="number"
                      min="0"
                      max="23"
                      value={s.hour}
                      onChange={(e) =>
                        settings({ ...s, hour: Number(e.target.value) })
                      }
                    />
                  </label>
                  <div className="mc-line">
                    <button
                      className="primary"
                      disabled={working}
                      onClick={() => run("settings", { settings: s })}
                    >
                      Save settings
                    </button>
                    <button onClick={() => run("maintain", { weekly: false })}>
                      Consolidate now
                    </button>
                    <button onClick={() => run("maintain", { weekly: true })}>
                      Review now
                    </button>
                  </div>
                  <details>
                    <summary>Reports & retrieval policy changes</summary>
                    {data.reports.map((x: Row) => (
                      <p key={x.occurred}>
                        {date(x.occurred)} · {x.kind} ·{" "}
                        {JSON.stringify(x.metrics)}
                      </p>
                    ))}
                  </details>
                  <h3>Forget selected memories</h3>
                  <p>
                    Deletes matching records, versions and linked learning
                    examples. Chats stay in history.
                  </p>
                  {controls}
                  <input
                    placeholder="Conversation ID (optional)"
                    value={filter.conversation ?? ""}
                    onChange={(e) => update("conversation", e.target.value)}
                  />
                  <div className="mc-line">
                    {[false, true].map((personal) => (
                      <button
                        key={String(personal)}
                        disabled={
                          working ||
                          (!personal && !Object.values(filter).some(Boolean))
                        }
                        onClick={() => {
                          const f = personal ? { personal: true } : filter;
                          if (
                            prompt(
                              "Type DELETE to permanently erase " +
                                (personal
                                  ? "all personal memories"
                                  : JSON.stringify(f)),
                            ) === "DELETE"
                          )
                            run("erase", { filter: f, confirm: "DELETE" });
                        }}
                      >
                        {personal
                          ? "Clear all personal memory"
                          : "Delete selection"}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <>
                {tab !== 0 && tab !== 10 && controls}
                {adding && (
                  <Form
                    r={{ category: filter.category }}
                    save={(x) =>
                      run("create", { ...x, project: filter.project })
                    }
                  />
                )}
                {tab === 7 && (
                  <label>
                    Relationship zoom{" "}
                    <input
                      type="range"
                      min={80}
                      max={160}
                      value={zoom}
                      onChange={(e) => scale(+e.target.value)}
                    />
                  </label>
                )}
                {!rows.length && tab !== 10 && (
                  <p>
                    Nothing here yet. Save a record or ask Nexus to remember a
                    fact in chat.
                  </p>
                )}
                {rows
                  .filter(
                    (r) =>
                      tab !== 10 ||
                      r.disputed ||
                      r.details.retention === "review" ||
                      Date.now() - Date.parse(r.updated_at) > 180 * 86400000,
                  )
                  .map((r) => {
                    const d = r.details,
                      change = (action: string, extra: Row = {}) =>
                        run("change", {
                          id: r.id,
                          revision: r.revision,
                          action,
                          ...extra,
                        });
                    const state = r.disputed
                      ? "Disputed"
                      : r.status === "archived"
                        ? d.state || "Archived"
                        : r.valid_until &&
                            Date.parse(r.valid_until) < Date.now()
                          ? "Expired"
                          : (d.stage ?? r.status);
                    return (
                      <div key={r.id} className="mc-row">
                        {tab === 7 && d.relation && (
                          <div
                            className="mc-edge"
                            style={{ fontSize: zoom + "%" }}
                          >
                            <button onClick={() => update("search", d.subject)}>
                              {d.subject}
                            </button>{" "}
                            → {d.relation} →{" "}
                            <button onClick={() => update("search", d.object)}>
                              {d.object}
                            </button>
                          </div>
                        )}
                        <button
                          className="mc-card"
                          aria-expanded={selected === r.id}
                          onClick={() => choose(selected === r.id ? "" : r.id)}
                        >
                          <small>
                            {r.pinned ? "◆ " : ""}
                            {r.category} · {state} · {d.method ?? r.source}{" "}
                            {d.verified ? " · confirmed" : ""}{" "}
                            {r.project_id
                              ? " · " +
                                projects.find((p) => p.id === r.project_id)
                                  ?.name
                              : ""}
                          </small>
                          <span dir="auto">{r.content}</span>
                          <time>
                            {d.period?.expression &&
                            d.period.expression.length <= 24
                              ? d.period.expression
                              : date(r.created_at)}{" "}
                            &nbsp; {selected === r.id ? "−" : "+"}
                          </time>
                        </button>
                        {d.milestones?.length > 0 && (
                          <div className="mc-progress">
                            <progress
                              value={
                                d.milestones.filter((m: Row) => m.evidence)
                                  .length
                              }
                              max={d.milestones.length}
                            />{" "}
                            {d.milestones.filter((m: Row) => m.evidence).length}{" "}
                            of {d.milestones.length} complete
                          </div>
                        )}
                        {d.milestones?.map((m: Row, i: number) => (
                          <p key={i}>
                            {m.evidence ? "✓" : "○"} {m.title}
                            {m.evidence && " · " + m.evidence}
                          </p>
                        ))}
                        {selected === r.id && (
                          <div className="mc-inspect">
                            <p>
                              {r.source} · {r.id} ·{" "}
                              {r.project_id ? "Project" : "Personal"} ·{" "}
                              {r.valid_until
                                ? "Valid until " + date(r.valid_until)
                                : "No expiry"}
                            </p>
                            <p>
                              Saved {date(r.created_at)} · Last retrieved{" "}
                              {date(r.last_used)} ·{" "}
                              {d.retention ?? "persistent"} ·{" "}
                              {d.sensitive ? "Sensitive" : "Private"} · Training{" "}
                              {info.example?.review ?? "excluded"}
                            </p>
                            {info.origins?.map((o: Row) => (
                              <p key={o.message_id}>
                                Source ·{" "}
                                {o.title || "Original chat unavailable"} ·{" "}
                                {date(o.mentioned)} · {o.conversation_id} /{" "}
                                {o.message_id}
                              </p>
                            ))}
                            {info.related?.map((o: Row) => (
                              <p key={o.id}>Related · {o.content}</p>
                            ))}
                            <div className="mc-line">
                              {[
                                "confirm",
                                "reject",
                                "pin",
                                "archive",
                                "restore",
                                "incorrect",
                                "irrelevant",
                                "useful",
                                "delete",
                              ].map((k) => (
                                <button
                                  key={k}
                                  disabled={working}
                                  onClick={() => {
                                    if (
                                      k !== "delete" ||
                                      confirm(
                                        "Permanently delete this record and all versions?",
                                      )
                                    )
                                      change(k);
                                  }}
                                >
                                  {k === "pin" && r.pinned ? "Unpin" : k}
                                </button>
                              ))}
                              <a
                                download="memory.json"
                                href={
                                  "data:application/json;charset=utf-8," +
                                  encodeURIComponent(
                                    JSON.stringify(
                                      { record: r, ...info },
                                      null,
                                      2,
                                    ),
                                  )
                                }
                              >
                                Export record
                              </a>
                            </div>
                            <details>
                              <summary>Edit record</summary>
                              <Form r={r} save={(x) => change("edit", x)} />
                            </details>
                            <details open={tab === 11}>
                              <summary>Version history · {r.revision}</summary>
                              {info.history?.map((v: Row) => (
                                <p key={v.revision}>
                                  {v.revision} · {date(v.snapshot.updated)} ·{" "}
                                  {v.snapshot.content}{" "}
                                  <button
                                    onClick={() =>
                                      confirm("Restore this version?") &&
                                      change("restore", { version: v.revision })
                                    }
                                  >
                                    Restore version
                                  </button>
                                </p>
                              ))}
                            </details>
                            {projects.length > 0 && (
                              <details>
                                <summary>
                                  Project access · {info.shares?.length ?? 0}
                                </summary>
                                {projects
                                  .filter((p) => p.id !== r.project_id)
                                  .map((p) => (
                                    <button
                                      key={p.id}
                                      onClick={() =>
                                        confirm("Share with " + p.name + "?") &&
                                        change("share", { project: p.id })
                                      }
                                    >
                                      {p.name}
                                    </button>
                                  ))}
                                <button onClick={() => change("unshare")}>
                                  Revoke shares
                                </button>
                              </details>
                            )}
                            {s.training &&
                              ["reflective", "procedural"].includes(
                                r.category,
                              ) && (
                                <details>
                                  <summary>
                                    Verified calculation example
                                  </summary>
                                  {info.example ? (
                                    <button
                                      onClick={() =>
                                        run("rejectExample", {
                                          id: r.id,
                                          revision: r.revision,
                                          reason: "Withdrawn by owner",
                                        })
                                      }
                                    >
                                      Withdraw example
                                    </button>
                                  ) : (
                                    <form
                                      className="mc-form"
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        const f = new FormData(e.currentTarget);
                                        run("learning", {
                                          id: r.id,
                                          revision: r.revision,
                                          expression: f.get("expression"),
                                          wrong: Number(f.get("wrong")),
                                          answer: Number(f.get("answer")),
                                          authorize: true,
                                        });
                                      }}
                                    >
                                      <input
                                        name="expression"
                                        required
                                        placeholder="Arithmetic expression"
                                      />
                                      <input
                                        name="wrong"
                                        type="number"
                                        required
                                        step="any"
                                        placeholder="Original result"
                                      />
                                      <input
                                        name="answer"
                                        type="number"
                                        required
                                        step="any"
                                        placeholder="Correct result"
                                      />
                                      <button>
                                        Verify and authorize arithmetic only
                                      </button>
                                    </form>
                                  )}
                                </details>
                              )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                {(data.more || offset > 0) && (
                  <div className="mc-line">
                    <button
                      disabled={!offset}
                      onClick={() => page(offset - 50)}
                    >
                      Previous
                    </button>
                    <button
                      disabled={!data.more}
                      onClick={() => page(offset + 50)}
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
