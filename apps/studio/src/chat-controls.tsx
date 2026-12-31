import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { api } from "./api";
import { Notice } from "./ui";

export function ChatIcon({
  name,
}: {
  name:
    | "folder"
    | "pin"
    | "plus"
    | "new"
    | "history"
    | "close"
    | "more"
    | "search"
    | "attach"
    | "send"
    | "stop"
    | "down"
    | "rename"
    | "delete"
    | "export";
}) {
  const paths: Record<typeof name, ReactNode> = {
    folder: (
      <path d="M3 7V5a1 1 0 0 1 1-1h5l3 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 2h18" />
    ),
    pin: <path d="m14 3 7 7-3 1-4 4-1 4-8-8 4-1 4-4 1-3ZM9 15l-6 6" />,
    plus: <path d="M5 12h14M12 5v14" />,
    new: (
      <>
        <path d="M12 5H5v14h14v-7M14 4l6 6M10 14l2-6 6-6 4 4-6 6-6 2Z" />
      </>
    ),
    history: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <path d="M9 4v16M13 9h4M13 13h4" />
      </>
    ),
    close: <path d="m6 6 12 12M6 18 18 6" />,
    more: (
      <>
        <circle cx="5" cy="12" r="1" />
        <circle cx="12" cy="12" r="1" />
        <circle cx="19" cy="12" r="1" />
      </>
    ),
    search: (
      <>
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 5 5" />
      </>
    ),
    attach: (
      <path d="m8 12 6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l9-9M7 14l8-8" />
    ),
    send: <path d="M12 20V4m-7 7 7-7 7 7" />,
    stop: (
      <rect
        x="6"
        y="6"
        width="12"
        height="12"
        rx="2"
        fill="currentColor"
        stroke="none"
      />
    ),
    down: <path d="M12 4v16m-7-7 7 7 7-7" />,
    rename: (
      <>
        <path d="m4 16 12-12 4 4L8 20H4v-4Zm9-9 4 4" />
      </>
    ),
    delete: (
      <>
        <path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7" />
      </>
    ),
    export: (
      <>
        <path d="M12 3v12m-4-4 4 4 4-4M4 15v6h16v-6" />
      </>
    ),
  };
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

export type ChatSummary = {
  id: string;
  title: string;
  updatedAt?: string;
  folder?: string;
  pinned?: boolean;
  projectId?: string | null;
};
export type ChatChange = {
  chat: ChatSummary;
  action: "rename" | "delete" | "organize";
  focusTarget?: HTMLElement | null;
};

export function ConversationMenu({
  chat,
  disabled,
  onChange,
  onPin,
  onMove,
}: {
  onPin: (chat: ChatSummary) => void;
  onMove?: (chat: ChatSummary) => void;
  chat: ChatSummary;
  disabled: boolean;
  onChange: (change: ChatChange) => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node))
        ref.current.open = false;
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  return (
    <details
      className="conversation-menu"
      ref={ref}
      onToggle={(e) => {
        if (e.currentTarget.open)
          e.currentTarget
            .querySelector(".conversation-menu-panel")
            ?.scrollIntoView({ block: "nearest" });
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && ref.current?.open) {
          ref.current.open = false;
          ref.current.querySelector("summary")?.focus();
          e.stopPropagation();
        }
      }}
    >
      <summary
        role="button"
        aria-label={`Options for ${chat.title}`}
        title="Conversation options"
        aria-disabled={disabled}
        onClick={(e) => {
          if (disabled) e.preventDefault();
        }}
      >
        <ChatIcon name="more" />
      </summary>
      {!disabled && (
        <div className="conversation-menu-panel">
          <button
            type="button"
            onClick={() => {
              if (ref.current) ref.current.open = false;
              onPin(chat);
            }}
          >
            <ChatIcon name="pin" /> {chat.pinned ? "Unpin chat" : "Pin chat"}
          </button>
          {onMove && (
            <button
              type="button"
              onClick={() => {
                if (ref.current) ref.current.open = false;
                onMove(chat);
              }}
            >
              <ChatIcon name="folder" /> Move to project
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (ref.current) ref.current.open = false;
              onChange({
                chat,
                action: "organize",
                focusTarget: ref.current?.querySelector("summary"),
              });
            }}
          >
            <ChatIcon name="history" /> Organize
          </button>
          <button
            type="button"
            onClick={() => {
              if (ref.current) ref.current.open = false;
              onChange({
                chat,
                action: "rename",
                focusTarget: ref.current?.querySelector("summary"),
              });
            }}
          >
            <ChatIcon name="rename" />
            Rename
          </button>
          <a
            href={`/api/studio/conversations/${chat.id}/export`}
            onClick={() => {
              if (ref.current) ref.current.open = false;
            }}
          >
            <ChatIcon name="export" />
            Export conversation
          </a>
          <button
            type="button"
            className="delete-chat"
            onClick={() => {
              if (ref.current) ref.current.open = false;
              onChange({
                chat,
                action: "delete",
                focusTarget: ref.current?.querySelector("summary"),
              });
            }}
          >
            <ChatIcon name="delete" />
            Delete conversation
          </button>
        </div>
      )}
    </details>
  );
}

