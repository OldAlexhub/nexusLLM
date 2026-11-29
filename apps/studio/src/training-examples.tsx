import { useState } from "react";
import { Notice, useResource } from "./ui";

type Message = { id: string; role: string; content: string; status: string };
type Example = { prompt: string; response: string };
const key = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

export function ReviewedExamples({
  jsonl,
  append,
}: {
  jsonl: string;
  append: (text: string) => void;
}) {
  const conversations =
    useResource<{ id: string; title: string }[]>("/conversations");
  const [conversation, setConversation] = useState("");
  const history = useResource<{ id: string; messages: Message[] }>(
    conversation ? `/conversations/${encodeURIComponent(conversation)}` : null,
  );
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState<Example | null>(null);
  const [approved, setApproved] = useState(false);
  const [reviewed, setReviewed] = useState<Example[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const candidates: (Example & { id: string })[] = [];
  const messages =
    history.data?.id === conversation ? history.data.messages : [];
  for (let i = 1; i < messages.length; i++) {
    const answer = messages[i]!,
      prompt = messages[i - 1]!;
    if (
      answer.role === "assistant" &&
      answer.status === "complete" &&
      prompt.role === "user" &&
      prompt.status === "complete" &&
      answer.content.trim() &&
      prompt.content.trim()
    )
      candidates.push({
        id: answer.id,
        prompt: prompt.content,
        response: answer.content,
      });
  }
  const existing = () => {
    const keys = new Set<string>();
    for (const line of jsonl.split(/\r?\n/).filter((l) => l.trim())) {
      const row = JSON.parse(line);
      if (typeof row.prompt !== "string")
        throw new Error(
          "Fix the existing dataset examples before adding reviewed responses.",
        );
      keys.add(key(row.prompt));
    }
    return keys;
  };
  return (
    <details className="panel">
      <summary>Prepare a dataset from reviewed conversations</summary>
      <p>
        Choose your own completed responses, correct mistakes and make each
        prompt understandable on its own. Remove private details you do not want
        in a trained model. Nothing is trained automatically.
      </p>
      {conversations.error && <Notice error>{conversations.error}</Notice>}
      <label>
        Source conversation
        <select
          aria-label="Source conversation"
          value={conversation}
          onChange={(e) => {
            setConversation(e.target.value);
            setSelected("");
            setDraft(null);
            setApproved(false);
          }}
        >
          <option value="">Choose a conversation</option>
          {(conversations.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
      </label>
      {history.error && <Notice error>{history.error}</Notice>}
      {history.data && (
        <label>
          Completed response
          <select
            aria-label="Completed response"
            value={selected}
            onChange={(e) => {
              setSelected(e.target.value);
              const candidate = candidates.find((c) => c.id === e.target.value);
              setDraft(
                candidate
                  ? { prompt: candidate.prompt, response: candidate.response }
                  : null,
              );
              setApproved(false);
              setError("");
              setNotice("");
            }}
          >
            <option value="">Choose a response to review</option>
            {candidates.map((c, i) => (
              <option key={c.id} value={c.id}>
                {i + 1}. {c.prompt.slice(0, 100)}
              </option>
            ))}
          </select>
        </label>
      )}
      {history.data && !candidates.length && (
        <Notice>
          This conversation has no completed question-and-answer pairs.
          Cancelled and failed responses are excluded.
        </Notice>
      )}
      {draft && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            setNotice("");
            try {
              if (!approved)
                throw new Error("Review and approve this example first.");
              const example = {
                prompt: draft.prompt.trim(),
                response: draft.response.trim(),
              };
              if (
                !example.prompt ||
                !example.response ||
                example.prompt.length > 8000 ||
                example.response.length > 8000
              )
                throw new Error(
                  "Keep each prompt and response between 1 and 8,000 characters.",
                );
              if (reviewed.length >= 200)
                throw new Error(
                  "Add these 200 reviewed examples to the dataset before collecting more.",
                );
              if (
                reviewed.some((r) => key(r.prompt) === key(example.prompt)) ||
                existing().has(key(example.prompt))
              )
                throw new Error(
                  "This prompt is already included. Review the existing example instead of adding a duplicate.",
                );
              setReviewed([...reviewed, example]);
              setApproved(false);
              setDraft(null);
              setSelected("");
              setNotice("Approved example added to this browser draft.");
            } catch (error) {
              setError((error as Error).message);
            }
          }}
        >
          <label>
            Standalone training prompt
            <textarea
              aria-label="Standalone training prompt"
              required
              maxLength={8000}
              value={draft.prompt}
              onChange={(e) => {
                setDraft({ ...draft, prompt: e.target.value });
                setApproved(false);
              }}
            />
          </label>
          <label>
            Corrected training response
            <textarea
              aria-label="Corrected training response"
              required
              maxLength={8000}
              value={draft.response}
              onChange={(e) => {
                setDraft({ ...draft, response: e.target.value });
                setApproved(false);
              }}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={approved}
              onChange={(e) => setApproved(e.target.checked)}
            />
            I reviewed this response and approve it as a training example.
          </label>
          <button disabled={!approved}>Add approved example</button>
        </form>
      )}
      {error && <Notice error>{error}</Notice>}
      {notice && <Notice>{notice}</Notice>}
      <p>
        {reviewed.length} reviewed examples in this browser draft. Save the
        dataset below to keep them.
      </p>
      {!!reviewed.length && (
        <>
          <details>
            <summary>Review selected examples</summary>
            {reviewed.map((e, i) => (
              <div className="list-row" key={i}>
                <div className="grow">
                  <b>{e.prompt}</b>
                  <p
                    style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                  >
                    {e.response}
                  </p>
                </div>
                <button
                  className="secondary"
                  onClick={() =>
                    setReviewed(reviewed.filter((_, n) => n !== i))
                  }
                >
                  Remove example {i + 1}
                </button>
              </div>
            ))}
          </details>
          <button
            onClick={() => {
              setError("");
              setNotice("");
              try {
                const keys = existing();
                if (reviewed.some((r) => keys.has(key(r.prompt))))
                  throw new Error(
                    "The dataset already contains a reviewed prompt. Remove the duplicate before adding examples.",
                  );
                const next = [
                  jsonl.trim(),
                  ...reviewed.map((e) => JSON.stringify(e)),
                ]
                  .filter(Boolean)
                  .join("\n");
                if (
                  new TextEncoder().encode(next).byteLength > 8 * 1024 ** 2 ||
                  next.split("\n").length > 10000
                )
                  throw new Error(
                    "The dataset exceeds the 8 MB or 10,000-example limit.",
                  );
                append(next);
                setReviewed([]);
                setNotice(
                  "Reviewed examples added below. Name, approve and save the dataset to create its held-out split.",
                );
              } catch (error) {
                setError((error as Error).message);
              }
            }}
          >
            Add reviewed examples to dataset
          </button>
        </>
      )}
    </details>
  );
}
