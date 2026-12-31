import React, { useEffect, useState } from "react";
import { api } from "./api";
import "./evolution.css";
type Row = Record<string, any>;
const post = (x: Row) => api("/evolution", "POST", x);
const pct = (x: number) =>
  Number.isFinite(x) ? (100 * x).toFixed(1) + "%" : "—";
const date = (at: number) => new Date(Number(at)).toLocaleString();
const tabs = [
  "Overview",
  "Arena",
  "Analysis",
  "Approvals",
  "Rollouts",
  "History",
  "Settings",
];
const name = (x: string) =>
  x.replace(/([A-Z])/g, " $1").replace(/^./, (x) => x.toUpperCase());
function Detail({ title, value }: { title: string; value: unknown }) {
  return (
    <details>
      <summary>{title}</summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}
function Table({
  heads,
  rows,
}: {
  heads: string[];
  rows: React.ReactNode[][];
}) {
  return (
    <div className="ev-scroll">
      <table>
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((x, j) => (
                <td key={j}>{x}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>No records yet.</p>}
    </div>
  );
}
function Charts({
  candidate: c,
  report,
  against: x,
}: {
  candidate: Row;
  report: Row;
  against: Row;
}) {
  const groups = [
    { group: "Primary", ...x.main },
    { group: "Retention", ...x.retention },
    ...x.groups,
  ];
  const point = (i: number, r: number) => {
    const a = (2 * Math.PI * i) / groups.length;
    return [120 + 90 * r * Math.sin(a), 112 - 90 * r * Math.cos(a)];
  };
  const shape = (v: string) =>
    groups.map((g, i) => point(i, v ? g[v] : 1).join(",")).join(" ");
  const pts = [
    {
      arm: x.ref,
      quality: x.main.before,
      ms: x.main.latency.medianA,
      memory: x.main.peakA,
      result: "reference",
    },
    ...report.candidates,
  ];
  const max = Math.max(...pts.map((p: Row) => p.ms), 1);
  return (
    <>
      <h3>Accuracy and resource use</h3>
      <div className="ev-grid">
        <section>
          <b>Capability rankings</b>
          <svg
            role="img"
            aria-label="Baseline in grey and challenger in teal. Axes follow table order."
            viewBox="0 0 240 230"
          >
            <polygon points={shape("")} fill="#edf3f3" stroke="#bbcfd0" />
            {groups.map((g, i) => (
              <text
                key={i}
                textAnchor="middle"
                x={point(i, 1.13)[0]}
                y={point(i, 1.13)[1]! + 3}
                fontSize="10"
              >
                {i + 1}
              </text>
            ))}
            {["before", "after"].map((v, i) => (
              <polygon
                key={v}
                points={shape(v)}
                fill={i ? "#11a18a40" : "#53668233"}
                stroke={i ? "#087b70" : "#536682"}
                strokeWidth="2"
              />
            ))}
          </svg>
          <small>Grey reference · Teal challenger</small>
        </section>
        <section>
          <b>Resource efficiency</b>
          <svg
            role="img"
            aria-label="Accuracy by median latency"
            viewBox="0 0 240 230"
          >
            <path d="M25 15V195H230" fill="none" stroke="#879999" />
            <text fontSize="10" x="30" y="12">
              100% accuracy
            </text>
            <text fontSize="10" x="30" y="214">
              0 to {max} ms
            </text>
            {pts.map((p: Row) => (
              <circle
                key={p.arm}
                cx={30 + (180 * p.ms) / max}
                cy={190 - 162 * p.quality}
                r={c.arm === p.arm ? 7 : 4}
                fill={report.frontier.includes(p.arm) ? "#087b70" : "#8396a2"}
              >
                <title>
                  Arm {p.arm} · {pct(p.quality)} · {p.ms} ms
                </title>
              </circle>
            ))}
          </svg>
          <small>Teal marks the challenger Pareto frontier</small>
        </section>
      </div>
      <Table
        heads={["Arm", "Quality", "Median", "Peak host RAM", "Decision"]}
        rows={pts.map((p: Row) => [
          p.arm,
          pct(p.quality),
          p.ms + " ms",
          p.memory ? p.memory + " MB" : "—",
          p.result,
        ])}
      />
      <h3>Retention and regression</h3>
      <Table
        heads={[
          "Capability",
          "Families",
          "Before",
          "After",
          "Change",
          "Adjusted interval",
          "Finding",
        ]}
        rows={groups.map((g, i) => [
          i + 1 + " · " + g.group,
          g.n,
          pct(g.before),
          pct(g.after),
          <span className={g.effect < 0 ? "ev-loss" : "ev-delta"}>
            {pct(g.effect)}
          </span>,
          pct(g.lower) + " to " + pct(g.upper),
          g.finding,
        ])}
      />
      <h3>Statistical analysis</h3>
      <p>
        {x.main.wins} {x.main.wins === 1 ? "win" : "wins"} · {x.main.losses}{" "}
        {x.main.losses === 1 ? "loss" : "losses"} · {x.main.ties} ties. Adjusted
        exact p = {x.main.adjusted.toPrecision(4)}. Peak host memory changed
        from {x.main.peakA} to {x.main.peakB} MB.
      </p>
      <Detail title="Confidence limits, bootstrap and latency" value={x} />
    </>
  );
}
export function EvolutionCenter({
  navigate,
}: {
  navigate: (page: string) => void;
}) {
  const [metrics, measure] = useState<Row[]>();
  const [d, set] = useState<Row>(),
    [tab, go] = useState("Overview"),
    [busy, working] = useState(false),
    [error, fail] = useState(""),
    [note, say] = useState(""),
    [selected, pick] = useState(""),
    [view, show] = useState<Row[]>(),
    [arm, select] = useState(0),
    [ref, compare] = useState(0),
    [since, filter] = useState(""),
    [until, end] = useState("");
  const [form, edit] = useState<Row>({
      category: "general",
      mode: "direct",
      objective: "Measure accuracy and retained capabilities",
      cases: 20,
      seed: 42,
      trials: 1,
      seconds: 3600,
      ramMB: 8192,
      maxTokens: 64,
      context: 2048,
      temperature: 0,
    }),
    [extra, add] = useState(""),
    [candidate, target] = useState(""),
    [policy, update] = useState<Row>(),
    [consent, authorize] = useState(false),
    [reason, why] = useState(""),
    [cadence, when] = useState("now"),
    [time, at] = useState(""),
    [hours, period] = useState(24);
  async function refresh() {
    const data = await post({ op: "dashboard" });
    set(data);
    update((p) => p ?? data.policy.settings);
  }
  useEffect(() => {
    refresh().catch((e) => fail(e.message));
  }, []);
  useEffect(() => {
    if (
      !d?.runs.some((r: Row) =>
        ["running", "queued", "shadow", "checking"].includes(r.state),
      )
    )
      return;
    const id = setInterval(() => refresh().catch((e) => fail(e.message)), 4000);
    return () => clearInterval(id);
  }, [d]);
  async function run(value: Row, confirm?: string) {
    if (confirm && !window.confirm(confirm)) return;
    fail("");
    say("");
    working(true);
    try {
      const res = await post({ ...value, confirm: !!confirm });
      if (value.op === "metrics") measure(res);
      if (value.op === "inspect") show(res);
      if (value.op === "start") {
        pick(res.id);
        measure(undefined);
        go("Analysis");
        show(undefined);
        select(0);
        compare(0);
      }
      if (value.op === "policy") {
        authorize(false);
        update(undefined);
        why("");
      }
      say(
        res.stale
          ? "State changed. Review the current version."
          : res.state
            ? "Rollout status · " + res.state
            : "Saved",
      );
      await refresh();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  if (!d || !policy)
    return <div role="status">{error || "Loading evolution history…"}</div>;
  const runs: Row[] = d.runs,
    slots: Row[] = d.slots,
    active = slots.filter((s) => s.generation);
  const r = runs.find((x) => x.id === selected) ?? runs[0],
    c = r?.report?.candidates[arm] ?? r?.report?.candidates[0],
    x = c?.against[ref] ?? c?.against[0];
  const model = (id: string) =>
    d.models.find((m: Row) => m.id === id)?.name ?? id ?? "No default";
  const load = (row: Row, t = "Analysis") => {
    pick(row.id);
    measure(undefined);
    show(undefined);
    select(0);
    compare(0);
    go(t);
  };
  const chooser = (
    <label>
      Competition
      <select
        value={r?.id ?? ""}
        onChange={(e) =>
          load(
            runs.find((x) => x.id === e.target.value)!,
            tab,
          )
        }
      >
        {runs.map((x) => (
          <option key={x.id} value={x.id}>
            {x.spec.category} · {date(x.at)} · {x.state}
          </option>
        ))}
      </select>
    </label>
  );
  const values = (a: string[]) =>
    a.map((v) => (
      <option key={v} value={v}>
        {name(v)}
      </option>
    ));
  const queue = runs.filter((x) =>
    [
      "ready",
      "qualified",
      "approved",
      "shadow_interrupted",
      "deferred",
    ].includes(x.state),
  );
  const listed = runs.filter(
    (v) =>
      (!since || v.at >= Date.parse(since)) &&
      (!until || v.at < Date.parse(until) + 86400000),
  );
  const start = () => {
    try {
      const input: Row = {
        ...form,
        foundation: form.foundation || d.foundation,
        panel: form.panel || undefined,
        challengers: [
          ...(candidate ? [JSON.parse(candidate)] : []),
          ...(extra ? JSON.parse(extra) : []),
        ],
      };
      if (input.references && !Array.isArray(input.references))
        input.references = JSON.parse(input.references);
      void run(
        cadence === "now"
          ? { op: "start", input }
          : {
              op: "schedule",
              input: { comparison: input, cadence, hours },
              at: time ? Date.parse(time) : Date.now(),
            },
      );
    } catch {
      fail("Use JSON arrays of model references.");
    }
  };
  const history = (rows: Row[]) => (
    <Table
      heads={["Category", "Started", "State", "Responses", "Review"]}
      rows={rows.map((v) => [
        v.spec.category,
        date(v.at),
        v.state,
        Math.min(v.completed, v.total) + " / " + v.total,
        <button onClick={() => load(v)}>Open</button>,
      ])}
    />
  );
  return (
    <div className="ev">
      <header>
        <div>
          <small>NEXUS / MODEL GOVERNANCE</small>
          <h1>Intelligence Evolution Center</h1>
          <p>
            {name(d.policy.settings.mode)} · {d.policy.settings.scope} · Policy
            v{d.policy.revision}
          </p>
        </div>
        <button onClick={() => refresh().catch((e) => fail(e.message))}>
          Refresh
        </button>
      </header>
      <div
        role="navigation"
        className="ev-tabs"
        aria-label="Evolution sections"
      >
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              go(t);
              say("");
              fail("");
            }}
          >
            {t}
            {t === "Approvals" && queue.length ? " · " + queue.length : ""}
          </button>
        ))}
      </div>
      {error && (
        <p className="ev-loss" role="alert">
          {error}
        </p>
      )}
      {note && <p role="status">{note}</p>}
      <fieldset disabled={busy}>
        {tab === "Overview" && (
          <>
            <div className="ev-banner">
              <div>
                <small>DEFAULT FOUNDATION</small>
                <h2>{model(d.foundation)}</h2>
                <p>
                  {active.length
                    ? active.length + " scoped configurations registered"
                    : "Standard routing is in effect. No challenger is active."}
                </p>
              </div>
              <button onClick={() => go("Arena")}>New competition →</button>
            </div>
            <div className="ev-grid">
              {[
                [
                  "In progress",
                  runs.filter((v) =>
                    ["queued", "running", "shadow"].includes(v.state),
                  ).length,
                ],
                ["Awaiting review", queue.length],
                ["Rejected", runs.filter((v) => v.state === "rejected").length],
                ["Promotions", d.generations.length],
                [
                  "Rollbacks",
                  d.events.filter((v: Row) => v.kind === "rollback").length,
                ],
              ].map(([k, n]) => (
                <section key={k}>
                  <small>{k}</small>
                  <strong>{n}</strong>
                </section>
              ))}
            </div>
            <h3>Current champions</h3>
            {active.length ? (
              <Table
                heads={["Scope", "Capability", "Generation", "State", "Share"]}
                rows={active.map((s) => [
                  s.scope,
                  s.category,
                  s.generation,
                  s.state,
                  s.stage + "%",
                ])}
              />
            ) : (
              <p>
                General and specialist slots are open. Each needs independent
                evidence and a successful shadow run.
              </p>
            )}
            <h3>Challenger queue</h3>
            <p>
              {d.adapters.length} trained adapters available for screening.
              License, lineage and assessment checks run before entry.
            </p>
            {history(runs.slice(0, 6))}
            <h3>Experiment recommendations</h3>
            {d.events
              .filter((x: Row) => x.kind === "feedback")
              .slice(0, 4)
              .map((x: Row) => (
                <p key={x.id}>
                  {name(x.details.category)} · {x.details.recommendation}{" "}
                  {x.details.diagnosis?.actions.join(" ")}
                </p>
              ))}
            <p>
              Next check ·{" "}
              {d.schedules.some((x: Row) => x.enabled)
                ? date(d.schedules.find((x: Row) => x.enabled).due)
                : "No schedule"}
            </p>
            {!d.events.some((v: Row) => v.kind === "feedback") && (
              <p>
                Collect independent cases for your target capability before a
                final comparison.
              </p>
            )}
            <button onClick={() => navigate("Training Center")}>
              Training Center
            </button>{" "}
            <button onClick={() => navigate("Intelligence Laboratory")}>
              Intelligence Laboratory
            </button>
            <Detail title="Daily briefing" value={d.daily} />
            <Detail title="Last 30 days" value={d.monthly} />
          </>
        )}
        {tab === "Arena" && (
          <>
            <h2>Competition arena</h2>
            <p>
              Compare against the current champion and the foundation on this
              host. Development cases can never authorize rollout.
            </p>
            <div className="ev-grid">
              <label>
                Foundation
                <select
                  value={form.foundation || d.foundation || ""}
                  onChange={(e) =>
                    edit({ ...form, foundation: e.target.value })
                  }
                >
                  <option value="">Choose a model</option>
                  {d.models.map((m: Row) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Challenger
                <select
                  value={candidate}
                  onChange={(e) => target(e.target.value)}
                >
                  <option value="">Choose a challenger</option>
                  {d.adapters.map((a: Row) => (
                    <option
                      key={a.id}
                      value={JSON.stringify({
                        modelId: a.base_model_id,
                        adapterId: a.id,
                      })}
                    >
                      {a.name} · {a.id.slice(-6)}
                    </option>
                  ))}
                  {d.models.map((m: Row) => (
                    <option
                      key={m.id}
                      value={JSON.stringify({ modelId: m.id })}
                    >
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Category
                <select
                  value={form.category}
                  onChange={(e) =>
                    edit({
                      ...form,
                      category: e.target.value,
                      panel: "",
                      mode:
                        e.target.value === "efficiency"
                          ? "efficiency"
                          : "direct",
                    })
                  }
                >
                  {values(d.categories)}
                </select>
              </label>
              <label>
                Mode
                <select
                  value={form.mode}
                  onChange={(e) => edit({ ...form, mode: e.target.value })}
                >
                  {values([
                    "direct",
                    "three",
                    "multiple",
                    "specialist",
                    "efficiency",
                    "retention",
                    "system",
                    "historical",
                    "cross",
                  ])}
                </select>
              </label>
              <label>
                Assessment
                <select
                  value={form.panel || ""}
                  onChange={(e) => edit({ ...form, panel: e.target.value })}
                >
                  <option value="">Development library</option>
                  {d.panels
                    .filter((x: Row) => x.category === form.category)
                    .map((p: Row) => (
                      <option key={p.id} value={p.id}>
                        {p.label} · {p.cases}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Schedule
                <select value={cadence} onChange={(e) => when(e.target.value)}>
                  {values([
                    "now",
                    "training",
                    "daily",
                    "weekly",
                    "monthly",
                    "custom",
                  ])}
                </select>
              </label>
              {cadence !== "now" && (
                <label>
                  First check
                  <input
                    type="datetime-local"
                    value={time}
                    onChange={(e) => at(e.target.value)}
                  />
                </label>
              )}
              {cadence === "custom" && (
                <label>
                  Every (hours)
                  <input
                    type="number"
                    value={hours}
                    onChange={(e) => period(+e.target.value)}
                  />
                </label>
              )}
            </div>
            <label>
              Objective
              <input
                value={form.objective}
                onChange={(e) => edit({ ...form, objective: e.target.value })}
              />
            </label>
            <details>
              <summary>Hardware budget, sampling and additional models</summary>
              <div className="ev-grid">
                {[
                  "cases",
                  "seconds",
                  "ramMB",
                  "seed",
                  "trials",
                  "context",
                  "temperature",
                  "maxTokens",
                ].map((k) => (
                  <label key={k}>
                    {name(k)}
                    <input
                      type="number"
                      value={form[k]}
                      onChange={(e) => edit({ ...form, [k]: +e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <label>
                Additional challengers (JSON)
                <input
                  value={extra}
                  placeholder='[{"modelId":"...","agentId":"..."}]'
                  onChange={(e) => add(e.target.value)}
                />
              </label>
              <label>
                Historical references (JSON)
                <input
                  value={form.references || ""}
                  placeholder='[{"modelId":"...","adapterId":"..."}]'
                  onChange={(e) =>
                    edit({ ...form, references: e.target.value || undefined })
                  }
                />
              </label>
            </details>
            <button className="ev-primary" onClick={start}>
              {cadence === "now" ? "Start comparison" : "Schedule comparison"}
            </button>{" "}
            <button onClick={() => go("Settings")}>
              Review {d.policy.settings.template} policy
            </button>
            <h3>Protected assessments</h3>
            <p>
              Import a reviewed JSON panel for {form.category}. Include separate
              primary, retention and shadow families. A final panel is consumed
              once.
            </p>
            <input
              type="file"
              aria-label="Import sealed panel"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file)
                  try {
                    await run(
                      {
                        op: "seal",
                        items: JSON.parse(await file.text()),
                        category: form.category,
                        label: file.name,
                      },
                      "Seal this panel and exclude its cases from training?",
                    );
                  } catch {
                    fail("Invalid JSON panel.");
                  }
              }}
            />
            {history(runs.slice(0, 4))}
          </>
        )}

        {["Analysis", "Approvals"].includes(tab) && (
          <>
            <h2>
              {tab === "Analysis" ? "Model comparison" : "Approval queue"}
            </h2>
            {tab === "Approvals" && history(queue)}
            {!r ? (
              <p>No comparisons yet. Start one in the arena.</p>
            ) : (
              <>
                {chooser}
                <h3>{r.spec.objective}</h3>
                <p>
                  {r.state} ·{" "}
                  {r.spec.panel ? "Sealed assessment" : "Development only"} ·{" "}
                  {r.completed} responses · Policy v{r.revision}
                </p>
                {r.error && <p role="alert">{r.error}</p>}
                {!r.report && (
                  <>
                    <progress value={r.completed} max={r.total} />
                    <p>
                      Provisional · {r.total - r.completed} remaining{" "}
                      {r.completed && r.state === "running"
                        ? " · about " +
                          Math.ceil(
                            ((Date.now() - r.at) * (r.total - r.completed)) /
                              r.completed /
                              60000,
                          ) +
                          " min"
                        : ""}
                    </p>
                    {["running", "queued", "paused", "interrupted"].includes(
                      r.state,
                    ) &&
                      [
                        ["paused", "interrupted"].includes(r.state)
                          ? "resume"
                          : "pause",
                        "cancel",
                      ].map((action) => (
                        <button
                          key={action}
                          onClick={() =>
                            run({ op: "control", id: r.id, action })
                          }
                        >
                          {name(action)}
                        </button>
                      ))}
                  </>
                )}
                {c && x && (
                  <>
                    <div className="ev-grid">
                      <label>
                        Challenger
                        <select
                          value={arm}
                          onChange={(e) => select(+e.target.value)}
                        >
                          {r.report.candidates.map((v: Row, i: number) => (
                            <option key={i} value={i}>
                              Arm {v.arm} · {v.result}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Reference
                        <select
                          value={ref}
                          onChange={(e) => compare(+e.target.value)}
                        >
                          {c.against.map((v: Row, i: number) => (
                            <option key={i} value={i}>
                              Arm {v.ref} · {model(r.arms[v.ref].ref.modelId)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <p>
                      <b>{c.result}</b> ·{" "}
                      {r.report.recommendation === null
                        ? "Keep current routing."
                        : "Review arm " +
                          r.report.recommendation +
                          " for " +
                          r.spec.category +
                          "."}
                    </p>
                    {x.breaches.map((k: string) => (
                      <p className="ev-loss" key={k}>
                        {k}
                      </p>
                    ))}
                    {x.uncertain.length > 0 && (
                      <details>
                        <summary>
                          Further evidence needed · {x.uncertain.length}{" "}
                          unresolved checks
                        </summary>
                        <ul>
                          {x.uncertain.map((k: string) => (
                            <li key={k}>{k}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {tab === "Analysis" ? (
                      <Charts candidate={c} report={r.report} against={x} />
                    ) : (
                      <>
                        <p>
                          Primary {pct(x.main.effect)} · Retention{" "}
                          {pct(x.retention.effect)} · Median{" "}
                          {x.main.latency.medianB} ms · {x.main.peakB} MB host
                          RAM
                        </p>
                        <h3>Shadow evaluation</h3>
                        <p>
                          {d.events.find(
                            (v: Row) =>
                              v.run === r.id && v.kind === "shadow replay",
                          )?.details.passed
                            ? "Passed isolated replay"
                            : "No passing replay recorded"}
                        </p>
                        <label>
                          Review reason
                          <input
                            value={reason}
                            onChange={(e) => why(e.target.value)}
                          />
                        </label>
                        {[
                          "qualified",
                          "ready",
                          "deferred",
                          "development",
                          "insufficient",
                          "rejected",
                          "shadow_interrupted",
                          "approved",
                        ].includes(r.state) &&
                          [
                            ...([
                              "qualified",
                              "shadow_interrupted",
                              "deferred",
                            ].includes(r.state) &&
                            r.report.recommendation !== null
                              ? ["shadow"]
                              : []),
                            ...(r.state === "ready" ? ["approve"] : []),
                            "more",
                            "specialize",
                            "defer",
                            "reject",
                            "quarantine",
                          ].map((action) => (
                            <button
                              key={action}
                              disabled={reason.trim().length < 3}
                              onClick={() =>
                                run({
                                  op: "review",
                                  id: r.id,
                                  action,
                                  note: reason,
                                })
                              }
                            >
                              {(
                                {
                                  more: "Request more evidence",
                                  specialize: "Request specialist reassessment",
                                  shadow: "Start shadow replay",
                                } as Row
                              )[action] || name(action)}
                            </button>
                          ))}
                        {r.state === "approved" && (
                          <button
                            className="ev-primary"
                            onClick={() =>
                              run(
                                { op: "activate", id: r.id },
                                "Route " +
                                  d.policy.settings.stages[0] +
                                  "% of new " +
                                  r.spec.category +
                                  " conversations in " +
                                  d.policy.settings.scope +
                                  " scope after health checks? Recovery will use the prior generation or " +
                                  model(r.spec.foundation) +
                                  ".",
                              )
                            }
                          >
                            Begin rollout
                          </button>
                        )}
                      </>
                    )}
                  </>
                )}
                <button onClick={() => run({ op: "metrics", id: r.id })}>
                  Resource measurements
                </button>
                {metrics && (
                  <>
                    <Table
                      heads={[
                        "Arm",
                        "Responses",
                        "First token",
                        "P95",
                        "Generation",
                        "Peak RAM",
                      ]}
                      rows={metrics.map((a) => {
                        const m = a.comparison;
                        return [
                          a.arm,
                          m.responses,
                          m.medianFirstTokenMs === null
                            ? "—"
                            : m.medianFirstTokenMs + " ms",
                          m.p95Ms === null ? "—" : m.p95Ms + " ms",
                          m.meanGenerationTokensPerSecond === null
                            ? "—"
                            : m.meanGenerationTokensPerSecond.toFixed(1) +
                              " t/s",
                          m.peakHostMB === null ? "—" : m.peakHostMB + " MB",
                        ];
                      })}
                    />
                    <Detail
                      title="Outcomes and resource samples"
                      value={metrics}
                    />
                  </>
                )}
                <Detail
                  title="Model identities, lineage and environment"
                  value={{
                    arms: r.arms,
                    environment: r.environment,
                    spec: r.spec,
                    hash: r.hash,
                  }}
                />
                {r.report && !r.spec.panel && (
                  <button onClick={() => run({ op: "inspect", id: r.id })}>
                    Inspect blinded examples
                  </button>
                )}
                {view &&
                  view.map((v, i) => (
                    <section key={i}>
                      <b>{v.prompt}</b>
                      <div className="ev-grid">
                        {v.answers.map((a: Row, j: number) => (
                          <p key={j}>
                            {a.answer}
                            <br />
                            <small>
                              {a.ms} ms · score {a.score}
                            </small>
                          </p>
                        ))}
                      </div>
                    </section>
                  ))}
              </>
            )}
          </>
        )}
        {tab === "Rollouts" && (
          <>
            <h2>Deployment rollouts</h2>
            {!slots.length && (
              <p>
                No deployments yet. A qualifying candidate must pass shadow
                evaluation before rollout.
              </p>
            )}
            {slots.map((s) => {
              const g = d.generations.find((x: Row) => x.id === s.generation),
                key = { slot: s.slot, version: s.version };
              return (
                <section key={s.slot}>
                  <h3>
                    {s.category} · {s.state} · {s.scope}
                  </h3>
                  <p>
                    {s.generation ?? "Standard routing"} · {s.stage}% · v
                    {s.version} · {date(s.since)}
                  </p>
                  {g && (
                    <>
                      <p>
                        Recovery target · {g.parent || model(d.foundation)}.
                        Identity and inference will be rechecked.
                      </p>
                      <Detail title="Generation profile" value={g} />
                      {s.state === "canary" && (
                        <button
                          onClick={() =>
                            run(
                              { op: "advance", ...key },
                              "Expand " +
                                s.category +
                                " beyond " +
                                s.stage +
                                "% after checks?",
                            )
                          }
                        >
                          Advance stage
                        </button>
                      )}
                      <button
                        onClick={() =>
                          run(
                            {
                              op: "rollback",
                              ...key,
                              note: "Manual owner recovery",
                            },
                            "Withdraw " +
                              s.category +
                              " in " +
                              s.scope +
                              " now and restore the previous verified configuration?",
                          )
                        }
                      >
                        Roll back now
                      </button>
                      <label>
                        Recovery time
                        <input
                          type="datetime-local"
                          value={time}
                          onChange={(e) => at(e.target.value)}
                        />
                      </label>
                      <button
                        disabled={!time}
                        onClick={() =>
                          run(
                            {
                              op: "rollback",
                              ...key,
                              at: Date.parse(time),
                              note: "Scheduled owner recovery",
                            },
                            "Withdraw " + s.category + " at " + time + "?",
                          )
                        }
                      >
                        Schedule rollback
                      </button>
                      <label>
                        Independent verification source
                        <input
                          value={reason}
                          onChange={(e) => why(e.target.value)}
                        />
                      </label>
                      <Table
                        heads={["Route", "Time", "Signal", "Verify"]}
                        rows={d.health
                          .filter(
                            (h: Row) =>
                              h.generation === s.generation &&
                              h.stage === s.stage,
                          )
                          .map((h: Row) => [
                            h.request,
                            date(h.at),
                            h.kind + " · " + h.ms + " ms",
                            h.kind === "complete" &&
                            !d.health.some(
                              (a: Row) => a.request === "verified-" + h.request,
                            )
                              ? [true, false].map((passed) => (
                                  <button
                                    key={String(passed)}
                                    disabled={reason.trim().length < 3}
                                    onClick={() =>
                                      run(
                                        {
                                          op: "verify",
                                          ...key,
                                          request: h.request,
                                          passed,
                                          note: reason,
                                        },
                                        "Record verified outcome? This may trigger recovery.",
                                      )
                                    }
                                  >
                                    {passed ? "Pass" : "Wrong"}
                                  </button>
                                ))
                              : "—",
                          ])}
                      />
                    </>
                  )}
                </section>
              );
            })}
            <h3>Production monitoring</h3>
            <p>
              Completions measure availability. Only verified passes and errors
              measure quality.
            </p>
            <Table
              heads={[
                "Generation",
                "Days",
                "Scope",
                "Completed",
                "Failures",
                "P95",
                "Verified pass / wrong",
              ]}
              rows={d.windows.map((w: Row) => [
                w.id,
                w.days,
                w.category + " · " + w.stage + "%",
                w.completed,
                w.errors,
                w.p95_ms === null ? "—" : w.p95_ms + " ms",
                w.verified_pass + " / " + w.verified_wrong,
              ])}
            />
            <h3>Rollback center</h3>
            {d.events
              .filter((x: Row) =>
                [
                  "rollback",
                  "health verified",
                  "rollback scheduled",
                  "recovery started",
                ].includes(x.kind),
              )
              .map((x: Row) => (
                <Detail
                  key={x.id}
                  title={date(x.at) + " · " + x.kind}
                  value={x.details}
                />
              ))}
          </>
        )}
        {tab === "History" && (
          <>
            <h2>Generation history</h2>
            <div className="ev-grid">
              <label>
                From
                <input
                  type="date"
                  value={since}
                  onChange={(e) => filter(e.target.value)}
                />
              </label>
              <label>
                Through
                <input
                  type="date"
                  value={until}
                  onChange={(e) => end(e.target.value)}
                />
              </label>
            </div>
            {d.generations
              .filter((g: Row) => listed.some((v) => v.id === g.run))
              .map((g: Row) => (
                <section key={g.id}>
                  {g.parent || model(g.configuration.modelId)} →{" "}
                  {g.configuration.adapterId || "Base"} →{" "}
                  <button
                    onClick={() => load(runs.find((v) => v.id === g.run)!)}
                  >
                    {g.id} · {g.state}
                  </button>
                </section>
              ))}
            <h3>Intelligence trends</h3>
            <p>
              Each bar shows primary accuracy on its own panel. Compare
              compatible generations on fresh cases in the arena.
            </p>
            {listed
              .filter((v) => v.report)
              .map((v) => (
                <button className="ev-bar" key={v.id} onClick={() => load(v)}>
                  {v.spec.category} · {date(v.at)}{" "}
                  <meter value={v.report.candidates[0].quality} max={1} />{" "}
                  {pct(v.report.candidates[0].quality)}
                </button>
              ))}
            {history(listed)}
            <Detail title="Decision and recovery log" value={d.events} />
          </>
        )}
        {tab === "Settings" && (
          <>
            <h2>Promotion policies</h2>
            <p>
              Changes create a new revision. Existing evidence cannot be
              promoted under a different policy.
            </p>
            <div className="ev-grid">
              {["mode", "template"].map((k) => (
                <label key={k}>
                  {name(k)}
                  <select
                    value={policy[k]}
                    onChange={(e) => update({ ...policy, [k]: e.target.value })}
                  >
                    {values(
                      k === "mode"
                        ? ["manual", "recommend", "specialists", "automatic"]
                        : Object.keys(d.templates),
                    )}
                  </select>
                </label>
              ))}
              <label>
                Scope
                <input
                  value={policy.scope}
                  onChange={(e) => update({ ...policy, scope: e.target.value })}
                />
              </label>
            </div>
            <p>
              Use personal, organization, installation or project followed by a
              colon and its ID. Private adapters require personal scope.
            </p>
            <details>
              <summary>Quality, resources and rollout gates</summary>
              <p>
                Rates use fractions. Times use the units in each field. The
                saved gain implies a conservative planning bound of {d.planning}{" "}
                independent pairs at 80% power.
              </p>
              <div className="ev-grid">
                {Object.keys(policy)
                  .filter((k) => typeof policy[k] === "number")
                  .map((k) => (
                    <label key={k}>
                      {name(k)}
                      <input
                        type="number"
                        step="any"
                        value={policy[k]}
                        onChange={(e) =>
                          update({ ...policy, [k]: +e.target.value })
                        }
                      />
                    </label>
                  ))}
              </div>
              <label>
                Stages (%)
                <input
                  defaultValue={policy.stages.join(",")}
                  onBlur={(e) =>
                    update({
                      ...policy,
                      stages: e.target.value.split(",").map(Number),
                    })
                  }
                />
              </label>
              <label>
                Custom quality, latency and memory weights (optional)
                <input
                  defaultValue={policy.weights?.join(",")}
                  onBlur={(e) =>
                    update({
                      ...policy,
                      weights: e.target.value
                        ? e.target.value.split(",").map(Number)
                        : undefined,
                    })
                  }
                />
              </label>
            </details>
            {["automatic", "specialists"].includes(policy.mode) && (
              <>
                <label>
                  Authorized categories
                  <input
                    defaultValue={policy.automaticCategories.join(",")}
                    onChange={(e) =>
                      update({
                        ...policy,
                        automaticCategories: e.target.value
                          .split(",")
                          .map((s) => s.trim()),
                      })
                    }
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => authorize(e.target.checked)}
                  />{" "}
                  Allow automatic rollout after all gates pass
                </label>
              </>
            )}
            <label>
              Reason for change
              <input value={reason} onChange={(e) => why(e.target.value)} />
            </label>
            <button
              className="ev-primary"
              disabled={reason.trim().length < 3}
              onClick={() =>
                run({
                  op: "policy",
                  input: policy,
                  consent,
                  note: reason,
                  version: d.policy.revision,
                })
              }
            >
              Save policy
            </button>
            <h3>Schedules</h3>
            {d.schedules.map((s: Row) => (
              <p key={s.id}>
                {s.spec.cadence} · {date(s.due)} · {s.note}{" "}
                {s.enabled && (
                  <button onClick={() => run({ op: "stop", id: s.id })}>
                    Disable
                  </button>
                )}
              </p>
            ))}
          </>
        )}
      </fieldset>
    </div>
  );
}
