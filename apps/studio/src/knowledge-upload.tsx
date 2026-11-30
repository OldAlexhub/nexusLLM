import { useEffect, useRef, useState } from "react";
import { api, bytes } from "./api";
import { Action, Notice, useResource } from "./ui";
import "./knowledge-upload.css";

type Upload = {
  id: number;
  file: File | null;
  name: string;
  size: number;
  replaces?: string;
  state: "waiting" | "uploading" | "accepted" | "failed" | "cancelled";
  percent: number;
  message: string;
};

/** One file per request avoids aggregate gateway and multipart file-count limits. */
export function KnowledgeUpload({
  kbId,
  replaces,
  label = "Project documents",
  changed,
}: {
  kbId: string;
  replaces?: string;
  label?: string;
  changed: () => unknown | Promise<unknown>;
}) {
  const settings = useResource<{ maxFileMb: number; canManage: boolean }>(
    "/knowledge/upload-settings",
  );
  const [maxFileMb, setMaxFileMb] = useState(256);
  const [items, setItems] = useState<Upload[]>([]);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState("");
  const queue = useRef<Upload[]>([]);
  const sequence = useRef(0);
  const working = useRef(false);
  const pause = useRef(false);
  const mounted = useRef(true);
  const request = useRef<XMLHttpRequest | null>(null);
  const onChanged = useRef(changed);
  onChanged.current = changed;
  const update = () => {
    if (mounted.current) setItems([...queue.current]);
  };
  useEffect(() => {
    if (settings.data) setMaxFileMb(settings.data.maxFileMb);
  }, [settings.data]);
  useEffect(() => {
    mounted.current = true;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (
        queue.current.some((item) =>
          ["waiting", "uploading"].includes(item.state),
        )
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      mounted.current = false;
      request.current?.abort();
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, []);

  function transfer(item: Upload): Promise<{ duplicate: boolean }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      request.current = xhr;
      xhr.open(
        "POST",
        `/api/studio/knowledge/${encodeURIComponent(kbId)}/documents`,
      );
      xhr.setRequestHeader("x-nexus-llm", "studio");
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          item.percent = Math.round((event.loaded / event.total) * 100);
          update();
        }
      };
      xhr.onerror = () =>
        reject(
          new Error(
            "Connection interrupted. Retry this file when the connection returns.",
          ),
        );
      xhr.onabort = () =>
        reject(
          new Error(
            "Upload interrupted. Retry the file; existing copies are recognized automatically.",
          ),
        );
      xhr.onload = () => {
        let body;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* Gateways may return HTML errors. */
        }
        const result = body?.results?.[0];
        if (xhr.status >= 200 && xhr.status < 300 && result?.ok)
          resolve(result);
        else
          reject(
            new Error(
              result?.error
                ? [result.error, result.nextStep].filter(Boolean).join(" ")
                : (body?.error?.message ??
                    (xhr.status === 413
                      ? "The server gateway rejected this file's size. The application administrator needs to increase the gateway upload allowance. Other files will continue."
                      : `Upload failed (${xhr.status}). Retry this file.`)),
            ),
          );
      };
      const form = new FormData();
      if (item.replaces) form.append("replaces", item.replaces);
      form.append("files", item.file!);
      xhr.send(form);
    });
  }

  async function run() {
    if (working.current) return;
    working.current = true;
    try {
      while (mounted.current && !pause.current) {
        const item = queue.current.find((entry) => entry.state === "waiting");
        if (!item) break;
        item.state = "uploading";
        update();
        try {
          const result = await transfer(item);
          item.state = "accepted";
          item.message = result.duplicate
            ? "Already in this collection"
            : "Saved — queued for indexing";
          item.file = null;
        } catch (e) {
          item.state = "failed";
          item.message = (e as Error).message;
        } finally {
          request.current = null;
          update();
        }
        if (mounted.current) {
          try {
            await onChanged.current();
          } catch {
            /* Polling can recover the document list. */
          }
        }
      }
    } finally {
      working.current = false;
    }
  }

  function add(files: File[]) {
    setError("");
    if (replaces && files.length !== 1) {
      setError(
        "Choose one file when replacing a source. Cancel replacement to add a collection.",
      );
      return;
    }
    for (const file of files) {
      queue.current.push({
        id: ++sequence.current,
        file,
        name: file.name,
        size: file.size,
        replaces,
        state: "waiting",
        percent: 0,
        message: "Waiting",
      });
    }
    update();
    void run();
  }
  const accepted = items.filter((item) => item.state === "accepted").length;
  const failed = items.filter((item) => item.state === "failed").length;
  const pending = items.some(
    (item) => item.state === "waiting" || item.state === "uploading",
  );
  return (
    <div className="knowledge-upload">
      <div
        className="drop-zone"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          add(Array.from(event.dataTransfer.files));
        }}
      >
        <label>
          Drop files here or choose documents
          <input
            aria-label={label}
            type="file"
            multiple={!replaces}
            onChange={(event) => {
              if (event.target.files?.length)
                add(Array.from(event.target.files));
              event.target.value = "";
            }}
          />
        </label>
        <small>
          Select as many documents as you need. Files upload one at a time, then
          index in the background.
        </small>
        <small>
          PDF, Word, Excel, CSV, Markdown, text and supported source files.
          {settings.data &&
            ` ${settings.data.maxFileMb} MB per file; no combined batch-size limit.`}
        </small>
      </div>
      {(error || settings.error) && (
        <Notice error>{error || settings.error}</Notice>
      )}
      {!!items.length && (
        <section className="upload-queue" aria-label="Document upload queue">
          <p role="status">
            {accepted} of {items.length} files saved
            {failed ? ` · ${failed} failed` : ""}
            {paused ? " · Paused" : ""}.
          </p>
          {pending && (
            <small>
              Keep this view open until uploads finish. Saved documents continue
              indexing on the server.
            </small>
          )}
          <div className="upload-actions">
            {pending && (
              <button
                onClick={() => {
                  pause.current = !pause.current;
                  setPaused(pause.current);
                  if (!pause.current) void run();
                }}
              >
                {paused ? "Resume uploads" : "Pause after current file"}
              </button>
            )}
            {pending && (
              <button
                onClick={() => {
                  for (const item of queue.current)
                    if (item.state === "waiting") {
                      item.state = "cancelled";
                      item.message = "Cancelled";
                      item.file = null;
                    }
                  update();
                }}
              >
                Cancel waiting files
              </button>
            )}
            {!!failed && (
              <button
                onClick={() => {
                  for (const item of queue.current)
                    if (item.state === "failed") {
                      item.state = "waiting";
                      item.percent = 0;
                      item.message = "Waiting";
                    }
                  pause.current = false;
                  setPaused(false);
                  update();
                  void run();
                }}
              >
                Retry failed files
              </button>
            )}
            {!pending && (
              <button
                onClick={() => {
                  queue.current = [];
                  update();
                }}
              >
                Clear upload list
              </button>
            )}
          </div>
          <ul>
            {items.map((item) => (
              <li key={item.id} data-state={item.state}>
                <div>
                  <strong>{item.name}</strong>
                  <small>{bytes(item.size)}</small>
                </div>
                <span>
                  {item.state === "uploading"
                    ? item.percent === 100
                      ? "Saving…"
                      : `Uploading ${item.percent}%`
                    : item.message}
                </span>
                {item.state === "uploading" && (
                  <progress
                    aria-label={`Uploading ${item.name}`}
                    value={item.percent}
                    max={100}
                  />
                )}
              </li>
            ))}
          </ul>
          <small>
            Saved means received, not ready. Check each source's indexing status
            below before using it.
          </small>
        </section>
      )}
      {settings.data?.canManage && (
        <details>
          <summary>Upload settings</summary>
          <p>
            This setting applies to individual knowledge documents across the
            server. Collection size is determined by available storage.
          </p>
          <label>
            Maximum file size (MB)
            <input
              type="number"
              min={1}
              max={1024}
              value={maxFileMb}
              onChange={(event) => setMaxFileMb(Number(event.target.value))}
            />
          </label>
          <Action
            run={async () => {
              await api("/knowledge/upload-settings", "PUT", { maxFileMb });
              await settings.refresh();
            }}
          >
            Save upload settings
          </Action>
          <small>
            1–1,024 MB per file. Document processing also depends on available
            memory and format complexity; failed indexing is shown on the
            source.
          </small>
        </details>
      )}
    </div>
  );
}
