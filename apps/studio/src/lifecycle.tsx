import React, { useEffect, useRef, useState } from "react";
import { api } from "./api";
import "./lifecycle.css";
type Row = Record<string, any>;
const post = (body: Row) => api("/lifecycle", "POST", body);
const when = (n: any) =>
  n
    ? new Date(
        typeof n === "string" && !/^\d+$/.test(n) ? n : Number(n),
      ).toLocaleString()
    : "—";
const size = (n: number) =>
  Number.isFinite(n) ? (n / 1024).toFixed(1) + " GiB" : "Unknown";
const pct = (x: number) =>
  Number.isFinite(x) ? (100 * x).toFixed(1) + " pp" : "—";
const areas = [
  "assignments",
  "experience",
  "maintenance",
  "learning",
  "training",
  "evaluation",
  "promotion",
  "backup",
];
const tabs = [
  "Overview",
  "Autopilot",
  "Campaigns",
  "Evidence",
  "Privacy",
  "Recovery",
  "Setup",
];
const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const links = [
  "AI Workspace",
  "My Projects",
  "Task Center",
  "Memory",
  "Knowledge Bases",
  "Learning Center",
  "Training Center",
  "Intelligence Laboratory",
  "Intelligence Evolution Center",
  "Model Manager",
  "Skills & Integrations",
  "Administration",
];
const toggle = (l: any[], x: any) =>
  l.includes(x) ? l.filter((y) => y !== x) : [...l, x];
function evidence(value: any, title = "Inspect evidence") {
  return (
    <details>
      <summary>{title}</summary>
      <pre dir="auto">{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}
function save(value: Row, csv = false) {
  const text = csv
    ? [
        "day,measure,count",
        ...value.trend.map((r: Row) =>
          [r.day, r.kind.replace(/[^a-zA-Z_ ]/g, ""), r.n].join(","),
        ),
      ].join("\n")
    : JSON.stringify(value, null, 2);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: csv ? "text/csv" : "application/json" }),
  );
  a.download = "nexus-review-" + Date.now() + (csv ? ".csv" : ".json");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
