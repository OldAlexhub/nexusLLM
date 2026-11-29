import { useEffect, useRef, useState } from "react";
import { api, bytes } from "./api";
import { Action, Notice, useResource } from "./ui";
import { ConfigurationGuide } from "./configuration-guide";
import { CpuTuning } from "./cpu-tuning";

interface Check {
  id: string;
  label: string;
  status: string;
  evidence: string;
  nextStep: string;
  page: string;
}
interface Snapshot {
  capturedAt: string;
  checks: Check[];
  canExplain: boolean;
  recommendedModelId: string | null;
  models: {
    id: string;
    name: string;
    fits: boolean;
    estimatedRamBytes: number | null;
  }[];
}
export function SystemAssistant({
  navigate,
  onConfigured,
}: {
  navigate: (page: string) => void;
  onConfigured: () => Promise<void>;
}) {
  const resource = useResource<Snapshot>("/system/assistant");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [question, setQuestion] = useState(
    "What should I do next to get this server ready?",
  );
  const [answer, setAnswer] = useState("");
  const [model, setModel] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [configurationRevision, setConfigurationRevision] = useState(0);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    setSnapshot(resource.data);
  }, [resource.data]);
  useEffect(() => () => request.current?.abort(), []);
  return (
    <section className="panel" aria-label="Administrative assistant">
      <h2>Administrative assistant</h2>
      <CpuTuning
        onApplied={async () => {
          setConfigurationRevision((n) => n + 1);
          setAnswer("");
          await resource.refresh();
          await onConfigured();
        }}
      />
      <p>
        Check this installation and ask your local AI to explain the next step.
      </p>
      {resource.error && <Notice error>{resource.error}</Notice>}
      {snapshot && (
        <>
          <p>
            {snapshot.checks.filter((c) => c.status === "pass").length} checks
            passed ·{" "}
            {snapshot.checks.filter((c) => c.status === "attention").length}{" "}
            need attention ·{" "}
            {snapshot.checks.filter((c) => c.status === "unverified").length}{" "}
            unverified
          </p>
          <small>
            Checked {new Date(snapshot.capturedAt).toLocaleString()}
          </small>
          <details>
            <summary>Measured checks and next steps</summary>
            {snapshot.checks.map((c) => (
              <div className="list-row" key={c.id}>
                <div className="grow">
                  <b>
                    {c.label} · {c.status}
                  </b>
                  <p>{c.evidence}</p>
                  {c.status !== "pass" && (
                    <>
                      <p>{c.nextStep}</p>
                      <button
                        className="secondary"
                        onClick={() => navigate(c.page)}
                      >
                        Open {c.page}
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </details>
          <Action run={resource.refresh} disabled={busy}>
            Refresh checks
          </Action>
          <ConfigurationGuide
            key={configurationRevision}
            disabled={busy}
            onApplied={async () => {
              setAnswer("");
              await resource.refresh();
              await onConfigured();
            }}
          />
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (busy) return;
              const controller = new AbortController();
              request.current = controller;
              setBusy(true);
              setError("");
              setAnswer("");
              setModel("");
              try {
                const result = await api<{
                  snapshot: Snapshot;
                  answer: string;
                  model: string;
                }>(
                  "/system/assistant",
                  "POST",
                  { question },
                  controller.signal,
                );
                setSnapshot(result.snapshot);
                setAnswer(result.answer);
                setModel(result.model);
              } catch (error) {
                setError(
                  controller.signal.aborted
                    ? "Explanation cancelled."
                    : (error as Error).message,
                );
              } finally {
                setBusy(false);
                request.current = null;
              }
            }}
          >
            <label>
              Ask about this installation
              <textarea
                aria-label="Ask about this installation"
                value={question}
                maxLength={1000}
                required
                disabled={busy}
                onChange={(e) => setQuestion(e.target.value)}
              />
            </label>
            <div className="row">
              <button
                disabled={busy || !snapshot.canExplain || !question.trim()}
              >
                {busy ? "Preparing explanation…" : "Explain with local AI"}
              </button>
              {busy && (
                <button
                  className="secondary"
                  type="button"
                  onClick={() => request.current?.abort()}
                >
                  Cancel explanation
                </button>
              )}
            </div>
          </form>
          {!snapshot.canExplain && (
            <Notice>
              The checks work without AI. Verify a small licensed chat model and
              install the runtime in Model Manager to enable explanations.
            </Notice>
          )}
          {snapshot.models.find(
            (m) => m.id === snapshot.recommendedModelId,
          ) && (
            <small>
              Uses{" "}
              {
                snapshot.models.find(
                  (m) => m.id === snapshot.recommendedModelId,
                )!.name
              }
              ; estimated memory{" "}
              {bytes(
                snapshot.models.find(
                  (m) => m.id === snapshot.recommendedModelId,
                )!.estimatedRamBytes,
              )}
              . Your default model stays the same.
            </small>
          )}
        </>
      )}
      {error && <Notice error>{error}</Notice>}
      {answer && (
        <div aria-label="Administrative AI explanation">
          <h3>AI explanation · {model}</h3>
          <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {answer}
          </div>
          <p>
            Compare this explanation with the measured checks. No configuration
            changes were applied.
          </p>
        </div>
      )}
    </section>
  );
}
