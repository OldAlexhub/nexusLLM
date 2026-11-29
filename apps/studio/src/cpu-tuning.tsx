import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Action, Notice, useResource } from "./ui";
import type { TuningReport } from "../../server/src/modules/diagnostics/tuning";

export function CpuTuning({ onApplied }: { onApplied: () => Promise<void> }) {
  const resource = useResource<{
    running: boolean;
    models: { id: string; name: string }[];
    result: TuningReport | null;
  }>("/system/assistant/tuning");
  const [modelId, setModel] = useState("");
  const [busy, setBusy] = useState(false),
    [reviewed, setReviewed] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [result, setResult] = useState<TuningReport | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    setResult(resource.data?.result ?? null);
    setReviewed(false);
  }, [resource.data]);
  useEffect(() => () => controller.current?.abort(), []);
  async function measure() {
    const selected = modelId || resource.data?.models[0]?.id;
    if (!selected) return;
    const ctl = new AbortController();
    controller.current = ctl;
    setBusy(true);
    setError("");
    setNotice("");
    setReviewed(false);
    try {
      const measured = await api<TuningReport>(
        "/system/assistant/tuning",
        "POST",
        { modelId: selected, confirm: true },
        ctl.signal,
      );
      setResult(measured);
    } catch (e) {
      setError(
        ctl.signal.aborted
          ? "Probe cancelled. Its worker is stopping; existing settings remain unchanged."
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
      controller.current = null;
    }
  }
  return (
    <section aria-label="Measured CPU tuning">
      <h3>Measured CPU tuning</h3>
      <p>
        Compare allowed CPU thread counts using a verified model up to 1 GiB.
        The short probe reserves memory, uses fixed prompts and may take up to
        two minutes. Run it during a quiet period for more useful timings.
      </p>
      <label>
        CPU probe model
        <select
          value={modelId || resource.data?.models[0]?.id || ""}
          onChange={(e) => setModel(e.target.value)}
          disabled={busy}
        >
          {resource.data?.models.map((model) => (
            <option key={model.id} value={model.id}>
              {model.name}
            </option>
          ))}
        </select>
      </label>
      {!resource.data?.models.length && (
        <p>
          Import a verified small chat model in Model Manager to enable this
          probe.
        </p>
      )}
      <div className="row">
        <button
          type="button"
          disabled={busy || !resource.data?.models.length}
          onClick={() => void measure()}
        >
          {busy ? "Measuring CPU settings…" : "Measure CPU settings"}
        </button>
        {busy && (
          <button
            type="button"
            className="secondary"
            onClick={() => controller.current?.abort()}
          >
            Cancel CPU probe
          </button>
        )}
      </div>
      {resource.error && <Notice error>{resource.error}</Notice>}
      {error && <Notice error>{error}</Notice>}
      {result && (
        <div aria-label="CPU tuning result">
          <p>
            {result.modelName} · {new Date(result.finishedAt).toLocaleString()}{" "}
            · {result.samples.length} recorded samples
          </p>
          {result.error && <Notice error>{result.error}</Notice>}
          {result.scores.map((score) => (
            <p key={score.threads}>
              {score.threads} threads: {score.tokensPerSecond.toFixed(1)}{" "}
              tokens/s · {score.relativeToBaseline.toFixed(2)}× the
              current-thread probe
            </p>
          ))}
          <p>{result.reason}</p>
          <small>
            These are short upstream-runtime measurements on this machine. They
            do not establish a general optimum or an original inference
            improvement.
          </small>
          {result.recommendedThreads !== null && (
            <>
              <p>
                Proposed CPU threads: <b>{result.recommendedThreads}</b>. New
                worker allocations use this value. Existing requests continue;
                other resource settings are preserved.
              </p>
            <label className="check">
                <input
                  type="checkbox"
                  checked={reviewed}
                  disabled={busy}
                  onChange={(e) => setReviewed(e.target.checked)}
                />
                I reviewed the measurements and approve this thread setting.
              </label>
              <Action
                disabled={busy || !reviewed}
                run={async () => {
                  await api("/system/assistant/tuning/apply", "POST", {
                    runId: result.id,
                    confirm: true,
                  });
                  setNotice(
                    "Measured CPU setting saved. Review previous settings below to undo it.",
                  );
                  setReviewed(false);
                  await onApplied();
                }}
              >
                Apply measured CPU setting
              </Action>
            </>
          )}
          <Action
            disabled={busy}
            run={() => {
              const url = URL.createObjectURL(
                new Blob([JSON.stringify(result, null, 2) + "\n"], {
                  type: "application/json",
                }),
              );
              const link = document.createElement("a");
              link.href = url;
              link.download = `cpu-tuning-${result.id}.json`;
              link.click();
              URL.revokeObjectURL(url);
            }}
          >
            Download CPU measurements
          </Action>
        </div>
      )}
      {notice && <Notice>{notice}</Notice>}
    </section>
  );
}
