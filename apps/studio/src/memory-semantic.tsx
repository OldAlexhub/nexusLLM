import { useState } from "react";
import { api } from "./api";
import { Action, Notice, useResource } from "./ui";
type Source = {
  id: string;
  content: string;
  validUntil: string | null;
  updatedAt: string;
};
type Pair = {
  sources: Source[];
  revision: string;
  similarity: number;
  reasons: string[];
  possibleConflict: boolean;
};
type Scan = {
  examined: number;
  omitted: number;
  totalPairs?: number;
  modelId: string | null;
  pairs: Pair[];
};
type Receipt = {
  id: string;
  created_at: string;
  sources: {
    id: string;
    content: string | null;
    status: string;
    changedSinceReview: boolean;
  }[];
  memory: { content: string };
};

function ReviewPair({
  pair,
  projectId,
  applied,
}: {
  pair: Pair;
  projectId: string | null;
  applied: () => Promise<void>;
}) {
  const [content, setContent] = useState(""),
    [confirmed, setConfirmed] = useState(false);
  return (
    <article className="panel compact">
      <h3>
        {pair.possibleConflict
          ? "Check a possible conflict"
          : "Review related facts"}
      </h3>
      <small>
        Similarity: {pair.similarity.toFixed(3)} · This is not a correctness
        score.
      </small>
      <ul>
        {pair.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      {pair.sources.map((source) => (
        <blockquote key={source.id}>
          {source.content}
          <br />
          <small>
            {source.validUntil
              ? `Expires ${new Date(source.validUntil).toLocaleString()}`
              : "No expiry"}
          </small>
        </blockquote>
      ))}
      <label>
        Approved consolidated fact
        <textarea
          value={content}
          maxLength={4000}
          onChange={(event) => {
            setContent(event.target.value);
            setConfirmed(false);
          }}
          placeholder="Write the accurate fact to retain, preserving any details that still matter."
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        I reviewed both sources and approve this fact. Archive the two
        originals.
      </label>
      <small>
        The consolidated fact inherits the earliest source expiry. The originals
        remain available in archived memory until you delete them.
      </small>
      <Action
        disabled={!confirmed || !content.trim()}
        run={async () => {
          await api("/memory/reconcile", "POST", {
            projectId,
            ids: pair.sources.map((source) => source.id),
            revision: pair.revision,
            content,
            confirm: true,
          });
          await applied();
        }}
      >
        Save reviewed fact
      </Action>
    </article>
  );
}
export function SemanticMemory({
  projectId,
  changed,
}: {
  projectId: string | null;
  changed: () => Promise<unknown>;
}) {
  const [scan, setScan] = useState<Scan | null>(null),
    [notice, setNotice] = useState("");
  const history = useResource<Receipt[]>(
    `/memory/reconciliations${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`,
  );
  return (
    <details className="panel">
      <summary>Review related memories</summary>
      <p>
        Use local embeddings to find related facts and possible conflicts in
        this memory scope. Similarity alone cannot tell whether facts agree.
        Nothing is changed until you approve the replacement text.
      </p>
      <Action
        run={async () => {
          setNotice("");
          setScan(null);
          setScan(await api("/memory/semantic-review", "POST", { projectId }));
        }}
      >
        Find related memories
      </Action>
      {notice && <Notice>{notice}</Notice>}
      {scan && (
        <>
          <p>
            Examined {scan.examined} memories; {scan.omitted} omitted by scan
            limits. Showing {scan.pairs.length} of {scan.totalPairs ?? 0}{" "}
            candidate pairs.
          </p>
          {!scan.pairs.length && (
            <p>
              No candidates found. This does not establish that every fact is
              consistent.
            </p>
          )}
          {scan.pairs.map((pair) => (
            <ReviewPair
              key={pair.revision}
              pair={pair}
              projectId={projectId}
              applied={async () => {
                setScan(null);
                setNotice(
                  "Approved fact saved; both originals archived. Run a new scan to review more.",
                );
                await changed();
                await history.refresh();
              }}
            />
          ))}
        </>
      )}
      {history.error && <Notice error>{history.error}</Notice>}
      {!!history.data?.length && (
        <details>
          <summary>Consolidation history</summary>
          {history.data.map((receipt) => (
            <article className="panel compact" key={receipt.id}>
              <small>{new Date(receipt.created_at).toLocaleString()}</small>
              <p>{receipt.memory.content}</p>
              {receipt.sources.map((source) => (
                <blockquote key={source.id}>
                  {source.content ?? "Source memory deleted"}
                  <br />
                  <small>
                    {source.status}
                    {source.changedSinceReview ? " · edited since review" : ""}
                  </small>
                </blockquote>
              ))}
            </article>
          ))}
        </details>
      )}
    </details>
  );
}
