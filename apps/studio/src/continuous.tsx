import React, { useState } from "react";
import { api } from "./api";
import { useResource } from "./ui";
import "./continuous.css";
type Row = Record<string, any>;
const route = "/training/continuous";
const tabs = [
  "Overview",
  "New experiment",
  "Datasets",
  "Live & history",
  "Candidates",
  "Reports",
  "Settings",
];
const methods = ["sft", "dpo", "int4"];
const metric = (x: number) => (Number.isFinite(x) ? x.toFixed(3) : "—");
function Detail({ name, data }: { name: string; data: unknown }) {
  return (
    <details>
      <summary>{name}</summary>
      <pre>{JSON.stringify(data, null, 2)}</pre>
    </details>
  );
}
function Chart({ history }: { history: Row[] }) {
  const [axis, set] = useState("loss"),
    [at, point] = useState(-1);
  const series = history.filter((h) => typeof h[axis] === "number");
  if (!history.length) return null;
  const max = Math.max(...series.map((h) => h[axis])),
    min = Math.min(...series.map((h) => h[axis])),
    last = history.at(-1)!.step;
  const y = (v: number) => 100 - ((v - min) * 90) / (max - min || 1);
  const x = (i: number) => 8 + (484 * (i - 1)) / Math.max(1, last - 1);
  const hit = series[at] ?? series.at(-1);
  return (
    <div className="ct-chart">
      <select
        aria-label="Chart metric"
        value={axis}
        onChange={(e) => {
          set(e.target.value);
          point(-1);
        }}
      >
        {[
          "loss",
          "validation",
          "gradientNorm",
          "updateNorm",
          "learningRate",
          "tokensPerSecond",
          "vramBytes",
          "memoryBytes",
        ].map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      {hit && (
        <>
          <strong>
            {" "}
            Step {hit.step} · {hit[axis].toPrecision(5)}
          </strong>
          <svg
            viewBox="0 0 500 110"
            role="img"
            aria-label={axis + " over optimizer steps"}
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              point(
                Math.round(
                  ((e.clientX - r.left) / r.width) * (series.length - 1),
                ),
              );
            }}
          >
            {[10, 55, 100].map((h) => (
              <path key={h} d={"M8 " + h + "H492"} stroke="#dce7e7" />
            ))}
            <polyline
              points={series.map((h) => x(h.step) + "," + y(h[axis])).join(" ")}
              stroke="#087d72"
              fill="none"
              strokeWidth="2"
            />
            <circle cx={x(hit.step)} cy={y(hit[axis])} r="4" fill="#123c48" />
          </svg>
          <input
            type="range"
            aria-label="Inspect step"
            min={0}
            max={series.length - 1}
            value={series.indexOf(hit)}
            onChange={(e) => point(+e.target.value)}
          />
        </>
      )}
    </div>
  );
}
export function Continuous({
  data,
  navigate,
}: {
  data: Row;
  navigate: (x: string) => void;
}) {
  const resource = useResource(route, 5000),
    b = resource.data;
  const [tab, go] = useState(0),
    [notice, msg] = useState(""),
    [busy, lock] = useState(false),
    [preview, show] = useState<Row>(),
    [examples, inspect] = useState<Row[]>(),
    [review, agree] = useState(false);
  const [opts, change] = useState<Row>({
    objective: "Mathematics percentages",
    lab: "mathematics",
    mode: "guided",
    minimum: 12,
    minimumGains: 2,
    minimumValidation: 2,
    minimumTokens: 0,
    families: 3,
    replay: 0,
    maxTrials: 1,
    strategy: "grid",
    maxSeconds: 1800,
    maxStorageMB: 256,
    studies: [],
  });
  const [config, configure] = useState<Row>({
    method: "sft",
    device: data.gpuRuntime?.ready ? "cuda" : "cpu",
    rank: 4,
    steps: 20,
    maxLength: 128,
    learningRate: 0.0002,
    validateEvery: 5,
    checkpointEvery: 5,
    ramBudgetMb: 4096,
    vramBudgetMb: 8192,
    retentionWeight: 0,
  });
  const reset = () => {
    agree(false);
    show(undefined);
    msg("");
  };
  function field(
    key: string,
    label: string,
    items?: string[],
    advanced = false,
  ) {
    const o = advanced ? config : opts;
    const bind = {
      value: o[key] ?? "",
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
      ) => {
        reset();
        const v = e.target.value;
        (advanced ? configure : change)({
          ...o,
          [key]:
            items || key === "objective" ? v : v === "" ? undefined : Number(v),
        });
      },
    };
    return (
      <label key={key}>
        {label}
        {items ? (
          <select {...bind}>
            {items.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        ) : (
          <input
            type={key === "objective" ? "text" : "number"}
            step="any"
            {...bind}
          />
        )}
      </label>
    );
  }
  async function run(fn: () => Promise<void>) {
    lock(true);
    msg("");
    try {
      await fn();
      await resource.refresh();
    } catch (e) {
      msg((e as Error).message);
    } finally {
      lock(false);
    }
  }
  if (!b) return <p>{resource.error || "Reading training history…"}</p>;
  const runs: Row[] = data.runs,
    active = runs.filter((r) => ["queued", "running"].includes(r.status)),
    done = runs.filter((r) => r.metrics),
    sample = b.sample;
  const spec = { ...opts, model: opts.model ?? data.baseModels[0]?.id, config };
  const suggestions = data.baseModels
    .flatMap((m: Row) => {
      const base = data.bases.find(
        (x: Row) => x.ggufCatalogId === m.catalogId && x.ready,
      );
      if (!base) return [];
      return ["cuda", "cpu"].flatMap((device) => {
        const gpu = device === "cuda",
          ram = gpu ? base.researchCudaRamMb : base.minimumCpuRamMb;
        if (
          !base.supportedDevices.includes(device) ||
          !(gpu ? data.gpuRuntime : data.runtime)?.ready ||
          sample.freeMB < ram + 1536 ||
          (gpu && (!sample.gpu || sample.gpu.free < base.minimumVramMb + 2048))
        )
          return [];
        return [{ m, device, ram, gpu, vram: base.minimumVramMb }];
      });
    })
    .sort((a: Row, b: Row) => Number(b.gpu) - Number(a.gpu) || a.ram - b.ram);
  const suggestion = suggestions[0];
  const daily = runs.filter(
    (r) =>
      r.configuration.method &&
      Date.now() - Date.parse(r.updated_at) < 86400000,
  );
  const summary = [
    ["Active", active.length],
    ["Private datasets", data.datasets.length],
    ["Trained", done.length],
    ["Failed", runs.filter((r) => r.status === "failed").length],
    [
      "Ready for review",
      b.trials.filter((x: Row) => !x.blocked && x.stage === "candidate ready")
        .length,
    ],
  ];
  const programs = (
    <>
      {b.programs.map((p: Row) => (
        <article key={p.id}>
          <strong>{p.spec.objective}</strong> · {p.spec.mode} · {p.trials}/
          {p.spec.maxTrials} trials<p>{p.note}</p>
          {p.enabled && (
            <>
              <small>Next check {new Date(+p.due).toLocaleString()} </small>
              <button
                disabled={busy}
                onClick={() =>
                  run(() => api(route + "/stop", "POST", { id: p.id }))
                }
              >
                Stop program
              </button>
            </>
          )}
          <Detail name="Authorization and budgets" data={p.spec} />
        </article>
      ))}
    </>
  );
  return (
    <section className="ct panel">
      <header>
        <div>
          <small>PERSONAL RESEARCH</small>
          <h2>Continuous training</h2>
        </div>
        <button onClick={() => go(1)}>New experiment</button>
      </header>
      <nav>
        {tabs.map((x, i) => (
          <button key={x} aria-pressed={i === tab} onClick={() => go(i)}>
            {x}
          </button>
        ))}
      </nav>
      {(notice || resource.error) && (
        <p role="status">{notice || resource.error}</p>
      )}
      {tab === 0 && (
        <>
          <div className="ct-stats">
            {summary.map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <h3>Resource monitor</h3>
          <p>
            CPU {Math.round(sample.cpu)}% · {sample.freeMB} MiB RAM free ·{" "}
            {sample.gpu
              ? `GPU ${sample.gpu.use}% · ${sample.gpu.free} MiB VRAM free`
              : "GPU telemetry unavailable"}{" "}
            · {Math.floor(sample.diskMB / 1024)} GiB disk free
          </p>
          <p>
            {done.length
              ? "Last trained in recent history · " +
                done[0]!.name +
                " · " +
                done[0]!.updated_at
              : "No completed experiments yet."}{" "}
            Research candidates stay private and cannot replace the active
            model.
          </p>
          <Detail
            name="Storage by file type · bytes in the latest 100 runs"
            data={b.storage}
          />
          <h3>Automatic training</h3>
          <p>
            Night window {b.night.start} – {b.night.end} · {b.zone}.{" "}
            {b.studies.length} studies with approved examples.
          </p>
          {programs}
          <button onClick={() => navigate("Learning Center")}>
            Open Learning Academy
          </button>
        </>
      )}
      {tab === 1 && (
        <>
          <h3>1 · Learning objective</h3>
          <div className="ct-grid">
            {field("objective", "Objective")}
            {field("lab", "Capability", [
              "mathematics",
              "statistics",
              "logic",
              "programming",
              "business",
              "transportation",
              "tools",
              "sql",
              "documents",
              "arabic",
            ])}
            {field("mode", "Training mode", [
              "guided",
              "manual",
              "scheduled",
              "data",
              "weakness",
              "optimize",
            ])}
          </div>
          <h3>2 · Model compatibility</h3>
          {opts.mode === "guided" &&
            (suggestion ? (
              <p>
                For a small trial, {suggestion.m.name} fits current memory on{" "}
                {suggestion.device.toUpperCase()}.{" "}
                <button
                  onClick={() => {
                    reset();
                    change({ ...opts, model: suggestion.m.id });
                    configure({
                      ...config,
                      method: "sft",
                      parentId: undefined,
                      device: suggestion.device,
                      ramBudgetMb: suggestion.ram,
                      vramBudgetMb: suggestion.vram,
                      rank: 4,
                      batchSize: 1,
                      steps: 20,
                      learningRate: 0.0002,
                    });
                  }}
                >
                  Use suggested setup
                </button>
              </p>
            ) : (
              <p>
                No verified local setup fits the current resource sample. Check
                the runtime, weights and available memory.
              </p>
            ))}
          <div className="ct-grid">
            <label>
              Foundation
              <select
                value={spec.model ?? ""}
                onChange={(e) => {
                  reset();
                  change({ ...opts, model: e.target.value });
                }}
              >
                {data.baseModels.map((m: Row) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            {field("method", "Adapter method", methods, true)}
            {field("device", "Device", ["cpu", "cuda"], true)}
          </div>
          <p>
            SFT learns verified answers. DPO needs verified contrasts. INT4
            packs frozen projections on the small CUDA base.
          </p>
          <h3>3 · Dataset builder</h3>
          <p>
            All matching approved personal Academy studies by default. Select
            individual studies to narrow the pool.
          </p>
          {b.studies.map((s: Row) => (
            <label key={s.id}>
              <input
                type="checkbox"
                checked={opts.studies.includes(s.id)}
                onChange={(e) => {
                  reset();
                  change({
                    ...opts,
                    studies: e.target.checked
                      ? [...opts.studies, s.id]
                      : opts.studies.filter((x: string) => x !== s.id),
                  });
                }}
              />
              {s.lab} · {s.n} approved · {s.id}
            </label>
          ))}
          <div className="ct-grid">
            {field("minimum", "Minimum domain examples")}
            {field("families", "Distinct families")}
            {field("minimumTokens", "Minimum training tokens")}
            {field("minimumValidation", "Minimum validation examples")}
            {field("minimumGains", "Minimum new passes (out of 8)")}
            {field("replay", "Replay share (%)")}
            {field("retentionWeight", "Replay KL weight", undefined, true)}
          </div>
          <label>
            <input
              type="checkbox"
              checked={!!opts.distill}
              onChange={(e) => {
                reset();
                change({ ...opts, distill: e.target.checked });
              }}
            />{" "}
            Use independently verified teacher answers for SFT
          </label>
          <h3>4 · Resource limits and schedule</h3>
          <div className="ct-grid">
            {field("ramBudgetMb", "RAM (MiB)", undefined, true)}
            {field("vramBudgetMb", "VRAM (MiB)", undefined, true)}
            {field("maxSeconds", "Total seconds")}
            {field("maxStorageMB", "Storage (MiB)")}
            {field("maxTrials", "Trial limit")}
            {opts.mode === "optimize" &&
              field("strategy", "Search", ["grid", "random", "halving"])}
          </div>
          <p>
            Scheduled runs use {b.night.start} – {b.night.end} in {b.zone}. Data
            and weakness programs wait for new evidence. Optimization ranks
            trials by validation loss.
          </p>
          <details>
            <summary>
              Advanced settings · hyperparameters and validation
            </summary>
            <div className="ct-grid">
              {[
                "learningRate",
                "steps",
                "rank",
                "alpha",
                "dropout",
                "batchSize",
                "accumulation",
                "epochs",
                "warmup",
                "weightDecay",
                "clip",
                "maxLength",
                "validateEvery",
                "checkpointEvery",
                "patience",
                "minDelta",
                "seed",
                "beta",
              ].map((k) => field(k, k, undefined, true))}
              {field(
                "scheduler",
                "Learning rate",
                ["constant", "linear"],
                true,
              )}
              {field("optimizer", "Optimizer", ["adamw", "adam"], true)}
              <label>
                Attention projections
                <select
                  value={config.targets?.join(",") ?? "q_proj,v_proj"}
                  onChange={(e) => {
                    reset();
                    configure({
                      ...config,
                      targets: e.target.value.split(","),
                    });
                  }}
                >
                  <option value="q_proj,v_proj">Query and value</option>
                  <option value="q_proj">Query</option>
                  <option value="v_proj">Value</option>
                </select>
              </label>
              <label>
                Continue SFT
                <select
                  value={config.parentId ?? ""}
                  onChange={(e) => {
                    reset();
                    configure({
                      ...config,
                      parentId: e.target.value || undefined,
                    });
                  }}
                >
                  <option value="">Fresh adapter</option>
                  {done
                    .filter(
                      (x) =>
                        x.configuration.method === "sft" &&
                        x.base_model_id === spec.model,
                    )
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name} · {x.id}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          </details>
          <h3>5 · Review and authorize</h3>
          <button
            disabled={busy || !spec.model}
            onClick={() =>
              run(async () => {
                show(await api(route + "/preview", "POST", { spec }));
              })
            }
          >
            Check readiness
          </button>
          {!spec.model && <p>Import a supported local model to begin.</p>}
          {preview && (
            <>
              <p>
                {preview.reason || "Technical example threshold met"} ·{" "}
                {preview.hardware.reason || "Resources available"}
              </p>
              <p>
                {preview.manifest.train} training · {preview.manifest.replay}{" "}
                replay · {preview.manifest.validation} validation ·{" "}
                {preview.manifest.families} families. This threshold only
                establishes technical readiness.
              </p>
              <Detail name="Inspect examples and lineage" data={preview} />
              <Detail name="Review configuration" data={spec} />
              <label>
                <input
                  type="checkbox"
                  checked={review}
                  onChange={(e) => agree(e.target.checked)}
                />{" "}
                I authorize private training with these limits and eligible
                examples
                {!opts.studies.length ? " including future approvals" : ""}.
              </label>
              <button
                disabled={
                  !review ||
                  busy ||
                  !!(
                    (preview.reason || preview.hardware.reason) &&
                    ["manual", "guided"].includes(opts.mode)
                  )
                }
                onClick={() =>
                  run(async () => {
                    await api(route + "/enable", "POST", {
                      spec,
                      consent: true,
                    });
                    reset();
                    go(0);
                  })
                }
              >
                Authorize experiment
              </button>
            </>
          )}
        </>
      )}
      {tab === 2 && (
        <>
          <h3>Dataset explorer</h3>
          <p>
            Inspect up to 100 examples per private snapshot. Prepare more in
            Learning Academy or upload approved JSONL below.
          </p>
          {data.datasets.map((d: Row) => (
            <article key={d.id}>
              {d.name} · {d.train_examples} training · {d.validation_examples}{" "}
              validation{" "}
              <button
                onClick={() =>
                  run(async () =>
                    inspect(
                      await api(route + "/inspect", "POST", { id: d.id }),
                    ),
                  )
                }
              >
                Inspect
              </button>
            </article>
          ))}
          {examples && <pre>{JSON.stringify(examples, null, 2)}</pre>}
        </>
      )}
      {tab === 3 && (
        <>
          <h3>Active training and checkpoint manager</h3>
          <p>
            Pause saves after the current step. Cancel below retains the last
            complete checkpoint. Resume after the worker releases its lease.
          </p>
          <div className="ct-grid">
            {runs.map((r) => (
              <article key={r.id}>
                <strong>{r.name}</strong> · {r.status}
                <p>
                  {r.error || r.progress.phase}{" "}
                  {r.metrics?.steps ?? r.progress.step} /{" "}
                  {r.configuration.steps} steps
                </p>
                {r.status === "running" && r.configuration.method && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(() => api(route + "/pause", "POST", { id: r.id }))
                    }
                  >
                    Pause after step
                  </button>
                )}
                <Chart
                  history={r.metrics?.history ?? r.progress.history ?? []}
                />
                {r.progress.step > 0 && (
                  <p>
                    Epoch {metric(r.progress.epoch)} · Loss{" "}
                    {metric(r.progress.loss)} · Gradient{" "}
                    {metric(r.progress.gradientNorm)} ·{" "}
                    {Math.round(r.progress.tokensPerSecond ?? 0)} tokens/s ·
                    Last checkpoint {r.progress.lastCheckpoint ?? "—"}
                  </p>
                )}
                <Detail name="Latest worker measurements" data={r.progress} />
                <Detail
                  name="Configuration and checkpoint"
                  data={{
                    ...r.configuration,
                    checkpoint: r.metrics?.checkpointSha256,
                  }}
                />
              </article>
            ))}
          </div>
        </>
      )}
      {(tab === 4 || tab === 5) && (
        <>
          <h3>
            {tab === 4
              ? "Adapter registry and capability retention"
              : "Training reports"}
          </h3>
          {tab === 5 && (
            <>
              <h3>Last 24 hours</h3>
              <p>
                {daily.length} research runs updated ·{" "}
                {daily.filter((r) => r.status === "failed").length} failed ·{" "}
                {daily.reduce((n, r) => n + (r.metrics?.steps ?? 0), 0)}{" "}
                optimizer steps across completed runs
              </p>
              <Detail
                name="Daily experiment details"
                data={daily.map((r) => ({
                  name: r.name,
                  base: r.base_model_id,
                  dataset: r.dataset_id,
                  status: r.status,
                  steps: r.metrics?.steps,
                  delta: r.metrics?.validationDelta,
                  error: r.error,
                }))}
              />
            </>
          )}
          {tab === 4 && (
            <>
              <h3>Private artifact transfer</h3>
              <p>
                Export a research GGUF to this device. Imported adapters stay
                quarantined and cannot run.
              </p>
              <label>
                Matching base
                <select
                  value={spec.model ?? ""}
                  onChange={(e) => {
                    reset();
                    change({ ...opts, model: e.target.value });
                  }}
                >
                  {data.baseModels.map((m: Row) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Import for verification
                <input
                  type="file"
                  accept=".json"
                  disabled={busy || !spec.model}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f)
                      void run(async () => {
                        if (f.size > 46 * 1048576)
                          throw Error("File too large.");
                        await api(route + "/import", "POST", {
                          base: spec.model,
                          bundle: JSON.parse(await f.text()),
                        });
                        msg("Verified layout. Import quarantined.");
                      });
                  }}
                />
              </label>
              {b.imports.length > 0 && (
                <Detail name="Quarantined transfers" data={b.imports} />
              )}
              {runs
                .filter((r) => r.configuration.method)
                .map((r) => (
                  <article key={r.id}>
                    {r.name} · {r.research_archived ? "Archived" : r.status}
                    <p>
                      {r.base_model_id} → {r.configuration.parentId ?? "Fresh"}{" "}
                      → {r.dataset_id} → {r.id}
                    </p>
                    {!r.research_archived && r.status === "trained" && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            const result = await api(
                              route + "/export",
                              "POST",
                              { id: r.id },
                            );
                            const url = URL.createObjectURL(
                              new Blob([JSON.stringify(result)], {
                                type: "application/json",
                              }),
                            );
                            const a = document.createElement("a");
                            a.href = url;
                            a.download = r.id + ".json";
                            a.click();
                            setTimeout(() => URL.revokeObjectURL(url), 5000);
                          })
                        }
                      >
                        Export privately
                      </button>
                    )}
                    {!r.research_archived &&
                      ["failed", "trained", "cancelled"].includes(r.status) && (
                        <button
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                "Archive this run permanently, remove incomplete temporary files and block reuse of descendants?",
                              )
                            )
                              void run(() =>
                                api(route + "/archive", "POST", { id: r.id }),
                              );
                          }}
                        >
                          Archive
                        </button>
                      )}
                  </article>
                ))}
            </>
          )}
          {!b.trials.length && (
            <p>
              Independent comparisons appear after an Academy experiment
              completes.
            </p>
          )}
          {b.trials.map((x: Row) => {
            const r = runs.find((r) => r.id === x.run);
            return (
              <article key={x.run}>
                <strong>
                  {r?.name} ·{" "}
                  {x.blocked || (r?.research_archived ? "archived" : x.stage)}
                </strong>
                <small> {x.run}</small>
                <p>{x.evidence?.advice ?? r?.error}</p>
                {x.evidence?.groups.map((g: Row) => (
                  <p key={g.group}>
                    {g.group} · {g.before} → {g.after} / {g.total} correct ·{" "}
                    {g.lost} lost
                  </p>
                ))}
                <Detail name="Independent responses" data={x.evidence} />
                <Detail
                  name="Lineage and measurements"
                  data={{
                    manifest: x.manifest,
                    metrics: r?.metrics,
                    config: r?.configuration,
                    sha: r?.adapter_sha256,
                  }}
                />
              </article>
            );
          })}
          {tab === 5 && programs}
        </>
      )}
      {tab === 6 && (
        <>
          <h3>Privacy and permissions</h3>
          <p>
            Only approved synthetic personal examples enter automatic training.
            Withdraw a source in Learning Academy to quarantine dependent
            snapshots. Stored weights require separate removal.
          </p>
          <button onClick={() => navigate("Learning Center")}>
            Learning controls
          </button>
          <h3>Model compatibility</h3>
          {data.bases.map((x: Row) => (
            <article key={x.id}>
              {x.name} · {x.ready ? "Weights present" : "Weights missing"} ·{" "}
              {x.supportedDevices.join(", ")}{" "}
              <Detail name="Revision and requirements" data={x} />
            </article>
          ))}
          <Detail name="Night schedule" data={b.night} />
        </>
      )}
    </section>
  );
}
