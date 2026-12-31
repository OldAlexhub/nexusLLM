import { useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import type { Laboratory as Service } from "../../server/src/modules/evaluation/lab";
import type { Item } from "../../server/src/modules/evaluation/definition";
import type {
  Measurement as M,
  Protocol,
} from "../../server/src/modules/evaluation/protocol";
import {
  latest,
  paired,
  summarize,
} from "../../server/src/modules/evaluation/statistics";
import {
  classify,
  weaknesses,
} from "../../server/src/modules/evaluation/weaknesses";
import "./laboratory.css";
type Detail = Awaited<ReturnType<Service["detail"]>>;
type History = Awaited<ReturnType<Service["list"]>>;
type Inventory = Awaited<ReturnType<Service["inventory"]>>;
type Option = { id: string; name: string; base_model_id?: string };
type Options = Inventory & {
  models: Option[];
  agents: Option[];
  adapters: Option[];
};
type Settings = Pick<
  Protocol,
  | "trials"
  | "seed"
  | "concurrency"
  | "timeoutMs"
  | "interactivePriority"
  | "ramLimitMB"
>;
const url = "/evaluation/lab",
  tabs = [
    "Overview",
    "Run Evaluation",
    "Benchmark Library",
    "Model Comparison",
    "Capability Analysis",
    "Weakness Analysis",
    "Evaluation History",
    "Individual Results",
    "Settings",
  ];
const pct = (v: number | null) =>
  v == null ? "—" : (100 * v).toFixed(1).replace(/\.0$/, "") + "%";
const num = (v: number | null, unit = "") =>
  v == null
    ? "—"
    : v.toLocaleString(undefined, { maximumFractionDigits: 1 }) + unit;
const date = (s: string) => new Date(s).toLocaleString();
const unique = (xs: string[]) => Array.from(new Set(xs));
const json = (obj: unknown) => JSON.stringify(obj, null, 2);
const active = (s?: string) => s === "running" || s === "queued";
function save(name: string, text: string) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function Pick({
  title,
  value,
  items,
  on,
  all,
}: {
  title: string;
  value: string;
  items: (Option | string)[];
  on: (s: string) => void;
  all?: string;
}) {
  return (
    <label>
      {title}
      <select value={value} onChange={(e) => on(e.target.value)}>
        {all && <option value="">{all}</option>}
        {items.map((i) =>
          typeof i === "string" ? (
            <option key={i}>{i}</option>
          ) : (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ),
        )}
      </select>
    </label>
  );
}
function Field({
  title,
  v,
  on,
  min = 1,
  max = 600000,
  step = 1,
}: {
  title: string;
  v?: number;
  on: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label>
      {title}
      <input
        type="number"
        value={v ?? ""}
        min={min}
        max={max}
        step={step}
        placeholder="Auto"
        onChange={(e) =>
          on(e.target.value === "" ? NaN : Number(e.target.value))
        }
      />
    </label>
  );
}
function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="lcard">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
function Tuning({
  settings: s,
  set,
}: {
  settings: Settings;
  set: (v: Settings) => void;
}) {
  return (
    <div className="lfields">
      <Field
        title="Trials"
        v={s.trials}
        max={20}
        on={(trials) => set({ ...s, trials })}
      />
      <Field
        title="Seed"
        min={0}
        max={2147483600}
        v={s.seed}
        on={(seed) => set({ ...s, seed })}
      />
      <Field
        title="Concurrent cases"
        max={4}
        v={s.concurrency}
        on={(concurrency) => set({ ...s, concurrency })}
      />
      <Field
        title="Deadline cap (ms)"
        min={1000}
        v={s.timeoutMs}
        on={(n) => set({ ...s, timeoutMs: n || undefined })}
      />
      <Field
        title="Worker cap (MiB)"
        v={s.ramLimitMB}
        on={(n) => set({ ...s, ramLimitMB: n || undefined })}
      />
      <label className="lcheck">
        <input
          type="checkbox"
          checked={s.interactivePriority}
          onChange={(e) => set({ ...s, interactivePriority: e.target.checked })}
        />
        Prioritize chat
      </label>
    </div>
  );
}
function Radar({ values }: { values: [string, number][] }) {
  const point = (i: number, f: number) => [
    152 + 104 * f * Math.sin((i * Math.PI * 2) / values.length),
    133 - 104 * f * Math.cos((i * Math.PI * 2) / values.length),
  ];
  const poly = (scale?: number) =>
    values.map(([, v], i) => point(i, scale ?? v).join(",")).join(" ");
  if (values.length < 3) return <p>Radar needs three scored categories.</p>;
  return (
    <svg
      className="lradar"
      viewBox="0 0 304 268"
      role="img"
      aria-label="Category accuracy radar"
    >
      {[1, 0.75, 0.5, 0.25].map((f) => (
        <polygon key={f} points={poly(f)} fill="#e7f5f0" stroke="#bedad3" />
      ))}
      {values.map(([k, v], i) => (
        <g key={k}>
          <title>{k + " " + pct(v)}</title>
          <line
            x1="152"
            y1="133"
            x2={point(i, 1)[0]}
            y2={point(i, 1)[1]}
            stroke="#bedad3"
          />
          <text
            textAnchor="middle"
            x={point(i, 1.15)[0]}
            y={point(i, 1.15)[1]! + 5}
          >
            {i + 1}
          </text>
        </g>
      ))}
      <polygon
        points={poly()}
        stroke="#097566"
        strokeWidth="2.5"
        fill="#18aa8b66"
      />
      {values.map(([k, v], i) => (
        <circle
          key={k}
          cx={point(i, v)[0]}
          cy={point(i, v)[1]}
          fill="#097566"
          r="3"
        >
          <title>{k + " " + pct(v)}</title>
        </circle>
      ))}
    </svg>
  );
}
const metricLabels: Record<string, string> = {
  total: "Latest attempts",
  attempts: "All attempts",
  n: "Scored trials",
  uniqueCases: "Unique cases",
  accuracy: "Full credit",
  ci: "95% interval",
  families: "Scored families",
  credit: "Mean credit",
  precision: "Abstention precision",
  recall: "Abstention recall",
  f1: "Abstention F1",
  positives: "Required abstentions",
  predicted: "Predicted abstentions",
  unsupported: "Unsupported claim rate",
  hallucination: "Hallucination proxy",
  assessable: "Assessable claims",
  citations: "Citation accuracy",
  citationN: "Citations checked",
  adherence: "Format adherence",
  adherenceN: "Formats checked",
  completion: "Response completion",
  first: "First-attempt success",
  firstN: "First attempts scored",
  recovered: "Recovery success",
  retryN: "Retried trials",
  brier: "Confidence Brier score",
  latency: "Mean response · ms",
  latencyN: "Timed responses",
  median: "Median · ms",
  p95: "P95 · ms",
  ttft: "First token · ms",
  generation: "Generation · tok/s",
  prompt: "Prompt · tok/s",
  load: "Cold load · ms",
  peakRam: "Peak RAM · MiB",
  peakVram: "Peak VRAM · MiB",
  cpu: "Host CPU · %",
  gpu: "GPU · %",
  timeout: "Timeout rate",
  tool: "Tool · ms",
  verify: "Verification · ms",
  elapsed: "Full attempt · ms",
};
type Dot = { x: number; y: number; label: string; click: () => void };
function Plot({ dots, line = false }: { dots: Dot[]; line?: boolean }) {
  if (!dots.length) return <p>No matching measurements.</p>;
  const max = Math.max(1, ...dots.map((d) => d.x));
  const x = (i: number) => 42 + (310 * dots[i]!.x) / max,
    y = (i: number) => 152 - 132 * dots[i]!.y;
  return (
    <>
      <svg
        viewBox="0 0 384 180"
        className="lplot"
        aria-label={line ? "Historical accuracy" : "Accuracy versus latency"}
      >
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line
              x1="42"
              x2="355"
              y1={152 - 132 * v}
              y2={152 - 132 * v}
              stroke="#d6e5e1"
            />
            <text x="0" y={156 - 132 * v}>
              {pct(v)}
            </text>
          </g>
        ))}
        {line && (
          <polyline
            fill="none"
            stroke="#148577"
            strokeWidth="2"
            points={dots.map((d, i) => x(i) + "," + y(i)).join(" ")}
          />
        )}
        {dots.map((d, i) => (
          <circle
            key={i}
            cx={x(i)}
            cy={y(i)}
            r="6"
            fill={["#138476", "#a46323", "#5456ad"][i % 3]}
            onClick={d.click}
            role="button"
            aria-label={d.label}
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && d.click()}
          >
            <title>{d.label}</title>
          </circle>
        ))}
        <text x="42" y="176">
          {line ? "Earlier" : "0 ms"}
        </text>
        <text textAnchor="end" x="355" y="176">
          {line ? "Latest" : num(max, " ms")}
        </text>
      </svg>
    </>
  );
}
function Bar({
  label,
  value,
  on,
  color,
}: {
  label: string;
  value: number | null;
  on: () => void;
  color?: string;
}) {
  return (
    <button type="button" className="lbar" onClick={on}>
      <span>{label}</span>
      <i>
        <b style={{ width: pct(value ?? 0), background: color }} />
      </i>
      <strong>{pct(value)}</strong>
    </button>
  );
}
const defaultTarget = (m?: Option): Protocol["targets"][number] => ({
  mode: "raw",
  label: m?.name ?? "",
  modelId: m?.id,
  temperature: 0,
  topP: 1,
  maxTokens: 128,
  tools: [],
  personalMemory: false,
  support: "",
});
const initial: Settings = {
  seed: 42,
  concurrency: 1,
  trials: 1,
  interactivePriority: true,
};
const template = {
  id: "my-case-1",
  version: 1,
  category: "Operations",
  subcategory: "Capacity",
  difficulty: "beginner",
  capabilities: ["Arithmetic"],
  method: "number",
  prompt: "How many seats remain? Return a number.",
  context: "The bus has 30 seats and 12 seated passengers.",
  expected: "18",
  provenance: "Original capacity exercise",
  timeoutMs: 60000,
  scoring: "Full credit for the correct number",
  partition: "development",
  dependencies: [],
  archived: false,
};
export function Laboratory() {
  const [tab, go] = useState(0),
    [options, setOptions] = useState<Options>(),
    [history, setHistory] = useState<History>([]),
    [run, setRun] = useState<Detail>(),
    [target, focus] = useState(0),
    [baseline, setBase] = useState<Detail>(),
    [baseTarget, focusBase] = useState(0);
  const [error, err] = useState(""),
    [notice, tell] = useState(""),
    [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState("quick"),
    [targets, configure] = useState<Protocol["targets"]>([]);
  const [settings, tune] = useState<Settings>(() => {
    try {
      return (
        JSON.parse(localStorage.getItem("lab-settings") || "null") ?? initial
      );
    } catch {
      return initial;
    }
  });
  const [pack, pick] = useState("core"),
    [items, setItems] = useState<Item[]>([]),
    [chosen, choose] = useState<string[]>([]),
    [cat, filterCat] = useState(""),
    [level, filterLevel] = useState(""),
    [cap, filterCap] = useState(""),
    [part, filterPart] = useState("");
  const [name, rename] = useState(""),
    [editor, edit] = useState(""),
    [editing, setEditing] = useState(""),
    [page, turn] = useState(0);
  const [category, setCategory] = useState(""),
    [difficulty, setDifficulty] = useState(""),
    [outcome, setOutcome] = useState(""),
    [search, setSearch] = useState(""),
    [offset, setOffset] = useState(0),
    [weak, setWeak] = useState(""),
    [ability, filterAbility] = useState(""),
    [model, setModel] = useState(""),
    [adapter, setAdapter] = useState(""),
    [config, setConfig] = useState(""),
    [day, setDay] = useState("");
  const [refresh, update] = useState(0),
    [selected, select] = useState("");
  async function task(fn: () => Promise<void>) {
    err("");
    tell("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      err((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const ctl = new AbortController();
    const get = (path: string) => api(path, "GET", undefined, ctl.signal);
    Promise.all([
      get(url),
      get("/models"),
      get("/agents"),
      get("/training/adapters"),
      get("/training/candidates"),
    ])
      .then(([inventory, m, a, d, c]) => {
        const models = m.installed.filter(
          (v: any) => v.enabled && v.kind === "chat",
        );
        setOptions({ ...inventory, models, agents: a, adapters: [...d, ...c] });
        configure((old) => (old.length ? old : [defaultTarget(models[0])]));
      })
      .catch((e) => {
        if (!ctl.signal.aborted) err(e.message);
      });
    return () => ctl.abort();
  }, [refresh]);
  useEffect(() => {
    let live = true,
      timer: number;
    async function load() {
      try {
        const all = await api<History>(url + "/runs");
        const id = selected || all[0]?.id;
        const detail = id ? await api<Detail>(url + "/runs/" + id) : undefined;
        if (!live) return;
        setHistory(all);
        setRun(detail);
        if (all.some((r) => active(r.status)) || active(detail?.status))
          timer = window.setTimeout(load, 2500);
      } catch (e) {
        if (live) err((e as Error).message);
      }
    }
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [selected, refresh]);
  useEffect(() => {
    let live = true;
    setItems([]);
    choose([]);
    filterCat("");
    filterLevel("");
    filterCap("");
    filterPart("");
    turn(0);
    edit("");
    setEditing("");
    api<Item[]>(url + "/packs/" + pack)
      .then((a) => {
        if (live) setItems(a);
      })
      .catch((e) => err(e.message));
    return () => {
      live = false;
    };
  }, [pack]);
  const clear = () => {
    setSearch("");
    filterAbility("");
    setCategory("");
    setDifficulty("");
    setOutcome("");
    setWeak("");
  };
  function open(id: string, i = 0, section = 0) {
    clear();
    select(id);
    focus(i);
    focusBase(0);
    setBase(undefined);
    go(section);
    tell("");
    err("");
  }
  const current = run?.targets[target];
  const records = history.flatMap((r) =>
    r.targets.map((t, i) => ({
      r,
      t,
      i,
      s: r.lab_summary?.[i] as ReturnType<typeof summarize> | undefined,
    })),
  );
  const filtered = records.filter(
    ({ r, t }) =>
      (!model || t.modelId === model) &&
      (!adapter || t.adapterId === adapter) &&
      (!config || t.label === config) &&
      (!day || r.created_at.slice(0, 10) === day),
  );
  const trend = filtered
    .filter(
      ({ t, s, r }) =>
        r.status === "succeeded" &&
        s?.accuracy != null &&
        t.identity.sha256 === current?.identity.sha256 &&
        t.adapterSha256 === current?.adapterSha256 &&
        t.agentHash === current?.agentHash &&
        t.mode === current?.mode &&
        r.lab_config.profile === run?.lab_config.profile,
    )
    .reverse();
  const list = items.filter(
    (c) =>
      (!cat || c.category === cat) &&
      (!level || c.difficulty === level) &&
      (!cap || c.capabilities.includes(cap)) &&
      (!part || c.partition === part),
  );
  const eligible = list.filter(
    (c) => !c.archived && (!chosen.length || chosen.includes(c.id)),
  );
  const count =
    profile === "custom"
      ? eligible.length
      : profile === "quick"
        ? 20
        : profile === "standard"
          ? 100
          : 1000;
  const times = targets.map(
    (t) =>
      records.find(
        (x) =>
          x.r.status === "succeeded" &&
          x.t.agentId === t.agentId &&
          (x.t.modelId === t.modelId || t.mode === "system") &&
          x.t.adapterId === t.adapterId &&
          x.t.mode === t.mode &&
          x.s?.elapsed != null,
      )?.s?.elapsed,
  );
  const packs = [
    { id: "core", name: "Core · 1,000" },
    { id: "examples", name: "Domain examples" },
    ...(options?.domains ?? []),
    ...(options?.packs ?? []).map((c) => ({
      id: c.id,
      name: c.name + " · v" + c.revision,
    })),
  ];
  const custom = options?.packs.find((p) => p.id === pack);
  const filters = (
    <div className="lfields">
      <Pick title="Pack" value={pack} items={packs} on={pick} />
      <Pick
        title="Category"
        value={cat}
        items={unique(items.map((i) => i.category))}
        on={(s) => {
          filterCat(s);
          turn(0);
        }}
        all="All categories"
      />
      <Pick
        title="Difficulty"
        value={level}
        items={unique(items.map((i) => i.difficulty))}
        on={(s) => {
          filterLevel(s);
          turn(0);
        }}
        all="All levels"
      />
      <Pick
        title="Capability"
        value={cap}
        items={unique(items.flatMap((i) => i.capabilities))}
        on={(s) => {
          filterCap(s);
          turn(0);
        }}
        all="All capabilities"
      />
      <Pick
        title="Partition"
        value={part}
        items={["development", "validation", "protected"]}
        on={(s) => {
          filterPart(s);
          turn(0);
        }}
        all="All partitions"
      />
    </div>
  );
  async function submitPack(text: string, format = "json", previous?: string) {
    const saved = await api(url + "/packs", "POST", {
      name: name || custom?.name || "My benchmark",
      text,
      format,
      previous,
    });
    update((n) => n + 1);
    pick(saved.id);
    tell("Saved revision " + saved.revision);
    rename("");
  }
  function mutate(i: number, changes: Partial<Protocol["targets"][number]>) {
    configure(targets.map((t, j) => (i === j ? { ...t, ...changes } : t)));
  }
  const recordsFor = (i: number, detail = run) =>
    detail?.results.filter(
      (m) =>
        m.target === i &&
        (!ability || detail.cases[m.index]?.capabilities.includes(ability)) &&
        (!category || detail.cases[m.index]?.category === category) &&
        (!difficulty || detail.cases[m.index]?.difficulty === difficulty),
    ) ?? [];
  const cases = run?.cases ?? [],
    rows = recordsFor(target),
    last = latest(rows),
    stats = summarize(cases, rows);
  const matching = last.filter(
    (m) =>
      (!search.trim() ||
        [
          cases[m.index]!.id,
          cases[m.index]!.prompt,
          cases[m.index]!.subcategory,
          m.answer,
        ].some((x) => x.toLowerCase().includes(search.trim().toLowerCase()))) &&
      (!outcome || m.outcome === outcome) &&
      (!weak ||
        (m.score !== 1 &&
          m.outcome !== "pending_review" &&
          classify(cases[m.index]!, m) === weak)),
  );
  useEffect(
    () => setOffset(0),
    [run?.id, target, ability, category, difficulty, weak, outcome, search],
  );
  const groups = (key: "category" | "difficulty" | "capabilities") => {
    const buckets = new Map<string, M[]>();
    for (const m of rows) {
      const c = cases[m.index]!;
      for (const k of key === "capabilities"
        ? new Set(c.capabilities)
        : [c[key]]) {
        const input = buckets.get(k) ?? [];
        input.push(m);
        buckets.set(k, input);
      }
    }
    return Array.from(buckets, ([k, input]) => ({
      k,
      s: summarize(cases, input),
    }));
  };
  const cats = groups("category"),
    ranked = cats
      .filter((x) => x.s.accuracy !== null)
      .sort((a, b) => b.s.accuracy! - a.s.accuracy!);
  const skills = groups("capabilities")
    .filter((x) => x.s.n && !cats.some((c) => c.k === x.k))
    .sort((a, b) => b.s.accuracy! - a.s.accuracy!);
  const rankedWeaknesses = weaknesses(cases, rows);
  const resultFilters = (
    <div className="lfields">
      <Pick
        title="Target"
        value={String(target)}
        items={
          run?.targets.map((t, i) => ({
            id: String(i),
            name: t.mode + " · " + t.label,
          })) ?? []
        }
        on={(s) => {
          focus(+s);
          clear();
        }}
      />
      <Pick
        title="Category"
        value={category}
        items={unique(cases.map((c) => c.category))}
        all="All categories"
        on={setCategory}
      />
      <Pick
        title="Difficulty"
        value={difficulty}
        items={unique(cases.map((c) => c.difficulty))}
        all="All difficulties"
        on={setDifficulty}
      />
      <Pick
        title="Capability"
        value={ability}
        items={unique(cases.flatMap((c) => c.capabilities))}
        all="All capabilities"
        on={filterAbility}
      />
      <button onClick={clear}>Reset filters</button>
    </div>
  );
  const pastFilters = (
    <div className="lfields">
      <Pick
        title="Model"
        value={model}
        items={Array.from(
          new Map(
            records.map(({ t }) => [
              t.modelId,
              { id: t.modelId, name: t.name },
            ]),
          ).values(),
        )}
        all="All models"
        on={setModel}
      />
      <Pick
        title="Adapter"
        value={adapter}
        items={unique(
          records.flatMap(({ t }) => (t.adapterId ? [t.adapterId] : [])),
        )}
        all="All adapters"
        on={setAdapter}
      />
      <Pick
        title="Configuration label"
        value={config}
        items={unique(records.map(({ t }) => t.label))}
        all="All configurations"
        on={setConfig}
      />
      <label>
        Run date (UTC)
        <input
          type="date"
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
      </label>
    </div>
  );
  const comparison = baseline ?? run;
  const diff =
    run &&
    current &&
    comparison?.targets[baseTarget] &&
    (comparison.id !== run.id || target !== baseTarget)
      ? paired(
          comparison.cases,
          recordsFor(baseTarget, comparison),
          cases,
          rows,
          comparison.targets[baseTarget]!.mode === current.mode &&
            run.status === "succeeded" &&
            comparison.status === "succeeded",
        )
      : null;
  const inspect = () => {
    setOutcome("");
    setWeak("");
    go(7);
  };
  const refreshRuns = () => update((n) => n + 1);
  const state = (action: string) =>
    task(async () => {
      await api(url + "/runs/" + run!.id + "/state", "POST", { action });
      refreshRuns();
    });

  const values: [string, string][] = [
    ["Accuracy", pct(stats.accuracy)],
    ["Scored trials", stats.n + " / " + stats.total],
    ["Mean response", num(stats.latency, " ms")],
    ["P95 response", num(stats.p95, " ms")],
  ];
  return (
    <div className="lab">
      <header>
        <div>
          <small>NEXUS 3.0　/　EVALUATION</small>
          <h1>Intelligence Laboratory</h1>
          <p>
            Compare local models, adapters and workflows on frozen benchmarks.
          </p>
        </div>
        <div className="lrow">
          <button onClick={refreshRuns}>Refresh</button>
          <button className="primary" onClick={() => go(1)}>
            New evaluation
          </button>
        </div>
      </header>
      <div className="ltabs">
        {tabs.map((label, i) => (
          <button
            key={i}
            aria-pressed={tab === i}
            onClick={() => {
              go(i);
              tell("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <div role="alert">{error}</div>}
      {notice && <p role="status">{notice}</p>}
      {!options && !error && <p>Loading laboratory…</p>}
      {options && tab === 8 && (
        <Card title="Run defaults">
          <p>
            Saved on this device. Each evaluation keeps a copy of its own
            settings.
          </p>
          <Tuning settings={settings} set={tune} />
          <div className="lrow">
            <button onClick={() => tune(initial)}>Reset</button>
            <button
              className="primary"
              onClick={() => {
                localStorage.setItem("lab-settings", JSON.stringify(settings));
                tell("Defaults saved.");
              }}
            >
              Save defaults
            </button>
          </div>
          <h3>Local execution</h3>
          <p>
            {options.hardware.cpuModel} · {options.hardware.logicalCpus} logical
            CPUs ·{" "}
            {num(options.hardware.totalMemoryBytes / 2 ** 30, " GiB RAM")}
          </p>
          <p>
            Worker pool budget {num(options.budget.ramBytes / 2 ** 30, " GiB")}{" "}
            · {options.budget.threads} threads · {options.budget.maxContext}{" "}
            token context limit
          </p>
          <p>
            One target at a time. Chat priority yields while workers are
            saturated. The optional worker cap restricts estimated admission,
            not total host memory.
          </p>
          <p>
            Protected definitions are restricted to benchmark administrators.
            Training checks all prior protected revisions. Exported files can
            contain answer keys and private model responses.
          </p>
        </Card>
      )}
      {options && tab === 1 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void task(async () => {
              const { id } = await api(url + "/runs", "POST", {
                profile,
                targets,
                ...settings,
                ...(profile === "custom"
                  ? { pack, ids: eligible.map((c) => c.id) }
                  : {}),
              });
              open(id);
              refreshRuns();
            });
          }}
        >
          <Card title="Run Evaluation">
            <div className="lprofiles">
              {["Quick Check", "Standard", "Comprehensive", "Custom"].map(
                (v, i) => {
                  const key = v.split(" ")[0]!.toLowerCase();
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={key === profile}
                      onClick={() => setProfile(key)}
                    >
                      {v}
                      <small>
                        {
                          [
                            "20 cases",
                            "100 cases",
                            "All 1,000 · includes protected",
                            "Choose a pack or cases",
                          ][i]
                        }
                      </small>
                    </button>
                  );
                },
              )}
            </div>
            {profile === "custom" && (
              <>
                {filters}
                <p>
                  {eligible.length} active cases ·{" "}
                  {chosen.length
                    ? chosen.length + " explicitly selected before filters"
                    : "All matches"}
                </p>
                <button type="button" onClick={() => go(2)}>
                  Select individual cases
                </button>
              </>
            )}
          </Card>
          {targets.map((t, i) => (
            <Card key={i} title={"Target " + (i + 1)}>
              <div className="lfields">
                <Pick
                  title="Mode"
                  value={t.mode}
                  items={["raw", "assisted", "system"]}
                  on={(mode) =>
                    mutate(i, {
                      ...defaultTarget(
                        mode === "system" ? undefined : options.models[0],
                      ),
                      mode: mode as typeof t.mode,
                      agentId: undefined,
                      adapterId: undefined,
                      label:
                        mode === "system"
                          ? "Workspace"
                          : options.models[0]?.name || "",
                    })
                  }
                />
                {t.mode === "system" ? (
                  <Pick
                    title="Workflow"
                    value={t.agentId || ""}
                    all="Workspace routing"
                    items={options.agents}
                    on={(id) =>
                      mutate(i, {
                        agentId: id || undefined,
                        personalMemory: false,
                        label:
                          options.agents.find((a) => a.id === id)?.name ||
                          "Workspace",
                      })
                    }
                  />
                ) : (
                  <>
                    <Pick
                      title="Installed model"
                      items={options.models}
                      value={t.modelId ?? ""}
                      on={(id) =>
                        mutate(i, {
                          modelId: id,
                          adapterId: undefined,
                          label: options.models.find((m) => m.id === id)!.name,
                        })
                      }
                    />
                    <Pick
                      title="Adapter"
                      value={t.adapterId || ""}
                      all="Foundation"
                      items={options.adapters.filter(
                        (a) => a.base_model_id === t.modelId,
                      )}
                      on={(id) =>
                        mutate(i, {
                          adapterId: id || undefined,
                          label:
                            options.adapters.find((a) => a.id === id)?.name ||
                            options.models.find((a) => a.id === t.modelId)
                              ?.name ||
                            "",
                        })
                      }
                    />
                  </>
                )}
                <label>
                  Configuration label
                  <input
                    required
                    maxLength={80}
                    value={t.label}
                    onChange={(e) => mutate(i, { label: e.target.value })}
                  />
                </label>
                <Field
                  title="Temperature"
                  min={0}
                  max={2}
                  step={0.01}
                  v={t.temperature}
                  on={(temperature) => mutate(i, { temperature })}
                />
                <Field
                  title="Top P"
                  min={0.01}
                  max={1}
                  step={0.01}
                  v={t.topP}
                  on={(topP) => mutate(i, { topP })}
                />
                <Field
                  title="Context length"
                  min={2048}
                  max={131072}
                  v={t.contextLength}
                  on={(n) => mutate(i, { contextLength: n || undefined })}
                />
                <Field
                  title="Output tokens"
                  min={16}
                  max={4096}
                  v={t.maxTokens}
                  on={(maxTokens) => mutate(i, { maxTokens })}
                />
                <Pick
                  title="Human review adviser"
                  all="Off"
                  items={options.models.filter((m) => m.id !== t.modelId)}
                  value={t.judgeId || ""}
                  on={(id) => mutate(i, { judgeId: id || undefined })}
                />
              </div>
              {t.mode === "assisted" && (
                <>
                  <div className="lrow">
                    {(["calculate", "time"] as const).map((k) => (
                      <label className="lcheck" key={k}>
                        <input
                          type="checkbox"
                          checked={t.tools.includes(k)}
                          onChange={(e) =>
                            mutate(i, {
                              tools: e.target.checked
                                ? [...t.tools, k]
                                : t.tools.filter((x) => x !== k),
                            })
                          }
                        />
                        {k}
                      </label>
                    ))}
                  </div>
                  <label>
                    Additional authorized context
                    <textarea
                      value={t.support}
                      maxLength={4000}
                      onChange={(e) => mutate(i, { support: e.target.value })}
                    />
                  </label>
                </>
              )}
              {t.mode === "system" && (
                <>
                  <p>
                    Uses the selected specialist’s knowledge and allowed shared
                    memory, or the workspace model selected at run creation.
                    Only local time and calculator skills may run.
                  </p>
                  {!t.agentId && (
                    <label className="lcheck">
                      <input
                        type="checkbox"
                        checked={t.personalMemory}
                        onChange={(e) =>
                          mutate(i, { personalMemory: e.target.checked })
                        }
                      />
                      Allow my personal memory for this evaluation
                    </label>
                  )}
                </>
              )}
              {targets.length > 1 && (
                <button
                  type="button"
                  onClick={() => configure(targets.filter((_, j) => j !== i))}
                >
                  Remove target
                </button>
              )}
            </Card>
          ))}
          <button
            type="button"
            disabled={targets.length >= 8}
            onClick={() =>
              configure([
                ...targets,
                defaultTarget(
                  options.models[targets.length % options.models.length],
                ),
              ])
            }
          >
            ＋ Add comparison target
          </button>
          <Card title="Execution">
            <Tuning settings={settings} set={tune} />
            <div className="lrow">
              <b>{count * targets.length * settings.trials} responses</b>
              <span>
                {times.every((n) => n != null)
                  ? "Estimated " +
                    num(
                      (times.reduce<number>((s, n) => s + n!, 0) *
                        count *
                        settings.trials) /
                        60000,
                      " min",
                    ) +
                    " at historical serial speed"
                  : "Estimate unavailable until matching runs finish"}
              </span>
              <button
                className="primary"
                disabled={
                  busy ||
                  !count ||
                  !options.models.length ||
                  history.some((r) => active(r.status))
                }
              >
                Start evaluation
              </button>
            </div>
            {!options.models.length && (
              <p>Install an enabled chat model in Model Manager first.</p>
            )}
            {history.some((r) => active(r.status)) && (
              <p>
                Pause or finish the current evaluation before starting another.
              </p>
            )}
          </Card>
        </form>
      )}
      {options && tab === 2 && (
        <>
          <Card title="Benchmark Library">
            {filters}
            <p>
              {list.length} matches · {chosen.length} selected ·{" "}
              {custom || pack === "core"
                ? "SHA-256 " + (custom?.sha256 ?? options.hash).slice(0, 16)
                : "Domain example"}
            </p>
            <div className="lrow">
              <button
                onClick={() => {
                  setProfile("custom");
                  go(1);
                }}
              >
                Run selection
              </button>
              <button onClick={() => choose([])}>Clear selection</button>
              {["json", "jsonl"].map((f) => (
                <button
                  key={f}
                  onClick={() =>
                    save(
                      pack + "." + f,
                      f === "json"
                        ? json(items)
                        : items.map((c) => JSON.stringify(c)).join("\n"),
                    )
                  }
                >
                  Export {f.toUpperCase()}
                </button>
              ))}
              <button
                onClick={() => {
                  edit(json(template));
                  setEditing("");
                }}
              >
                New case
              </button>
            </div>
            <details open={!!editor}>
              <summary>Create or import a pack</summary>
              <label>
                Pack name
                <input
                  value={name}
                  placeholder={custom?.name ?? "My benchmark"}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
              <label>
                Import a new pack from JSON or JSONL
                <input
                  type="file"
                  accept=".json,.jsonl"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f)
                      void task(async () =>
                        submitPack(
                          await f.text(),
                          f.name.endsWith("jsonl") ? "jsonl" : "json",
                        ),
                      );
                    e.target.value = "";
                  }}
                />
              </label>
              <p>
                Edit one case as JSON. To customize a built-in fixture, give it
                a new ID. Changes to existing cases increment their version.
              </p>
              <textarea
                aria-label="Case definition"
                rows={12}
                value={editor}
                placeholder={json(template)}
                onChange={(e) => edit(e.target.value)}
              />
              <div className="lrow">
                <button
                  disabled={busy || !editor}
                  onClick={() =>
                    task(async () => submitPack(json([JSON.parse(editor)])))
                  }
                >
                  Save as new pack
                </button>
                {custom && (
                  <button
                    className="primary"
                    disabled={busy || !editor}
                    onClick={() =>
                      task(async () => {
                        const c = JSON.parse(editor);
                        await submitPack(
                          json(
                            editing
                              ? items.map((x) => (x.id === editing ? c : x))
                              : [...items, c],
                          ),
                          "json",
                          pack,
                        );
                      })
                    }
                  >
                    {editing ? "Save revision" : "Add to pack"}
                  </button>
                )}
              </div>
            </details>
            {list.slice(page * 25, page * 25 + 25).map((c) => (
              <div className="lcase" key={c.id}>
                <input
                  type="checkbox"
                  aria-label={"Select " + c.id}
                  disabled={c.archived}
                  checked={chosen.includes(c.id)}
                  onChange={(e) =>
                    choose(
                      e.target.checked
                        ? [...chosen, c.id]
                        : chosen.filter((x) => x !== c.id),
                    )
                  }
                />
                <details>
                  <summary>
                    {c.subcategory} · {c.category}{" "}
                    <small>
                      {c.id} / v{c.version} · {c.difficulty} · {c.partition}{" "}
                      {c.archived ? "· Archived" : ""}
                    </small>
                  </summary>
                  <p>{c.prompt}</p>
                  <pre>{json(c)}</pre>
                </details>
                <button
                  onClick={() => {
                    edit(json(c));
                    setEditing(c.id);
                    requestAnimationFrame(() =>
                      document
                        .querySelector<HTMLTextAreaElement>(".lab textarea")
                        ?.focus(),
                    );
                  }}
                >
                  {custom ? "Edit" : "Copy"}
                </button>
                {custom && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      task(() =>
                        submitPack(
                          json(
                            items.map((x) =>
                              x === c ? { ...x, archived: !x.archived } : x,
                            ),
                          ),
                          "json",
                          pack,
                        ),
                      )
                    }
                  >
                    {c.archived ? "Restore" : "Archive"}
                  </button>
                )}
              </div>
            ))}
            <div className="lrow">
              <button disabled={!page} onClick={() => turn(page - 1)}>
                Previous
              </button>
              Page {page + 1}
              <button
                disabled={(page + 1) * 25 >= list.length}
                onClick={() => turn(page + 1)}
              >
                Next
              </button>
            </div>
          </Card>
        </>
      )}
      {tab === 6 && (
        <Card title="Evaluation History">
          {pastFilters}
          {!filtered.length && <p>No matching evaluations.</p>}
          {filtered.map(({ r, t, i, s }) => (
            <button
              className="lhistory"
              key={r.id + i}
              onClick={() => open(r.id, i)}
            >
              <span>
                <b>{t.label}</b>
                <small>
                  {date(r.created_at)} · {t.mode} · {r.lab_config.profile}
                </small>
              </span>
              <span>
                {t.quantization ?? "Unknown quantization"} ·{" "}
                {t.identity.sha256.slice(0, 8)}
                <small>
                  Temp {t.temperature} · Top P {t.topP} ·{" "}
                  {t.contextLength ?? "Auto"} context
                </small>
              </span>
              <span>
                {r.status} · {pct(s?.accuracy ?? null)} ↗
              </span>
            </button>
          ))}
        </Card>
      )}
      {[0, 3, 4, 5, 7].includes(tab) &&
        (!run || !current ? (
          <Card title="No evaluation selected">
            <p>
              Start a Quick Check to measure twenty cases across ten categories,
              or select a saved run from history.
            </p>
            <button className="primary" onClick={() => go(1)}>
              Configure Quick Check
            </button>
          </Card>
        ) : (
          <>
            <div className="lstatus">
              <div>
                <small>
                  {run.lab_config.profile}　/　{current.mode}　/　{run.status}
                </small>
                <h2>{current.label}</h2>
                <p>
                  {current.name} · {current.quantization} ·{" "}
                  {date(run.updated_at)}
                </p>
              </div>
              <div>
                <b>
                  {latest(run.results).length} /{" "}
                  {cases.length * run.lab_config.trials * run.targets.length}{" "}
                  recorded
                </b>
                {run.retryProgress && (
                  <p>
                    Retried {run.retryProgress.completed} of{" "}
                    {run.retryProgress.total}
                  </p>
                )}
                <progress
                  value={
                    run.retryProgress?.completed ?? latest(run.results).length
                  }
                  max={
                    run.retryProgress?.total ??
                    cases.length * run.lab_config.trials * run.targets.length
                  }
                />
              </div>
              <div className="lrow">
                {active(run.status) && (
                  <button onClick={() => state("pause")}>Pause</button>
                )}
                {["paused", "failed"].includes(run.status) && (
                  <button onClick={() => state("resume")}>Resume</button>
                )}
                {(active(run.status) || run.status === "paused") && (
                  <button onClick={() => state("cancel")}>Cancel</button>
                )}
                {["succeeded", "failed"].includes(run.status) &&
                  last.some(
                    (m) => m.score !== 1 && m.outcome !== "pending_review",
                  ) && (
                    <button onClick={() => state("retry")}>
                      Retry failed cases
                    </button>
                  )}
                <button onClick={() => save(run.id + ".json", json(run))}>
                  Export run
                </button>
              </div>
            </div>
            {run.error && <div role="alert">{run.error}</div>}
            {resultFilters}
            {!last.length && <p>No observations for this selection yet.</p>}

            {(tab === 0 || tab === 4) && (
              <>
                <div className="lmetrics">
                  {values.map(([k, v]) => (
                    <button key={k} onClick={inspect}>
                      <small>{k} ↗</small>
                      <strong>{v}</strong>
                    </button>
                  ))}
                </div>
                <p>
                  {stats.uniqueCases} unique cases · {stats.families} scored
                  families · 95% interval{" "}
                  {stats.ci?.map(pct).join(" – ") ?? "unavailable"} ·{" "}
                  {stats.total - stats.n} unscored · Latest attempts ·{" "}
                  {stats.total} observations
                </p>
                <div className="lgrid">
                  <Card title="Capability profile">
                    <Radar
                      values={cats
                        .filter((x) => x.s.n)
                        .map((x) => [x.k, x.s.accuracy!])}
                    />
                    <p>
                      Highest category　<b>{ranked[0]?.k ?? "—"}</b>
                    </p>
                    <p>
                      Lowest category　<b>{ranked.at(-1)?.k ?? "—"}</b>
                    </p>
                    {skills.length > 0 && (
                      <>
                        <p>
                          Highest capability　
                          <b>
                            {skills[0]!.k} ({skills[0]!.s.n})
                          </b>
                        </p>
                        <p>
                          Lowest capability　
                          <b>
                            {skills.at(-1)!.k} ({skills.at(-1)!.s.n})
                          </b>
                        </p>
                      </>
                    )}
                    <small>Descriptive ranks · ties shown in case order</small>
                  </Card>
                  <Card title="Category accuracy">
                    {cats.map(({ k, s }, i) => (
                      <Bar
                        key={k}
                        label={i + 1 + "　" + k + " (" + s.n + ")"}
                        value={s.accuracy}
                        on={() => {
                          setCategory(k);
                          inspect();
                        }}
                      />
                    ))}
                  </Card>
                  <Card title="Difficulty">
                    {groups("difficulty").map(({ k, s }) => (
                      <Bar
                        key={k}
                        label={k + " (" + s.n + ")"}
                        value={s.accuracy}
                        color="#5364ad"
                        on={() => {
                          setDifficulty(k);
                          inspect();
                        }}
                      />
                    ))}
                  </Card>
                  <Card title="Outcome distribution">
                    {unique(last.map((m) => m.outcome)).map((k) => (
                      <Bar
                        key={k}
                        label={k.replaceAll("_", " ")}
                        value={
                          last.filter((m) => m.outcome === k).length /
                          last.length
                        }
                        color={k === "correct" ? "#138476" : "#bd734b"}
                        on={() => {
                          inspect();
                          setOutcome(k);
                        }}
                      />
                    ))}
                  </Card>
                </div>
              </>
            )}
            {tab === 0 && (
              <>
                <Card title="Historical accuracy">
                  {pastFilters}
                  <p>
                    All cases for the selected model fingerprint, adapter, mode
                    and profile. Select a point to inspect that run. Use paired
                    comparisons before interpreting a change.
                  </p>
                  <Plot
                    line
                    dots={trend.map(({ s, r, i }, j) => ({
                      x: j,
                      y: s!.accuracy!,
                      label: date(r.created_at) + " · " + pct(s!.accuracy),
                      click: () => open(r.id, i),
                    }))}
                  />
                  <div className="lrow">
                    {trend.slice(-6).map(({ r, i, s }, j, a) => {
                      const previous = a[j - 1]?.s?.accuracy;
                      const delta =
                        previous != null ? s!.accuracy! - previous : null;
                      return (
                        <button key={r.id + i} onClick={() => open(r.id, i)}>
                          {date(r.created_at)} · {pct(s!.accuracy)}{" "}
                          {delta !== null
                            ? (delta > 0 ? "↑ " : delta < 0 ? "↓ " : "") +
                              num(delta * 100, " pp")
                            : ""}
                        </button>
                      );
                    })}
                  </div>
                </Card>
                <button onClick={inspect}>
                  Inspect answers and execution evidence ↗
                </button>
              </>
            )}
            {tab === 4 && (
              <>
                <Card title="Measurement details">
                  <div className="lmetrics">
                    {Object.entries(stats).map(([k, v]) => (
                      <button key={k} onClick={inspect}>
                        <small>{metricLabels[k] ?? k} ↗</small>
                        <b>
                          {Array.isArray(v)
                            ? v.map(pct).join(" – ")
                            : v == null
                              ? "—"
                              : String(+v.toFixed(4))}
                        </b>
                      </button>
                    ))}
                  </div>
                  <p>
                    Rates range from 0 to 1. Durations in ms, throughputs in
                    tokens/s, utilization in percent, memory in MiB. A dash
                    indicates missing or inapplicable data.
                  </p>
                </Card>
                <Card title="Host resources">
                  <Bar
                    label="CPU use"
                    value={stats.cpu == null ? null : stats.cpu / 100}
                    on={inspect}
                  />
                  <Bar
                    label="GPU use"
                    value={stats.gpu == null ? null : stats.gpu / 100}
                    on={inspect}
                  />
                  <Bar
                    label={"Peak RAM · " + num(stats.peakRam, " MiB")}
                    value={
                      stats.peakRam == null
                        ? null
                        : (stats.peakRam * 1048576) /
                          (run.lab_config as any).hardware.totalMemoryBytes
                    }
                    on={inspect}
                  />
                  <p>
                    Sampled host usage includes other applications. Peak GPU
                    memory {num(stats.peakVram, " MiB")}.
                  </p>
                </Card>
                <Card title="Capabilities">
                  {groups("capabilities").map(({ k, s }) => (
                    <Bar
                      key={k}
                      label={k + " (" + s.n + ")"}
                      value={s.accuracy}
                      on={() => {
                        filterAbility(k);
                        inspect();
                      }}
                    />
                  ))}
                </Card>
              </>
            )}
            {tab === 3 && (
              <>
                <Card title="Model Comparison">
                  <div className="ltable">
                    <table>
                      <thead>
                        <tr>
                          {[
                            "Configuration",
                            "Mode",
                            "Scored",
                            "Accuracy",
                            "Credit",
                            "Mean ms",
                            "P95 ms",
                            "Tokens/s",
                            "Peak MiB",
                          ].map((x) => (
                            <th key={x}>{x}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {run.targets.map((t, i) => {
                          const s = summarize(cases, recordsFor(i));
                          return (
                            <tr key={i}>
                              <td>
                                <button onClick={() => focus(i)}>
                                  {t.label}
                                </button>
                              </td>
                              <td>{t.mode}</td>
                              <td>{s.n}</td>
                              <td>{pct(s.accuracy)}</td>
                              <td>{pct(s.credit)}</td>
                              <td>{num(s.latency)}</td>
                              <td>{num(s.p95)}</td>
                              <td>{num(s.generation)}</td>
                              <td>{num(s.peakRam)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </Card>
                <div className="lgrid">
                  <Card title="Accuracy vs. latency">
                    <Plot
                      dots={run.targets.flatMap((t, i) => {
                        const s = summarize(cases, recordsFor(i));
                        return s.latency == null || s.accuracy == null
                          ? []
                          : [
                              {
                                x: s.latency,
                                y: s.accuracy,
                                label:
                                  t.label +
                                  " · " +
                                  pct(s.accuracy) +
                                  " · " +
                                  num(s.latency, " ms"),
                                click: () => focus(i),
                              },
                            ];
                      })}
                    />
                  </Card>
                  <Card title="Paired change">
                    <Pick
                      title="Baseline run"
                      all="Current run"
                      value={baseline?.id || ""}
                      items={history
                        .filter((r) => r.id !== run.id)
                        .map((r) => ({
                          id: r.id,
                          name:
                            date(r.created_at) + " · " + r.lab_config.profile,
                        }))}
                      on={(id) =>
                        task(async () => {
                          setBase(
                            id ? await api(url + "/runs/" + id) : undefined,
                          );
                          focusBase(0);
                        })
                      }
                    />
                    <Pick
                      title="Baseline target"
                      items={comparison!.targets.map((t, i) => ({
                        id: String(i),
                        name: t.label,
                      }))}
                      value={String(baseTarget)}
                      on={(i) => focusBase(+i)}
                    />
                    {!diff && (
                      <p>
                        Select a different target or a historical run for paired
                        analysis.
                      </p>
                    )}
                    {diff && (
                      <>
                        <h3>{diff.decision}</h3>
                        <p>
                          {current.label} vs.{" "}
                          {comparison!.targets[baseTarget]!.label} · {diff.n}{" "}
                          matched first attempts · {diff.families} families
                        </p>
                        <p>
                          Accuracy change{" "}
                          {num(
                            diff.estimate == null ? null : diff.estimate * 100,
                            " pp",
                          )}{" "}
                          · 95% interval{" "}
                          {diff.ci?.map(pct).join(" to ") ?? "unavailable"}
                        </p>
                        <small>
                          Requires completed runs, matching definitions and
                          seeds, same mode and 30 effective families. Practical
                          threshold ±2 pp.
                        </small>
                      </>
                    )}
                  </Card>
                </div>
                <Card title="Category comparison">
                  {cats.map(({ k }) => (
                    <div key={k}>
                      <h3>{k}</h3>
                      {run.targets.map((t, i) => (
                        <Bar
                          key={i}
                          label={t.mode + " · " + t.label}
                          color={i % 2 ? "#5364ad" : undefined}
                          value={
                            summarize(
                              cases,
                              recordsFor(i).filter(
                                (m) => cases[m.index]!.category === k,
                              ),
                            ).accuracy
                          }
                          on={() => {
                            focus(i);
                            setCategory(k);
                            inspect();
                          }}
                        />
                      ))}
                    </div>
                  ))}
                </Card>
              </>
            )}
            {tab === 5 && (
              <Card title="Weakness Analysis">
                <p>
                  Diagnostic hypotheses from recorded failures. Rank considers
                  frequency, score loss, difficulty, distinct cases and strength
                  of evidence.
                </p>
                {!rankedWeaknesses.length && (
                  <p>No classified failures in this selection.</p>
                )}
                {rankedWeaknesses.map((w) => (
                  <button
                    className="lhistory"
                    key={w.type}
                    onClick={() => {
                      inspect();
                      setWeak(w.type);
                    }}
                  >
                    <span>
                      <b>{w.type}</b> · {w.scope}
                      <small>{w.advice}</small>
                    </span>
                    <span>
                      {w.count} failures · {pct(w.frequency)}
                      <small>
                        {w.n} cases · priority {w.priority.toFixed(3)}
                      </small>
                    </span>
                  </button>
                ))}
                <button
                  onClick={() =>
                    save(
                      run.id + "-weaknesses.json",
                      json({
                        run: run.id,
                        hash: run.hash,
                        target,
                        category,
                        difficulty,
                        weaknesses: rankedWeaknesses,
                      }),
                    )
                  }
                >
                  Export analysis
                </button>
              </Card>
            )}
            {tab === 7 && (
              <Card title="Individual Results">
                <details>
                  <summary>Frozen configuration and environment</summary>
                  <pre>
                    {json({
                      hash: run.hash,
                      config: run.lab_config,
                      target: current,
                    })}
                  </pre>
                </details>
                <Pick
                  title="Outcome"
                  value={outcome}
                  items={unique(last.map((m) => m.outcome))}
                  all="All outcomes"
                  on={setOutcome}
                />
                {weak && <p>Filtered by {weak}</p>}
                <label>
                  Search questions and responses
                  <input
                    type="search"
                    value={search}
                    placeholder="Case ID, topic or text"
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <div className="lrow">
                  <p>{matching.length} matching results</p>
                  {matching.length > 30 && (
                    <>
                      <button
                        disabled={!offset}
                        onClick={() => setOffset(offset - 30)}
                      >
                        Previous
                      </button>
                      <span>
                        {offset + 1}–{Math.min(offset + 30, matching.length)}
                      </span>
                      <button
                        disabled={offset + 30 >= matching.length}
                        onClick={() => setOffset(offset + 30)}
                      >
                        Next
                      </button>
                    </>
                  )}
                </div>
                {matching.slice(offset, offset + 30).map((m) => {
                  const c = cases[m.index]!;
                  return (
                    <details key={[target, m.index, m.trial].join("/")}>
                      <summary>
                        {c.id} · {c.subcategory} · Trial {m.trial + 1}　
                        <b>{m.outcome.replaceAll("_", " ")}</b> · {pct(m.score)}{" "}
                        · {num(m.latencyMs, " ms")}
                      </summary>
                      <p>{c.prompt}</p>
                      {c.context && <pre>{c.context}</pre>}
                      <h3>Response</h3>
                      <pre>{m.answer || "No response"}</pre>
                      <h3>Reference · {c.method}</h3>
                      <pre>{c.expected}</pre>
                      <p>
                        {c.scoring} · {m.reason}
                      </p>
                      <details>
                        <summary>Definition and all attempts</summary>
                        <pre>
                          {json({
                            definition: c,
                            attempts: rows.filter(
                              (r) => r.index === m.index && r.trial === m.trial,
                            ),
                            reviews: run.reviews.filter(
                              (r) =>
                                r.case_index === m.index &&
                                r.target_index === target &&
                                r.trial === m.trial,
                            ),
                          })}
                        </pre>
                      </details>
                      {c.method === "human" &&
                        (m.outcome === "pending_review" ||
                          !!m.evidence.review) && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const f = new FormData(e.currentTarget);
                              void task(async () => {
                                await api(
                                  url + "/runs/" + run.id + "/review",
                                  "POST",
                                  {
                                    target,
                                    index: m.index,
                                    attempt: m.attempt,
                                    trial: m.trial,
                                    score: Number(f.get("score")),
                                    note: f.get("note"),
                                  },
                                );
                                refreshRuns();
                                tell("Review saved.");
                              });
                            }}
                          >
                            {m.evidence.advisory != null && (
                              <pre>{json(m.evidence.advisory)}</pre>
                            )}
                            <label>
                              Human score
                              <input
                                required
                                type="number"
                                min="0"
                                max="1"
                                step=".01"
                                name="score"
                              />
                            </label>
                            <label>
                              Rubric evidence
                              <textarea name="note" required />
                            </label>
                            <button className="primary">Save review</button>
                          </form>
                        )}
                    </details>
                  );
                })}
              </Card>
            )}
          </>
        ))}
    </div>
  );
}