export function ConversationDialog({
  change,
  folders = [],
  onClose,
  onSaved,
}: {
  change: ChatChange;
  folders?: string[];
  onClose: () => void;
  onSaved: (change: ChatChange, title: string) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    heading = useId();
  const [title, setTitle] = useState(change.chat.title),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const deleting = change.action === "delete";
  const organizing = change.action === "organize";
  const [folder, setFolder] = useState(change.chat.folder ?? "");
  const [pinned, setPinned] = useState(!!change.chat.pinned);
  useEffect(() => {
    const focus =
      change.focusTarget ?? (document.activeElement as HTMLElement | null);
    const modal = dialog.current;
    modal?.showModal();
    return () => {
      modal?.close();
      queueMicrotask(() => {
        if (focus?.isConnected) focus.focus();
        else
          document
            .querySelector<HTMLTextAreaElement>(".workspace .composer textarea")
            ?.focus();
      });
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="chat-dialog"
      aria-labelledby={heading}
      aria-busy={busy}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || (!deleting && !title.trim())) return;
          setBusy(true);
          setError("");
          try {
            await api(
              `/conversations/${change.chat.id}`,
              deleting ? "DELETE" : "PATCH",
              deleting
                ? undefined
                : organizing
                  ? { folder: folder.trim(), pinned }
                  : { title: title.trim() },
            );
            await onSaved(
              organizing
                ? {
                    ...change,
                    chat: { ...change.chat, folder: folder.trim(), pinned },
                  }
                : change,
              title.trim(),
            );
            onClose();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2 id={heading}>
          {deleting
            ? "Delete conversation?"
            : organizing
              ? "Organize conversation"
              : "Rename conversation"}
        </h2>
        {organizing ? (
          <>
            <label>
              Folder
              <input
                autoFocus
                value={folder}
                placeholder="Choose or type a folder name"
                maxLength={48}
                list="conversation-folders"
                onChange={(e) => setFolder(e.target.value)}
              />
            </label>
            <datalist id="conversation-folders">
              {folders.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            <small>Clear the name to remove this chat from its folder.</small>
            <label className="check">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
              />
              Pin to top
            </label>
          </>
        ) : deleting ? (
          <>
            <p>
              This will permanently delete <strong>{change.chat.title}</strong>,
              including its messages, attachments and generated files.
            </p>
            <small>
              Saved memories are managed separately. This cannot be undone.
            </small>
          </>
        ) : (
          <label>
            Conversation name
            <input
              autoFocus
              value={title}
              maxLength={120}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        )}
        {error && <Notice error>{error}</Notice>}
        <div className="chat-dialog-actions">
          <button
            type="button"
            className="secondary"
            autoFocus={deleting}
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={deleting ? "delete-chat-confirm" : "primary"}
            disabled={busy || (!deleting && !title.trim())}
          >
            {busy
              ? "Saving…"
              : deleting
                ? "Delete"
                : organizing
                  ? "Save changes"
                  : "Save name"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function conversationDate(value?: string) {
  const date = new Date(value ?? ""),
    today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const week = new Date(today);
  week.setDate(today.getDate() - 7);
  return date >= today
    ? "Today"
    : date >= yesterday
      ? "Yesterday"
      : date >= week
        ? "Previous 7 days"
        : "Earlier";
}
