import { useState, useRef, useEffect } from "react";
import { api } from "./api";
import { Action, Notice, useResource } from "./ui";
type ContextSelection = {
  revision: number;
  modelId: string;
  scannedFiles: number;
  sourceCharacters: number;
  maxSourceCharacters: number;
  selected: { path: string; reasons: string[]; test: boolean }[];
  omitted: { path: string; reason: string }[];
  affectedDependents: { path: string; test: boolean }[];
  unresolvedImports: { path: string; specifier: string }[];
  instruction: string;
  anchor: string;
  modelChoice: string;
};

type Mode = "agent" | "ask" | "plan";
type Result = {
  changeId?: string;
  answer?: string;
  stale?: boolean;
  attempts?: number;
  sources?: { title: string; url: string }[];
  verification?: { tests: unknown[]; error?: string };
  phase?: string;
  query?: string;
};
type Turn = {
  id: string;
  threadId: string;
  mode: Mode;
  instruction: string;
  revision: number;
  paths: string[];
  title: string;
  status: string;
  result?: Result;
  progress?: Result;
  error?: string;
};
function newId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
}
export function CodingConversation({
  base,
  path,
  files,
  revision,
  draft,
  clearPath,
  onPatch,
}: {
  base: string;
  path: string;
  files: { path: string }[];
  revision: number;
  draft: boolean;
  clearPath: () => void;
  onPatch: (id: string) => void;
}) {
  const jobs = useResource<Turn[]>(base + "/conversation", 2000);
  const models = useResource<any>("/models");
  const [active, setActive] = useState("");
  const [fresh, setFresh] = useState(newId);
  const [mode, setMode] = useState<Mode>("agent");
  const [web, setWeb] = useState(true);
  const [modelId, setModelId] = useState("");
  const [testEntry, setTestEntry] = useState("");
  const [instruction, setInstruction] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [selection, setSelection] = useState<ContextSelection>();
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const pending = useRef("");
  const all = jobs.data ?? [];
  const thread = active || all[0]?.threadId || fresh;
  const threads = new Map(all.map((t) => [t.threadId, t.instruction]));
  if (!threads.has(thread)) threads.set(thread, "New conversation");
  const turns = all.filter((t) => t.threadId === thread).reverse();
  const last = turns.at(-1);
  const busy = all.find((t) => ["queued", "running"].includes(t.status));
  const working = !!busy || sending;
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [thread, last?.id, last?.status]);
  useEffect(() => {
    if (last?.id === pending.current && last?.result?.changeId) {
      pending.current = "";
      onPatch(last.result.changeId);
    }
  }, [last, onPatch]);
  function switchThread(id: string) {
    setActive(id);
    setSelection(undefined);
    setError("");
    setInstruction("");
    setTestEntry("");
    input.current?.focus();
  }
  const currentContext =
    selection &&
    selection.instruction === instruction &&
    selection.revision === revision &&
    selection.anchor === path &&
    selection.modelChoice === modelId
      ? selection
      : null;
  async function find() {
    const follow =
      last?.revision === revision &&
      /\b(it|that|same|these|them|this plan|the plan|continue)\b/i.test(
        instruction,
      );
    const result = await api<ContextSelection>(base + "/context", "POST", {
      instruction,
      paths: path ? [path] : follow ? last!.paths.slice(0, 1) : [],
      modelId: modelId || null,
    });
    const context = {
      ...result,
      instruction,
      anchor: path,
      modelChoice: modelId,
    };
    setSelection(context);
    return context;
  }
  const blocked =
    working || draft || !jobs.data || instruction.trim().length < 4;
  const test = mode === "agent" && testEntry !== path ? testEntry : "";
  async function submit() {
    if (blocked) return;
    setSending(true);
    setError("");
    try {
      const context = currentContext ?? (await find());
      const paths = context.selected
        .map((f) => f.path)
        .filter((p) => p !== test);
      if (!paths.length)
        throw Error("Choose a source file other than the verification test.");
      const job = await api<{ id: string }>(base + "/ask", "POST", {
        instruction,
        paths,
        modelId: context.modelId,
        revision: context.revision,
        threadId: thread,
        mode,
        web,
        testEntries: test ? [test] : [],
      });
      pending.current = job.id;
      setActive(thread);
      setInstruction("");
      setSelection(undefined);
      await jobs.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
      input.current?.focus();
    }
  }
  return (
    <section className="panel code-chat" aria-label="Coding assistant">
      <div className="cc-head">
        <h2>
          Nexus <small> / Code</small>
        </h2>
        <select
          aria-label="Coding conversation"
          value={thread}
          disabled={working}
          onChange={(e) => switchThread(e.target.value)}
        >
          {[...threads].map(([id, title]) => (
            <option key={id} value={id}>
              {title.slice(0, 60)}
            </option>
          ))}
        </select>
        <button
          className="secondary"
          disabled={working}
          onClick={() => {
            const id = newId();
            setFresh(id);
            switchThread(id);
          }}
        >
          ＋ New chat
        </button>
      </div>
      <div
        ref={list}
        className="cc-messages"
        role="log"
        aria-label="Coding messages"
      >
        {!last && (
          <div className="cc-start">
            <h3>What would you like to work on?</h3>
            {(
              [
                ["ask", "Explain how this project works"],
                ["plan", "Plan a change to the selected code"],
                ["agent", "Fix a bug and add a regression test"],
              ] as const
            ).map(([m, text]) => (
              <button
                key={m}
                className="secondary"
                onClick={() => {
                  setMode(m);
                  setInstruction(text);
                  input.current?.focus();
                }}
              >
                {text} ↗
              </button>
            ))}
          </div>
        )}
        {turns.map((t) => (
          <article key={t.id}>
            <div className="cc-user">{t.instruction}</div>
            <b>Nexus</b> · {t.mode} · revision {t.revision}
            <details>
              <summary>
                {t.title}: {t.status}
              </summary>
              {t.paths.map((name) => (
                <div key={name}>
                  <code>{name}</code>
                </div>
              ))}
              {t.progress?.query && <div>Web · {t.progress.query}</div>}
            </details>
            {busy?.id === t.id && (
              <p role="status">{t.progress?.phase || "Queued"}…</p>
            )}
            {t.result?.answer && (
              <div className="cc-answer">{t.result.answer}</div>
            )}
            {t.result?.stale && (
              <Notice>
                Source changed while Nexus was reading this revision.
              </Notice>
            )}
            {t.error && (
              <Notice error>
                {typeof t.error === "string"
                  ? t.error
                  : JSON.stringify(t.error)}
              </Notice>
            )}
            {t.result?.verification && (
              <p>
                {t.result.verification.tests.length} isolated tests passed ·{" "}
                {t.result.attempts} attempt(s)
              </p>
            )}
            {t.status === "failed" && t.progress?.verification && (
              <details>
                <summary>Verification details</summary>
                <pre>{JSON.stringify(t.progress.verification, null, 2)}</pre>
              </details>
            )}
            {(t.result?.sources ?? t.progress?.sources)?.map((source, i) => (
              <div key={i}>
                <a href={source.url} target="_blank" rel="noreferrer">
                  [{i + 1}] {source.title}
                </a>
              </div>
            ))}
            <div className="cc-actions">
              {t.result?.changeId && (
                <button
                  onClick={() => {
                    onPatch(t.result!.changeId!);
                    document.getElementById("code-review")?.scrollIntoView();
                  }}
                >
                  Review diff ↓
                </button>
              )}
              {t.result?.answer && (
                <Action
                  run={() => navigator.clipboard.writeText(t.result!.answer!)}
                >
                  Copy
                </Action>
              )}
              {t.mode === "plan" && t.result?.answer && t === last && (
                <button
                  className="secondary"
                  onClick={() => {
                    setMode("agent");
                    setInstruction("Implement that plan");
                    input.current?.focus();
                  }}
                >
                  Implement plan
                </button>
              )}
              <button
                className="secondary"
                disabled={working}
                onClick={() => {
                  setMode(t.mode);
                  setInstruction(t.instruction);
                  input.current?.focus();
                }}
              >
                Edit request
              </button>
            </div>
          </article>
        ))}
      </div>
      {(error || jobs.error || models.error) && (
        <Notice error>{error || jobs.error || models.error}</Notice>
      )}
      {currentContext && (
        <Notice>
          <p>
            Scanned {currentContext.scannedFiles} files; selected{" "}
            {currentContext.selected.length} complete files (
            {currentContext.sourceCharacters}/
            {currentContext.maxSourceCharacters} estimated source characters).
          </p>
          <ul>
            {currentContext.selected.map((file) => (
              <li key={file.path}>
                <code>{file.path}</code>
                {file.test ? " (test)" : ""} — {file.reasons.join("; ")}
              </li>
            ))}
          </ul>
          {!!currentContext.affectedDependents.length && (
            <p>
              Other affected dependents:{" "}
              {currentContext.affectedDependents
                .map((file) => file.path)
                .join(", ")}
            </p>
          )}
          {!!currentContext.omitted.length && (
            <details>
              <summary>Files outside this request</summary>
              {currentContext.omitted.map((file) => (
                <p key={file.path}>
                  {file.path}: {file.reason}
                </p>
              ))}
            </details>
          )}
          {!!currentContext.unresolvedImports.length && (
            <p>Some imports could not be resolved from the snapshot.</p>
          )}
        </Notice>
      )}

      <div className="cc-composer">
        <div className="cc-actions">
          {path ? (
            <button
              title="Remove file from context"
              className="secondary"
              onClick={clearPath}
            >
              {path} ×
            </button>
          ) : (
            <small>Automatic source selection · {files.length} files</small>
          )}
          <Action
            disabled={working || instruction.trim().length < 4}
            run={find}
          >
            Find related source
          </Action>
        </div>
        <textarea
          ref={input}
          rows={3}
          aria-label="Requested code change"
          placeholder={
            mode === "agent"
              ? "Describe a change to the saved source…"
              : mode === "ask"
                ? "Ask about this code…"
                : "Describe the change to plan…"
          }
          maxLength={3000}
          disabled={sending}
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <div className="cc-actions">
          <select
            aria-label="Coding mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
          >
            <option value="agent">Agent</option>
            <option value="ask">Ask</option>
            <option value="plan">Plan</option>
          </select>
          <select
            aria-label="Coding model"
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
          >
            <option value="">Default local model</option>
            {models.data?.installed
              ?.filter((m: any) => m.enabled && m.kind === "chat")
              .map((m: any) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>

          <button
            className="secondary"
            title="Search public questions and documentation when permitted"
            aria-pressed={web}
            onClick={() => setWeb(!web)}
          >
            Web {web ? "auto" : "off"}
          </button>
          {mode === "agent" && (
            <>
              {" "}
              <select
                aria-label="Verify proposed patch"
                value={test}
                onChange={(e) => setTestEntry(e.target.value)}
              >
                <option value="">Syntax checks only</option>
                {files
                  .filter(
                    (f) => f.path !== path && /\.(?:[cm]?js|ts)$/.test(f.path),
                  )
                  .map((f) => (
                    <option key={f.path} value={f.path}>
                      {f.path}
                    </option>
                  ))}
              </select>
            </>
          )}
          {busy ? (
            <Action
              run={async () => {
                await api("/jobs/" + busy.id + "/cancel", "POST");
                await jobs.refresh();
              }}
            >
              Cancel coding task
            </Action>
          ) : (
            <button
              className="cc-send"
              disabled={blocked}
              onClick={() => void submit()}
            >
              {sending
                ? "Preparing…"
                : mode === "agent"
                  ? "Propose AI patch"
                  : mode === "ask"
                    ? "Ask Nexus"
                    : "Create plan"}
            </button>
          )}
        </div>
      </div>
      <small>
        {draft
          ? "Apply or discard the selected draft first."
          : mode === "agent"
            ? test
              ? "The selected test runs in isolation and cannot be edited. Review changes before applying."
              : "Review changes before applying to the snapshot."
            : "Read only · saved source"}{" "}
        · Shift + Enter for a new line
      </small>
    </section>
  );
}
