import { useEffect, useRef, useState } from "react";
import { ChatIcon, type ChatSummary } from "./chat-controls";
import { Notice } from "./ui";
import { api } from "./api";
import "./workspace-projects.css";

export type WorkspaceProject = {
  id: string;
  name: string;
  pinned: boolean;
  conversations: number;
  agent_id?: string | null;
  description: string;
  instructions: string;
};
export type LibraryAction =
  | { kind: "create" }
  | { kind: "edit"; project: WorkspaceProject }
  | { kind: "move"; chat: ChatSummary; destination?: string };

export const chatDragType = "application/x-nexus-chat";

export function ProjectList({
  projects,
  active,
  disabled,
  open,
  pin,
  create,
  drop,
}: {
  projects: WorkspaceProject[];
  active: string;
  disabled: boolean;
  open: (id: string) => void;
  pin: (project: WorkspaceProject) => void;
  create: () => void;
  drop: (chatId: string, destination: string) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const shown = projects.filter(
    (p, index) => expanded || p.id === active || p.pinned || index < 5,
  );
  function target(id: string) {
    return {
      onDragOver(e: React.DragEvent) {
        if (disabled || !e.dataTransfer.types.includes(chatDragType)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(id);
      },
      onDragLeave() {
        setOver(null);
      },
      onDrop(e: React.DragEvent) {
        setOver(null);
        if (disabled) return;
        const chatId = e.dataTransfer.getData(chatDragType);
        if (chatId) {
          e.preventDefault();
          drop(chatId, id);
        }
      },
    };
  }
  return (
    <section className="workspace-projects" aria-label="Chat projects">
      <h2 className="conversation-group">Projects</h2>
      <button className="library-action" onClick={create} disabled={disabled}>
        <ChatIcon name="plus" />
        New project
      </button>
      {shown.map((p) => (
        <div
          key={p.id}
          className="library-project"
          data-active={active === p.id}
          data-drop={over === p.id}
          {...target(p.id)}
        >
          <button
            className="library-action"
            title={p.name}
            aria-label={p.name}
            aria-current={active === p.id ? "true" : undefined}
            onClick={() => open(p.id)}
            disabled={disabled}
          >
            <ChatIcon name="folder" />
            <span>{p.name}</span>
            <small>{p.conversations}</small>
          </button>
          <button
            className="chat-icon-button pin-project"
            disabled={disabled}
            aria-pressed={p.pinned}
            title={(p.pinned ? "Unpin " : "Pin ") + p.name}
            onClick={() => pin(p)}
          >
            <ChatIcon name="pin" />
          </button>
        </div>
      ))}
      {(expanded || shown.length < projects.length) && (
        <button className="library-more" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer" : "Show all projects"}
        </button>
      )}
      {active && (
        <button
          className="library-action all-chats"
          onClick={() => open("")}
          disabled={disabled}
          data-drop={over === ""}
          {...target("")}
        >
          <ChatIcon name="history" />
          All chats
        </button>
      )}
    </section>
  );
}

const studioIcons: Record<string, string> = {
  Home: "M3 10 12 3l9 7v10h-6v-6H9v6H3Z",
  "AI Workspace": "M4 4h16v13H9l-5 4ZM8 9h8m-8 4h5",
  "Control Center":
    "M3 6h6m4 0h8M3 12h12m4 0h2M3 18h3m4 0h11M9 4h4v4H9zm6 6h4v4h-4zm-9 6h4v4H6z",
  "My Projects": "M3 4h6l3 3h9v13H3ZM3 10h18",
  "Task Center": "M5 5h14v16H5zM9 3h6v4H9zm0 11 2 2 4-5",
  "Learning Center": "M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1Zm9 1v14",
  Automations: "M13 2 4 14h7l-1 8 10-13h-8z",
  "Skills & Integrations": "M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm13 0v6m-3-3h6",
  Downloads: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  Administration: "M12 3 4 6v6q0 6 8 9 8-3 8-9V6ZM9 12l2 2 4-4",
};
export function StudioIcon({ name }: { name: string }) {
  return (
    <svg
      className="studio-icon"
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={studioIcons[name]} />
    </svg>
  );
}

export function LibraryDialog({
  action,
  projects,
  close,
  saved,
}: {
  action: LibraryAction;
  projects: WorkspaceProject[];
  close: () => void;
  saved: (
    action: LibraryAction,
    projectId: string,
    agentId?: string | null,
  ) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const edit = action.kind === "edit" ? action.project : undefined;
  const move = action.kind === "move" ? action : undefined;
  const [destination, setDestination] = useState(
    move?.destination ?? move?.chat.projectId ?? (projects.length ? "" : "new"),
  );
  const creating = destination === "new";
  const [name, setName] = useState(edit?.name ?? "");
  const [instructions, setInstructions] = useState(edit?.instructions ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const title = move
    ? "Move to project"
    : edit
      ? "Edit project"
      : "New project";
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="chat-dialog library-dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (saving) return;
          setSaving(true);
          try {
            if (move) {
              const result = await api(
                "/conversations/" + move.chat.id + "/project",
                "PUT",
                creating
                  ? { create: { name, instructions } }
                  : { projectId: destination || null },
              );
              await saved(action, result.projectId, result.agentId);
            } else {
              const result = await api(
                edit ? "/projects/" + edit.id : "/projects",
                edit ? "PATCH" : "POST",
                {
                  name: name.trim(),
                  instructions,
                  description: edit?.description ?? "",
                },
              );
              await saved(action, result.id);
            }
            close();
          } catch (reason) {
            setError((reason as Error).message);
            setSaving(false);
          }
        }}
      >
        <h2>{title}</h2>
        {move && (
          <>
            <p>{move.chat.title}</p>
            <label>
              Destination
              <select
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
              >
                <option value="">No project</option>
                <option value="new">New project…</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Messages and attachments stay with this chat. Future replies use
              the destination’s instructions and specialist, if configured.
            </p>
          </>
        )}
        {(!move || creating) && (
          <>
            <label>
              Project name
              <input
                required
                maxLength={120}
                placeholder="e.g. Product launch"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Instructions (optional)
              <textarea
                rows={4}
                maxLength={12000}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="What should Nexus keep in mind for every chat here?"
              />
            </label>
          </>
        )}
        {error && <Notice error>{error}</Notice>}
        <div className="chat-dialog-actions">
          <button
            className="secondary"
            type="button"
            disabled={saving}
            onClick={close}
          >
            Cancel
          </button>
          <button
            className="primary"
            disabled={
              saving ||
              (move && !creating
                ? destination === (move.chat.projectId ?? "")
                : !name.trim())
            }
          >
            {saving
              ? "Saving…"
              : move
                ? creating
                  ? "Create and move"
                  : "Move chat"
                : edit
                  ? "Save changes"
                  : "Create project"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
