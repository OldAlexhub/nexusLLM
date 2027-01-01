import React, { useEffect, useState } from "react";
import { api } from "./api";
import "./nvnm.css";

type Row = Record<string, any>;
const names: Record<string, string> = {
  A: "Mapped",
  B: "Windows private",
  C: "Expert stream",
  D: "Demand",
  E: "Async",
  F: "Hybrid",
  G: "Persistent",
  H: "Direct",
  I: "Transient",
  J: "Grouped",
  K: "Pipeline",
  L: "Views",
  M: "Direct pipeline",
  N: "Packed",
};
const fmt = (n: number, unit = "", scale = 1) =>
  Number.isFinite(n)
    ? (n / scale).toLocaleString(undefined, { maximumFractionDigits: 2 }) + unit
    : "—";
const gib = (n: number) => fmt(n, " GiB", 2 ** 30);
const pct = (n: number) => fmt(n, "%", 0.01);
function Bars({
  title,
  rows,
  unit,
}: {
  title: string;
  rows: [string, number][];
  unit: string;
}) {
  const valid = rows.filter(([, v]) => Number.isFinite(v));
  const max = Math.max(0.001, ...valid.map(([, v]) => v));
  return (
    <article>
      <h3>{title}</h3>
      {!valid.length && <small>No completed measurements</small>}
      {valid.map(([key, v], i) => (
        <div className="nvbar" key={key + i}>
          <span>{key}</span>
          <meter min={0} max={max} value={v} aria-label={key} />
          <b>{fmt(v, unit)}</b>
        </div>
      ))}
    </article>
  );
}
export function Nvnm() {
  const [phase, setPhase] = useState("1");
  const [data, set] = useState<Row>(),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const [samples, track] = useState<Row[]>([]);
  const request = React.useRef(0);
  async function update(op = "view") {
    const id = ++request.current;
    if (op !== "view") lock(true);
    try {
      const d = await api("/nvnm", "POST", { op });
      if (id !== request.current) return;
      set(d);
      fail("");
      const point = d.live?.current;
      if (point)
        track((a) => [
          ...a
            .filter((x) => x.ms < point.ms && x.trial === d.live.step)
            .slice(-35),
          { ...point, trial: d.live.step },
        ]);
    } catch (e: any) {
      fail(e.message);
    } finally {
      if (op !== "view") lock(false);
    }
  }
  useEffect(() => {
    void update();
    return () => {
      request.current++;
    };
  }, []);
  useEffect(() => {
    if (!busy && data?.active) {
      const t = setTimeout(() => void update(), 1000);
      return () => clearTimeout(t);
    }
  }, [data, busy, error]);
  const study = data?.study,
    h = study?.hardware,
    l = data?.live,
    p = l?.current,
    cache = p?.step?.cache;
  const history: Row[] = study?.history || [],
    checks: Row[] = study?.checks || [];
  const groups = Object.entries<Row>(study?.groups || {}).filter(([key]) =>
    key.startsWith("primary "),
  );
  const quality = Object.entries<Row>(study?.quality || {});
  const paired = Object.entries<Row>(study?.pairedQuality || {});
  const models = Array.from(
    new Map(history.map((r) => [r.model, r.weightBytes])).entries(),
  );
  const selected = phase === "1" ? study : phase === "atlas" ? data?.atlas : data?.phase15?.[phase];
  const exportStudy = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(selected, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.download = "nvnm-study.json";
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="nvnm">
      <small>{phase === "atlas" ? "RESEARCH / ATLAS" : "RESEARCH / PHASE " + (phase === "1" ? "1" : "1.5")}</small>
      <h1>Nexus Virtual Neural Memory</h1>
      <p>
        Compare CPU inference using RAM, Windows memory management and bounded
        SSD reads.
      </p>
      {error && (
        <p role="alert">
          {error} <button onClick={() => update()}>Retry</button>
        </p>
      )}
      <div className="nvbuttons nvphase">
        {["1", "archive", "local", "atlas"].map(
          (k) =>
            (k === "1" || data?.phase15?.[k] || (k === "atlas" && data?.atlas)) && (
              <button
                key={k}
                aria-pressed={phase === k}
                onClick={() => setPhase(k)}
              >
                {k === "atlas" ? "Project ATLAS" : k === "1"
                  ? "Phase 1"
                  : k === "local"
                    ? "Phase 1.5 · Local"
                    : "Phase 1.5 · Archive"}
              </button>
            ),
        )}
      </div>
      {phase === "atlas" && selected ? (
        <Atlas study={selected} download={exportStudy} />
      ) : phase !== "1" ? (
        selected ? (
          <Phase15 key={phase} study={selected} download={exportStudy} />
        ) : (
          <p>Study unavailable</p>
        )
      ) : (
        <>
          <article>
            <h2>Active benchmark</h2>
            <p aria-live="polite">
              {data?.active && l
                ? l.host +
                  " · " +
                  l.step +
                  " / " +
                  l.total +
                  " · " +
                  names[l.config?.mode] +
                  " · " +
                  l.state
                : data?.last ||
                  (!data
                    ? "Checking host…"
                    : data.enabled
                      ? "Ready for a three-trial dense comparison"
                      : "Read-only. Controls require an enabled private research host.")}
            </p>
            {data?.enabled && (
              <p>
                Runs 32 tokens each in A, D and E. Pause takes effect between
                trials. Cancel sets a persistent STOP file.
              </p>
            )}
            <div className="nvbuttons">
              <button
                disabled={
                  busy ||
                  !data?.enabled ||
                  data.active ||
                  data.stopped ||
                  data.paused
                }
                onClick={() => update("start")}
              >
                Start comparison
              </button>
              <button
                disabled={busy || !data?.active || data.stopped}
                onClick={() => update(data?.paused ? "resume" : "pause")}
              >
                {data?.paused ? "Resume" : "Pause"}
              </button>
              <button
                disabled={busy || !data?.active || data.stopped}
                onClick={() => update("cancel")}
              >
                Cancel
              </button>
              <button disabled={!study} onClick={exportStudy}>
                Export JSON
              </button>
            </div>
            {data?.stopped && (
              <p>
                STOP is set. Check the host and clear the marker locally before
                restarting.
              </p>
            )}
            {p && (
              <>
                <p>
                  RAM {gib(p.physical - p.available)} · CPU {fmt(p.cpu, "%")} ·
                  Cache {gib(cache?.committed_bytes)} ·{" "}
                  {fmt((1000 * p.step?.tokens) / p.step?.ms, " tokens/s")}
                </p>
                <p>
                  Drive average {fmt(p.read_bytes / p.ms / 1000, " MB/s read")}{" "}
                  · {fmt(p.write_bytes / p.ms / 1000, " MB/s written")} · Hits{" "}
                  {pct(cache?.hits / cache?.requests)} ·{" "}
                  {fmt((1000 * cache?.evictions) / p.ms, " evictions/s")}
                </p>
                <div
                  className="nvline"
                  role="img"
                  aria-label="CPU usage over this trial"
                >
                  {samples.map((x) => (
                    <i key={x.ms} style={{ height: x.cpu + "%" }} />
                  ))}
                </div>
              </>
            )}
          </article>
          {data && !study && <p>No completed study on this host.</p>}
          {study && (
            <>
              <h2>
                {data?.historical ? "Archived study" : "Last local study"} ·{" "}
                {h.host}
              </h2>
              <p>
                {new Date(h.at).toLocaleString()} · {h.machine.Model} ·{" "}
                {h.cpu.Name} · {h.os.Caption} {h.os.BuildNumber}
              </p>
              <div className="nvgrid">
                <article>
                  <h3>Physical memory</h3>
                  <strong>{gib(h.load.physical)}</strong>
                  <p>
                    {gib(h.load.available)} available at inventory ·{" "}
                    {fmt(study.ramMBps, " MB/s")} read
                  </p>
                </article>
                <article>
                  <h3>SSD performance</h3>
                  <strong>{fmt(study.deviceMBps, " MB/s")}</strong>
                  <p>
                    {h.disk.Model} · sequential, 1 MiB × 4 · 4 KiB random median{" "}
                    {fmt(study.storageLatency, " ms")}
                  </p>
                </article>
                <article>
                  <h3>Model weights vs usable RAM</h3>
                  {models.map(([m, w]) => (
                    <p key={m}>
                      {m} · {gib(w)} · {pct(w / h.load.physical)}
                    </p>
                  ))}
                </article>
              </div>
              <h2>Memory configurations</h2>
              <p>
                {Object.entries(names)
                  .map(([x, y]) => x + " " + y)
                  .join("   ·   ")}
              </p>
              <div className="nvgrid">
                <Bars
                  title="Median decode speed"
                  unit=" t/s"
                  rows={groups.map(([k, g]) => [
                    k.split(" ").slice(1, 3).join(" "),
                    g.tps.median,
                  ])}
                />
                <Bars
                  title="Speed by cache budget"
                  unit=" t/s"
                  rows={history
                    .filter((x) => x.group === "sweep")
                    .sort((a, b) => a.cap - b.cap)
                    .map((x) => [x.model + " " + x.cap + " MiB", x.tps])}
                />
                <Bars
                  title="Storage traffic per generated token"
                  unit=" MiB"
                  rows={groups.map(([k, g]) => [
                    k.split(" ").slice(1, 3).join(" "),
                    g.deviceReadPerToken?.median / 2 ** 20,
                  ])}
                />
                <Bars
                  title="Time to first token"
                  unit=" ms"
                  rows={groups.map(([k, g]) => [
                    k.split(" ").slice(1, 3).join(" "),
                    g.ttft.median,
                  ])}
                />
                <Bars
                  title="Exposed I/O wait"
                  unit=" ms"
                  rows={groups.map(([k, g]) => [
                    k.split(" ").slice(1, 3).join(" "),
                    g.waitMs?.median,
                  ])}
                />
                <Bars
                  title="Cache hit rate by request"
                  unit="%"
                  rows={groups.map(([k, g]) => [
                    k.split(" ").slice(1, 3).join(" "),
                    100 * g.hits?.median,
                  ])}
                />
              </div>
              <h2>Output fidelity</h2>
              <p>
                {checks.filter((c) => c.exact).length} / {checks.length}{" "}
                byte-identical comparisons. Reference modes{" "}
                {Array.from(new Set(checks.map((c) => c.referenceMode))).join(
                  ", ",
                ) || "—"}
                . Full vocabulary and token IDs included.
              </p>
              <h2>Intelligence comparison</h2>
              {quality.length ? (
                quality.map(([m, v]) => (
                  <p key={m}>
                    {m} · {v.correct}/{v.n} exact answers ·{" "}
                    {fmt(v.seconds, " s")} ·{" "}
                    {fmt(v.correctPerHour, " correct/hour")}
                  </p>
                ))
              ) : (
                <p>No assessment in this study.</p>
              )}
              {paired.length > 0 && (
                <Bars
                  title="Accuracy by elapsed time · matched cases"
                  unit="%"
                  rows={paired.map(([m, q]) => [
                    m + " · " + fmt(q.seconds, " s"),
                    (100 * q.correct) / q.n,
                  ])}
                />
              )}
              <h2>Experimental history</h2>
              <p>
                {history.length} completed · {study.failures.length}{" "}
                interruptions or refusals · {study.calibrations} calibration and
                test results
              </p>
              {!!study.failures.length && (
                <details>
                  <summary>Review incomplete trials</summary>
                  {study.failures.map((f: Row, i: number) => (
                    <p key={i}>
                      {new Date(f.at).toLocaleString()} · {f.config?.model}{" "}
                      {f.config?.mode} · {f.reason}
                    </p>
                  ))}
                </details>
              )}
              <div className="nvtable">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Model",
                        "Mode",
                        "Tokens",
                        "Tokens/s",
                        "First token",
                        "Peak process",
                        "Cache",
                        "Evictions",
                        "I/O wait",
                        "Read/token",
                        "Write/token",
                      ].map((t) => (
                        <th key={t}>{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...history].reverse().map((r) => (
                      <tr key={r.id}>
                        <td>{r.model}</td>
                        <td>{r.mode}</td>
                        <td>{r.n}</td>
                        <td>{fmt(r.tps)}</td>
                        <td>{fmt(r.ttft, " ms")}</td>
                        <td>{gib(r.peakWS)}</td>
                        <td>{gib(r.peakCache)}</td>
                        <td>{fmt(r.evictions)}</td>
                        <td>{fmt(r.waitMs, " ms")}</td>
                        <td>{gib(r.deviceReadPerToken)}</td>
                        <td>{fmt(r.deviceWritePerToken, " MiB", 2 ** 20)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h2>Research conclusions</h2>
              <p>
                {models.some(([, w]) => w > h.load.physical)
                  ? "A model exceeded usable RAM. Review its trial data."
                  : "No measured model exceeded usable RAM."}{" "}
                Drive counters include other applications. Cache limits apply to
                eligible tensors only. Throughput alone cannot establish a
                quality gain.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}

function Phase15({ study: s, download }: { study: Row; download: () => void }) {
  const [group, choose] = useState("frozen");
  const runs: Row[] = s.history;
  const comparisons = Object.entries<Row>(s.groups)
    .filter(([key]) => key.startsWith(group + " "))
    .sort(([a], [b]) => a.localeCompare(b));
  const modes = comparisons.map(([key, g]) => ({ name: key.slice(-1), g }));
  const [mode, focus] = useState("M");
  const selected = modes.find((x) => x.name === mode) ?? modes[0];
  const m = selected?.g ?? {};
  const med = (key: string) => m[key]?.median;
  const bars = (metric: string, scale = 1): [string, number][] =>
    modes.map(({ name, g }) => [
      name + " " + names[name],
      (g[metric]?.median ?? NaN) / scale,
    ]);
  const ops = [
    "reserve",
    "commit",
    "firstTouch",
    "decommit",
    "protect",
    "copy",
    "bind",
    "publish",
    "mapping",
  ];
  const mismatches = runs.filter(
    (x) => x.exact === false || x.routes === false,
  );
  const cases = runs.filter((x) => x.group === group);
  return (
    <>
      <h2>Measured inference · {s.host}</h2>
      <p>
        {s.cpu} · {gib(s.ram)} installed · {s.disk} · {s.at.slice(0, 10)}
      </p>
      <div className="nvbuttons nvphase">
        {["frozen", "holdout"].map((k) => (
          <button key={k} aria-pressed={group === k} onClick={() => choose(k)}>
            {k === "frozen" ? "Primary" : "Independent prompt"}
          </button>
        ))}
        <button onClick={download}>Export JSON</button>
      </div>
      <p>
        Matched 8-token medians at 256 MiB. Windows can retain extra pages.
        Whole-device traffic includes startup and background work.
      </p>
      <div className="nvgrid">
        <Bars title="Decode speed" unit=" t/s" rows={bars("tps")} />
        <Bars
          title="Physical reads per output token"
          unit=" MiB"
          rows={bars("deviceMiBToken")}
        />
        <Bars
          title="Exposed completion wait per token"
          unit=" ms"
          rows={bars("wait")}
        />
        <Bars
          title="Direct reads without an extra copy"
          unit="%"
          rows={bars("coverage", 0.01)}
        />
        <Bars
          title="Generation by pool size · batch varies"
          unit=" t/s"
          rows={Object.entries<Row>(s.capacityStats ?? {})
            .filter(([k]) =>
              k.startsWith(group === "frozen" ? "budget " : "cache-confirm "),
            )
            .map(([k, v]): [string, number] => [
              k.split(" ")[1] + " MiB",
              v.tps?.median,
            ])
            .sort(([a], [b]) => parseInt(a) - parseInt(b))}
        />
        <Bars
          title="Speed by minimum available RAM"
          unit=" t/s"
          rows={cases
            .filter((x) => x.exact !== false)
            .sort((a, b) => a.availableMin - b.availableMin)
            .map((x) => [x.mode + " · " + gib(x.availableMin), x.tps])}
        />
      </div>
      <h2>Memory and critical path</h2>
      <div className="nvbuttons nvphase">
        {modes.map((x) => (
          <button
            key={x.name}
            aria-pressed={x.name === selected?.name}
            onClick={() => focus(x.name)}
          >
            {x.name} {names[x.name]}
          </button>
        ))}
      </div>
      <p>
        {fmt(m.tps?.n)} runs · {fmt(med("slots"))} slots ·{" "}
        {fmt(med("peakLive"))} live at peak · {fmt(med("recycled"))} evictions ·{" "}
        {fmt(med("bindings"))} bindings · {pct(med("cacheRatio"))} cache hits
      </p>
      <div className="nvgrid">
        <Bars
          title="Operation timers · whole request"
          unit=" ms"
          rows={ops.map((k) => [k, med(k)])}
        />
        <Bars
          title="Decode intervals per token"
          unit=" ms"
          rows={[
            "decodeMs",
            "computeToken",
            "memoryToken",
            "submitToken",
            "retireToken",
            "restToken",
          ].map((k) => [k, med(k)])}
        />
        <Bars
          title="Footprint and installed RAM"
          unit=" GiB"
          rows={[
            ["Installed", s.ram / 2 ** 30],
            ...[
              "weights",
              "pool",
              "resident",
              "privatePeak",
              "processPeak",
            ].map((k): [string, number] => [k, med(k) / 2 ** 30]),
          ]}
        />
        <Bars
          title="E prefetch accounting · whole request"
          unit=" MiB"
          rows={["usefulPrefetch", "wastedPrefetch"].map((k) => [
            k,
            s.groups[group + " E"]?.[k]?.median / 2 ** 20,
          ])}
        />
        <Bars
          title="Random direct fixture reads"
          unit=" MB/s"
          rows={Object.entries<Row>(s.bandwidthMBps).map(([k, v]) => [
            k,
            v.median,
          ])}
        />
        <article>
          <h3>Overlap and interpretation</h3>
          <p>
            {fmt(med("completedDuring"))} requests signalled during graph
            segments out of {fmt(med("pending"))} pending observations. Segment
            time outside callbacks includes scheduling and mapped faults. Timers
            can nest. A dash means unavailable.
          </p>
        </article>
      </div>
      <h2>Fidelity and history</h2>
      <p>
        {mismatches.length} divergent runs excluded from comparisons.{" "}
        {s.failures.length} failed or refused attempts. No simulated performance
        values.{" "}
        {runs.some((x) => x.weights > s.ram)
          ? "Review above-RAM trials."
          : "Above-RAM inference remains unverified."}
      </p>
      <div className="nvtable">
        <table>
          <thead>
            <tr>
              {[
                "Group",
                "Mode",
                "Policy",
                "Depth",
                "Prompt",
                "Tokens",
                "MiB",
                "t/s",
                "Logits & IDs",
                "Routes",
                "Device MiB/token",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runs.map((x) => (
              <tr key={x.id}>
                <td>{x.group}</td>
                <td>{x.mode}</td>
                <td>{x.policy}</td>
                <td>{x.depth}</td>
                <td>{x.task}</td>
                <td>{x.n}</td>
                <td>{x.cap}</td>
                <td>{fmt(x.tps)}</td>
                <td>
                  {x.exact == null
                    ? "Unpaired"
                    : x.exact
                      ? "Exact"
                      : "Diverged"}
                </td>
                <td>
                  {x.routes == null ? "—" : x.routes ? "Exact" : "Diverged"}
                </td>
                <td>{fmt(x.deviceMiBToken)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>Failed and incomplete trials</summary>
        {s.failures.map((f: Row, i: number) => (
          <p key={i}>
            {f.group} {f.mode} · {f.reason} {f.diagnostic}
          </p>
        ))}
      </details>
    </>
  );
}

function Atlas({study,download}:{study:Row;download:()=>void}) {
  const [host,choose]=useState(Object.keys(study)[0] ?? "");
  const [section,select]=useState("Inference");
  const record=study[host];
  if (!record) return <p>No local measurements available.</p>;
  const charts: {title:string; unit:string; rows:[string,number][]}[]=record.charts[section] ?? [];
  return <>
    <div className="nvbuttons">
      <label>Measurement host <select value={host} onChange={e=>choose(e.target.value)}>
        {Array.from(new Set([...Object.keys(study),"SERVER-OAH"])).map(k=><option key={k} disabled={!study[k]} value={k}>{k}{!study[k]?" (unavailable)":""}</option>)}
      </select></label>
      <label>Evidence <select value={section} onChange={e=>select(e.target.value)}>
        {Object.keys(record.charts).map(k=><option key={k}>{k}</option>)}
      </select></label>
      <button onClick={download}>Export ATLAS JSON</button>
    </div>
    <p>{record.hardware}</p>
    <p>{record.completed} archived worker records. {record.events} failure or refusal log entries. {record.notes[section]}</p>
    {charts.map(c=><Bars key={c.title} {...c}/>)}
    <p>Snapshot for research review. Device counters include other applications. An expert pool limits only managed weights.</p>
  </>;
}
