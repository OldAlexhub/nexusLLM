import { useState } from "react";
import { api } from "./api";
import { Action, Notice, useResource } from "./ui";

type Change = { key: string; label: string; before: unknown; after: unknown };
interface Plan {
  revision: string;
  changes: Change[];
  explanation: string[];
  undo: { id: string; appliedAt: string; changes: Change[] } | null;
}
const value = (input: unknown) =>
  input === null
    ? "Automatic"
    : input === true
      ? "Enabled"
      : input === false
        ? "Disabled"
        : String(input);
function Changes({ changes }: { changes: Change[] }) {
  return (
    <div>
      {changes.map((change) => (
        <div className="list-row" key={change.key}>
          <div>
            <b>{change.label}</b>
            <p>
              Current: {value(change.before)}. Proposed: {value(change.after)}.
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
export function ConfigurationGuide({
  onApplied,
  disabled,
}: {
  onApplied: () => Promise<void>;
  disabled: boolean;
}) {
  const plan = useResource<Plan>("/system/assistant/configuration");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const apply = async (action: "apply" | "undo") => {
    if (!plan.data) return;
    setBusy(true);
    setNotice("");
    try {
      await api("/system/assistant/configuration", "POST", {
        action,
        revision: plan.data.revision,
        confirm: true,
        ...(action === "undo" ? { undoId: plan.data.undo?.id } : {}),
      });
      setNotice(
        action === "apply"
          ? "Recommended settings saved. Existing requests continue running."
          : "Previous resource settings restored.",
      );
      await plan.refresh();
      await onApplied();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Guided configuration">
      <h3>Guided configuration</h3>
      <p>
        Review a conservative CPU starting configuration and apply it without
        editing files.
      </p>
      {plan.error && <Notice error>{plan.error}</Notice>}
      <details>
        <summary>Review recommended configuration</summary>
        {plan.data && (
          <>
            {plan.data.explanation.map((text) => (
              <p key={text}>{text}</p>
            ))}
            <Changes changes={plan.data.changes} />
            {!plan.data.changes.length && (
              <p>The recommended starting settings are already configured.</p>
            )}
            <Action
              disabled={disabled || busy || !plan.data.changes.length}
              run={() => apply("apply")}
            >
              Apply recommended settings
            </Action>
          </>
        )}
        <Action disabled={disabled || busy} run={plan.refresh}>
          Refresh configuration preview
        </Action>
      </details>
      {plan.data?.undo && (
        <details>
          <summary>Review previous settings</summary>
          <p>
            Restore the resource settings from before the change at{" "}
            {new Date(plan.data.undo.appliedAt).toLocaleString()}.
          </p>
          <Changes changes={plan.data.undo.changes} />
          <Action disabled={disabled || busy} run={() => apply("undo")}>
            Restore previous settings
          </Action>
        </details>
      )}
      {notice && <Notice>{notice}</Notice>}
    </section>
  );
}
