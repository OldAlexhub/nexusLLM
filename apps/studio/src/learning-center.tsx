import React, { useState, useEffect, useRef } from "react";
import { api } from "./api";
import "./learning-center.css";
import { Academy, studyIntent } from "./academy";
type Row = Record<string, any>;
const tabs = [
  "Overview",
  "Experience Explorer",
  "Capability Intelligence",
  "Weakness Discovery",
  "Error Clusters",
  "Root Cause Analysis",
  "Knowledge Gaps",
  "Successful Strategies",
  "Learning Curriculum",
  "Training Candidates",
  "Data Quality",
  "Review Queue",
  "Learning History",
  "Privacy and Settings",
];
const date = (v: number) =>
    v ? new Date(v).toLocaleString() : "Not scheduled",
  pct = (v: number | null) => (v == null ? "—" : Math.round(v * 100) + "%"),
  pretty = (v: unknown) => <pre>{JSON.stringify(v, null, 2)}</pre>;
const flags: Record<string, string> = {
  enabled: "Enable collection",
  telemetry: "Operational telemetry",
  conversation: "Conversation evidence",
  corrections: "Correction collection",
  personal: "Personal candidates",
  project: "Project candidates",
  organization: "Organization learning",
  synthetic: "Synthetic preparation",
  review: "Human review",
  export: "Local dataset export",
  semantic: "Local semantic comparison",
};
const fields: Record<string, string> = {
  minimum: "Minimum samples",
  floor: "Failure rate threshold",
  priorityBoost: "Priority multiplier",
  quality: "Minimum evidence",
  budget: "Budget in seconds",
  window: "Rolling days",
  quota: "Event limit",
  retention: "Retention days",
  hourly: "Hourly interval",
  nightly: "Nightly interval",
  weekly: "Weekly interval",
  monthly: "30-day interval",
};
const filters = [
  "domain",
  "capability",
  "model",
  "adapter",
  "language",
  "difficulty",
  "method",
  "strategy",
  "population",
  "from",
  "to",
];
function Chart({ x }: { x: Row }) {
  const n = x.opportunities || 1;
  return (
    <>
      <div className="lc-chart">
        <i style={{ width: pct(x.passed / n) }} />
        <i style={{ width: pct(x.failed / n) }} />
      </div>
      <small>
        {x.passed} verified successes · {x.failed} failures · {x.unknown}{" "}
        unverified · {x.recovered} recovered
      </small>
    </>
  );
}
function Inspect({
  data,
  close,
  act,
}: {
  data: Row;
  close: () => void;
  act: (op: string, data?: Row) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    x = data.experience;
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <div className="lc-row">
        <h2>{x ? x.capability + " · " + x.id : "Analysis record"}</h2>
        <button onClick={close}>Close</button>
      </div>
      {x && (
        <>
          {data.original &&
            Object.entries(data.original).map(([k, v]) =>
              v ? (
                <section key={k}>
                  <strong>{k}</strong>
                  <p>{String(v)}</p>
                </section>
              ) : null,
            )}
          <p>
            {x.method} · {x.outcome} ·{" "}
            {data.candidate?.status ?? "No candidate"}
          </p>
          <div className="lc-actions">
            {data.candidate?.status === "pending review" && (
              <button className="lc-main" onClick={() => act("approve")}>
                Approve candidate
              </button>
            )}
            {["accept", "dispute", "partial", "reject"].map((k) => (
              <button key={k} onClick={() => act(k)}>
                {k === "accept"
                  ? "Accept analysis"
                  : k === "partial"
                    ? "Partly verified"
                    : k}
              </button>
            ))}
            <button
              onClick={() => {
                const subject = prompt(
                  "Enter a shared cluster name to merge cases, or a distinct one to split this case.",
                );
                if (subject) act("cluster", { subject });
              }}
            >
              Reclassify
            </button>
            {x.population === "feedback" && (
              <button
                onClick={() =>
                  confirm(
                    "Withdraw correction and delete dependent candidate?",
                  ) && act("withdraw")
                }
              >
                Withdraw
              </button>
            )}
            <button
              className="lc-danger"
              onClick={() =>
                confirm(
                  "Remove the source learning event, its derived records and affected reports? Original chat stays.",
                ) && act("delete")
              }
            >
              Delete evidence
            </button>
          </div>
        </>
      )}
      {pretty(data)}
    </dialog>
  );
}
export function LearningCenter({ canStudy = false }: { canStudy?: boolean }) {
  const [academy, switchView] = useState(canStudy && !!studyIntent.request);
  const [tab, setTab] = useState(0),
    [scope, setScope] = useState(""),
    [d, set] = useState<Row>({}),
    [config, configure] = useState<Row>({}),
    [err, error] = useState(""),
    [busy, working] = useState(false),
    [detail, show] = useState<Row>(),
    [f, filter] = useState<Row>({}),
    [active, apply] = useState<Row>({}),
    [goal, goalText] = useState(""),
    [pool, select] = useState("personal"),
    [format, projectAs] = useState("verified correction"),
    [notice, note] = useState("");
  const serial = useRef(0),
    request = (op: string, extra: Row = {}) =>
      api<Row>("/learning", "POST", { scope, op, ...extra });
  async function load(more = false) {
    const current = ++serial.current;
    working(true);
    error("");
    try {
      const result = await request("dashboard", {
        filters: active,
        tab:
          tab === 9
            ? "candidates"
            : tab === 11
              ? "pending"
              : tab === 5
                ? "failures"
                : "all",
        before: more ? d.rows.at(-1)?.id : undefined,
      });
      if (serial.current !== current) return;
      if (more) result.rows = [...d.rows, ...result.rows];
      set(result);
      configure(result.policy);
    } catch (e) {
      if (current === serial.current) error((e as Error).message);
    } finally {
      if (serial.current === current) working(false);
    }
  }
  useEffect(() => {
    set({});
    show(undefined);
    note("");
    void load();
  }, [scope, tab, active]);
  async function run(op: string, extra: Row = {}) {
    working(true);
    error("");
    note("");
    try {
      const result = await request(op, extra);
      if (["inspect", "history", "similar"].includes(op)) {
        show(result);
        return;
      }
      if (op === "export") {
        const url = URL.createObjectURL(
            new Blob([JSON.stringify(result, null, 2)], {
              type: "application/json",
            }),
          ),
          link = document.createElement("a");
        link.href = url;
        link.download = "nexus-reviewed-" + pool + ".json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      } else {
        show(undefined);
        await load();
        note(
          op === "analyze"
            ? "Analysis completed"
            : op === "configure"
              ? "Settings saved"
              : "Saved",
        );
      }
    } catch (e) {
      error((e as Error).message);
      show(undefined);
    } finally {
      working(false);
    }
  }
  const enabled = d.effective?.enabled,
    c = d.counts ?? {},
    pools: Row[] = d.pools ?? [],
    profiles: Row[] = d.profiles ?? [],
    weak: Row[] = d.weaknesses ?? [],
    rows: Row[] = d.rows ?? [],
    settings = tab === 13,
    open = (id: number) => run("inspect", { id });
  const count = (status?: string) =>
    pools
      .filter((x) => !status || x.status === status)
      .reduce((n, x) => n + x.n, 0);
  const stats = (items: Row) => (
    <div className="lc-grid">
      {Object.entries(items).map(([label, v]) => (
        <div key={label} className="lc-box">
          <small>{label}</small>
          <span className="lc-number">{v ?? "—"}</span>
        </div>
      ))}
    </div>
  );
  const empty = (
    <p className="lc-muted">
      No matching evidence yet. Check the scope and collection settings.
    </p>
  );
  const profile = (x: Row) => (
    <article className="lc-box" key={x.id}>
      <div className="lc-row">
        <div>
          <strong>
            {x.capability} · {x.model || x.strategy}
          </strong>
          <small>
            {x.domain} · {x.population} · {x.language} · {x.difficulty} · {x.n}{" "}
            verified
          </small>
        </div>
        <span className="lc-pill">
          {pct(x.n ? x.passed / x.n : null)} accuracy
        </span>
      </div>
      <Chart x={x} />
      <small>
        Failure rate {pct(x.ratio)} · 95% interval {x.ci.map(pct).join(" – ")} ·
        Change{" "}
        {x.trend == null
          ? "unavailable"
          : Math.round(x.trend * 100) + " points"}{" "}
        · Median {x.median ?? "—"} ms · P95 {x.p95 ?? "—"} ms · Peak{" "}
        {x.ram == null ? "—" : Math.round(x.ram)} MiB
      </small>
      <div className="lc-actions">
        <button onClick={() => open(x.sample)}>View evidence</button>
        {x.recent > 0 && x.older > 0 && (
          <small>
            Earlier half · {pct(1 - x.olderbad / x.older)} ({x.older}) → Recent
            half · {pct(1 - x.recentbad / x.recent)} ({x.recent})
          </small>
        )}
      </div>
    </article>
  );
  if (academy)
    return (
      <section className="lc">
        <Academy
          key={scope}
          scope={scope}
          projects={d.projects ?? []}
          change={setScope}
          back={(privacy) => {
            switchView(false);
            setTab(privacy ? 13 : 0);
          }}
        />
      </section>
    );
  return (
    <section className="lc">
      <header>
        <div>
          <div className="lc-kicker">Intelligence · Local analysis</div>
          <h1>Learning Center</h1>
          <small>Evidence and improvement plans · No automatic training</small>
        </div>
        <div className="lc-actions">
          <select
            aria-label="Learning scope"
            value={scope}
            disabled={busy}
            onChange={(e) => {
              setScope(e.target.value);
              select(e.target.value ? "project" : "personal");
              filter({});
              apply({});
            }}
          >
            <option value="">Personal workspace</option>
            {d.projects?.map((x: Row) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          {canStudy && (
            <button onClick={() => switchView(true)}>Learning Academy</button>
          )}
          {enabled && (
            <button
              className="lc-main"
              disabled={busy}
              onClick={() => run("analyze")}
            >
              Analyze now
            </button>
          )}
        </div>
      </header>
      <nav aria-label="Learning sections">
        {tabs.map((x, i) => (
          <button key={i} aria-current={tab === i} onClick={() => setTab(i)}>
            {x}
          </button>
        ))}
      </nav>
      {err && (
        <p role="alert" className="lc-error">
          {err}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {busy && <small>Working…</small>}
      {d.policy && !enabled && !settings && (
        <article className="lc-box lc-banner">
          <h2>Choose what NEXUS can review</h2>
          <p>
            Collection is off. Start with task outcomes or include conversations
            and corrections. Temporary chats stay excluded.
          </p>
          <button onClick={() => setTab(13)}>Review privacy settings</button>
        </article>
      )}
      {settings && d.policy && (
        <>
          <h2>Privacy and settings</h2>
          <p>
            Enable the personal workspace first. Projects require separate
            opt-in and inherit account restrictions. Only new activity is
            collected.
          </p>
          <p className="lc-muted">
            Candidate preparation also needs Memory Center training consent,
            currently {d.memoryConsent ? "on" : "off"}. Organization sharing
            stays locked. Disabling a collection source or editing exclusions
            clears affected scope history. Revoking permissions clears prepared
            candidates.
          </p>
          <div className="lc-grid">
            {Object.entries(flags).map(([k, v]) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={!!config[k]}
                  onChange={(e) =>
                    configure({ ...config, [k]: e.target.checked })
                  }
                />
                {v}
              </label>
            ))}
          </div>
          <details>
            <summary>Priorities and exclusions</summary>
            <div className="lc-actions">
              {Object.entries(d.templates).map(([key, v]) => (
                <button
                  key={key}
                  onClick={() =>
                    configure({
                      ...config,
                      skills: Array.from(
                        new Set([...config.skills, ...(v as string[])]),
                      ),
                    })
                  }
                >
                  {key}
                </button>
              ))}
            </div>
            <div className="lc-grid">
              {[
                "domains",
                "skills",
                "languages",
                "professional",
                "projects",
                "specialists",
                "retain",
                "exclude",
              ].map((k) => (
                <label key={k}>
                  {k} · comma separated
                  <input
                    value={config[k].join(",")}
                    onChange={(e) =>
                      configure({ ...config, [k]: e.target.value.split(",") })
                    }
                  />
                </label>
              ))}
            </div>
          </details>
          <details>
            <summary>Retention, resources and analysis schedule</summary>
            <div className="lc-grid">
              {Object.entries(fields).map(([k, v]) => (
                <label key={k}>
                  {v}
                  <input
                    type="number"
                    step="any"
                    value={config[k]}
                    onChange={(e) =>
                      configure({ ...config, [k]: Number(e.target.value) })
                    }
                  />
                </label>
              ))}
            </div>
          </details>
          <button
            className="lc-main"
            disabled={busy}
            onClick={() => {
              if (
                d.policy.enabled &&
                (Object.keys(flags).some((k) => d.policy[k] && !config[k]) ||
                  JSON.stringify(config.exclude) !==
                    JSON.stringify(d.policy.exclude)) &&
                !confirm(
                  "This privacy change removes affected learning records and candidates. Continue?",
                )
              )
                return;
              run("configure", {
                policy: Object.fromEntries(
                  Object.entries(config).map(([k, v]) => [
                    k,
                    Array.isArray(v) ? v.filter((x) => x.trim()) : v,
                  ]),
                ),
              });
            }}
          >
            Save settings
          </button>
          <details>
            <summary>Conversation exclusions</summary>
            {d.conversations.map((x: Row) => (
              <div className="lc-row lc-line" key={x.id}>
                {x.title}
                <button
                  onClick={() => {
                    if (
                      x.learning_disabled ||
                      confirm(
                        "Clear this chat's learning evidence and exclude future turns?",
                      )
                    )
                      run("conversation", {
                        conversation: x.id,
                        disabled: !x.learning_disabled,
                      });
                  }}
                >
                  {x.learning_disabled ? "Allow" : "Exclude"}
                </button>
              </div>
            ))}
          </details>
        </>
      )}
      {enabled && !settings && (
        <>
          {d.state?.dirty && (
            <small>
              New evidence awaits analysis. Run analysis to refresh the saved
              indicators.
            </small>
          )}
          {tab > 0 && tab < 12 && (
            <details>
              <summary>
                Search and filter{" "}
                {Object.keys(active).length ? "· filtered" : ""}
              </summary>
              <div className="lc-grid">
                {["q", ...filters].map((k) => (
                  <label key={k}>
                    {k === "q" ? "Search metadata" : k}
                    <input
                      type={["from", "to"].includes(k) ? "date" : "text"}
                      value={f[k] ?? ""}
                      onChange={(e) => filter({ ...f, [k]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <div className="lc-actions">
                <button
                  onClick={() =>
                    apply(
                      Object.fromEntries(
                        Object.entries(f)
                          .filter(([, v]) => v)
                          .map(([k, v]) => [
                            k,
                            k === "from"
                              ? Date.parse(v)
                              : k === "to"
                                ? Date.parse(v) + 86399999
                                : v,
                          ]),
                      ),
                    )
                  }
                >
                  Apply filters
                </button>
                <button
                  onClick={() => {
                    filter({});
                    apply({});
                  }}
                >
                  Reset
                </button>
              </div>
            </details>
          )}
          {tab === 0 && (
            <>
              <div className="lc-box lc-banner">
                <small>RECOMMENDED NEXT STEP</small>
                <h2>
                  {d.curriculum?.[0]?.title ??
                    "Collect independently checked outcomes"}
                </h2>
                <small>
                  Last analysis · {d.at ? date(d.at) : "None"} &nbsp; Next check
                  · {date(d.state?.due)} &nbsp; Queue · {d.queue?.queued ?? 0}
                </small>
              </div>
              {stats({
                "Collected today · UTC": c.today,
                "Total experiences": c.total,
                "Verified successes": c.verified,
                "Verified failures": c.failed,
                "Unverified outcomes": c.unverified,
                "User feedback": c.feedback,
                "Validated corrections": c.validated,
                "Pending reviews": (c.pending ?? 0) + count("pending review"),
                "Active weaknesses": weak.filter((x) => x.supported).length,
                "New weaknesses": d.discovered?.length,
                Resolved: weak.filter((x) => x.state === "resolved").length,
                "Approved candidates": count("approved"),
                "Strong evidence": c.strong,
                "Proposed objectives": d.curriculum?.length,
              })}
              {!!d.queue?.blocked && (
                <button onClick={() => run("retry")}>
                  Retry {d.queue.blocked} blocked events
                </button>
              )}
              <h2>Capability samples</h2>
              {profiles.length ? profiles.slice(0, 4).map(profile) : empty}
            </>
          )}
          {tab === 2 && (
            <>
              <h2>Verified performance</h2>
              <p>
                Compare matching samples only. Green marks successes, orange
                marks failures and gray marks unverified outcomes.
              </p>
              {profiles.length ? profiles.map(profile) : empty}
            </>
          )}
          {[3, 4].includes(tab) && (
            <>
              <h2>{tabs[tab]}</h2>
              {tab === 4 && (
                <button onClick={() => run("similar")}>
                  Compare similar clusters locally
                </button>
              )}
              {weak.length
                ? weak.map((x) => (
                    <article key={x.id} className="lc-box">
                      <div className="lc-row">
                        <strong>
                          {x.capability} · {x.state}
                        </strong>
                        <span className="lc-pill lc-bad">
                          {x.level} · {x.score}
                        </span>
                      </div>
                      <p>
                        {x.detail} · {x.remediation.join(" / ")}
                      </p>
                      <Chart x={x} />
                      <small>
                        {pct(x.ratio)} failure rate · 95% interval{" "}
                        {x.ci.map(pct).join(" – ")} · Severity {x.severity} ·{" "}
                        {x.population} · {x.language} · {x.model || x.strategy}
                      </small>
                      <div className="lc-actions">
                        <button onClick={() => open(x.sample)}>
                          Inspect example
                        </button>
                        {["Prioritize", "Reject classification"].map((v, i) => (
                          <button
                            key={v}
                            onClick={() =>
                              run("goal", {
                                subject: x.capability,
                                capability: x.capability,
                                status: i ? "rejected" : "proposed",
                                weight: i ? 0 : 1.7,
                              })
                            }
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                      <details>
                        <summary>Scoring and trend</summary>
                        {pretty(x)}
                      </details>
                    </article>
                  ))
                : empty}
            </>
          )}
          {tab === 8 && (
            <>
              <h2>Learning curriculum</h2>
              <form
                className="lc-actions"
                onSubmit={(e) => {
                  e.preventDefault();
                  run("goal", { subject: goal });
                  goalText("");
                }}
              >
                <input
                  style={{ flex: 1 }}
                  aria-label="Learning objective"
                  required
                  maxLength={160}
                  value={goal}
                  onChange={(e) => goalText(e.target.value)}
                  placeholder="Prioritize Egyptian Arabic understanding"
                />
                <button>Add objective</button>
              </form>
              {d.goals?.map((x: Row) => (
                <div key={x.id} className="lc-box">
                  {x.detail.title} · {x.status}
                  <small>{x.detail.skills?.join(", ")}</small>
                  {["rejected", "deferred", "archived"].includes(x.status) && (
                    <button
                      onClick={() =>
                        run("goal", {
                          subject: x.detail.title,
                          capability: x.capability,
                          status: "proposed",
                        })
                      }
                    >
                      Reopen
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
          {[6, 7, 8].includes(tab) &&
            (d[["gaps", "strategies", "curriculum"][tab - 6]!] ?? []).map(
              (x: Row, i: number) => (
                <div className="lc-box" key={i}>
                  <strong>{x.title ?? x.procedure ?? x.topic}</strong>
                  <p>
                    {x.domain} · {x.status} ·{" "}
                    {Array.isArray(x.action)
                      ? x.action.join(" / ")
                      : (x.action ?? x.method ?? pct(x.accuracy))}
                  </p>
                  {x.target && (
                    <p>
                      Baseline {pct(x.baseline)} · Target {pct(x.target)} ·{" "}
                      {x.priority}
                    </p>
                  )}
                  <button
                    onClick={() => open(x.evidence ?? x.sample ?? x.source)}
                  >
                    View evidence
                  </button>
                  {tab === 7 && !!d.procedures?.length && (
                    <select
                      aria-label="Link existing procedure"
                      value=""
                      onChange={(e) => {
                        if (e.target.value)
                          run("link", { id: x.sample, memory: e.target.value });
                      }}
                    >
                      <option value="">Link existing procedural memory</option>
                      {d.procedures.map((m: Row) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  )}
                  {tab === 8 && (
                    <div className="lc-actions">
                      {["approved", "deferred", "rejected"].map((status) => (
                        <button
                          key={status}
                          onClick={() =>
                            run("goal", {
                              subject: x.title,
                              capability: x.capability,
                              status,
                            })
                          }
                        >
                          {status === "approved"
                            ? "Approve objective"
                            : status === "deferred"
                              ? "Defer"
                              : "Reject"}
                        </button>
                      ))}
                    </div>
                  )}
                  <details>
                    <summary>Details</summary>
                    {pretty(x)}
                  </details>
                </div>
              ),
            )}
          {[6, 7, 8].includes(tab) &&
            !d[["gaps", "strategies", "curriculum"][tab - 6]!]?.length &&
            empty}
          {[9, 10].includes(tab) && (
            <>
              {stats({
                Candidates: count(),
                Approved: count("approved"),
                Pending: count("pending review"),
                Rejected: count("rejected"),
                Quarantined: count("quarantine"),
                Duplicates: count("duplicate"),
                "Privacy excluded": count("privacy-ineligible"),
                "Incorrect corrections": c.incorrect,
              })}
              {tab === 9 && (
                <div className="lc-actions">
                  <select
                    aria-label="Export pool"
                    value={pool}
                    onChange={(e) => select(e.target.value)}
                  >
                    <option>{scope ? "project" : "personal"}</option>
                    <option>synthetic</option>
                  </select>
                  <select
                    aria-label="Dataset format"
                    value={format}
                    onChange={(e) => projectAs(e.target.value)}
                  >
                    {d.formats.map((k: string) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                  <button
                    disabled={!d.effective.export}
                    onClick={() => run("export", { pool, format })}
                  >
                    Export approved records
                  </button>
                </div>
              )}
              {tab === 10 && (
                <>
                  {stats({
                    "Strong evidence": c.strong,
                    Synthetic: c.synthetic,
                    "Assistant outputs": c.generated,
                    Unverified: c.unverified,
                  })}
                  <h2>Candidate distribution</h2>
                  {d.diversity?.concentrationWarning && (
                    <p className="lc-error">
                      More than 75% of candidates share one group. Review
                      diversity before export.
                    </p>
                  )}
                  {d.coverage && (
                    <small>
                      Limited evidence ·{" "}
                      {d.coverage.underrepresented.join(", ") ||
                        "None detected"}
                    </small>
                  )}
                  {pools.map((x, i) => (
                    <div className="lc-line" key={i}>
                      {x.n} · {x.pool} · {x.domain} · {x.language} ·{" "}
                      {x.difficulty} · {x.status}
                    </div>
                  ))}
                  {!pools.length && empty}
                </>
              )}
            </>
          )}
          {[1, 5, 9, 11].includes(tab) && (
            <div className="lc-box">
              <h2>{tabs[tab]}</h2>
              {!rows.length && empty}
              {rows.map((x) => (
                <div className="lc-row lc-line" key={x.id}>
                  <div>
                    <strong>
                      {x.domain} · {x.capability}
                    </strong>
                    <small>
                      {date(x.at)} · {x.population} · {x.method} · {x.language}
                    </small>
                    <small>
                      {x.analysis.diagnosis.detail} ·{" "}
                      {x.analysis.diagnosis.confidence} {x.decision}
                    </small>
                  </div>
                  <div className="lc-actions">
                    <span
                      className={
                        "lc-pill " + (x.outcome === "failure" ? "lc-bad" : "")
                      }
                    >
                      {x.status ??
                        ((x.correction !== "none" && x.correction) ||
                          x.outcome)}
                    </span>
                    <button onClick={() => open(x.id)}>Inspect</button>
                  </div>
                </div>
              ))}
              {d.more && <button onClick={() => load(true)}>Load more</button>}
            </div>
          )}
          {tab === 12 && (
            <>
              <h2>Learning history</h2>
              {d.history?.map((x: Row) => (
                <div className="lc-row lc-box" key={x.id}>
                  {date(x.at)} · {x.cycle}
                  <button onClick={() => run("history", { id: x.id })}>
                    Open report
                  </button>
                </div>
              ))}
              {!d.history?.length && empty}
            </>
          )}
        </>
      )}
      {detail && (
        <Inspect
          data={detail}
          close={() => show(undefined)}
          act={(decision, extra) =>
            run("review", { id: detail.experience.id, decision, ...extra })
          }
        />
      )}
    </section>
  );
}
