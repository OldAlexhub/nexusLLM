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
  const exportStudy = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(study, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.download = "nvnm-study.json";
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="nvnm">
      <small>RESEARCH / PHASE 1</small>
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
              Drive average {fmt(p.read_bytes / p.ms / 1000, " MB/s read")} ·{" "}
              {fmt(p.write_bytes / p.ms / 1000, " MB/s written")} · Hits{" "}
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
            {new Date(h.at).toLocaleString()} · {h.machine.Model} · {h.cpu.Name}{" "}
            · {h.os.Caption} {h.os.BuildNumber}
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
                {m} · {v.correct}/{v.n} exact answers · {fmt(v.seconds, " s")} ·{" "}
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
            {history.length} completed · {study.failures.length} interruptions
            or refusals · {study.calibrations} calibration and test results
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
            eligible tensors only. Throughput alone cannot establish a quality
            gain.
          </p>
        </>
      )}
    </section>
  );
}