function Check({
  label,
  checked,
  change,
}: {
  label: string;
  checked: boolean;
  change: () => void;
}) {
  return (
    <label className="lc-check">
      <input type="checkbox" checked={checked} onChange={change} />
      {label}
    </label>
  );
}
function Metric({ label, value }: { label: string; value: any }) {
  return (
    <div className="lc-metric">
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  );
}
export function ControlCenter({ navigate }: { navigate: (x: string) => void }) {
  const [tab, go] = useState("Overview"),
    [data, set] = useState<Row>(),
    [draft, edit] = useState<Row>(),
    [msg, say] = useState(""),
    [error, fail] = useState(""),
    [answer, reply] = useState<Row>(),
    [question, ask] = useState(""),
    [storage, inventory] = useState<Row>(),
    [proof, check] = useState<Row>(),
    [span, range] = useState("7"),
    [from, start] = useState(""),
    [to, end] = useState(""),
    [subject, choose] = useState("mathematics"),
    [target, aim] = useState(""),
    [notify, notifications] = useState(false),
    [filter, search] = useState("");
  const seq = useRef(0),
    submitting = useRef(0),
    lastAction = useRef(0),
    notice = useRef("");
  async function refresh(reset = false) {
    const n = ++seq.current;
    const now = Date.now(),
      bounds =
        span === "custom"
          ? {
              start: from ? Date.parse(from) : 0,
              end: to ? Date.parse(to) + 86399999 : now,
            }
          : {
              start:
                span === "all"
                  ? 0
                  : span === "today"
                    ? new Date().setHours(0, 0, 0, 0)
                    : now - Number(span) * 86400000,
              end: now,
            };
    const d = await post({ op: "board", ...bounds });
    if (n !== seq.current) return;
    set(d);
    edit((prev) =>
      reset || !prev
        ? { ...d.current.settings, revision: d.current.revision }
        : prev,
    );
  }
  useEffect(() => {
    const poll = () => {
      if (!document.hidden && !submitting.current)
        refresh().catch((e) => fail(e.message));
    };
    poll();
    const id = setInterval(poll, 15000);
    return () => {
      clearInterval(id);
      seq.current++;
    };
  }, [span, from, to]);
  useEffect(() => {
    if (!data || !notify || Notification.permission !== "granted") return;
    const p = data.current.settings,
      q = p.quiet,
      time = new Intl.DateTimeFormat("en-GB", {
        timeZone: p.zone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date());
    if (
      q &&
      (q.start === q.end ||
        (q.start < q.end
          ? time >= q.start && time < q.end
          : time >= q.start || time < q.end))
    )
      return;
    const key =
      p.notices === "digest"
        ? data.reports[0]?.label
        : p.notices === "critical"
          ? data.alerts.find((a: string) =>
              /stopped|failed|below|stale/i.test(a),
            )
          : data.alerts[0] ||
            (p.notices === "routine" ? data.log[0]?.activity : null);
    if (key && key !== notice.current) {
      notice.current = key;
      new Notification("NEXUS · Control Center", {
        body: p.notices === "digest" ? "A review is ready." : key,
      });
    }
  }, [data, notify]);
  async function run(body: Row, done: string, action?: (x: Row) => void) {
    const request = ++lastAction.current;
    submitting.current++;
    try {
      fail("");
      say("Working…");
      const result = await post(body);
      try {
        await refresh(body.op === "configure");
      } catch {
        if (request !== lastAction.current) return;
        fail("The action succeeded. Refresh to see the latest state.");
        say("");
        return;
      }
      if (request !== lastAction.current) return;
      action?.(result);
      say(
        done +
          (result.signalled != null
            ? " Workers signalled · " + result.signalled
            : ""),
      );
    } catch (e) {
      if (request === lastAction.current) {
        say("");
        fail((e as Error).message);
      }
    } finally {
      submitting.current--;
    }
  }
  function control(area: string, resume = false) {
    if (
      !confirm(
        (resume ? "Release the stop for " : "Stop ") +
          area +
          " across this installation? " +
          (resume
            ? "Authorized schedules may run again. Paused studies and disabled programs need separate review."
            : "Affected workers will receive cancellation requests."),
      )
    )
      return;
    void run(
      { op: "control", area, resume, consent: true },
      resume ? "Stop released." : "Stop recorded.",
    );
  }
  const top = (
    <>
      <div className="lc-bar">
        <div>
          <small>NEXUS / OWNER</small>
          <h1>Control Center</h1>
        </div>
        <div>
          <button
            onClick={() =>
              refresh()
                .then(() => fail(""))
                .catch((e) => fail(e.message))
            }
          >
            Refresh
          </button>{" "}
          <button className="lc-stop" onClick={() => control("all")}>
            Stop all background work
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div role="status">{msg}</div>
    </>
  );
  if (!data || !draft)
    return (
      <div className="lc">
        {top}
        {!error && "Reading local services…"}
      </div>
    );
  const d = data,
    s = d.summary,
    p = draft,
    v = d.current.settings,
    r = d.sample,
    live = d.jobs.filter((x: Row) => x.status !== "failed"),
    stops = d.controls.stops;
  const change = (k: string, value: any) => edit({ ...p, [k]: value });
  const num = (k: string, label: string, min = 1) => (
    <label key={k}>
      {label}
      <input
        type="number"
        min={min}
        value={p[k]}
        onChange={(e) => change(k, Number(e.target.value))}
      />
    </label>
  );
  const open = (name: string) => (
    <button key={name} onClick={() => navigate(name)}>
      {name} ↗
    </button>
  );
  const timeline = d.log.filter((x: Row) =>
    [x.activity, x.status, x.correlation, x.scope]
      .join(" ")
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  const apply = (mode: string) => {
    const { revision, ...value } = p;
    if (
      mode === "auto" &&
      !confirm(
        "Authorize " +
          p.manage.join(", ") +
          " under these limits? Existing service permissions still apply.",
      )
    )
      return;
    void run(
      {
        op: "configure",
        value: { ...value, mode },
        revision,
        consent: mode === "auto",
      },
      "Policy saved.",
    );
  };
  const panels: Row = {
    Activity: (
      <Card title="Live activity">
        <div className="lc-list">
          {live.map((x: Row) => (
            <div key={x.id}>
              {evidence(
                x,
                x.type +
                  " · " +
                  x.status +
                  " · " +
                  when(x.started_at || x.created_at),
              )}
            </div>
          ))}
          {d.tasks.map((x: Row) => (
            <div key={x.id}>
              {evidence(
                x,
                x.status +
                  " · " +
                  (x.project_id || "Personal") +
                  " · " +
                  when(x.next_at || x.updated_at),
              )}
              {x.stage && <p>{x.stage}</p>}
              {Number.isInteger(x.revision) &&
                [
                  "queued",
                  "running",
                  "paused",
                  "waiting for resources",
                  "retrying",
                ].includes(x.status) &&
                [x.status === "paused" ? "resume" : "pause", "cancel"].map(
                  (action) => (
                    <button
                      key={action}
                      onClick={() =>
                        confirm(action + " assignment " + x.id + "?") &&
                        run(
                          {
                            op: "task",
                            id: x.id,
                            action,
                            revision: x.revision,
                            consent: true,
                          },
                          "Assignment updated.",
                        )
                      }
                    >
                      {action}
                    </button>
                  ),
                )}
            </div>
          ))}
          {!live.length && !d.tasks.length && (
            <p>
              {r.busy
                ? "Inference in progress."
                : "No active jobs or pending assignments."}
            </p>
          )}
        </div>
        <p>
          Study ·{" "}
          {d.campaigns.find((x: Row) => x.state === "active")?.objective ||
            "No active campaign"}
        </p>
        <p>
          Training ·{" "}
          {d.programs.find((x: Row) => x.enabled)?.note || "No active program"}
        </p>
        {open("Task Center")} {open("Activity")} {open("Training Center")}
      </Card>
    ),
    Attention: (
      <Card title="Needs attention">
        {!d.alerts.length && <p>No current alerts.</p>}
        {d.alerts.map((a: string) => (
          <p key={a}>{a}</p>
        ))}
        {d.failures.map((x: Row) => (
          <button
            key={x.id}
            onClick={() =>
              confirm("Retry this event?") &&
              run({ op: "replay", id: x.id, consent: true }, "Event queued.")
            }
          >
            Retry {x.kind}
          </button>
        ))}
        <p>
          Top weakness · {s.causes[0]?.capability || "Insufficient evidence"}
        </p>
        {s.causes[0]?.recommendation && <p>{s.causes[0].recommendation}</p>}
        {open("Learning Center")} {open("Intelligence Evolution Center")}
      </Card>
    ),
    Performance: (
      <Card title="Local resources">
        <div className="lc-tiles">
          <Metric label="CPU" value={r.cpu + "%"} />
          <Metric label="GPU" value={r.gpu ? r.gpu.use + "%" : "No reading"} />
          <Metric label="Free RAM" value={size(r.freeMB)} />
          <Metric label="Free disk" value={size(r.diskMB)} />
        </div>
        <p>{d.environment.cpu}</p>
        <p>
          Last backup · {d.backups[0]?.state ?? "No receipt"}{" "}
          {d.backups[0] ? when(d.backups[0].at) : ""}
        </p>
        {evidence(d.workers, "Inference workers")}
        {evidence(r, "Current sample")}
      </Card>
    ),
    Timeline: (
      <Card title="Operations timeline">
        <input
          aria-label="Filter timeline"
          placeholder="Find an activity or ID"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <div className="lc-list">
          {timeline.length ? (
            timeline.map((x: Row) => (
              <div key={x.id}>
                <small>{when(x.at)}</small>
                {evidence(x, x.activity + " · " + x.status)}
              </div>
            ))
          ) : (
            <p>No matching activity.</p>
          )}
        </div>
      </Card>
    ),
  };
  return (
    <div className="lc">
      {top}
      {stops.length > 0 && (
        <p className="lc-warning">
          Stops in effect · {stops.join(", ")}{" "}
          <button onClick={() => go("Recovery")}>Review stops</button>
        </p>
      )}
      <div className="lc-tabs">
        {tabs.map((x) => (
          <button key={x} aria-pressed={tab === x} onClick={() => go(x)}>
            {x}
          </button>
        ))}
      </div>
      {tab === "Overview" && (
        <>
          <div className="lc-hero">
            <div>
              <small>
                {v.zone} · {when(r.at)}
              </small>
              <h2>
                {stops.includes("all")
                  ? "Background work stopped"
                  : v.mode === "auto"
                    ? "Autopilot enabled"
                    : v.mode === "paused"
                      ? "Autopilot paused"
                      : "Manual operation"}
              </h2>
              <p>
                {v.mode === "auto"
                  ? v.manage.join(" · ")
                  : "Individual schedules have their own permissions."}
              </p>
            </div>
            <button
              onClick={() => go(d.current.revision ? "Autopilot" : "Setup")}
            >
              {d.current.revision ? "Edit policy" : "Review setup"} →
            </button>
          </div>
          <div className="lc-tiles">
            <Metric
              label="Chat default"
              value={
                d.models.find((x: Row) => x.id === d.defaultModel)?.name ||
                "Choose a model"
              }
            />
            <Metric
              label="Active champions"
              value={
                d.slots.filter(
                  (x: Row) =>
                    x.generation && ["stable", "canary"].includes(x.state),
                ).length
              }
            />
            <Metric label="Pending tasks" value={d.tasks.length} />
            <Metric
              label="Latest daily review"
              value={
                d.reports
                  .find((x: Row) => x.period === "daily")
                  ?.label?.slice(0, 10) ?? "None yet"
              }
            />
          </div>
          <form
            className="lc-ask"
            onSubmit={(e) => {
              e.preventDefault();
              run({ op: "ask", text: question }, "", reply);
            }}
          >
            <input
              dir="auto"
              required
              aria-label="Ask about the system"
              placeholder="What are you currently working on?"
              value={question}
              onChange={(e) => {
                ask(e.target.value);
                reply(undefined);
              }}
            />
            <button className="lc-primary">Ask NEXUS</button>
          </form>
          {answer && (
            <section>
              {answer.confirmation ? (
                <>
                  <p>Review this request before applying changes.</p>
                  {answer.kind === "all" ? (
                    <button onClick={() => control("all")}>
                      Stop all activities
                    </button>
                  ) : answer.kind === "tomorrow" ? (
                    <button
                      onClick={() =>
                        confirm(
                          "Pause training across the installation until midnight in " +
                            v.zone +
                            "?",
                        ) &&
                        run(
                          { op: "tomorrow", consent: true },
                          "Training pause saved.",
                        )
                      }
                    >
                      Pause training until tomorrow
                    </button>
                  ) : answer.kind === "restore" ? (
                    open("Intelligence Evolution Center")
                  ) : (
                    <button
                      onClick={() => {
                        if (answer.kind === "resources") {
                          change("lowPower", true);
                          go("Autopilot");
                        } else {
                          aim(question);
                          choose(
                            /coding|البرمج/.test(question)
                              ? "programming"
                              : /data science/.test(question)
                                ? "statistics"
                                : "mathematics",
                          );
                          go("Campaigns");
                        }
                      }}
                    >
                      Review {answer.kind} settings
                    </button>
                  )}
                </>
              ) : (
                <>
                  <h2>{answer.kind}</h2>
                  {answer.message && <p>{answer.message}</p>}
                  {typeof answer.data === "string" ? (
                    answer.data
                  ) : answer.message ? (
                    evidence(answer.data, "Review matching records")
                  ) : (
                    <pre>{JSON.stringify(answer.data, null, 2)}</pre>
                  )}
                </>
              )}
            </section>
          )}
          <div className="lc-grid">
            {v.layout.map((k: string) => (
              <React.Fragment key={k}>{panels[k]}</React.Fragment>
            ))}
          </div>
          <Card title="Workspace">{links.map(open)}</Card>
        </>
      )}
      {tab === "Autopilot" && (
        <>
          <Card title="Operating policy">
            <p>
              Choose which schedules NEXUS coordinates. A service still needs
              its own permissions. Campaigns use local sources. Promotion rules
              remain in Evolution Center.
            </p>
            <div className="lc-wrap">
              {areas.map((x) => (
                <Check
                  key={x}
                  label={x}
                  checked={p.manage.includes(x)}
                  change={() => change("manage", toggle(p.manage, x))}
                />
              ))}
            </div>
            <Check
              label="Record lifecycle events using references"
              checked={p.events}
              change={() => change("events", !p.events)}
            />
            <Check
              label="Low power · defer training and comparisons"
              checked={p.lowPower}
              change={() => change("lowPower", !p.lowPower)}
            />
            <p>
              Pause holds selected schedules. Manual mode releases independent
              schedules. Neither cancels running jobs. Use Recovery for
              immediate stops.
            </p>
            <button
              className="lc-primary"
              disabled={!p.manage.length}
              onClick={() => apply("auto")}
            >
              Authorize Autopilot
            </button>{" "}
            <button onClick={() => apply("paused")}>Save paused</button>{" "}
            <button onClick={() => apply("manual")}>Save manual</button>{" "}
            <button
              onClick={() => edit({ ...v, revision: d.current.revision })}
            >
              Discard edits
            </button>
          </Card>
          <div className="lc-grid">
            <Card title="Daily budgets">
              <div className="lc-inputs">
                {num("studyMinutes", "Study minutes")}
                {num("trainingMinutes", "Training minutes")}
                {num("comparisons", "Comparisons")}
                {num("cases", "Cases per comparison", 4)}
                {num("cpu", "CPU threshold %")}
                {num("gpu", "GPU threshold %")}
                {num("ramMB", "Free RAM reserve MiB")}
                {num("diskMB", "Free disk reserve MiB")}
                {num("quotaMB", "Soft storage cap MiB · 0 off", 0)}
                {num("backupHours", "Backup interval in hours")}
                {num("keepDays", "Keep scratch files for days")}
                {num("maxAttempts", "Attempt limit")}
                {num("cooldown", "Retry delay in minutes")}
              </div>
              <Check
                label="Include managed model files in scheduled backups"
                checked={p.includeArtifacts}
                change={() => change("includeArtifacts", !p.includeArtifacts)}
              />
              <Check
                label="Clean expired lifecycle scratch files during maintenance"
                checked={p.cleanup}
                change={() => change("cleanup", !p.cleanup)}
              />
            </Card>
            <Card title="Calendar">
              <label>
                Time zone
                <input
                  value={p.zone}
                  onChange={(e) => change("zone", e.target.value)}
                />
              </label>
              <button
                onClick={() =>
                  change(
                    "zone",
                    Intl.DateTimeFormat().resolvedOptions().timeZone,
                  )
                }
              >
                Use device zone
              </button>
              <label>
                Daily briefing
                <input
                  type="time"
                  value={p.briefing}
                  onChange={(e) => change("briefing", e.target.value)}
                />
              </label>
              <label>
                Blackout dates · YYYY-MM-DD, comma separated
                <input
                  value={p.blackout.join(",")}
                  onChange={(e) =>
                    change(
                      "blackout",
                      e.target.value
                        ? e.target.value.split(",").map((x) => x.trim())
                        : [],
                    )
                  }
                />
              </label>
              <p>
                Without a window, selected work can start at any time. Overnight
                windows use the starting weekday.
              </p>
              {p.windows.map((w: Row, i: number) => {
                const patch = (k: string, val: any) =>
                  change(
                    "windows",
                    p.windows.map((z: Row, j: number) =>
                      j === i ? { ...z, [k]: val } : z,
                    ),
                  );
                return (
                  <fieldset key={i}>
                    <legend>Window {i + 1}</legend>
                    <div className="lc-inputs">
                      {["start", "end"].map((k) => (
                        <label key={k}>
                          {k}
                          <input
                            type="time"
                            value={w[k]}
                            onChange={(e) => patch(k, e.target.value)}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="lc-wrap">
                      {days.map((x, j) => (
                        <Check
                          label={x}
                          key={x}
                          checked={w.days.includes(j)}
                          change={() => patch("days", toggle(w.days, j))}
                        />
                      ))}
                      {areas.map((x) => (
                        <Check
                          key={x}
                          label={x}
                          checked={w.areas.includes(x)}
                          change={() => patch("areas", toggle(w.areas, x))}
                        />
                      ))}
                    </div>
                    <button
                      onClick={() =>
                        change(
                          "windows",
                          p.windows.filter((_: any, j: number) => i !== j),
                        )
                      }
                    >
                      Remove window
                    </button>
                  </fieldset>
                );
              })}
              <button
                onClick={() =>
                  change("windows", [
                    ...p.windows,
                    {
                      start: "22:00",
                      end: "06:00",
                      days: [0, 1, 2, 3, 4, 5, 6],
                      areas: ["learning", "training", "evaluation"],
                    },
                  ])
                }
              >
                Add window
              </button>
            </Card>
            <Card title="Independent assessment">
              <p>
                Select programs whose verified candidates can enter comparison.
                Choose evaluation above. A protected panel can be used only
                once.
              </p>
              {d.programs.map((x: Row) => (
                <Check
                  key={x.id}
                  label={x.objective + " · " + x.id}
                  checked={p.programs.includes(x.id)}
                  change={() => change("programs", toggle(p.programs, x.id))}
                />
              ))}
              <label>
                Category
                <input
                  value={p.category}
                  onChange={(e) => change("category", e.target.value)}
                />
              </label>
              <label>
                Optional sealed panel ID
                <input
                  value={p.panel ?? ""}
                  onChange={(e) => change("panel", e.target.value || undefined)}
                />
              </label>
              {open("Training Center")} {open("Intelligence Evolution Center")}
            </Card>
            <Card title="Display and notices">
              <div className="lc-wrap">
                {Object.keys(panels).map((x) => (
                  <Check
                    label={x}
                    key={x}
                    checked={p.layout.includes(x)}
                    change={() => change("layout", toggle(p.layout, x))}
                  />
                ))}
              </div>
              <label>
                Notices
                <select
                  value={p.notices}
                  onChange={(e) => change("notices", e.target.value)}
                >
                  {["critical", "important", "routine", "digest"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <Check
                label="Quiet hours"
                checked={!!p.quiet}
                change={() =>
                  change(
                    "quiet",
                    p.quiet ? undefined : { start: "22:00", end: "07:00" },
                  )
                }
              />
              {p.quiet &&
                ["start", "end"].map((k) => (
                  <label key={k}>
                    Quiet {k}
                    <input
                      type="time"
                      value={p.quiet[k]}
                      onChange={(e) =>
                        change("quiet", { ...p.quiet, [k]: e.target.value })
                      }
                    />
                  </label>
                ))}
              {"Notification" in window && (
                <button
                  onClick={async () =>
                    notifications(
                      !notify &&
                        (await Notification.requestPermission()) === "granted",
                    )
                  }
                >
                  {notify ? "Disable" : "Allow"} notifications while this page
                  is open
                </button>
              )}
            </Card>
          </div>
          <button className="lc-primary" onClick={() => apply(p.mode)}>
            Save in {p.mode} mode
          </button>
        </>
      )}
      {tab === "Campaigns" && (
        <div className="lc-grid">
          <Card title="New learning campaign">
            <p>
              Enable learning in Learning Center and authorize it in Autopilot.
              Each cycle is independently graded. Training needs separate
              consent for eligible examples. A follow-up experiment pools
              individually approved personal examples in the same subject,
              including previous studies.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget),
                  n = (key: string) => Number(f.get(key)),
                  model = f.get("model");
                const value = {
                  target,
                  priority: n("priority"),
                  reviews: n("reviews"),
                  hours: n("hours"),
                  minutes: n("minutes"),
                  minimum: n("minimum"),
                  maximum: n("maximum"),
                  study: {
                    kind: f.get("reactive") ? "reactive" : "owner",
                    request: "Study " + subject + " " + target.slice(0, 250),
                    allowed: [subject],
                    factory: !!model,
                  },
                  poolApproved: !!model,
                  training: model
                    ? {
                        mode: "data",
                        objective: target.slice(0, 90),
                        model,
                        lab: subject,
                        config: {
                          device: "cpu",
                          timeoutSeconds: Math.min(
                            1800,
                            v.trainingMinutes * 60,
                          ),
                        },
                        maxSeconds: Math.min(1800, v.trainingMinutes * 60),
                      }
                    : undefined,
                };
                if (
                  confirm(
                    "Authorize " +
                      value.reviews +
                      " study cycles in " +
                      subject +
                      (model
                        ? " and one CPU experiment pooling approved personal examples from this subject"
                        : "") +
                      "?",
                  )
                )
                  run(
                    { op: "campaign", value, consent: true },
                    "Campaign saved.",
                  );
              }}
            >
              <label>
                Objective
                <input
                  required
                  minLength={3}
                  maxLength={220}
                  value={target}
                  onChange={(e) => aim(e.target.value)}
                />
              </label>
              <label>
                Subject
                <select
                  value={subject}
                  onChange={(e) => choose(e.target.value)}
                >
                  {[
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
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label className="lc-check">
                <input type="checkbox" name="reactive" />
                Focus on verified weaknesses
              </label>
              <div className="lc-inputs">
                {[
                  ["priority", "Priority · 10 highest", 5],
                  ["reviews", "Study cycles", 1],
                  ["hours", "Hours between cycles", 24],
                  ["minutes", "Total minutes", 60],
                  ["minimum", "Minimum share %", 0],
                  ["maximum", "Maximum share %", 100],
                ].map(([k, title, n]) => (
                  <label key={k}>
                    {title}
                    <input
                      required
                      type="number"
                      name={String(k)}
                      defaultValue={n}
                      min={k === "minimum" ? 0 : 1}
                    />
                  </label>
                ))}
              </div>
              <label>
                Follow-up experiment
                <select name="model">
                  <option value="">Study only</option>
                  {d.models
                    .filter(
                      (m: Row) =>
                        m.training &&
                        m.enabled &&
                        d.diagnostics.bases.some(
                          (b: Row) =>
                            b.ready &&
                            b.supportedDevices.includes("cpu") &&
                            b.ggufCatalogId === m.catalog,
                        ),
                    )
                    .map((m: Row) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
              <button className="lc-primary">Save campaign</button>
            </form>
          </Card>
          <Card title="Campaign history">
            {!d.campaigns.length && <p>No campaigns yet.</p>}
            {d.campaigns.map((x: Row) => (
              <article key={x.id}>
                <b>{x.target}</b>
                <p>
                  {x.objective} · {x.state} · {x.cycles} cycles ·{" "}
                  {Math.round(x.spent / 1000)} s
                </p>
                <p>{x.note}</p>
                <p>
                  Priority {x.priority} · Target share {x.minimum}–{x.maximum}%
                  {x.boost_until > Date.now() &&
                    " · Boost until " + when(x.boost_until)}
                </p>
                {x.state === "active" &&
                  (x.actual == null ? (
                    <p>No completed study time to compare yet.</p>
                  ) : (
                    <>
                      <progress
                        value={x.actual}
                        max={100}
                        aria-label={"Study share for " + x.target}
                      />
                      <p>
                        {Number(x.actual).toFixed(1)}% of completed study time
                        across active campaigns.{" "}
                        {x.actual >= Number(x.maximum) &&
                        Number(x.maximum) < 100
                          ? "New cycles wait for other campaigns to use time or for a higher limit."
                          : x.actual < Number(x.minimum)
                            ? "Below target. Receives extra priority when due."
                            : "Within the target range."}
                      </p>
                    </>
                  ))}
                {["active", "paused"].includes(x.state) && (
                  <details key={x.version}>
                    <summary>Adjust allocation</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = new FormData(e.currentTarget);
                        const value = Object.fromEntries(
                          ["priority", "minimum", "maximum", "boostDays"].map(
                            (k) => [k, Number(form.get(k))],
                          ),
                        );
                        if (
                          confirm(
                            "Update scheduling for " +
                              x.target +
                              "? Current work will continue.",
                          )
                        )
                          void run(
                            {
                              op: "allocate",
                              id: x.id,
                              version: x.version,
                              value,
                              consent: true,
                            },
                            "Allocation updated.",
                          );
                      }}
                    >
                      <div className="lc-inputs">
                        <label>
                          Scheduling priority
                          <input
                            type="number"
                            required
                            name="priority"
                            min={1}
                            max={10}
                            defaultValue={x.priority}
                          />
                        </label>
                        <label>
                          Minimum share %
                          <input
                            type="number"
                            required
                            name="minimum"
                            min={0}
                            max={100}
                            defaultValue={x.minimum}
                          />
                        </label>
                        <label>
                          Maximum share %
                          <input
                            type="number"
                            required
                            name="maximum"
                            min={1}
                            max={100}
                            defaultValue={x.maximum}
                          />
                        </label>
                        <label>
                          Temporary priority
                          <select name="boostDays" defaultValue="-1">
                            <option value="-1">Keep current</option>
                            <option value="0">Remove boost</option>
                            {[1, 7, 30].map((n) => (
                              <option key={n} value={n}>
                                Boost for {n} {n === 1 ? "day" : "days"}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <button>Update allocation</button>
                    </form>
                  </details>
                )}
                {["active", "paused"].includes(x.state) &&
                  [
                    x.state === "active" ? "paused" : "active",
                    "archived",
                    "terminated",
                  ].map((state) => (
                    <button
                      key={state}
                      onClick={() =>
                        confirm("Set this campaign to " + state + "?") &&
                        run(
                          { op: "change", id: x.id, state, consent: true },
                          "Campaign updated.",
                        )
                      }
                    >
                      {state === "paused"
                        ? "Pause"
                        : state === "active"
                          ? "Resume"
                          : state === "archived"
                            ? "Archive"
                            : "Terminate"}
                    </button>
                  ))}
                {evidence(x)}
              </article>
            ))}
            {open("Learning Center")}
          </Card>
        </div>
      )}
      {tab === "Evidence" && (
        <>
          <Card title="Measured outcomes">
            <label>
              Period
              <select value={span} onChange={(e) => range(e.target.value)}>
                {Object.entries({
                  today: "Today",
                  7: "7 days",
                  30: "30 days",
                  90: "90 days",
                  365: "1 year",
                  all: "Since installation",
                  custom: "Custom UTC dates",
                }).map(([k, x]) => (
                  <option key={k} value={k}>
                    {x}
                  </option>
                ))}
              </select>
            </label>
            {span === "custom" && (
              <div className="lc-inputs">
                <label>
                  From
                  <input
                    type="date"
                    value={from}
                    onChange={(e) => start(e.target.value)}
                  />
                </label>
                <label>
                  Through
                  <input
                    type="date"
                    value={to}
                    onChange={(e) => end(e.target.value)}
                  />
                </label>
              </div>
            )}
            <div className="lc-tiles">
              <Metric label="Deliverables" value={s.deliveries.total} />
              <Metric label="Training runs" value={s.training.runs} />
              <Metric label="Parameter updates" value={s.training.updates} />
              <Metric label="Comparisons shown" value={s.competitions.length} />
            </div>
            <p>{s.interpretation}</p>
            <button onClick={() => save(s)}>Download JSON</button>{" "}
            <button onClick={() => save(s, true)}>Daily counts CSV</button>
            {evidence(s)}
          </Card>
          <div className="lc-grid">
            <Card title="Daily activity · UTC">
              <div className="lc-list">
                {!s.trend.length && <p>No activity in this interval.</p>}
                {s.trend.map((x: Row) => (
                  <div key={x.day + x.kind}>
                    <small>{x.day}</small>
                    <div>
                      {x.kind} · {x.n}
                    </div>
                    <meter
                      min="0"
                      max={Math.max(
                        ...s.trend
                          .filter((y: Row) => y.kind === x.kind)
                          .map((y: Row) => y.n),
                      )}
                      value={x.n}
                    />
                  </div>
                ))}
              </div>
            </Card>
            <Card title="Challenger comparisons">
              <p>
                Percentage point changes against the paired reference. A gain
                alone does not establish improvement.
              </p>
              {!s.competitions.length && <p>No comparisons yet.</p>}
              {s.competitions.map((x: Row) => (
                <article key={x.id}>
                  {evidence(
                    x,
                    x.category +
                      " · " +
                      x.state +
                      " · " +
                      pct(x.delta) +
                      " · retention " +
                      pct(x.retention),
                  )}
                </article>
              ))}
              {open("Intelligence Evolution Center")}
            </Card>
            <Card title="Weaknesses and recommended actions">
              {s.causes.length === 0 && (
                <p>No diagnosis recorded in this interval.</p>
              )}
              {s.causes.map((x: Row) => (
                <article key={x.reference}>
                  <strong>{x.capability}</strong>
                  <p>{x.recommendation}</p>
                  {evidence(x, "Review observations and uncertainty")}
                </article>
              ))}
            </Card>
            <Card title="Current model history">
              {evidence(d.slots, "Champion slots")}
              {evidence(d.generations, "Model generations")}
              {evidence(d.lineage, "Datasets and adapters")}
              {evidence(d.programs, "Training programs")}
              {open("Training Center")}
            </Card>
            <Card title="Operations reviews">
              <p>Generate a rolling report ending now.</p>
              {["daily", "weekly", "monthly", "quarterly", "annual"].map(
                (period) => (
                  <button
                    key={period}
                    onClick={() =>
                      run({ op: "report", period }, "Review saved.")
                    }
                  >
                    {period}
                  </button>
                ),
              )}
              {d.reports.map((x: Row) => (
                <div key={x.period + x.label}>
                  {evidence(x.report, x.period + " · " + when(x.at))}
                </div>
              ))}
            </Card>
          </div>
        </>
      )}
      {tab === "Privacy" && (
        <div className="lc-grid">
          <Card title="Collection settings">
            <p>
              Lifecycle event references are {v.events ? "enabled" : "off"}.
              Personal memory training consent is{" "}
              {d.privacy.memoryTraining ? "enabled" : "off"}. Consent alone
              cannot approve an example.
            </p>
            {d.privacy.scopes.map((x: Row) => (
              <article key={x.scope}>
                <strong>{x.scope || "Personal"}</strong>
                <p>
                  {x.enabled ? "Learning enabled" : "Learning off"} · {x.days}{" "}
                  day retention
                </p>
                {evidence(x, "Source permissions")}
              </article>
            ))}
            {evidence(d.privacy.collected, "Experience counts by scope")}
            {evidence(d.privacy.queue, "Event delivery")}
            {open("Memory")} {open("Learning Center")}
          </Card>
          <Card title="Training lineage">
            <p>
              Only individually approved examples with valid permissions can
              pass the automatic dataset checks. Withdraw review or export
              rights in Learning Center to restrict further use. Deleting a
              record cannot undo an existing parameter update.
            </p>
            {!d.lineage.length && <p>No owned datasets or adapters.</p>}
            {d.lineage.map((x: Row) => (
              <article key={x.id + (x.adapter || "")}>
                <strong>{x.id}</strong>
                <p>
                  {x.train_examples} training · {x.validation_examples}{" "}
                  validation
                </p>
                <p>
                  {x.blocked
                    ? "Blocked · " + x.blocked
                    : x.adapter
                      ? "Adapter · " + x.adapter + " · " + x.status
                      : "No associated adapter"}
                </p>
                {evidence(
                  {
                    ...x,
                    studies: d.privacy.lineage.filter(
                      (l: Row) => l.dataset === x.id,
                    ),
                  },
                  "Inspect sources and adapter",
                )}
              </article>
            ))}
            {open("Training Center")} {open("Intelligence Evolution Center")}
          </Card>
          <Card title="Local copies">
            <p>
              Backups can include all tenants and retained artifacts. Keep the
              key separate. Review restored permissions and data withdrawals
              before reconnecting a recovered installation.
            </p>
            <button onClick={() => go("Recovery")}>Backup receipts</button>
          </Card>
        </div>
      )}
      {tab === "Recovery" && (
        <div className="lc-grid">
          <Card title="Installation controls">
            <p>
              Controls apply across users. Research stops assignments and
              studies that could use external sources. A release permits future
              work.
            </p>
            {["all", ...areas, "research", "background"].map((x) => {
              const off =
                stops.includes(x) ||
                (x === "training" && d.controls.until_training > Date.now());
              return (
                <div key={x} className="lc-line">
                  <strong>
                    {x === "background" ? "Other background jobs" : x}
                  </strong>
                  <button onClick={() => control(x, off)}>
                    {off ? "Release" : x === "promotion" ? "Freeze" : "Stop"}{" "}
                    {x}
                  </button>
                </div>
              );
            })}
            <p>
              Inspect a generation and restore a previous approved model in
              Evolution Center.
            </p>
            {open("Intelligence Evolution Center")}
          </Card>
          <Card title="Encrypted local backups">
            <p>
              {d.backupConfigured
                ? "Verify archives before a recovery drill."
                : "Configure NXLLM_BACKUP_DIR and NXLLM_BACKUP_KEY on this host first."}{" "}
              Backup covers the installation database schema and data directory.
              Keep the key separately.
            </p>
            {[false, true].map((models) => (
              <button
                key={String(models)}
                disabled={!d.backupConfigured}
                onClick={() =>
                  confirm("Back up this entire installation?") &&
                  run({ op: "backup", models, consent: true }, "Backup queued.")
                }
              >
                {models ? "Include managed models" : "Back up data"}
              </button>
            ))}
            {d.backups.map((x: Row) => (
              <article key={x.id}>
                {evidence(x, x.state + " · " + when(x.at))}
                {x.state === "verified" && (
                  <button
                    onClick={() =>
                      run(
                        { op: "preview", id: x.id },
                        "Integrity verified.",
                        check,
                      )
                    }
                  >
                    Verify archive
                  </button>
                )}
              </article>
            ))}
            {proof && evidence(proof, "Archive verification")}
            <p>
              Run isolated restoration from the host using the recovery guide.
              No live database is overwritten.
            </p>
          </Card>
          <Card title="Storage inspection">
            <button
              onClick={() =>
                run({ op: "inventory" }, "Scan complete.", inventory)
              }
            >
              Inspect storage
            </button>
            {storage && (
              <>
                <p>
                  {size(storage.inventory.measured / 1048576)} measured{" "}
                  {storage.inventory.partial ? "· partial scan" : ""}{" "}
                  {storage.inventory.over ? "· quota check blocked" : ""}
                </p>
                {evidence(storage)}
                <button
                  disabled={!storage.eligible.count}
                  onClick={() =>
                    confirm("Remove expired lifecycle scratch files only?") &&
                    run(
                      { op: "cleanup", consent: true },
                      "Scratch cleanup completed.",
                      () => inventory(undefined),
                    )
                  }
                >
                  Clean {storage.eligible.count} expired files
                </button>
              </>
            )}
          </Card>
          <Card title="Service health">
            {evidence(d.diagnostics, "Training compatibility")}
            {evidence(d.jobs, "Worker receipts")}
            {evidence(d.health, "Recent samples")}
            {open("Activity")}
          </Card>
        </div>
      )}
      {tab === "Setup" && (
        <>
          <Card title="Local installation">
            <p>
              {d.environment.os} · {d.environment.cpu} · {d.environment.threads}{" "}
              threads · {size(d.environment.ramMB)} RAM · {size(r.diskMB)} free
              disk · Node {d.environment.node}
            </p>
            <p>
              {r.gpu
                ? size(r.gpu.free + r.gpu.used) + " GPU memory detected."
                : "No GPU reading. Select a CPU-compatible model."}{" "}
              {r.freeMB < 6144
                ? "Use low power and defer training."
                : "Start with manual review of experiments."}
            </p>
            {evidence(d.diagnostics, "Compatible weights and dependencies")}
            {evidence(d.models, "Registered models")}
          </Card>
          <Card title="Setup guide">
            <p>
              Review only the capabilities you want. Existing preferences stay
              in place.
            </p>
            {[
              "Environment|Setup",
              "Personal preferences and language|Memory",
              "Inference model and defaults|Model Manager",
              "Knowledge and project privacy|Knowledge Bases",
              "Tools and task permissions|Task Center",
              "Learning permissions and sources|Learning Center",
              "Model policy and rollback|Intelligence Evolution Center",
              "Maintenance and backup schedule|Autopilot",
              "Run an installation baseline|Intelligence Laboratory",
              "Inspect measured results|Evidence",
            ].map((item, i) => {
              const [title, page] = item.split("|");
              return (
                <div key={item} className="lc-line">
                  <span>
                    {i + 1} · {title}
                  </span>
                  <button
                    onClick={() =>
                      tabs.includes(page!) ? go(page!) : navigate(page!)
                    }
                  >
                    {page} →
                  </button>
                </div>
              );
            })}
          </Card>
        </>
      )}
    </div>
  );
}
