import React, { useState, useEffect } from "react";
import { api, bytes, stream } from "./api";
import "./task-center.css";
type Row = Record<string, any>;
const root = "/assignments",
  date = (x: number) => (x ? new Date(x).toLocaleString() : "—");
const ended = [
  "completed",
  "cancelled",
  "failed",
  "partially completed",
  "expired",
  "archived",
];
const tabs = [
  "Overview",
  "Active",
  "Background",
  "Scheduled",
  "Overnight",
  "Approvals",
  "Information",
  "Completed",
  "Failed",
  "Deliverables",
  "History",
  "Resources",
  "Settings",
];
const labels = [
  "Conversation · chat only",
  "Assisted · confirm the plan",
  "Supervised · low-risk work",
  "Autonomous · scoped execution and recovery",
  "Scheduled · explicit times and limits",
];
let selected = "",
  draft: Row | undefined;
export function openAssignment(id: string, body?: Row) {
  selected = id;
  draft = body;
}
export function AssignmentMode({
  value,
  change,
}: {
  value: string;
  change: (s: string) => void;
}) {
  return (
    <select
      aria-label="Assignment mode"
      value={value}
      onChange={(e) => change(e.target.value)}
    >
      <option value="">Chat</option>
      <option value="now">Run now</option>
      <option value="background">Run in background</option>
      <option value="schedule">Schedule…</option>
      <option value="night">Work overnight</option>
      <option value="repeat">Make recurring…</option>
    </select>
  );
}
export function TaskCard({ id, open }: { id: string; open: () => void }) {
  const [row, set] = useState<Row>(),
    [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    async function update() {
      try {
        const r = await api(root + "/" + id);
        if (live) set(r);
      } catch (e) {
        if (live) fail(String(e));
      }
    }
    void update();
    const timer = setInterval(() => {
      if (!document.hidden) void update();
    }, 4000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id]);
  async function change(op: string) {
    try {
      await api(root + "/" + id + "/control", "POST", { op });
      set(await api(root + "/" + id));
    } catch (e) {
      fail(String(e));
    }
  }
  return (
    <div className="task-card">
      {row && (
        <>
          <b>{row.data.original}</b>
          <p>
            {row.status} · {row.data.stage} ·{" "}
            {row.data.nodes.filter((n: Row) => n.state === "verified").length}/
            {row.data.nodes.length} verified
          </p>
          <small>{date(row.updated_at)}</small>
        </>
      )}
      <div>
        <button onClick={open}>
          Open Task Center{row?.files.length ? " · View results" : ""}
        </button>
        {row &&
          !ended.includes(row.status) &&
          ["pause", "cancel"].map((op) => (
            <button key={op} onClick={() => change(op)}>
              {op}
            </button>
          ))}
      </div>
      {error}
    </div>
  );
}
function FileLinks({ files, task }: { files: Row[]; task?: string }) {
  return (
    <div>
      {files?.map((f) => (
        <a
          key={f.id}
          className="tc-file"
          href={
            "/api/studio/assignments/" + (task ?? f.task_id) + "/files/" + f.id
          }
          download={f.name}
          title={f.sha}
        >
          <strong>↓ &nbsp;{f.name}</strong>
          <small>
            v{f.revision} · {bytes(f.size)}
          </small>
        </a>
      ))}
    </div>
  );
}
const clean = (v: string) => v.trim() || undefined;
function ScheduleFields({ initial = {} }: { initial?: Row }) {
  const [kind, set] = useState(initial.kind ?? "immediate");
  return (
    <div className="tc-grid">
      <label>
        Timing
        <select name="kind" value={kind} onChange={(e) => set(e.target.value)}>
          {[
            ...(initial.kind ? [] : ["immediate", "overnight"]),
            "once",
            "daily",
            "weekly",
            "monthly",
            "interval",
            "cron",
          ].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      {!["immediate", "overnight"].includes(kind) && (
        <>
          {kind === "once" ? (
            <label>
              Start in device time
              <input name="at" type="datetime-local" required />
            </label>
          ) : kind === "interval" ? (
            <label>
              Minutes
              <input
                name="minutes"
                type="number"
                min="1"
                defaultValue={initial.minutes ?? 60}
              />
            </label>
          ) : kind === "cron" ? (
            <label>
              Cron
              <input name="cron" defaultValue={initial.cron ?? "0 7 * * 1-5"} />
            </label>
          ) : (
            <label>
              Local run time
              <input
                name="time"
                type="time"
                defaultValue={initial.time ?? "07:00"}
              />
            </label>
          )}
          {kind === "weekly" && (
            <label>
              Day
              <select name="weekday" defaultValue={initial.weekday ?? 1}>
                {[
                  "Sunday",
                  "Monday",
                  "Tuesday",
                  "Wednesday",
                  "Thursday",
                  "Friday",
                  "Saturday",
                ].map((v, i) => (
                  <option key={v} value={i}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          )}
          {kind === "monthly" && (
            <label>
              Day of month
              <input
                name="day"
                type="number"
                min="1"
                max="31"
                defaultValue={initial.day ?? 1}
              />
            </label>
          )}
          <label>
            Time zone
            <input
              name="zone"
              defaultValue={initial.zone ?? "America/New_York"}
            />
          </label>
          <label>
            Missed runs
            <select name="missed" defaultValue={initial.missed ?? "once"}>
              {["once", "skip", "catch", "review"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Overlap
            <select name="overlap" defaultValue={initial.overlap ?? "queue"}>
              {["queue", "skip", "allow"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
}
function timing(f: FormData) {
  const data: Row = {};
  for (const k of [
    "kind",
    "time",
    "day",
    "zone",
    "weekday",
    "minutes",
    "cron",
    "missed",
    "overlap",
    "at",
  ])
    if (f.get(k))
      data[k] =
        k === "at"
          ? Date.parse(String(f.get(k)))
          : ["day", "weekday", "minutes"].includes(k)
            ? Number(f.get(k))
            : f.get(k);
  return data;
}
function NewTask({
  seed,
  run,
  close,
}: {
  seed: Row;
  run: (s: Row) => void;
  close: () => void;
}) {
  const [error, fail] = useState("");
  return (
    <form
      className="tc-panel"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget),
          get = (k: string) => String(f.get(k) ?? ""),
          schedule = timing(f);
        try {
          const { mode, ...rest } = seed;
          run({
            ...rest,
            ...JSON.parse(get("extra") || "{}"),
            objective: get("objective"),
            memory: !!f.get("memory"),
            model: !!f.get("model"),
            outbox: !!f.get("outbox"),
            query: clean(get("query")),
            client: clean(get("client")),
            level: schedule.kind === "immediate" ? +get("level") : 4,
            priority: schedule.kind === "immediate" ? 3 : 4,
            deadline: get("deadline") ? Date.parse(get("deadline")) : undefined,
            overnight: schedule.kind === "overnight",
            schedule: ["immediate", "overnight"].includes(schedule.kind)
              ? undefined
              : schedule,
          });
        } catch (e) {
          fail(String(e));
        }
      }}
    >
      <h2>New assignment</h2>
      <label>
        What should NEXUS deliver?
        <textarea
          required
          name="objective"
          defaultValue={seed.objective}
          placeholder="Calculate 215 * 18 and prepare a PDF report"
          minLength={3}
        />
      </label>
      <ScheduleFields
        initial={{
          kind:
            seed.mode === "repeat"
              ? "weekly"
              : seed.mode === "schedule"
                ? "once"
                : undefined,
        }}
      />
      <div className="tc-grid">
        <label>
          Immediate autonomy
          <select name="level" defaultValue="2">
            {labels.slice(1, 4).map((v, i) => (
              <option key={v} value={i + 1}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Deadline in device time
          <input type="datetime-local" name="deadline" />
        </label>
        <label>
          Public search query
          <input name="query" placeholder="Requires approval" />
        </label>
        <label>
          Folder inventory
          <select name="client">
            <option value="">Server only</option>
            <option value="desktop">Desktop</option>
            <option value="vscode">VS Code</option>
          </select>
        </label>
      </div>
      <div className="tc-flex">
        {["memory", "model", "outbox"].map((k, i) => (
          <label key={k}>
            <input type="checkbox" name={k} defaultChecked={!i} />{" "}
            {
              [
                "Apply preferences",
                "Local model recommendation",
                "Private outbox copy",
              ][i]
            }
          </label>
        ))}
      </div>
      <details>
        <summary>Input IDs, projects and limits</summary>
        <p>
          Use Studio chat to include attached files. For a saved project, enter
          its projectId and repository ID as JSON. You can also supply depends,
          formats and runtime.
        </p>
        <textarea
          name="extra"
          placeholder={'{"formats":["xlsx"],"runtime":600}'}
        />
      </details>
      <p>
        Scheduled work uses level 4. The server must be running. External
        actions stay subject to approval.
      </p>
      {error}
      <button className="primary">Create assignment</button>{" "}
      <button type="button" onClick={close}>
        Discard
      </button>
    </form>
  );
}
function Policy({ value, save }: { value: Row; save: (s: Row) => void }) {
  const [r, set] = useState(value),
    [project, pick] = useState(""),
    [message, note] = useState("");
  const edit = (x: Row, night = false) =>
    set(night ? { ...r, night: { ...r.night, ...x } } : { ...r, ...x });
  return (
    <div className="tc-panel">
      <h2>Execution policy</h2>
      <div className="tc-flex">
        <input
          placeholder="Project ID · blank for personal"
          aria-label="Policy scope"
          value={project}
          onChange={(e) => pick(e.target.value)}
        />
        <button
          onClick={() =>
            api(root + "/settings", "POST", { project: project || undefined })
              .then(set)
              .catch((e) => note(String(e)))
          }
        >
          Load policy
        </button>
      </div>
      <div className="tc-grid">
        <label>
          Maximum autonomy
          <select
            value={r.level}
            onChange={(e) => edit({ level: +e.target.value })}
          >
            {labels.map((v, i) => (
              <option key={v} value={i}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Timezone
          <input
            value={r.zone}
            onChange={(e) => edit({ zone: e.target.value })}
          />
        </label>
        {Object.keys(r)
          .filter((k) => typeof r[k] === "number" && k !== "level")
          .map((k) => (
            <label key={k}>
              {k}
              <input
                type="number"
                value={r[k]}
                onChange={(e) => edit({ [k]: +e.target.value })}
              />
            </label>
          ))}
      </div>
      <h3>Overnight work</h3>
      <div className="tc-grid">
        {[
          "start",
          "end",
          "brief",
          "cpu",
          "ramMB",
          "gpu",
          "diskMB",
          "modelSeconds",
        ].map((k, i) => (
          <label key={k}>
            {k === "brief" ? "Morning briefing" : k}
            <input
              type={i < 3 ? "time" : "number"}
              value={r.night[k] ?? ""}
              onChange={(e) =>
                edit(
                  { [k]: i < 3 ? e.target.value || null : +e.target.value },
                  true,
                )
              }
            />
          </label>
        ))}
        <label>
          Window ends
          <select
            value={r.night.after}
            onChange={(e) => edit({ after: e.target.value }, true)}
          >
            <option value="finish">Finish current step</option>
            <option value="checkpoint">Checkpoint and pause</option>
            <option value="daytime">Continue in daytime</option>
          </select>
        </label>
      </div>
      <label>
        Allowed overnight tools
        <input
          value={r.night.tools.join(",")}
          onChange={(e) => edit({ tools: e.target.value.split(",") }, true)}
        />
      </label>
      <label>
        Overnight projects · comma-separated IDs
        <input
          value={r.night.projects?.join(",") ?? ""}
          onChange={(e) =>
            edit(
              {
                projects: e.target.value
                  ? e.target.value.split(",")
                  : undefined,
              },
              true,
            )
          }
        />
      </label>
      <label>
        Tool limits · JSON with levels 0–4
        <input
          id="task-limits"
          defaultValue={JSON.stringify(r.limits)}
          placeholder='{"research":0}'
        />
      </label>
      <p>
        CPU and GPU percentages are targets. Memory and disk limits use MB.
        Archived files expire after keepDays.
      </p>
      <button
        className="primary"
        onClick={() => {
          try {
            save({
              policy: {
                ...r,
                limits: JSON.parse(
                  (document.getElementById("task-limits") as HTMLInputElement)
                    .value,
                ),
              },
              project: project || undefined,
            });
          } catch (e) {
            note(String(e));
          }
        }}
      >
        Save policy
      </button>
      {message}
    </div>
  );
}

export function TaskCenter() {
  const [id, pick] = useState(selected),
    [seed, newTask] = useState(draft),
    [tab, show] = useState("Overview"),
    [data, set] = useState<Row>(),
    [row, detail] = useState<Row>(),
    [error, fail] = useState(""),
    [notice, note] = useState(""),
    [rev, refresh] = useState(0),
    [busy, lock] = useState(false);
  useEffect(() => {
    draft = undefined;
    selected = "";
  }, []);
  useEffect(() => {
    const ctl = new AbortController(),
      signal = ctl.signal;
    let inflight = false;
    async function load() {
      if (inflight) return;
      inflight = true;
      try {
        const overview = await api(root, "GET", undefined, signal);
        if (!signal.aborted) set(overview);
        if (id) {
          const task = await api(root + "/" + id, "GET", undefined, signal);
          if (!signal.aborted) detail(task);
        }
      } catch (e) {
        if (!signal.aborted) fail(String(e));
      } finally {
        inflight = false;
      }
    }
    async function watch() {
      await load();
      while (!signal.aborted) {
        try {
          await stream(root + "/watch", {}, signal, () => void load());
        } catch {
          if (!signal.aborted)
            await new Promise((resolve) => setTimeout(resolve, 3000));
        }
      }
    }
    void watch();
    return () => ctl.abort();
  }, [id, rev]);
  function open(key: string) {
    detail(undefined);
    pick(key);
    fail("");
    note("");
    newTask(undefined);
  }
  async function call(path: string, body: Row, then?: (v: Row) => void) {
    if (busy) return;
    lock(true);
    fail("");
    note("");
    try {
      const r = await api(root + path, "POST", body);
      then?.(r);
      refresh((n) => n + 1);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const act = (op: string, values: Row = {}) =>
    call(
      "/" + id + "/control",
      { op, revision: row?.data.revision, ...values },
      (r) => {
        if (r.token)
          note(
            (op === "pair"
              ? "Share a folder inventory once. In VS Code or desktop enter /pair "
              : "Private controls expire in 10 minutes. In VS Code or desktop replace status with pause, resume or cancel as needed. Enter /assignment status ") +
              r.id +
              "." +
              r.token,
          );
        else if (op === "candidate")
          note("Reviewed example recorded. No model training was started.");
        else if (op === "duplicate") open(r.id);
        else if (r.data) detail(r);
      },
    );
  const tasks: Row[] = data?.tasks ?? [],
    active = tasks.filter((x) => !ended.includes(x.status)),
    scheduled: Row[] = data?.series ?? [],
    res = data?.resources;
  const lists: Row = {
    Active: active,
    Background: active.filter((t) => t.priority >= 3),
    Overnight: tasks.filter((t) => t.overnight),
    Approvals: tasks.filter((t) => t.status === "waiting for approval"),
    Information: tasks.filter((t) =>
      ["waiting for information", "waiting for client"].includes(t.status),
    ),
    Completed: tasks.filter((t) => t.status === "completed"),
    Failed: tasks.filter((t) =>
      ["failed", "expired", "partially completed"].includes(t.status),
    ),
    Overview: tasks.slice(0, 12),
  };
  const d = row?.data,
    done = ended.includes(row?.status),
    brief = data?.briefing;
  return (
    <section className="tc">
      <header>
        <div>
          <small>NEXUS &nbsp; / &nbsp; AUTOMATION</small>
          <h1>Task Center</h1>
        </div>
        <button
          className="primary"
          onClick={() => {
            open("");
            newTask({});
          }}
        >
          ＋ New assignment
        </button>
      </header>
      <nav>
        {tabs.map((k) => (
          <button
            key={k}
            aria-pressed={k === tab && !seed && !id}
            onClick={() => {
              show(k);
              open("");
            }}
          >
            {k}
            {k === "Approvals" && lists.Approvals.length
              ? " · " + lists.Approvals.length
              : ""}
          </button>
        ))}
      </nav>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data ? (
        <p>Connecting to the server…</p>
      ) : seed ? (
        <NewTask
          seed={seed}
          close={() => newTask(undefined)}
          run={(s) =>
            call("", s, (r) => {
              open(r.status === "scheduled" ? "" : r.id);
              if (r.status === "scheduled") show("Scheduled");
            })
          }
        />
      ) : id ? (
        !row ? (
          <p>Opening assignment…</p>
        ) : (
          <>
            <button onClick={() => open("")}>← Back to {tab}</button>
            <div className="tc-panel">
              <small>
                {row.status} · P{row.priority} · Plan v{d.revision}
              </small>
              <h2>{d.original}</h2>
              {d.spec.objective !== d.original && <p>{d.spec.objective}</p>}
              <p>{d.outcome ?? d.issue ?? d.stage}</p>
              {d.risk && <p role="alert">{d.risk}</p>}
              <small>
                {d.nodes.filter((n: Row) => n.state === "verified").length} of{" "}
                {d.nodes.length} verified · {(d.used / 1000).toFixed(1)} s
                execution · Deadline {date(row.deadline)} · {d.estimate}
              </small>
              <div className="tc-flex">
                {[
                  ...(done
                    ? []
                    : [
                        row.status === "draft"
                          ? "start"
                          : row.status === "paused"
                            ? "resume"
                            : "pause",
                        "cancel",
                      ]),
                  ...(["failed", "expired", "partially completed"].includes(
                    row.status,
                  )
                    ? ["retry"]
                    : []),
                  ...(done && row.status !== "archived" ? ["archive"] : []),
                  "duplicate",
                  ...(done ? [] : ["link", "unlink"]),
                  ...(row.status === "waiting for client" ? ["pair"] : []),
                ].map((k) => (
                  <button key={k} disabled={busy} onClick={() => act(k)}>
                    {k === "link"
                      ? "Link client"
                      : k === "unlink"
                        ? "Revoke link"
                        : k === "pair"
                          ? "Pair folder"
                          : k}
                  </button>
                ))}
                <a
                  download={"execution-" + id + ".json"}
                  href={
                    "data:application/json;charset=utf-8," +
                    encodeURIComponent(JSON.stringify(row, null, 2))
                  }
                >
                  Export execution report
                </a>
              </div>
              {Object.entries(d.approvals as Record<string, Row>).map(
                ([key, a]) => (
                  <article key={a.hash}>
                    <b>
                      {a.action} · {a.status}
                    </b>
                    <p>
                      {a.reason} · {a.target} · {a.effect} · Expires{" "}
                      {date(a.expires)}
                    </p>
                    <pre>{a.input}</pre>
                    {!done &&
                      (a.status === "pending"
                        ? ["approve", "reject"]
                        : a.status === "approved"
                          ? ["revoke"]
                          : []
                      ).map((k) => (
                        <button
                          disabled={busy}
                          key={k}
                          onClick={() => act(k, { node: key, hash: a.hash })}
                        >
                          {k}
                        </button>
                      ))}
                  </article>
                ),
              )}
              {(!done ||
                ["failed", "expired", "partially completed"].includes(
                  row.status,
                )) && (
                <details>
                  <summary>
                    Change instructions, inputs, priority or deadline
                  </summary>
                  <form
                    key={d.revision}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      try {
                        act("amend", {
                          instruction: clean(String(f.get("instruction"))),
                          changes: {
                            priority: Number(f.get("priority")),
                            ...(f.get("deadline")
                              ? {
                                  deadline: Date.parse(
                                    String(f.get("deadline")),
                                  ),
                                }
                              : {}),
                            ...JSON.parse(String(f.get("changes") || "{}")),
                          },
                          clearDeadline: !!f.get("clear"),
                        });
                      } catch (e) {
                        fail(String(e));
                      }
                    }}
                  >
                    <textarea
                      name="instruction"
                      placeholder="Add a requirement"
                    />
                    <div className="tc-grid">
                      <label>
                        Priority
                        <input
                          type="number"
                          min="1"
                          max="5"
                          defaultValue={row.priority}
                          name="priority"
                        />
                      </label>
                      <label>
                        Deadline
                        <input type="datetime-local" name="deadline" />
                      </label>
                      <label>
                        <input type="checkbox" name="clear" /> Clear deadline
                      </label>
                    </div>
                    <input
                      name="changes"
                      placeholder={
                        '{"files":["attachment ID"], "formats":["xlsx"]}'
                      }
                    />
                    <button>Update plan</button>
                  </form>
                </details>
              )}
            </div>
            <div className="tc-columns">
              <div className="tc-panel">
                <h2>Execution plan</h2>
                {d.nodes.map((n: Row) => (
                  <details key={n.id}>
                    <summary>
                      {n.state === "verified"
                        ? "✓"
                        : n.state === "running"
                          ? "●"
                          : "○"}{" "}
                      &nbsp;{n.objective} · {n.state}
                    </summary>
                    <p>
                      {n.role} · {n.tool} · {n.environment} · {n.ms ?? 0} ms ·{" "}
                      {n.tries} attempts
                    </p>
                    {n.error && <p>{n.error}</p>}
                    <p>{n.result?.check ?? n.check}</p>
                    <pre>{n.result?.text}</pre>
                  </details>
                ))}
                <details>
                  <summary>Execution history</summary>
                  {row.events.map((e: Row) => (
                    <p key={e.seq}>
                      {date(e.at)} · {e.event} {e.detail.node}
                    </p>
                  ))}
                </details>
              </div>
              <div className="tc-panel">
                <h2>Deliverables</h2>
                <FileLinks task={id} files={row.files} />
                <pre>
                  {d.nodes.find((n: Row) => n.tool === "report")?.result?.text}
                </pre>
                <small>Assignment {id}</small>
                {done && (
                  <details>
                    <summary>Review and feedback</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        act("feedback", {
                          instruction: new FormData(e.currentTarget).get(
                            "feedback",
                          ),
                        });
                      }}
                    >
                      <textarea
                        name="feedback"
                        defaultValue={d.feedback}
                        required
                        maxLength={2000}
                        placeholder="What should change next time?"
                      />
                      <button>Save feedback</button>
                    </form>
                    {row.status === "completed" &&
                      d.nodes.some((n: Row) => n.tool === "calculate") && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const fields = new FormData(e.currentTarget);
                            act("candidate", {
                              memoryId: fields.get("memoryId"),
                              wrong: Number(fields.get("wrong")),
                              synthetic: true,
                            });
                          }}
                        >
                          <h3>Review an arithmetic correction</h3>
                          <label>
                            Eligible Phase 4 lesson ID
                            <input required name="memoryId" />
                          </label>
                          <label>
                            Original wrong result
                            <input
                              required
                              type="number"
                              step="any"
                              name="wrong"
                            />
                          </label>
                          <label>
                            <input required type="checkbox" /> This arithmetic
                            is synthetic. I authorize a reviewed example under
                            my learning settings.
                          </label>
                          <button>Submit correction</button>
                        </form>
                      )}
                  </details>
                )}
                {row.children.map((child: Row) => (
                  <button key={child.id} onClick={() => open(child.id)}>
                    {child.objective} · {child.status}
                  </button>
                ))}
              </div>
            </div>
          </>
        )
      ) : (
        <>
          {tab === "Settings" ? (
            <Policy
              value={data.settings}
              save={(v) => call("/settings", v, () => note("Policy saved."))}
            />
          ) : tab === "Scheduled" ? (
            <div className="tc-panel">
              <h2>Schedules</h2>
              {!scheduled.length && "No schedules yet."}
              {scheduled.map((s) => (
                <article key={s.id}>
                  <b>{s.spec.objective}</b>
                  <p>
                    {s.config.kind} · {s.state} ·{" "}
                    {s.state === "active"
                      ? "Next " + date(s.next_at)
                      : s.config.zone}
                  </p>
                  {!["cancelled", "finished"].includes(s.state) && (
                    <>
                      {[
                        s.state === "active" ? "pause" : "resume",
                        "cancel",
                      ].map((k) => (
                        <button
                          key={k}
                          onClick={() => call("/series/" + s.id, { op: k })}
                        >
                          {k}
                        </button>
                      ))}
                      <details>
                        <summary>Edit schedule</summary>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void call("/series/" + s.id, {
                              op: "edit",
                              schedule: timing(new FormData(e.currentTarget)),
                            });
                          }}
                        >
                          <ScheduleFields initial={s.config} />
                          <button>Save timing</button>
                        </form>
                      </details>
                    </>
                  )}
                </article>
              ))}
            </div>
          ) : tab === "Deliverables" ? (
            <div className="tc-panel">
              <h2>Verified files</h2>
              <FileLinks files={data.artifacts} />
            </div>
          ) : (
            <>
              {["Overview", "Resources"].includes(tab) && (
                <>
                  <div className="tc-stats">
                    {[
                      ["Active", active.length],
                      [
                        "Queued",
                        active.filter((t) => t.status === "queued").length,
                      ],
                      ["Completed", lists.Completed.length],
                      ["Failed", lists.Failed.length],
                      ["Approvals", lists.Approvals.length],
                      ["Files", data.artifacts.length],
                    ].map(([label, v]) => (
                      <article key={label}>
                        <small>{label}</small>
                        <strong>{v}</strong>
                      </article>
                    ))}
                  </div>
                  <div className="tc-strip">
                    <b>● &nbsp; Server online</b> &nbsp; {res.active} executing
                    · CPU {res.cpu}% · {bytes(res.freeMB * 1048576)} free memory
                    · {bytes(res.diskMB * 1048576)} free disk ·{" "}
                    {scheduled.find((s) => s.state === "active")
                      ? "Next run " +
                        date(
                          scheduled.find((s) => s.state === "active")!.next_at,
                        )
                      : "No upcoming runs"}
                  </div>
                </>
              )}
              {tab === "Resources" ? (
                <div className="tc-panel">
                  <h2>Server resources</h2>
                  <pre>{JSON.stringify(res, null, 2)}</pre>
                </div>
              ) : (
                <>
                  {["Overnight", "Overview"].includes(tab) && brief && (
                    <details className="tc-panel">
                      <summary>
                        Morning briefing · {date(brief.at)} ·{" "}
                        {brief.tasks.length} assignments · {brief.files.length}{" "}
                        files
                      </summary>
                      {brief.tasks.map((t: Row) => (
                        <article key={t.id}>
                          <button onClick={() => open(t.id)}>
                            {t.objective}
                          </button>
                          <p>
                            {t.status} · {t.outcome ?? t.issue ?? t.stage}
                          </p>
                          {t.findings}
                        </article>
                      ))}
                      <FileLinks files={brief.files} />
                      <p>{brief.candidates} reviewed candidates</p>
                      {brief.academy?.map((v:Row,i:number)=><article key={i}><strong>Academy · {v.lab}</strong><p>{v.correct} correct across {v.attempted} submissions in 24 hours · {v.approved} approved examples · {v.ms} ms inference</p><small>{v.stage}</small></article>)}
                      {brief.learning && (
                        <article>
                          <strong>
                            Learning review · {date(brief.learning.at)}
                          </strong>
                          <p>
                            {brief.learning.counts.failed} verified failures ·{" "}
                            {brief.learning.counts.validated} validated
                            corrections · {brief.learning.active} supported
                            weaknesses · {brief.learning.counts.pending} pending
                            checks
                          </p>
                          <p>
                            {brief.learning.priority ??
                              "No supported priority yet"}
                          </p>
                          <p>
                            {brief.learning.cause} {brief.learning.gap}{" "}
                            {brief.learning.strategy}
                          </p>
                          <p>
                            No model training or measured improvement claimed.
                          </p>
                        </article>
                      )}
                      {brief.events.map((e: Row, i: number) => (
                        <p key={i}>{e.event}</p>
                      ))}
                      {brief.upcoming.map((e: Row) => (
                        <p key={e.id}>
                          {date(e.next_at)} · {e.objective}
                        </p>
                      ))}
                    </details>
                  )}
                  {tab === "Overnight" && (
                    <p>
                      Keep the server on. Your window runs from{" "}
                      {data.settings.night.start} to {data.settings.night.end}{" "}
                      in {data.settings.zone}. Edit it in Settings.
                    </p>
                  )}
                  <section className="tc-panel">
                    <h2>{tab === "Overview" ? "Recent assignments" : tab}</h2>
                    {!(lists[tab] ?? tasks).length && (
                      <p>
                        No assignments here yet. Start one in chat or choose New
                        assignment.
                      </p>
                    )}
                    {(lists[tab] ?? tasks).map((t: Row) => (
                      <button
                        className="tc-line"
                        key={t.id}
                        onClick={() => open(t.id)}
                      >
                        <span>
                          <strong>{t.objective}</strong>
                          <small>
                            {t.issue ?? t.stage} · {date(t.updated_at)}
                          </small>
                        </span>
                        <span>
                          {t.done}/{t.total} verified
                        </span>
                        <b>{t.status} ›</b>
                      </button>
                    ))}
                  </section>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
