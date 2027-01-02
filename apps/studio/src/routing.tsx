import React, { useState } from "react";
import { api } from "./api";
import { useResource } from "./ui";
type Row = Record<string, any>;
export const modes = ["auto", "fast", "balanced", "deep", "manual"];
export function Execution({ x }: { x: Row }) {
  const [note, set] = useState("");
  async function rate(feedback: string) {
    try {
      await api("/routing/" + x.id + "/feedback", "POST", { feedback });
      set("Feedback saved");
    } catch (e) {
      set((e as Error).message);
    }
  }
  return (
    <details className="route-summary">
      <summary>
        {x.category} · Level {x.level} · {x.elapsedMs} ms
      </summary>
      <p>
        {[x.mode, x.model, ...x.tools, x.sources + " sources", x.verification]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p>{x.reason}</p>
      {x.reasoning && x.reasoning.strategy !== "direct" && (
        <section aria-label="Verification">
          <strong>
            {x.reasoning.strategy === "verified"
              ? "Evidence check"
              : x.reasoning.strategy}{" "}
            · {x.reasoning.confidence}
            {["low", "moderate", "high"].includes(x.reasoning.confidence)
              ? " confidence"
              : ""}
          </strong>
          {[
            ["Completed", x.reasoning.operations],
            ["Checks", x.reasoning.methods],
            ["Issues", x.reasoning.failures],
            ["Corrections", x.reasoning.corrections],
            ["Limitations", x.reasoning.limitations],
          ].map(([label, values]) =>
            values?.length ? (
              <p key={label}>
                {label} · {values.join(", ")}
              </p>
            ) : null,
          )}
          {!!x.reasoning.claims && (
            <p>
              Verified claims {x.reasoning.verified} of {x.reasoning.claims} ·{" "}
              {x.reasoning.sourceCount} sources
            </p>
          )}
        </section>
      )}
      {!!x.context?.budget && (
        <p>
          Context used {x.context.used} / {x.context.budget} ·{" "}
          {x.context.memories} memories · {x.context.omitted} omitted turns ·{" "}
          {x.context.sourcesOmitted} omitted excerpts
        </p>
      )}
      {x.fallbacks.map((f: string, i: number) => (
        <p key={i}>{f}</p>
      ))}
      {x.recorded !== false && (
        <div>
          <button type="button" onClick={() => rate("approval")}>
            Good choice
          </button>{" "}
          <button type="button" onClick={() => rate("correction")}>
            Wrong route
          </button>{" "}
          <span role="status">{note}</span>
        </div>
      )}
    </details>
  );
}
export function RoutingPanel({
  settings,
  refresh,
}: {
  settings: Row;
  refresh: () => Promise<void>;
}) {
  const [p, set] = useState(settings),
    [inspect, show] = useState(false),
    [status, tell] = useState("");
  const info = useResource(inspect ? "/routing/inspect" : null);
  const change = (key: string, value: unknown) => set({ ...p, [key]: value });
  async function save() {
    try {
      await api("/routing", "POST", p);
      await refresh();
      tell("Saved for future requests.");
    } catch (e) {
      tell((e as Error).message);
    }
  }
  async function replay(id: string) {
    try {
      const result = await api("/routing/" + id + "/replay", "POST", p);
      tell(
        "Offline selection · " +
          (result.scores[0]?.name ?? "No eligible model") +
          (result.blockedTools.length
            ? " · Blocked " + result.blockedTools.join(", ")
            : ""),
      );
    } catch (e) {
      tell((e as Error).message);
    }
  }
  return (
    <details
      className="route-settings"
      onToggle={(e) => show(e.currentTarget.open)}
    >
      <summary>Routing preferences & evidence</summary>
      <p>
        Defaults apply to personal chats and projects with adaptive models
        enabled. Manual keeps the selected model and explicit skills.
      </p>
      <label>
        Default routing
        <select value={p.mode} onChange={(e) => change("mode", e.target.value)}>
          {modes.map((m) => (
            <option key={m} value={m}>
              {m.toUpperCase()}
            </option>
          ))}
        </select>
      </label>
      {Object.entries({
        enabled: "Adaptive routing",
        advanced: "Adaptive reasoning and verification",
        history: "Save private decision history",
        semantic: "Reuse warm embeddings",
        assist: "Allow warm local classifier",
      }).map(([key, label]) => (
        <label key={key}>
          <input
            type="checkbox"
            checked={p[key]}
            onChange={(e) => change(key, e.target.checked)}
          />
          {label}
        </label>
      ))}
      {p.advanced && p.enabled && (
        <>
          <label>
            Reasoning strategy
            <select
              value={p.strategy}
              onChange={(e) => change("strategy", e.target.value)}
            >
              {[
                "auto",
                "direct",
                "verified",
                "decomposed",
                "comparative",
                "investigative",
                "extended",
              ].map((s) => (
                <option value={s} key={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          {(
            [
              ["maxTimeMs", "Time limit in milliseconds", 1000, 1800000],
              ["maxToolCalls", "Tool calls", 1, 32],
              ["maxTokens", "Generation tokens", 64, 65536],
            ] as const
          ).map(([key, label, min, max]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                min={min}
                max={max}
                value={p[key]}
                onChange={(e) => change(key, Number(e.target.value))}
              />
            </label>
          ))}
        </>
      )}
      {Object.entries({
        retries: "Retries (0–3)",
        memoryMB: "Model RAM cap in MiB (0 uses server)",
        quality: "Quality weight",
        speed: "Speed weight",
        resources: "Memory weight",
        switching: "Switch cost weight",
      }).map(([key, label]) => (
        <label key={key}>
          {label}
          <input
            type="number"
            min={0}
            max={key === "retries" ? 3 : key === "memoryMB" ? 1048576 : 10}
            value={p[key]}
            onChange={(e) => change(key, Number(e.target.value))}
          />
        </label>
      ))}
      <button className="primary" onClick={save}>
        Save routing
      </button>
      {info.error && <p>{info.error}</p>}
      {info.data && (
        <>
          <h3>Models</h3>
          {info.data.models.map((m: Row) => (
            <details key={m.candidate.id + (m.adapter ?? "")}>
              <summary>
                {m.candidate.name}
                {m.adapter ? " · " + m.adapter : ""} ·{" "}
                {m.reason ?? (m.candidate.warm ? "ready" : "cold")}
              </summary>
              <p>
                {m.architecture} · {m.quantization} · {m.nativeContext} native
                context · {Math.round(m.candidate.bytes / 1048576)} MiB
                estimated
              </p>
              <p>Declared · {m.declared.join(", ") || "unknown"}</p>
              {m.measurements.length === 0 && <p>No matching measurements.</p>}
              {m.measurements.map((e: Row, i: number) => (
                <p key={i}>
                  {e.category} · {e.stats.n} checks ·{" "}
                  {e.stats.accuracy == null
                    ? "unscored"
                    : Math.round(e.stats.accuracy * 100) + "%"}{" "}
                  · {e.runtimeCompatible ? "matching runtime" : "historical"}
                </p>
              ))}
              <details>
                <summary>Fingerprint and metrics</summary>
                <pre>{JSON.stringify(m, null, 2)}</pre>
              </details>
            </details>
          ))}
          <h3>Automatic tools</h3>
          <p>
            Uncheck to block automatic use. Project permissions and approvals
            still apply.
          </p>
          {info.data.tools.map((tool: Row) => (
            <div key={tool.id}>
              <label>
                <input
                  type="checkbox"
                  checked={!p.blocked.includes(tool.id)}
                  onChange={(e) =>
                    change(
                      "blocked",
                      e.target.checked
                        ? p.blocked.filter((k: string) => k !== tool.id)
                        : [...p.blocked, tool.id],
                    )
                  }
                />
                {tool.name}
              </label>
              <details>
                <summary>{tool.availability}</summary>
                <pre>{JSON.stringify(tool, null, 2)}</pre>
              </details>
            </div>
          ))}
          <h3>Outcomes</h3>
          {info.data.stats.map((s: Row) => (
            <p key={s.category}>
              {s.category} · {s.requests} requests · {s.verified} verified ·{" "}
              {s.failed} failed
            </p>
          ))}
          <details>
            <summary>Policy revisions</summary>
            {info.data.revisions.map((r: Row) => (
              <button
                key={r.revision}
                onClick={() => set(JSON.parse(r.policy))}
              >
                Preview revision {r.revision}
              </button>
            ))}
          </details>
          <p>
            Replay ranks saved candidates with the settings above. It runs no
            tools.
          </p>
          {info.data.history.slice(0, 15).map((r: Row) => (
            <details key={r.id}>
              <summary>
                {r.category} · {r.channel} · {r.outcome}
              </summary>
              <button onClick={() => replay(r.id)}>Replay offline</button>
              <pre>{JSON.stringify(r, null, 2)}</pre>
            </details>
          ))}
        </>
      )}
      <p role="status">{status}</p>
    </details>
  );
}
