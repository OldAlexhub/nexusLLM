import { useRef, useState } from "react";
import { Notice, useResource } from "./ui";
import { api } from "./api";

type Message = { id: string; role: string; content: string; status: string };
type Example = {
  prompt: string;
  response: string;
  purpose?: "replay";
  source?: { documentId: string; version: number; sha256: string };
};
type Hit = {
  chunkId: string;
  documentId: string;
  kbId: string;
  title: string;
  version: number;
  text: string;
};
const key = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

export function ReviewedExamples({
  jsonl,
  append,
  projectId,
  knowledgeBaseId,
}: {
  projectId?: string;
  knowledgeBaseId?: string;
  jsonl: string;
  append: (text: string) => void;
}) {
  const conversations =
    useResource<{ id: string; title: string; projectId?: string }[]>(
      "/conversations",
    );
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
  const [sourceKind, setSourceKind] = useState(
    knowledgeBaseId ? "document" : "conversation",
  );
  const collections = useResource<{
    knowledgeBases: { id: string; name: string }[];
  }>(sourceKind === "document" ? "/knowledge" : null);
  const [collection, setCollection] = useState(knowledgeBaseId ?? "");
  const documents = useResource<{
    knowledgeBase: { id: string };
    documents: { id: string; version: number; sha256: string }[];
  }>(
    collection && sourceKind === "document"
      ? `/knowledge/${encodeURIComponent(collection)}`
      : null,
  );
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [excerpt, setExcerpt] = useState("");
  const [searching, setSearching] = useState(false);
  const searchGeneration = useRef(0);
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
      <summary>
        Prepare a dataset from reviewed conversations or documents
      </summary>
      <p>
        Choose your own completed responses, correct mistakes and make each
        prompt understandable on its own. Remove private details you do not want
        in a trained model. Nothing is trained automatically.
      </p>
      <label>
        Example source
        <select
          aria-label="Example source"
          value={sourceKind}
          onChange={(e) => {
            setSourceKind(e.target.value);
            setDraft(null);
            setApproved(false);
            setSelected("");
            searchGeneration.current++;
            setSearching(false);
          }}
        >
          <option value="conversation">My conversations</option>
          <option value="document">Company documents</option>
        </select>
      </label>
      {sourceKind === "conversation" && (
        <>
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
                  const candidate = candidates.find(
                    (c) => c.id === e.target.value,
                  );
                  setDraft(
                    candidate
                      ? {
                          prompt: candidate.prompt,
                          response: candidate.response,
                        }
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
        </>
      )}
      {sourceKind === "document" && (
        <>
          <p>
            Find an excerpt from current company knowledge, write a standalone
            question and correct its answer. Saving checks the source version; a
            saved dataset is an independent approved copy.
          </p>
          {collections.error && <Notice error>{collections.error}</Notice>}
          {documents.error && <Notice error>{documents.error}</Notice>}
          <label>
            Source knowledge collection
            <select
              aria-label="Source knowledge collection"
              value={collection}
              onChange={(e) => {
                setCollection(e.target.value);
                setHits([]);
                setExcerpt("");
                setDraft(null);
                setApproved(false);
                searchGeneration.current++;
                setSearching(false);
              }}
            >
              <option value="">Choose a collection</option>
              {(collections.data?.knowledgeBases ?? []).map((kb) => (
                <option key={kb.id} value={kb.id}>
                  {kb.name}
                </option>
              ))}
            </select>
          </label>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const generation = ++searchGeneration.current;
              setSearching(true);
              setError("");
              setHits([]);
              setDraft(null);
              setExcerpt("");
              setApproved(false);
              try {
                const result = await api("/knowledge/search", "POST", {
                  kbIds: [collection],
                  query,
                  k: 6,
                });
                if (searchGeneration.current === generation)
                  setHits(result.hits);
              } catch (error) {
                if (searchGeneration.current === generation)
                  setError((error as Error).message);
              } finally {
                if (searchGeneration.current === generation)
                  setSearching(false);
              }
            }}
          >
            <label>
              Find source passages
              <input
                value={query}
                maxLength={2000}
                required
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <button disabled={!collection || !query.trim() || searching}>
              {searching ? "Finding passages…" : "Find document passages"}
            </button>
          </form>
          {hits.map((hit) => {
            const current =
              documents.data?.knowledgeBase.id === collection
                ? documents.data.documents.find(
                    (d) => d.id === hit.documentId && d.version === hit.version,
                  )
                : null;
            return (
              <section className="panel compact" key={hit.chunkId}>
                <b>
                  {hit.title} · version {hit.version}
                </b>
                <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {hit.text}
                </p>
                <button
                  disabled={!current}
                  onClick={() => {
                    if (!current) return;
                    setExcerpt(hit.text);
                    setDraft({
                      prompt: "",
                      response: hit.text,
                      source: {
                        documentId: hit.documentId,
                        version: current.version,
                        sha256: current.sha256,
                      },
                    });
                    setApproved(false);
                    setError("");
                    setNotice("");
                  }}
                >
                  Review this passage
                </button>
              </section>
            );
          })}
        </>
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
                ...(draft.source ? { source: draft.source } : {}),
                ...(draft.purpose ? { purpose: draft.purpose } : {}),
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
          {draft.source && (
            <details>
              <summary>
                Reviewed source excerpt · version {draft.source.version}
              </summary>
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {excerpt}
              </p>
            </details>
          )}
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
              checked={draft.purpose === "replay"}
              onChange={(e) => {
                setDraft({
                  ...draft,
                  purpose: e.target.checked ? "replay" : undefined,
                });
                setApproved(false);
              }}
            />
            General skill replay example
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
