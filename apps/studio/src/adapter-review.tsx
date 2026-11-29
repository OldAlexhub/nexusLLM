import { useEffect, useState } from "react";
import { api } from "./api";
import { Action, Notice, useResource } from "./ui";
import type { AdapterComparison } from "../../server/src/modules/training/review";

export function AdapterReview({
  id,
  lossRegressed,
  onApproved,
  onEvaluate,
}: {
  id: string;
  lossRegressed: boolean;
  onApproved: () => Promise<void>;
  onEvaluate: () => void;
}) {
  const resource = useResource<{
    token: string;
    comparisons: AdapterComparison[];
  }>(`/training/runs/${id}/review`, 3000);
  const [reviewed, setReviewed] = useState(false);
  useEffect(() => setReviewed(false), [resource.data?.token]);
  const data = resource.data;
  const regressed = data?.comparisons.some((c) => c.regressed > 0) ?? false;
  return (
    <section aria-label="Adapter answer review">
      <h4>Answer quality before approval</h4>
      {resource.error && <Notice error>{resource.error}</Notice>}
      <p>
        Compare this private candidate with its base in Evaluation. Include
        independent domain questions and general checks. It remains unavailable
        to chat and specialists until approved.
      </p>
      <button onClick={onEvaluate}>Evaluate before approval</button>
      {data && (
        <>
          {!data.comparisons.length && (
            <Notice>
              No matching completed answer comparison. Use at least four
              questions and compare the base model with this candidate.
            </Notice>
          )}
          {data.comparisons.map((c) => (
            <details key={c.id}>
              <summary>
                {c.name}: base {c.basePassed}/{c.total}, adapter{" "}
                {c.adapterPassed}/{c.total}; {c.improved} improved,{" "}
                {c.regressed} regressed
              </summary>
              {c.cases.map((test, index) => (
                <div className="panel" key={index}>
                  <b>{test.prompt}</b>
                  <p>
                    Expected ({test.rule}): {test.expected}
                  </p>
                  <p>
                    Base ({test.basePassed ? "pass" : "fail"}):{" "}
                    {test.baseAnswer}
                  </p>
                  <p>
                    Adapter ({test.adapterPassed ? "pass" : "fail"}):{" "}
                    {test.adapterAnswer}
                  </p>
                </div>
              ))}
            </details>
          ))}
          {regressed && (
            <Notice error>
              Previously passing answers failed with this adapter. Gains in
              other answers do not erase these regressions.
            </Notice>
          )}
          {lossRegressed && (
            <Notice error>Held-out training loss also worsened.</Notice>
          )}
          <p>
            These checks cover the selected questions only. Lower training loss
            does not establish answer quality.
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            I reviewed the evidence and{" "}
            {data.comparisons.length
              ? "accept the shown results"
              : "accept that answer quality is unevaluated"}
            {regressed || lossRegressed
              ? ", including the measured regressions"
              : ""}{" "}
            for this workspace.
          </label>
          <Action
            className="primary"
            disabled={!reviewed || !!resource.error}
            run={async () => {
              try {
                await api(`/training/runs/${id}/approve`, "POST", {
                  confirm: true,
                  acceptRegression: lossRegressed,
                  answerReview: {
                    token: data.token,
                    acceptRegression: regressed,
                    acceptUnevaluated: !data.comparisons.length,
                  },
                });
                await onApproved();
              } catch (error) {
                await resource.refresh();
                throw error;
              }
            }}
          >
            Approve adapter
          </Action>
        </>
      )}
    </section>
  );
}
