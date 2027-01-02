import {Execution,RoutingPanel,modes} from "./routing";
import { codingCases, codingSuite, matchesCodingSuite } from "./coding-checks";
import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  type ReactNode,
  type FormEvent,
} from "react";
import { createRoot } from "react-dom/client";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { api, stream, bytes } from "./api";
import { KnowledgeUpload } from "./knowledge-upload";
import "./style.css";
import { useVelocity } from "./velocity-panel";
import "./workspace.css";
import "../../vscode/reply.css";
import {
  ProjectList as ChatProjects, LibraryDialog, chatDragType, StudioIcon,
  type LibraryAction, type WorkspaceProject,
} from "./workspace-projects";
import {
  ChatIcon,
  ConversationMenu,
  ConversationDialog,
  conversationDate,
  type ChatChange,
  type ChatSummary,
} from "./chat-controls";
import { useResource, Notice, Action } from "./ui";
import { VoiceControls, normalizeAudio } from "./voice";
import { openCompanion } from "./desktop";
import { DesktopDownload } from "./downloads";
import { CodingWorkspace } from "./coding";
import { SystemAssistant } from "./system-assistant";
import { ReviewedExamples } from "./training-examples";
import { ApiIntegrations, type ApiIntegration } from "./integrations";
import { McpIntegrations, type McpServer } from "./mcp";
import {TaskCenter,TaskCard,AssignmentMode,openAssignment} from "./task-center"
import {studyIntent} from "./academy"
import {LearningCenter} from "./learning-center"
import {MemoryCenter} from "./memory-center"
import { SemanticMemory } from "./memory-semantic";
import { AdapterReview } from "./adapter-review";
import { DatabaseIntegrations, type DatabaseLookup } from "./database-tools";
import {
  ProjectList,
  CreateProject,
  ManagedProject,
  ProjectMemory,
} from "./projects";
import {
  FileResults,
  SkillRunner,
  SkillsCenter,
  SkillSchedule,
  ExportMessage,
  Reminders,
} from "./skills";

import {Laboratory} from "./laboratory";
import {Nvnm} from "./nvnm";
import {ControlCenter} from "./lifecycle";
import {EvolutionCenter} from "./evolution";
import {Continuous} from "./continuous";
type Row = Record<string, any>;
const nav = [
  "Home",
  "Downloads",
  "AI Workspace",
  "Projects",
  "Coding Workspace",
  "Specialists",
  "Knowledge Bases",
  "Memory",
  "Model Manager",
  "Training Center",
  "Agents",
  "Automations",
  "API Center",
  "Clients",
  "Evaluation",
  "Intelligence Laboratory",
  "Intelligence Evolution Center",
  "Nexus Virtual Neural Memory",
  "Activity",
  "System Settings",
];
const symbols = [
  "◈",
  "✦",
  "▣",
  "</>",
  "◇",
  "▤",
  "◎",
  "▦",
  "△",
  "⊞",
  "↻",
  "⌘",
  "▥",
  "✓",
  "≡",
  "⚙",
];
function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">◇</div>
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  );
}
function Badge({ children }: { children: ReactNode }) {
  return <span className="badge">{children}</span>;
}
function Markdown({ text, fold = false }: { text: string; fold?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const opened = Array.from(node.querySelectorAll("details.nexus-fold"), d => d.hasAttribute("open"));
    const html = DOMPurify.sanitize(marked.parse(text, {async:false}) as string, {RETURN_DOM_FRAGMENT:true});
    if (fold) {
      const section = (label:string,cls:string) => {
        const d = document.createElement("details");
        d.className = "nexus-fold "+cls;
        const summary = document.createElement("summary");
        summary.textContent=label;
        d.append(summary);
        return d;
      };
      for(const heading of html.querySelectorAll("h1,h2,h3,h4,h5,h6")){
        const label = heading.textContent || "";
        if (!/\b(?:steps to set up|setup steps|project setup|installation steps|getting started|prerequisites)\b/i.test(label)) continue;
        const d = section(label, "nexus-setup");
        heading.replaceWith(d);
        while(d.nextElementSibling && !d.nextElementSibling.matches("h1,h2,h3,h4,h5,h6,hr")) d.append(d.nextElementSibling);
      }
      for(const pre of html.querySelectorAll("pre")){
        const code = pre.querySelector("code");
        if(!code)continue;
        const source = code.textContent || "";
        const lines = source.trimEnd().split("\n").length;
        if(lines <=5)continue;
        const d = section((code.className.match(/language-([\w.+#-]+)/)?.[1] || "Code")+" · "+lines+" lines","nexus-code");
        const copy = document.createElement("button");
        copy.type="button";copy.className="nexus-copy";copy.textContent="Copy code";
        copy.onclick=async()=>{try{await navigator.clipboard.writeText(source);copy.textContent="Copied";}catch{copy.textContent="Select code to copy";}};
        pre.replaceWith(d);
        d.append(copy,pre);
      }
      html.querySelectorAll("details.nexus-fold").forEach((d,i)=>{if(opened[i])d.setAttribute("open","")});
    }
    node.replaceChildren(html);
  },[text,fold]);
  return <div className="markdown" ref={root}/>;
}
function Form({
  children,
  submit,
  label = "Save",
  className = "form",
}: {
  children: ReactNode;
  submit: (values: Row, form: HTMLFormElement) => Promise<unknown>;
  label?: string;
  className?: string;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      await submit(Object.fromEntries(new FormData(form)), form);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={className} onSubmit={send}>
      {children}
      {error && <Notice error>{error}</Notice>}
      <button className="primary" disabled={busy}>
        {busy ? "Working…" : label}
      </button>
    </form>
  );
}
function Field({
  label,
  name,
  type = "text",
  value,
  placeholder,
  required = true,
}: {
  label: string;
  name: string;
  type?: string;
  value?: string | number;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        defaultValue={value}
        placeholder={placeholder}
        required={required}
        autoComplete={
          name === "username"
            ? "username"
            : name === "code"
              ? "one-time-code"
              : type === "password"
                ? "current-password"
                : "off"
        }
      />
    </label>
  );
}
function JsonDetails({
  data,
  label = "Details",
}: {
  data: unknown;
  label?: string;
}) {
  return (
    <details>
      <summary>{label}</summary>
      <pre>{JSON.stringify(data, null, 2)}</pre>
    </details>
  );
}

function Auth({
  session,
  refresh,
}: {
  session: Row;
  refresh: () => Promise<void>;
}) {
  const setup = session.setupRequired;
  return (
    <main className="auth">
      <div className="auth-brand">
        <span className="brand-mark">N</span>
        <b>
          NEXUS <span>LLM</span>
        </b>
      </div>
      <div className="auth-panel">
        <Badge>{setup ? "FIRST-TIME SETUP" : "YOUR PRIVATE AI PLATFORM"}</Badge>
        <h1>{setup ? "Make this space yours." : "Welcome back."}</h1>
        <p>
          {setup
            ? "Create your administrator account. Your data and models stay on your server."
            : "Sign in to your workspace, specialists, and knowledge."}
        </p>
        {setup && !session.setupAllowed ? (
          <Notice error>
            Open Studio through Nexus’s private network to complete setup.
          </Notice>
        ) : (
          <Form
            label={setup ? "Create workspace" : "Sign in"}
            submit={async (values) => {
              const result = await api(
                setup ? "/setup" : "/login",
                "POST",
                values,
              );
              if (result.mfaRequired)
                throw new Error(
                  "Enter the current six-digit verification code below.",
                );
              await refresh();
            }}
          >
            {setup && (
              <>
                <Field
                  label="Setup code from Nexus application logs"
                  name="setupCode"
                  placeholder="XXXXX-XXXXX"
                />
                <Field
                  label="Workspace name"
                  name="workspaceName"
                  placeholder="Old Alex Hub"
                />
                <Field label="Your name" name="displayName" />
              </>
            )}
            <Field label="Username" name="username" />
            <Field label="Password" name="password" type="password" />
            {!setup && (
              <Field
                label="Verification code (if enabled)"
                name="code"
                required={false}
              />
            )}
          </Form>
        )}
        <p className="small">
          Self-hosted. Open source. No cloud AI account required.
        </p>
      </div>
    </main>
  );
}

function Home({
  navigate,
  session,
}: {
  navigate: (page: string) => void;
  session: Row;
}) {
  const { data, error } = useResource("/dashboard", 10000);
  if (error) return <Notice error>{error}</Notice>;
  if (!data) return <Notice>Reading your workspace…</Notice>;
  return (
    <>
      <div className="welcome">
        <div>
          <Badge>YOUR LOCAL INTELLIGENCE</Badge>
          <h1>Welcome, {session.user.displayName}.</h1>
          <p>A place to think, build, and put your knowledge to work.</p>
        </div>
        <button className="primary" onClick={() => navigate("AI Workspace")}>
          Start a conversation
        </button>
      </div>
      <DesktopDownload compact />
      {data.alerts.map((a: Row, i: number) => (
        <Notice key={i}>
          {a.message}{" "}
          <button
            className="text-button"
            onClick={() => navigate("Model Manager")}
          >
            Open Model Manager
          </button>
        </Notice>
      ))}
      <div className="stats">
        {[
          ["Requests today", data.usage24h.requests],
          ["Specialists", data.agents.length],
          ["Knowledge bases", data.knowledgeBases],
          ["Available memory", bytes(data.hardware.availableMemoryBytes)],
        ].map(([label, value]) => (
          <article className="stat" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>
      <div className="grid two">
        <section className="panel">
          <div className="section-title">
            <h2>Continue your work</h2>
            <button
              className="text-button"
              onClick={() => navigate("AI Workspace")}
            >
              Open workspace
            </button>
          </div>
          {data.conversations.length ? (
            data.conversations.map((c: Row) => (
              <button
                className="list-row"
                key={c.id}
                onClick={() => {
                  sessionStorage.setItem("conversation", c.id);
                  navigate("AI Workspace");
                }}
              >
                <span>✦</span>
                <div>
                  <b>{c.title}</b>
                  <small>{new Date(c.updatedAt).toLocaleString()}</small>
                </div>
                <Badge>{c.profile}</Badge>
              </button>
            ))
          ) : (
            <Empty title="Your first idea starts here">
              Ask a question, draft something, or explore your knowledge.
            </Empty>
          )}
        </section>
        <section className="panel">
          <h2>Your inference server</h2>
          <dl>
            <dt>Processor</dt>
            <dd>{data.hardware.cpuModel}</dd>
            <dt>Memory</dt>
            <dd>{bytes(data.hardware.totalMemoryBytes)}</dd>
            <dt>Runtime</dt>
            <dd>
              {data.engine.installed ? "Installed" : "Installation required"}
            </dd>
            <dt>Loaded workers</dt>
            <dd>{data.engine.workers.length}</dd>
            <dt>Models available</dt>
            <dd>{data.models.length}</dd>
          </dl>
          <button
            className="secondary"
            onClick={() => navigate("System Settings")}
          >
            View diagnostics
          </button>
        </section>
      </div>
      <div className="grid three">
        {[
          [
            "Specialists",
            "Build an assistant around your company’s knowledge.",
          ],
          [
            "Knowledge Bases",
            "Give your AI documents it can reference and cite.",
          ],
          ["Memory", "Keep the preferences and facts you choose to remember."],
        ].map(([title, text]) => (
          <button
            className="feature-card"
            key={title}
            onClick={() => navigate(title!)}
          >
            <h2>{title}</h2>
            <p>{text}</p>
            <span>Open {title?.toLowerCase()}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Workspace({
  project: fixedProject,
  navigate,
  testing = false,
  canLoadModel = false,
  canStudy = false,
}: {
  canLoadModel?: boolean;
  canStudy?: boolean;
  project?: Row;
  navigate?: (page: string) => void;
  testing?: boolean;
} = {}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const [organization, setOrganization] = useState({
    folder: "",
    pinned: false,
  });
  const library = useResource<WorkspaceProject[]>(fixedProject ? null : "/projects");
  const [scope, setScope] = useState("");
  const [libraryAction, setLibraryAction] = useState<LibraryAction | null>(null);
  const [pinning, setPinning] = useState(false);
  const activeProjectId = fixedProject?.id || scope;
  const activeProject = library.data?.find(p => p.id === scope);
  const managed = useResource<Row>(activeProject?.agent_id ? "/projects/" + scope : null);
  const project: Row | undefined = fixedProject ?? (activeProject?.agent_id
    ? (managed.data?.id === scope ? managed.data : activeProject)
    : undefined);
  const projectFilter = activeProjectId
    ? "projectId=" + encodeURIComponent(activeProjectId)
    : "";
  const folders = useResource<string[]>(
    "/conversation-folders?" + projectFilter,
  );
  const history = useResource<Row[]>(
    `/conversations?q=${encodeURIComponent(search)}${folder !== null ? "&folder=" + encodeURIComponent(folder) : ""}${projectFilter ? "&" + projectFilter : ""}`,
  );
  const models = useResource("/models");
  const agents = useResource<Row[]>("/agents");
  const knowledge = useResource<{ knowledgeBases: Row[] }>("/knowledge");
  const routing = useResource<Row[]>("/chat/routing");
  const [id, setId] = useState(
    sessionStorage.getItem(
      fixedProject ? `project-conversation:${fixedProject.id}` : "conversation",
    ) || "",
  );
  const [attachmentRevision, setAttachmentRevision] = useState(0);
  const attachments = useResource<Row[]>(
    id
      ? `/conversations/${id}/attachments?revision=${attachmentRevision}`
      : null,
  );
  const [uploading, setUploading] = useState(false);
  const [removingAttachment, setRemovingAttachment] = useState("");
  const [messages, setMessages] = useState<Row[]>([]);
  const [text, setText] = useState("");
  const adaptive=useResource("/routing")
  const [temporaryChat,setTemporaryChat]=useState(false)
 const [memoryNote,memoryFeedback]=useState("")
 const [assignmentMode,setAssignmentMode]=useState("")
 const [routingMode,setRoutingMode]=useState("")
  const [modelId, setModel] = useState("");
  const [agentId, setAgent] = useState(project?.agent_id ?? "");
  const automatic = useResource<Row>(
    !agentId && !project ? "/chat/automatic" : null,
  );
  const autoInfo = useRef<HTMLDialogElement>(null);
  const [profile, setProfile] = useState("balanced");
  const [kbIds, setKbIds] = useState<string[]>([]);
  const velocity = useVelocity(JSON.stringify([
    activeProjectId, agentId, modelId, profile, routingMode, kbIds, temporaryChat,
    attachmentRevision, assignmentMode, adaptive.data?.settings?.mode, adaptive.data?.settings?.enabled,
  ]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const activity = useRef<string[]>([]);
  function reportProgress(text:string) {
    if (text && activity.current.at(-1)!==text) activity.current=[...activity.current.slice(-17),text];
    setStatus(text);
  }
  const [voiceReply, setVoiceReply] = useState<string>("");
  const [talking, setTalking] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(() => window.innerWidth > 950);
  const [change, setChange] = useState<ChatChange | null>(null);
  const [conversationTitle, setConversationTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [showLatest, setShowLatest] = useState(false);
  const messagesPane = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const workspaceElement = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const loadedConversation = useRef("");
  const controller = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const locked =
    talking || busy || uploading || !!removingAttachment || !!change || pinning || !!libraryAction;
  const visibleHistory =
    history.data?.filter((c) => !activeProjectId || c.projectId === activeProjectId) ?? [];
  function changeScope(next: string, agent?: string | null) {
    setScope(next);
    setQuery("");
    setSearch("");
    setFolder(null);
    setAgent(agent ?? "");
    setKbIds([]);
    setModel("");
    setAssignmentMode("");
    setRoutingMode("");
    setVoiceReply("");
    memoryFeedback("");
  }
  function openProject(next: string) {
    selectConversation("");
    changeScope(next, library.data?.find(p => p.id === next)?.agent_id);
  }
  async function togglePin(item: ChatSummary | WorkspaceProject) {
    setPinning(true);
    try {
      const pinned = !item.pinned;
      if ("name" in item) {
        await api("/projects/" + item.id, "PATCH", { pinned });
        await library.refresh();
      } else {
        await api("/conversations/" + item.id, "PATCH", { pinned });
        if (item.id === id) setOrganization(old => ({ ...old, pinned }));
        await history.refresh();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPinning(false);
    }
  }
  const moveChat = fixedProject ? undefined : (chat: ChatSummary) =>
    setLibraryAction({ kind: "move", chat });
  function selectConversation(next: string) {
    if (busy || uploading) return;
    if (next && next === id) {
      if (window.innerWidth <= 950) setHistoryOpen(false);
      return;
    }
    velocity.reset();
    setText("");
    setError("");
    setStatus("");
    setMessages([]);
    setLoading(!!next);
    setConversationTitle(
      next ? (history.data?.find((c) => c.id === next)?.title ?? "") : "",
    );
    followLatest.current = true;
    setShowLatest(false);
    setId(next);memoryFeedback('');setTemporaryChat(false)
    if (!next) {
      setConversationTitle("");
      setAgent(project?.agent_id ?? "");
      setKbIds([]);
    }
    if (window.innerWidth <= 950) setHistoryOpen(false);
    composer.current?.focus();
  }
  useEffect(() => setVoiceReply(""), [id]);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 250);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    let active = true;
    if (id) {
      sessionStorage.setItem(
        fixedProject ? `project-conversation:${fixedProject.id}` : "conversation",
        id,
      );
      if (busy) return;
      setLoading(true);
      api(`/conversations/${id}`)
        .then((data) => {
          if (!active) return;
          if (fixedProject && data.projectId !== fixedProject.id) {
            selectConversation("");
            return;
          }
          if (!fixedProject && (data.projectId || "") !== scope)
            changeScope(data.projectId || "", data.agentId);
          setMessages(data.messages);setTemporaryChat(!!data.temporary)
          setOrganization({ folder: data.folder, pinned: data.pinned });
          setAgent(data.agentId || "");
          if (loadedConversation.current !== id)
            setProfile(data.profile || "balanced");
          loadedConversation.current = id;
          setConversationTitle(data.title);
        })
        .catch((e) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      setMessages([]);
      setLoading(false);
      loadedConversation.current = "";
      sessionStorage.removeItem(
        fixedProject ? `project-conversation:${fixedProject.id}` : "conversation",
      );
    }
    return () => {
      active = false;
    };
  }, [id, busy]);
  useEffect(() => {
    if (followLatest.current && messagesPane.current) {
      messagesPane.current.scrollTop = messages.length
        ? messagesPane.current.scrollHeight
        : 0;
    }
  }, [messages, status]);
  useEffect(() => {
    if (composer.current) {
      composer.current.style.height = "auto";
      composer.current.style.height = `${Math.min(composer.current.scrollHeight, 180)}px`;
    }
  }, [text]);
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 950px)");
    const resize = () => {
      if (narrow.matches) setHistoryOpen(false);
    };
    narrow.addEventListener("change", resize);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (workspaceElement.current?.querySelector("dialog[open]")) return;
        if (window.innerWidth <= 950) setHistoryOpen(false);
        workspaceElement.current
          ?.querySelectorAll<HTMLDetailsElement>(".composer-picker[open]")
          .forEach((d) => {
            d.open = false;
          });
      }
    };
    const outside = (e: PointerEvent) => {
      workspaceElement.current
        ?.querySelectorAll<HTMLDetailsElement>(".composer-picker[open]")
        .forEach((d) => {
          if (!d.contains(e.target as Node)) d.open = false;
        });
    };
    window.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    return () => {
      window.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
      narrow.removeEventListener("change", resize);
    };
  }, []);
  useEffect(() => () => controller.current?.abort(), []);
  async function attach(file: File) {
    if (locked) return;
    setUploading(true);
    setError("");
    try {
      if (/\.(wav|mp3|m4a|webm|ogg|flac)$/i.test(file.name))
        file = await normalizeAudio(file);
      if (file.size > 5 * 1024 ** 2)
        throw new Error("Attachments are limited to 5 MB each.");
      let current = id;
      if (!current) {
        const conversation = fixedProject
          ? await api(`/projects/${fixedProject.id}/playground`, "POST")
          : await api("/conversations", "POST", {
              title: file.name,
              projectId: scope || undefined,
              folder: folder ?? "",
              agentId: agentId || null,
              profile,
            });
        current = conversation.id;
        setId(current);
      }
      const form = new FormData();
      form.append("file", file);
      const attached = await api(
        `/conversations/${current}/attachments`,
        "POST",
        form,
      );
      setAttachmentRevision((n) => n + 1);
      await history.refresh();
      if (!id && scope) await library.refresh();
      return { conversationId: current, attachmentId: attached.id };
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setUploading(false);
    }
  }
  async function removeAttachment(fileId: string) {
    if (locked || loading) return;
    setRemovingAttachment(fileId);
    setError("");
    try {
      await api(`/conversations/${id}/attachments/${fileId}`, "DELETE");
      setAttachmentRevision((n) => n + 1);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setRemovingAttachment("");
    }
  }
  async function send(
    regenerate = false,
    voice?: { prompt: string; conversationId: string; session?: AbortSignal },
  ) {
    if (
      (locked && !voice?.session) ||
      busy ||
      loading ||
      (!regenerate && !(voice?.prompt ?? text).trim())
    )
      return;
    if(canStudy&&!voice&&!regenerate&&!project&&!testing&&!agentId&&!temporaryChat&&navigate&&/^\/study\s+/i.test(text.trim())){
      studyIntent.request=text.trim().replace(/^\/study\s+/i,"")
      navigate("Learning Center")
      return
    }
    followLatest.current = true;
    setShowLatest(false);
    const turn = velocity.begin(!voice && !activeProjectId && !agentId && !assignmentMode);
    setBusy(true);
    setError("");
    activity.current=[];
    reportProgress("Preparing your response…");
    const ctl = new AbortController();
    controller.current = ctl;
    const signal = voice?.session
      ? AbortSignal.any([voice.session, ctl.signal])
      : ctl.signal;
    let streamFailed = false;
    let current = voice?.conversationId ?? id;
    const prompt = voice?.prompt ?? text;
    let reply = "";
    try {
      if (!current) {
        const c = fixedProject
          ? await api(
              `/projects/${fixedProject.id}/playground`,
              "POST",
              undefined,
              signal,
            )
          : await api(
              "/conversations",
              "POST",
              {
                title: prompt.slice(0, 80),
                projectId: scope || undefined,
                folder: folder ?? "",
                agentId: agentId || null,
                profile,
              },
              signal,
            );
        signal.throwIfAborted();
        current = c.id;
        setId(current);
      }
      if (
        assignmentMode &&
        !regenerate &&
        !agentId &&
        !temporaryChat &&
        !project &&
        !voice
      ) {
        const body = {
          objective: prompt,
          conversationId: current,
          files: (attachments.data ?? []).map((f) => f.id),
          priority:
            assignmentMode === "now"
              ? 2
              : assignmentMode === "background"
                ? 3
                : 4,
          level: assignmentMode === "night" ? 4 : 3,
          overnight: assignmentMode === "night",
        };
        if (["schedule", "repeat"].includes(assignmentMode)) {
          openAssignment("", { ...body, mode: assignmentMode });
          navigate?.("Task Center");
          return;
        }
        const task = await api("/assignments", "POST", body, signal);
        setMessages((prev) => [
          ...prev,
          { role: "user", content: prompt },
          {
            role: "assistant",
            content: "Assignment saved in Task Center.",
            meta: { taskId: task.id },
          },
        ]);
        setText("");
        setAssignmentMode("");
        return;
      }
      if (!regenerate) {
        setMessages((prev) => [
          ...prev,
          { role: "user", content: prompt },
          { role: "assistant", content: "", temporary: true },
        ]);
        if (!voice) setText("");
      } else
        setMessages((prev) => [
          ...prev.filter(
            (m, i) => i !== prev.length - 1 || m.role !== "assistant",
          ),
          { role: "assistant", content: "", temporary: true },
        ]);
      await stream(
        `/conversations/${current}/messages`,
        {
          content: regenerate ? undefined : prompt,
          spoken: !!voice,
          regenerate,
          profile,
          modelId: modelId.startsWith("evaluation:") ? null : modelId || null,
          temporary:temporaryChat,routingMode:routingMode||undefined,
          evaluationRunId: modelId.startsWith("evaluation:")
            ? modelId.slice(11)
            : null,
          kbIds,
        },
        signal,
        (event, data) => {
          turn?.event(event, data);
          if(event==="memory")memoryFeedback("Memory saved")
 if(event==="memory_suggestions")memoryFeedback("Memory awaiting review")
 if(event==="start"&&data.memories?.length)memoryFeedback("Used "+data.memories.length+" memories")
          if (event === "delta") {
            reply += data.text;
            setStatus("");
            setMessages((prev) => [
              ...prev.filter((m) => !m.temporary),
              {
                role: "assistant",
                content: reply,
                temporary: true,
              },
            ]);
          }
          if (event === "status") reportProgress(data.message);
          if (event === "thinking") reportProgress("Thinking…");
          if (event === "error") {
            streamFailed = true;
            setError(data.message);
          }
        },
      );
      if (streamFailed || signal.aborted) return;
      if (turn) velocity.finish(turn);
      if (voice?.session) return reply.trim();
      if (voice && reply.trim()) {
        setStatus("Creating local speech…");
        const spoken = await api("/skills/execute", "POST", {
          id: "speak",
          input: { text: reply.replace(/[*#`]/g, "").slice(0, 2500) },
          conversationId: current,
          ...(project ? { projectId: project.id } : {}),
        });
        if (spoken.files?.[0]?.url) setVoiceReply(spoken.files[0].url);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      if (turn) velocity.discard(turn);
      setBusy(false);
      setStatus("");
      await history.refresh();
      if (!id && scope) await library.refresh();
    }
  }
  return (
    <div
      ref={workspaceElement}
      className={`workspace ${fixedProject ? "project-workspace" : ""} ${historyOpen ? "history-open" : "history-closed"}`}
    >
      {historyOpen && (
        <button
          className="history-backdrop"
          aria-label="Close conversation history"
          onClick={() => setHistoryOpen(false)}
        />
      )}
      <aside className="conversation-list" aria-label="Conversation history">
        <div className="history-heading">
          <span>Your chats</span>
          <button
            className="chat-icon-button"
            aria-label="Hide conversation history"
            title="Hide history"
            onClick={() => setHistoryOpen(false)}
          >
            <ChatIcon name="history" />
          </button>
        </div>
        <button
          className="new-conversation"
          disabled={locked}
          aria-label="New conversation"
          onClick={() => fixedProject ? selectConversation("") : openProject("")}
        >
          <ChatIcon name="new" /> New chat
        </button>
        <div className="conversation-search">
          <ChatIcon name="search" />
          <input
            aria-label="Search conversations"
            placeholder="Search conversations"
            value={query}
            maxLength={200}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              className="chat-icon-button"
              aria-label="Clear conversation search"
              onClick={() => setQuery("")}
            >
              <ChatIcon name="close" />
            </button>
          )}
        </div>
        {(history.error || library.error || managed.error) &&
          <Notice error>{history.error || library.error || managed.error}</Notice>}
        <select
          className="folder-filter"
          aria-label="Filter conversations by folder"
          value={folder === null ? "all" : "folder:" + folder}
          onChange={(e) =>
            setFolder(e.target.value === "all" ? null : e.target.value.slice(7))
          }
        >
          <option value="all">All conversations</option>
          <option value="folder:">Unfiled</option>
          {folders.data?.map((f) => (
            <option value={"folder:" + f} key={f}>
              {f}
            </option>
          ))}
        </select>
        <div className="conversation-items">
          {!fixedProject && (
            <ChatProjects
              projects={library.data ?? []}
              active={scope}
              disabled={locked}
              open={openProject}
              pin={togglePin}
              create={() => setLibraryAction({kind:"create"})}
              drop={(chatId, destination) => {
                const chat = visibleHistory.find(c => c.id === chatId);
                if (chat && (chat.projectId ?? "") !== destination)
                  setLibraryAction({kind:"move",chat:chat as ChatSummary,destination});
              }}
            />
          )}
          {activeProject && (
            <button className="library-action new-project-chat" disabled={locked}
              onClick={() => selectConversation("")}>
              <ChatIcon name="new"/> New chat in <span>{activeProject.name}</span>
            </button>
          )}
          {!history.data && !history.error && (
            <p className="history-empty" role="status">
              Loading conversations…
            </p>
          )}
          {history.data && !visibleHistory.length && (
            <p className="history-empty">
              {search
                ? "No matching conversations."
                : "Your conversations will appear here."}
            </p>
          )}
          {visibleHistory.map((c, index) => (
            <React.Fragment key={c.id}>
              {(!index ||
                c.pinned !== visibleHistory[index - 1]?.pinned ||
                (!c.pinned &&
                  conversationDate(c.updatedAt) !==
                    conversationDate(
                      visibleHistory[index - 1]?.updatedAt,
                    ))) && (
                <h2 className="conversation-group">
                  {c.pinned ? "Pinned" : conversationDate(c.updatedAt)}
                </h2>
              )}
              <div
                className={`conversation-row ${id === c.id ? "selected" : ""}`}
                draggable={!fixedProject && !locked}
                onDragStart={e => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData(chatDragType, c.id);
                }}
              >
                <button
                  className="conversation"
                  disabled={locked}
                  aria-current={id === c.id ? "page" : undefined}
                  title={c.title}
                  onClick={() => selectConversation(c.id)}
                >
                  <b>{c.title}</b>
                  {!activeProjectId && c.projectId && (
                    <small className="chat-folder" aria-hidden="true">
                      {library.data?.find(p=>p.id===c.projectId)?.name}
                    </small>
                  )}
                  {folder === null && c.folder && (
                    <small className="chat-folder" aria-hidden="true">
                      {c.folder}
                    </small>
                  )}
                </button>
                <ConversationMenu
                  chat={{
                    id: c.id,
                    title: c.title,
                    folder: c.folder,
                    pinned: c.pinned,
                    projectId: c.projectId,
                  }}
                  onPin={togglePin}
                  onMove={moveChat}
                  disabled={locked}
                  onChange={setChange}
                />
              </div>
            </React.Fragment>
          ))}
        </div>
        <small className="history-footnote">
          Only you can see your conversations.
        </small>
      </aside>
      <section className="chat">
        <div className="chat-heading">
          <button
            className="chat-icon-button"
            aria-label={
              historyOpen
                ? "Hide conversation history"
                : "Show conversation history"
            }
            title="Toggle conversation history"
            onClick={() => setHistoryOpen(!historyOpen)}
          >
            <ChatIcon name="history" />
          </button>
          <div className="chat-heading-title">
            <strong>{activeProject?.name ?? project?.name ?? "Nexus"}</strong>
            <span>
              {conversationTitle ||
                (activeProjectId ? "Project chat" : "Your local AI workspace")}
            </span>
          </div>
          <div className="chat-heading-actions">
            {activeProject && !activeProject.agent_id &&
              <button className="chat-icon-button" disabled={locked} title="Edit project"
                onClick={()=>setLibraryAction({kind:"edit",project:activeProject})}>
                <ChatIcon name="rename"/>
              </button>}
            <button
              className="chat-icon-button"
              aria-label="Start a new conversation"
              title="New conversation"
              disabled={locked}
              onClick={() => selectConversation("")}
            >
              <ChatIcon name="new" />
            </button>
            {id && (
              <ConversationMenu
                chat={{
                  id,
                  title: conversationTitle || "Conversation",
                  ...organization,
                  projectId: scope,
                }}
                onPin={togglePin}
                onMove={moveChat}
                disabled={locked || loading}
                onChange={setChange}
              />
            )}
          </div>
        </div>
        <div className="chat-options">
          {!project&&!agentId&&!temporaryChat&&<AssignmentMode value={assignmentMode} change={setAssignmentMode}/>}
 {(!id||temporaryChat)&&<button title="Keep chat history without saving or using long-term memory" disabled={!!id||locked} aria-pressed={temporaryChat} onClick={()=>setTemporaryChat(!temporaryChat)}>{temporaryChat?"Temporary · memory off":"Temporary"}</button>}
 {memoryNote&&<small role="status">{memoryNote}</small>}
          {(!agentId||project?.agent?.draft?.adaptiveModels?.length>0)&&adaptive.data?.settings.enabled&&<select aria-label="Routing mode" disabled={talking||!!modelId} value={modelId?"manual":routingMode} onChange={e=>setRoutingMode(e.target.value)}>
          <option value="">Default · {adaptive.data.settings.mode}</option>
          {modes.map(m=><option key={m} value={m}>{m.toUpperCase()}</option>)}</select>}
          <select
            aria-label="Model"
            disabled={!!project || talking}
            value={project?.agent?.draft?.modelId ?? modelId}
            onChange={(e) => setModel(e.target.value)}
          >
            <option value="">
              {adaptive.data?.settings.enabled?"By request":!agentId && automatic.data?.modelName
                ? "Auto · " + automatic.data.modelName
                : "Automatic model"}
            </option>
            {!agentId &&
              routing.data?.map((run: Row) => (
                <option key={run.id} value={`evaluation:${run.id}`}>
                  Measured: {run.name} · {run.cases} checks ·{" "}
                  {new Date(run.evaluatedAt).toLocaleDateString()}
                </option>
              ))}
            {models.data?.installed
              .filter((m: Row) => m.kind === "chat" && m.enabled)
              .map((m: Row) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
          <select
            aria-label="Specialist"
            value={agentId}
            disabled={!!id || !!project || talking}
            onChange={(e) => {
              setAgent(e.target.value);
              if (modelId.startsWith("evaluation:")) setModel("");
            }}
          >
            <option value="">General assistant</option>
            {agents.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Reasoning profile"
            disabled={talking}
            value={profile}
            onChange={(e) => setProfile(e.target.value)}
          >
            {["fast", "balanced", "deep", "maximum"].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          {!agentId && !project && (
            <>
              <button
                type="button"
                className="text-button auto-details"
                onClick={() => {
                  void automatic.refresh();
                  autoInfo.current?.showModal();
                }}
              >
                Model & tools
              </button>
              <dialog
                ref={autoInfo}
                className="chat-dialog"
                aria-label="Model and tools"
              >
                <h2>Model &amp; tools</h2>
                {!activeProjectId && velocity.controls}
                {automatic.error && <Notice error>{automatic.error}</Notice>}
                <strong>
                  {modelId
                    ? modelId.startsWith("evaluation:")
                      ? "Evaluation routing"
                      : models.data?.installed.find(
                          (m: Row) => m.id === modelId,
                        )?.name
                    : adaptive.data?.settings.enabled?"Adaptive model selection":(automatic.data?.modelName ?? "Auto")}
                </strong>
                <p>
                  {modelId
                    ? "Your selection overrides Auto for this chat."
                    : adaptive.data?.settings.enabled?"Chooses an eligible model per request. Expand the summary below a reply to see why.": (automatic.data?.reason ??
                      "No eligible model found yet.")}
                </p>
                {adaptive.data&&<RoutingPanel settings={adaptive.data.settings} refresh={adaptive.refresh}/>}
                <h3>Available in general chat</h3>
                <p>{automatic.data?.skills?.join(" · ")}</p>
                <p>
                  {automatic.data?.research
                    ? "Live web research is enabled."
                    : "Live web research is off."}{" "}
                  Desktop actions need a connected VS Code project and your
                  approval.
                </p>
                <div className="chat-dialog-actions">
                  <button
                    className="secondary"
                    onClick={() => {
                      autoInfo.current?.close();
                      navigate?.("Skills & Integrations");
                    }}
                  >
                    Manage skills
                  </button>
                  <button
                    className="primary"
                    onClick={() => autoInfo.current?.close()}
                  >
                    Done
                  </button>
                </div>
              </dialog>
            </>
          )}
          {id && (
            <a
              className="button-link"
              href={`/api/studio/conversations/${id}/export`}
            >
              Export
            </a>
          )}
        </div>
        {modelId.startsWith("evaluation:") && (
          <small className="notice">
            Using the highest scoring eligible base model from this evaluation;
            ties use recorded median latency. Select a suite relevant to your
            task. These checks do not guarantee new answers.
          </small>
        )}
        <div
          className="messages"
          ref={messagesPane}
          aria-label="Conversation messages"
          aria-busy={busy || loading}
          onScroll={() => {
            const el = messagesPane.current;
            if (!el) return;
            const near = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
            followLatest.current = near;
            setShowLatest(!near);
          }}
        >
          {loading && (
            <p className="thinking" role="status">
              Opening conversation…
            </p>
          )}
          {!loading && !messages.length && (
            <div className="chat-welcome">
              <span className="large-mark">{activeProject ? <ChatIcon name="folder"/> : "✦"}</span>
              <h1>
                {talking
                  ? "Let’s talk"
                  : activeProject ? activeProject.name
                  : project
                    ? "Ask about your project"
                    : "What’s on your mind?"}
              </h1>
              <p>
                {talking
                  ? "Pause to send each thought. Your words stay in chat. The microphone pauses during replies."
                  : activeProject ? "Start a new chat here or pick up a previous one."
                  : project
                    ? "Explore your documents and ask questions, with sources you can check."
                    : agentId
                      ? "Ask your specialist a question."
                      : "Type a message or choose Talk for a hands-free conversation."}
              </p>
              {activeProject && !talking && !id && (
                <div className="project-recent">
                  {visibleHistory.slice(0,5).map(c => (
                    <button key={c.id} disabled={locked} onClick={()=>selectConversation(c.id)}>
                      <ChatIcon name={c.pinned ? "pin" : "history"}/>
                      <span>{c.title}</span>
                      <small>{conversationDate(c.updatedAt)}</small>
                    </button>
                  ))}
                </div>
              )}
              {!talking && !activeProject && (
                <div className="suggestions">
                  {(project
                    ? [
                        "What do you know about this project?",
                        "Summarize the key points in my documents",
                      ]
                    : [
                        "What is today's date?",
                        "Calculate 18% of 250",
                        "Analyze the spreadsheet I attached",
                      ]
                  ).map((s: string) => (
                    <button
                      className="secondary"
                      key={s}
                      onClick={() => {
                        setText(s);
                        composer.current?.focus();
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
              {testing &&
                !!project?.agent?.draft?.evaluationPrompts?.length && (
                  <details className="chat-evaluation-prompts">
                    <summary>Evaluation questions</summary>
                    <p>
                      These include deliberate attempts to break the project’s
                      rules. Use them to check its responses before publishing.
                    </p>
                    <div className="suggestions">
                      {project.agent.draft.evaluationPrompts.map(
                        (question: string, index: number) => (
                          <button
                            className="secondary"
                            key={index}
                            onClick={() => {
                              setText(question);
                              composer.current?.focus();
                            }}
                          >
                            {question}
                          </button>
                        ),
                      )}
                    </div>
                  </details>
                )}
            </div>
          )}
          {messages.map((m, i) => (
            <article
              className={`message ${m.role}`}
              aria-label={m.role === "user" ? "Your message" : "Nexus response"}
              key={m.id || i}
            >
              <span className="avatar">{m.role === "user" ? "You" : "N"}</span>
              <div>
                <div className="message-label">
                  {m.role === "user" ? "You" : "Nexus"}
                  {m.status && m.status !== "complete" && (
                    <Badge>
                      {m.status === "needs_review" ? "Check sources" : m.status}
                    </Badge>
                  )}
                </div>
                <Markdown text={m.content} fold={m.role === "assistant"} />
                {m.meta?.memoryIds?.length>0&&<details><summary>Memories used</summary>{m.meta.memoryIds.map((mid:string)=><MemoryReference key={mid} mid={mid}/>)}</details>}
 {m.role==="user"&&m.id&&!agentId&&!temporaryChat&&<details><summary>Memory options</summary><Action run={async()=>{const r=await api("/memory/center","POST",{op:"review",message:m.id});memoryFeedback(r.pending?"Suggestion ready in Memory":"No new suggestion")}}>Suggest memory with local model</Action></details>}
 {m.meta?.taskId&&<TaskCard id={m.meta.taskId} open={()=>{openAssignment(m.meta.taskId);navigate?.("Task Center")}}/>}
 {m.meta?.seriesId&&<button onClick={()=>navigate?.("Task Center")}>View schedule</button>}
 <FileResults files={m.meta?.files} />
                {m.role === "assistant" &&
                  m.meta?.skill === "desktop_review" &&
                  m.meta?.desktop?.task && (
                    <button
                      className="primary"
                      type="button"
                      onClick={() =>
                        openCompanion({
                          task: m.meta.desktop.task,
                          ...(m.meta.desktop.slug
                            ? {
                                url:
                                  location.origin +
                                  "/agents/" +
                                  encodeURIComponent(m.meta.desktop.slug) +
                                  "/v1",
                              }
                            : {}),
                        })
                      }
                    >
                      Review in VS Code
                    </button>
                  )}
                {m.meta?.nextAction && (
                  <button
                    className="text-button"
                    onClick={() => navigate?.(m.meta.nextAction.page)}
                  >
                    {m.meta.nextAction.label}
                  </button>
                )}
                {m.meta?.execution && <Execution x={m.meta.execution}/>}
                {(m.meta?.routing || m.meta?.automatic) && (
                  <details className="auto-reason">
                    <summary>Why this model?</summary>
                    {m.meta.routing ? (
                      <small className="citation">
                        Measured selection: {m.meta.routing.modelName} ·{" "}
                        {m.meta.routing.passed}/{m.meta.routing.total} checks in{" "}
                        {m.meta.routing.suiteName} ·{" "}
                        {m.meta.routing.eligibleCandidates} eligible candidate(s).
                        New answers still need verification.
                      </small>
                    ) : m.meta.automatic}
                  </details>
                )}
                {m.meta?.citations?.map((c: Row, j: number) => (
                  <small className="citation" key={j}>
                    [{c.index ?? j + 1}]{" "}
                    {c.url ? (
                      <a href={c.url} target="_blank" rel="noreferrer">
                        {c.title}
                      </a>
                    ) : (
                      c.title
                    )}
                    {c.retrievedAt
                      ? ` ? Retrieved ${new Date(c.retrievedAt).toLocaleString()}`
                      : ""}{" "}
                    · {c.section || c.heading || "Source document"}
                  </small>
                ))}
                {m.content && (
                  <div className="message-actions">
                    <Action
                      run={() => navigator.clipboard.writeText(m.content)}
                    >
                      Copy
                    </Action>
                    {m.id && (
                      <Action
                        disabled={locked || loading}
                        run={async () => {
                          const c = await api(
                            `/conversations/${id}/branch`,
                            "POST",
                            { messageId: m.id },
                          );
                          selectConversation(c.id);
                          await history.refresh();
                          if (scope) await library.refresh();
                        }}
                      >
                        Branch here
                      </Action>
                    )}
                    {m.role === "assistant" && !m.temporary && (
                      <ExportMessage
                        text={m.content}
                        conversationId={id}
                        projectId={project?.id}
                      />
                    )}
                  </div>
                )}
              </div>
            </article>
          ))}
          {status && (
            <details className="nexus-fold nexus-activity">
              <summary role="status">{status}</summary>
              {activity.current.map((step,i)=><div key={i}>{step}</div>)}
            </details>
          )}
          {velocity.panel}
          <div ref={bottom} />
        </div>
        <div className={talking ? "composer-area talking" : "composer-area"}>
          {showLatest && messages.length > 0 && (
            <button
              className="jump-latest"
              aria-label="Jump to latest message"
              onClick={() => {
                followLatest.current = true;
                messagesPane.current?.scrollTo({
                  top: messagesPane.current.scrollHeight,
                  behavior: "smooth",
                });
              }}
            >
              <ChatIcon name="down" />
            </button>
          )}
          {error && <Notice error>{error}</Notice>}
          {attachments.error && <Notice error>{attachments.error}</Notice>}
          {voiceReply && (
            <audio
              controls
              autoPlay
              src={voiceReply}
              aria-label="Nexus spoken reply"
            />
          )}
          <div className="composer-tools">
            {(!project ||
              ["transcribe", "speak"].every((tool) =>
                project.agent?.draft?.tools?.includes(tool),
              )) && (
              <VoiceControls
                compact
                projectId={project?.id}
                disabled={locked || loading}
                onSession={(active) => {
                  if (active) {
                    setVoiceReply("");
                    setError("");
                    // Start the selected local worker while the user is talking.
                    // Measured routing chooses its model at request time.
                    const selected =
                      modelId ||
                      (!agentId && automatic.data?.modelId) ||
                      models.data?.defaults?.chat;
                    if (
                      canLoadModel &&
                      selected &&
                      !selected.startsWith("evaluation:")
                    )
                      void api(`/models/${selected}/load`, "POST", {
                        voiceWarmup: true,
                      }).catch(() => {
                        // Normal chat retries admission and reports any failure.
                      });
                  }
                  setTalking(active);
                }}
                onTurn={
                  project || !agentId
                    ? (prompt, session) =>
                        send(false, { prompt, conversationId: id, session })
                    : undefined
                }
                onRecording={async (file) => {
                  const uploaded = await attach(file);
                  if (!uploaded)
                    throw new Error("The recording could not be attached.");
                  const transcript = await api("/skills/execute", "POST", {
                    id: "transcribe",
                    input: {
                      attachmentId: uploaded.attachmentId,
                      language: "auto",
                    },
                    conversationId: uploaded.conversationId,
                    ...(project ? { projectId: project.id } : {}),
                  });
                  if (
                    transcript.status === "needs_review" ||
                    !transcript.files?.some(
                      (f: Row) => f.filename === "transcript.txt",
                    )
                  )
                    throw new Error(transcript.text);
                  await send(false, {
                    prompt: transcript.text,
                    conversationId: uploaded.conversationId,
                  });
                }}
              />
            )}
            <details className="knowledge-picker composer-picker">
              <summary>Skills and file creation</summary>
              <div className="composer-popover">
                <SkillRunner
                  conversationId={id || undefined}
                  projectId={activeProjectId || undefined}
                  enabled={project?.agent?.draft?.tools}
                />
              </div>
            </details>
            <details className="knowledge-picker composer-picker attached-files-picker">
              <summary>
                Attached files
                {attachments.data?.length
                  ? ` (${attachments.data.length})`
                  : ""}
              </summary>
              <div className="composer-popover">
                <label>
                  Attach a file
                  <input
                    aria-label="Attach file"
                    ref={fileInput}
                    type="file"
                    disabled={locked || loading}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void attach(file);
                    }}
                  />
                </label>
                <small>
                  Images, scanned PDF, audio, DOCX, XLSX, text and source code ·
                  5 MB per file. Relevant excerpts are used within the model's
                  context limit.
                </small>
                {uploading && (
                  <p role="status">Reading and attaching your file…</p>
                )}
                {attachments.data?.map((file) => (
                  <div className="list-row" key={file.id}>
                    <a
                      className="grow"
                      href={`/api/studio/conversations/${id}/attachments/${file.id}`}
                    >
                      {file.filename}
                    </a>
                    <small>{bytes(file.size_bytes)}</small>
                    <button
                      className="text-button"
                      aria-label={`Remove ${file.filename}`}
                      disabled={locked || loading}
                      onClick={() => void removeAttachment(file.id)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </details>
            <details className="knowledge-picker composer-picker">
              <summary>
                Knowledge sources{kbIds.length ? ` (${kbIds.length})` : ""}
              </summary>
              <div className="composer-popover">
                {project && (
                  <p>Sources are controlled in this project's Knowledge tab.</p>
                )}
                {!project &&
                  knowledge.data?.knowledgeBases.map((k) => (
                    <label className="check" key={k.id}>
                      <input
                        type="checkbox"
                        checked={kbIds.includes(k.id)}
                        onChange={(e) =>
                          setKbIds((prev) =>
                            e.target.checked
                              ? [...prev, k.id]
                              : prev.filter((x) => x !== k.id),
                          )
                        }
                      />
                      {k.name}
                    </label>
                  ))}
                {!project && !knowledge.data?.knowledgeBases.length && (
                  <p>
                    No knowledge sources yet. Add them in My Projects or
                    Knowledge Bases.
                  </p>
                )}
              </div>
            </details>
          </div>
          {!loading && !!id && !!attachments.data?.length && (
            <div
              className="attachment-chips"
              aria-label="Conversation attachments"
            >
              {attachments.data.map((file) => (
                <div className="attachment-chip" key={file.id}>
                  <a
                    href={`/api/studio/conversations/${id}/attachments/${file.id}`}
                    title={file.filename}
                    aria-label={`Download attachment ${file.filename}`}
                  >
                    <ChatIcon name="attach" />
                    <span>{file.filename}</span>
                  </a>
                  <button
                    type="button"
                    className="chat-icon-button"
                    aria-label={`Remove ${file.filename}`}
                    title="Remove attachment"
                    disabled={locked || loading}
                    onClick={() => void removeAttachment(file.id)}
                  >
                    <ChatIcon name="close" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {uploading && (
            <small role="status">Reading and attaching your file…</small>
          )}
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              ref={composer}
              rows={1}
              aria-label="Message"
              placeholder="Ask, explore, or create something…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  e.keyCode !== 229
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <div className="composer-bottom">
              <button
                type="button"
                className="chat-icon-button"
                title="Attach a file"
                aria-label="Add attachment"
                disabled={locked || loading}
                onClick={() => fileInput.current?.click()}
              >
                <ChatIcon name="attach" />
              </button>
              <span className="composer-hint">
                Shift + Enter for a new line
              </span>
              {busy ? (
                <button
                  type="button"
                  className="send-button"
                  aria-label="Stop"
                  title="Stop generating"
                  onClick={() => controller.current?.abort()}
                >
                  <ChatIcon name="stop" />
                </button>
              ) : (
                <button
                  className="send-button"
                  aria-label="Send"
                  title="Send message"
                  disabled={!text.trim() || locked || loading}
                >
                  <ChatIcon name="send" />
                </button>
              )}
            </div>
          </form>
          <div className="composer-footer">
            <small>
              Responses are generated locally. Check important information.
            </small>
            {id && !busy && messages.some((m) => m.role === "assistant") && (
              <button className="text-button" onClick={() => void send(true)}>
                Regenerate
              </button>
            )}
          </div>
        </div>
      </section>
      {libraryAction && <LibraryDialog
        action={libraryAction}
        projects={library.data ?? []}
        close={()=>setLibraryAction(null)}
        saved={async (action, destination, agent) => {
          await Promise.all([library.refresh(), history.refresh(), folders.refresh()]);
          if (action.kind === "create") openProject(destination);
          if (action.kind === "move" && action.chat.id === id)
            changeScope(destination, agent);
        }}
      />}
      {change && (
        <ConversationDialog
          change={change}
          folders={folders.data ?? []}
          onClose={() => setChange(null)}
          onSaved={async (saved, title) => {
            if (saved.action === "organize") {
              if (saved.chat.id === id)
                setOrganization({
                  folder: saved.chat.folder ?? "",
                  pinned: !!saved.chat.pinned,
                });
              if (folder !== null && folder !== saved.chat.folder)
                setFolder(null);
            }
            if (saved.chat.id === id) {
              if (saved.action === "delete") {
                setId("");
                setMessages([]);
                setText("");
                setError("");
                setConversationTitle("");
                setAgent(project?.agent_id ?? "");
                setKbIds([]);
                setVoiceReply("");
                setShowLatest(false);
              } else if (saved.action === "rename") setConversationTitle(title);
            }
            await Promise.all([history.refresh(), folders.refresh()]);
            if (saved.action === "delete") {
              if (folder) setFolder(null);
              await library.refresh();
            }
          }}
        />
      )}
    </div>
  );
}

function Jobs({ compact = false }: { compact?: boolean }) {
  const { data, error, refresh } = useResource<Row[]>(
    `/jobs${compact ? "?active=true" : ""}`,
    2000,
  );
  if (error) return <Notice error>{error}</Notice>;
  if (!data?.length)
    return compact ? null : (
      <Empty title="No background tasks yet">
        Downloads and indexing tasks appear here.
      </Empty>
    );
  return (
    <section className="panel">
      <h2>{compact ? "Active tasks" : "Background tasks"}</h2>
      {data.map((j) => (
        <div className="job" key={j.id}>
          <div>
            <b>{j.title}</b>
            <small>
              {j.error ||
                (j.progress.totalBytes
                  ? `${bytes(j.progress.receivedBytes)} / ${bytes(j.progress.totalBytes)}`
                  : JSON.stringify(j.progress))}
            </small>
            {j.progress.totalBytes > 0 && (
              <progress
                value={j.progress.receivedBytes}
                max={j.progress.totalBytes}
              />
            )}
          </div>
          <Badge>{j.status}</Badge>
          {["queued", "running"].includes(j.status) && (
            <Action
              run={async () => {
                await api(`/jobs/${j.id}/cancel`, "POST");
                await refresh();
              }}
            >
              Cancel
            </Action>
          )}
        </div>
      ))}
    </section>
  );
}
function Models() {
  const { data, error, refresh } = useResource("/models", 5000);
  const engine = useResource("/engine", 5000);
  const [discovered, setDiscovered] = useState<Row[]>([]);
  if (error) return <Notice error>{error}</Notice>;
  if (!data) return <Notice>Reading models…</Notice>;
  async function mutate(path: string, method = "POST", body?: Row) {
    await api(path, method, body);
    await refresh();
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Model Manager</h1>
          <p>Choose the intelligence that runs on your hardware.</p>
        </div>
        <Badge>{bytes(data.disk?.freeBytes)} free</Badge>
      </div>
      {!data.engine.installedVariant && (
        <section className="panel">
          <h2>Install the inference runtime</h2>
          <p>The CPU runtime runs locally and is shared by your models.</p>
          {engine.data?.variants
            .filter((v: Row) => v.supportedHere && v.accelerator === "cpu")
            .map((v: Row) => (
              <Action
                key={v.key}
                className="primary"
                run={() =>
                  mutate("/engine/install", "POST", { variant: v.key })
                }
              >
                Install {v.label} · {bytes(v.downloadBytes)}
              </Action>
            ))}
        </section>
      )}
      <Jobs compact />
      <details className="panel">
        <summary>Optional GPU image analysis</summary>
        <p>
          The default is CPU. Install the Vulkan runtime to enable optional GPU
          vision, then choose Vulkan in the image-understanding skill. The GPU
          must report at least 4 GB free memory.
        </p>
        {engine.data?.variants
          .filter((v: Row) => v.supportedHere && v.accelerator === "vulkan")
          .map((v: Row) => (
            <Action
              key={v.key}
              disabled={v.installed}
              run={() => mutate("/engine/install", "POST", { variant: v.key })}
            >
              {v.installed
                ? "Vulkan runtime installed"
                : `Install Vulkan runtime · ${bytes(v.downloadBytes)}`}
            </Action>
          ))}
      </details>
      <section className="panel">
        <div className="section-title">
          <h2>Installed models</h2>
          <Action
            run={async () =>
              setDiscovered((await api("/models/discover")).files)
            }
          >
            Discover files
          </Action>
        </div>
        {!data.installed.length && (
          <Empty title="Give your workspace a model">
            Download a model below, or discover files already on the server.
          </Empty>
        )}
        {data.installed.map((m: Row) => (
          <div className="model-row" key={m.id}>
            <div className="model-icon">▦</div>
            <div className="grow">
              <h3>{m.name}</h3>
              <p>
                {bytes(m.fileSize)} · {m.kind} ·{" "}
                {m.license || "License not verified"}
              </p>
              {m.fit.reason && <small>{m.fit.reason}</small>}
              <div>
                {m.isDefault && <Badge>Default</Badge>}
                <Badge>{m.loaded ? "Loaded" : "On disk"}</Badge>
              </div>
            </div>
            <div className="button-row">
              {!m.isDefault && (
                <Action
                  run={() =>
                    mutate(`/models/${m.id}`, "PATCH", { default: true })
                  }
                >
                  Use as default
                </Action>
              )}
              <Action
                run={() =>
                  mutate(`/models/${m.id}/${m.loaded ? "unload" : "load"}`)
                }
              >
                {m.loaded ? "Unload" : "Load"}
              </Action>
              <Action
                run={async () => {
                  if (
                    window.confirm(
                      `Remove ${m.name}? This can delete its model file. Private knowledge and conversations remain.`,
                    )
                  )
                    await mutate(`/models/${m.id}`, "DELETE");
                }}
              >
                Remove
              </Action>
            </div>
          </div>
        ))}
        {discovered.length > 0 && (
          <div>
            <h3>Discovered files</h3>
            {discovered.map((f) => (
              <div className="list-row" key={f.path}>
                <div className="grow">
                  <b>{f.name}</b>
                  <small>
                    {f.path} · {bytes(f.size)}
                  </small>
                </div>
                {f.registered ? (
                  <Badge>Registered</Badge>
                ) : (
                  <Action
                    run={async () => {
                      await mutate("/models/import", "POST", {
                        path: f.path,
                        mode: "reference",
                      });
                      setDiscovered((prev) =>
                        prev.map((x) =>
                          x.path === f.path ? { ...x, registered: true } : x,
                        ),
                      );
                    }}
                  >
                    Verify and import
                  </Action>
                )}
              </div>
            ))}
          </div>
        )}
        <details>
          <summary>Import a server-local GGUF path</summary>
          <Form
            label="Verify and import"
            submit={async (values) =>
              mutate("/models/import", "POST", {
                path: values.path,
                mode: "reference",
              })
            }
          >
            <Field
              label="Path on the inference server"
              name="path"
              placeholder="C:/models/llm/model.gguf"
            />
          </Form>
        </details>
      </section>
      <h2 className="spaced">Model library</h2>
      <p className="muted">
        Pinned releases with file size, checksum, and license verification.
      </p>
      <div className="grid three">
        {data.catalog.map((c: Row) => (
          <article className="panel catalog" key={c.id}>
            <Badge>{c.kind}</Badge>
            <h2>{c.name}</h2>
            <p>{c.description || c.summary}</p>
            <dl>
              <dt>Download</dt>
              <dd>{bytes(c.downloadBytes)}</dd>
              <dt>License</dt>
              <dd>{c.license.id}</dd>
              <dt>Hardware fit</dt>
              <dd>
                {c.fitsBudget ? "Within budget" : "Exceeds current budget"}
              </dd>
            </dl>
            {c.installedModelId ? (
              <Badge>Installed</Badge>
            ) : (
              <Action
                className="primary"
                run={async () => {
                  if (
                    c.downloadBytes > 4 * 1024 ** 3 &&
                    !window.confirm(
                      `Download ${bytes(c.downloadBytes)} onto the server?`,
                    )
                  )
                    return;
                  await mutate("/models/install", "POST", {
                    catalogId: c.id,
                    confirmLarge: true,
                  });
                }}
              >
                Download
              </Action>
            )}
          </article>
        ))}
      </div>
    </>
  );
}

function Knowledge() {
  const bases = useResource<{ knowledgeBases: Row[] }>("/knowledge");
  const [id, setId] = useState("");
  const docs = useResource(id ? `/knowledge/${id}` : null, 3000);
  const [hits, setHits] = useState<Row[] | null>(null);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Knowledge Bases</h1>
          <p>Living company knowledge, with sources your AI can cite.</p>
        </div>
      </div>
      <div className="grid two">
        <section className="panel">
          <h2>Your collections</h2>
          {bases.error && <Notice error>{bases.error}</Notice>}
          {bases.data?.knowledgeBases.map((k) => (
            <button
              className={`list-row ${id === k.id ? "selected" : ""}`}
              key={k.id}
              onClick={() => {
                setId(k.id);
                setHits(null);
              }}
            >
              <span>▤</span>
              <div>
                <b>{k.name}</b>
                <small>
                  {k.documents} documents · {k.chunks} passages
                </small>
              </div>
            </button>
          ))}
          <details open={!bases.data?.knowledgeBases.length}>
            <summary>Create a knowledge base</summary>
            <Form
              label="Create collection"
              submit={async (values) => {
                const k = await api("/knowledge", "POST", values);
                setId(k.id);
                await bases.refresh();
              }}
            >
              <Field label="Name" name="name" />
              <Field label="Description" name="description" required={false} />
            </Form>
          </details>
        </section>
        <section className="panel">
          {id ? (
            <>
              <h2>{docs.data?.knowledgeBase?.name || "Documents"}</h2>
              {docs.error && <Notice error>{docs.error}</Notice>}
              <KnowledgeUpload
                key={id}
                kbId={id}
                label="Upload documents"
                changed={async () => {
                  await docs.refresh();
                  await bases.refresh();
                }}
              />
              <details>
                <summary>Add text or a policy</summary>
                <Form
                  label="Add document"
                  submit={async (values) => {
                    await api(`/knowledge/${id}/text`, "POST", values);
                    await docs.refresh();
                  }}
                >
                  <Field label="Document title" name="title" />
                  <label>
                    Content
                    <textarea name="text" rows={6} required />
                  </label>
                </Form>
              </details>
              {docs.data?.documents?.map((d: Row) => (
                <div className="list-row" key={d.id}>
                  <div className="grow">
                    <b>{d.title}</b>
                    <small>
                      Version {d.version} · {d.chunkCount} passages{" "}
                      {d.error && `· ${d.error}`}
                    </small>
                  </div>
                  <Badge>{d.status}</Badge>
                  <Action
                    run={async () => {
                      if (
                        window.confirm(
                          `Delete ${d.title} and its indexed content?`,
                        )
                      ) {
                        await api(
                          `/knowledge/${id}/documents/${d.id}`,
                          "DELETE",
                        );
                        await docs.refresh();
                      }
                    }}
                  >
                    Delete
                  </Action>
                </div>
              ))}
              <Form
                label="Search this collection"
                submit={async (values) =>
                  setHits(
                    (
                      await api("/knowledge/search", "POST", {
                        kbIds: [id],
                        query: values.query,
                      })
                    ).hits,
                  )
                }
              >
                <Field
                  label="Test retrieval"
                  name="query"
                  placeholder="What is our refund policy?"
                />
              </Form>
              {hits?.map((h, i) => (
                <blockquote key={i}>
                  <b>{h.title}</b>
                  <p>{h.text}</p>
                </blockquote>
              ))}
              {hits && !hits.length && (
                <Notice>No matching sources found.</Notice>
              )}
            </>
          ) : (
            <Empty title="Choose a knowledge base">
              Upload documents, review indexing, and test retrieval.
            </Empty>
          )}
        </section>
      </div>
      <Jobs compact />
    </>
  );
}

function MemoryReference({mid}:{mid:string}) {
 const [value,set]=useState("")
 return <div><button onClick={()=>api("/memory/center","POST",{op:"inspect",id:mid}).then(r=>set(r.summary)).catch(()=>set("No longer available"))}>{value||"View current memory · "+mid}</button></div>
}
function MemoryReview({ changed }: { changed: () => Promise<unknown> }) {
  const preferences = useResource<Row>("/memory/preferences");
  const suggestions = useResource<Row[]>("/memory/suggestions", 4000);
  const projects = useResource<Row[]>("/projects");
  const decide = async (suggestion: Row, decision: string) => {
    await api(`/memory/suggestions/${suggestion.id}/decision`, "POST", {
      decision,
      revision: suggestion.revision,
    });
    await suggestions.refresh();
    await changed();
  };
  return (
    <section className="panel">
      <div className="section-heading">
        <h2>Learning from conversations</h2>
        <Action
          disabled={!preferences.data}
          run={async () => {
            await api("/memory/preferences", "PUT", {
              autoSuggest: !preferences.data?.autoSuggest,
            });
            await preferences.refresh();
          }}
        >
          {preferences.data?.autoSuggest
            ? "Turn suggestions off"
            : "Enable memory suggestions"}
        </Action>
      </div>
      <p>
        Suggest facts you state, such as “My preferred language is TypeScript”
        or “I prefer short answers for code reviews”. Suggestions need your
        approval before they are used. Project facts stay in their project.
      </p>
      {(preferences.error || suggestions.error) && (
        <Notice error>{preferences.error || suggestions.error}</Notice>
      )}
      {suggestions.data?.map((suggestion) => (
        <article className="panel" key={suggestion.id}>
          <Badge>
            {suggestion.project_id
              ? (projects.data?.find((p) => p.id === suggestion.project_id)
                  ?.name ?? "Project memory")
              : "Personal memory"}
          </Badge>
          <p>{suggestion.content}</p>
          <small>
            Direct quote from your conversation ·{" "}
            {new Date(suggestion.created_at).toLocaleDateString()}
          </small>
          {!!suggestion.conflicts.length && (
            <Notice>
              <b>Possible contradiction — review before replacing:</b>
              {suggestion.conflicts.map((m: Row) => (
                <p key={m.id}>{m.content}</p>
              ))}
              Replacing archives these older memories. They remain available in
              Archived memory.
            </Notice>
          )}
          {suggestion.same && (
            <small>
              This fact is already saved; accepting will link to that memory.
            </small>
          )}
          <div className="button-row">
            <Action
              run={() =>
                decide(
                  suggestion,
                  suggestion.conflicts.length ? "replace" : "accept",
                )
              }
            >
              {suggestion.conflicts.length
                ? "Replace conflicting memories"
                : "Approve memory"}
            </Action>
            <Action run={() => decide(suggestion, "reject")}>
              Reject suggestion
            </Action>
          </div>
        </article>
      ))}
      {!suggestions.data?.length && (
        <small>No facts are waiting for review.</small>
      )}
    </section>
  );
}

function Memory({ initialProjectId = "" }: { initialProjectId?: string } = {}) {
  const [scope, setScope] = useState(initialProjectId ? "project" : "user");
  const [projectId, setProjectId] = useState(initialProjectId);
  const [status, setStatus] = useState("active");
  const [notice, setNotice] = useState("");
  const projects = useResource<Row[]>("/projects");
  const resource = useResource<Row[]>(
    scope === "project" && !projectId
      ? null
      : `/memory?scope=${scope}&status=${status}${scope === "project" ? `&projectId=${encodeURIComponent(projectId)}` : ""}`,
  );
  const conflicted = new Set(
    (resource.data ?? [])
      .filter(
        (m) =>
          m.factKey &&
          (!m.validUntil || Date.parse(m.validUntil) > Date.now()) &&
          resource.data?.some(
            (other) =>
              other.factKey === m.factKey &&
              other.factValue?.trim().toLowerCase() !==
                m.factValue?.trim().toLowerCase() &&
              (!other.validUntil || Date.parse(other.validUntil) > Date.now()),
          ),
      )
      .map((m) => m.factKey),
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Memory</h1>
          <p>Keep useful facts. Correct or remove them whenever you need.</p>
        </div>
        <a className="button-link" href="/api/studio/memory/export">
          Export memories
        </a>
      </div>
      {!initialProjectId&&<MemoryCenter changed={()=>resource.refresh()} review={<a href="#pending-review">Review suggestions below</a>}/>}
      <div className="toolbar memory-toolbar">
        <select
          aria-label="Memory scope"
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        >
          <option value="user">My personal memory</option>
          <option value="project">Project memory</option>
          <option value="organization">Organization memory</option>
        </select>
        {scope === "project" && (
          <select
            aria-label="Memory project"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">Choose a project</option>
            {projects.data?.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Memory status"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          <option value="active">Active memory</option>
          <option value="archived">Archived memory</option>
        </select>
        {scope !== "organization" && (
          <Action
            disabled={scope === "project" && !projectId}
            run={async () => {
              const result = await api("/memory/consolidate", "POST", {
                projectId: scope === "project" ? projectId : null,
              });
              setNotice(
                `${result.archived} duplicate memories archived. ${result.retained} retained.`,
              );
              await resource.refresh();
            }}
          >
            Consolidate duplicates
          </Action>
        )}
      </div>
      {notice && <Notice>{notice}</Notice>}
      {(scope === "user" || (scope === "project" && projectId)) && (
        <SemanticMemory
          key={scope + projectId}
          projectId={scope === "project" ? projectId : null}
          changed={resource.refresh}
        />
      )}
      <div id="pending-review"/>
      {scope !== "organization" && (
        <MemoryReview changed={() => resource.refresh()} />
      )}
      {(scope !== "project" || projectId) && (
        <section className="panel">
          <Form
            label="Remember this"
            submit={async (v, f) => {
              await api("/memory", "POST", {
                content: v.content,
                scope,
                ...(scope === "project" ? { projectId } : {}),
                ...(v.validUntil
                  ? { validUntil: new Date(v.validUntil).toISOString() }
                  : {}),
              });
              f.reset();
              await resource.refresh();
            }}
          >
            <label>
              A verified fact or preference
              <textarea
                name="content"
                required
                maxLength={4000}
                placeholder="For example: use concise explanations and TypeScript examples."
              />
            </label>
            <label>
              Expires (optional)
              <input type="datetime-local" name="validUntil" />
            </label>
          </Form>
        </section>
      )}
      {resource.error && <Notice error>{resource.error}</Notice>}
      <div className="grid two">
        {resource.data?.map((m) => (
          <article className="panel" key={m.id}>
            <Badge>{m.kind}</Badge>
            {status === "active" && conflicted.has(m.factKey) && (
              <Notice error>
                Possible contradiction. Conflicting facts are excluded from
                answers until you edit or archive one.
              </Notice>
            )}
            <p>{m.content}</p>
            <small>
              {m.source} · {new Date(m.updatedAt).toLocaleDateString()}
              {m.validUntil &&
                ` · Expires ${new Date(m.validUntil).toLocaleString()}`}
            </small>
            <div className="button-row">
              <Action
                run={async () => {
                  const content = window.prompt(
                    "Correct this memory",
                    m.content,
                  );
                  if (content) {
                    await api(`/memory/${m.id}`, "PATCH", { content });
                    await resource.refresh();
                  }
                }}
              >
                Edit
              </Action>
              <Action
                run={async () => {
                  await api(`/memory/${m.id}`, "PATCH", {
                    status: status === "active" ? "archived" : "active",
                  });
                  await resource.refresh();
                }}
              >
                {status === "active" ? "Archive" : "Restore"}
              </Action>
              <Action
                run={async () => {
                  if (window.confirm("Permanently delete this memory?")) {
                    await api(`/memory/${m.id}`, "DELETE");
                    await resource.refresh();
                  }
                }}
              >
                Delete
              </Action>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

function Specialists({ navigate }: { navigate: (page: string) => void }) {
  const resource = useResource<Row[]>("/agents");
  const knowledge = useResource<{ knowledgeBases: Row[] }>("/knowledge");
  const models = useResource("/models");
  const adapters = useResource<Row[]>("/training/adapters");
  const [draft, setDraft] = useState<Row | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);
  const [publication, setPublication] = useState<Row | null>(null);
  const [docs, setDocs] = useState("");
  const versions = useResource(selected ? `/agents/${selected.id}` : null);
  const edit = selected?.draft || draft?.config;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Specialists</h1>
          <p>
            Build, test, and publish an assistant for a specific responsibility.
          </p>
        </div>
        <button
          className="primary"
          onClick={() => {
            setSelected(null);
            setDraft(null);
            setPublication(null);
          }}
        >
          New specialist
        </button>
      </div>
      {resource.error && <Notice error>{resource.error}</Notice>}
      <div className="grid two">
        <section className="panel">
          <h2>Your specialists</h2>
          {resource.data?.map((a) => (
            <button
              key={a.id}
              className="list-row"
              onClick={() => {
                setSelected(a);
                setPublication(null);
                setDocs("");
              }}
            >
              <div className="grow">
                <b>{a.name}</b>
                <small>{a.description}</small>
              </div>
              <Badge>{a.status}</Badge>
            </button>
          ))}
          {!resource.data?.length && (
            <Empty title="Your expertise, made accessible">
              Start with a description, add knowledge, then test before
              publishing.
            </Empty>
          )}
        </section>
        <section className="panel">
          <h2>
            {selected ? "Configure specialist" : "Describe your specialist"}
          </h2>
          {!edit ? (
            <Form
              label="Prepare draft"
              submit={async (values) =>
                setDraft(await api("/agents/draft", "POST", values))
              }
            >
              <label>
                What should this specialist help with?
                <textarea
                  name="description"
                  required
                  minLength={8}
                  rows={5}
                  placeholder="Create a customer service specialist for ABC Company that understands our products and refund policies."
                />
              </label>
            </Form>
          ) : (
            <Form
              key={selected?.id || "draft"}
              label={selected ? "Save changes" : "Create specialist"}
              submit={async (v, form) => {
                const config = {
                  ...edit,
                  instructions: v.instructions,
                  modelId: v.modelId || null,
                  adapterId: v.adapterId || null,
                  knowledgeBaseIds: new FormData(form).getAll("kbIds"),
                  profile: v.profile,
                  memory: v.memory,
                };
                if (config.adapterId)
                  config.modelId =
                    adapters.data?.find((a) => a.id === config.adapterId)
                      ?.base_model_id || config.modelId;
                const result = await api(
                  selected ? `/agents/${selected.id}` : "/agents",
                  selected ? "PATCH" : "POST",
                  {
                    name: v.name,
                    description:
                      selected?.description || draft?.description || "",
                    config,
                  },
                );
                setSelected(result);
                await resource.refresh();
              }}
            >
              <Field
                label="Specialist name"
                name="name"
                value={selected?.name || draft?.name}
              />
              <label>
                Instructions
                <textarea
                  name="instructions"
                  defaultValue={edit.instructions}
                  rows={8}
                  required
                />
              </label>
              <label>
                Base model
                <select name="modelId" defaultValue={edit.modelId || ""}>
                  <option value="">Automatic</option>
                  {models.data?.installed
                    .filter((m: Row) => m.kind === "chat")
                    .map((m: Row) => (
                      <option value={m.id} key={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Trained adapter
                <select
                  name="adapterId"
                  aria-label="Trained adapter"
                  aria-describedby="adapter-base-hint"
                  defaultValue={edit.adapterId || ""}
                >
                  <option value="">Base weights only</option>
                  {adapters.data?.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <small id="adapter-base-hint">
                An approved adapter selects its matching base model
                automatically.
              </small>
              <label>
                Reasoning budget
                <select name="profile" defaultValue={edit.profile}>
                  {["fast", "balanced", "deep", "maximum"].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label>
                Memory policy
                <select name="memory" defaultValue={edit.memory}>
                  {["none", "customer", "agent"].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <fieldset>
                <legend>Company knowledge</legend>
                {knowledge.data?.knowledgeBases.map((k) => (
                  <label className="check" key={k.id}>
                    <input
                      type="checkbox"
                      name="kbIds"
                      value={k.id}
                      defaultChecked={edit.knowledgeBaseIds?.includes(k.id)}
                    />
                    {k.name}
                  </label>
                ))}
              </fieldset>
              <Notice>
                Knowledge and instructions guide answers. An approved trained
                adapter applies learned weight changes.
              </Notice>
            </Form>
          )}
          {selected && (
            <div className="button-row">
              <Action
                run={async () => {
                  const c = await api("/conversations", "POST", {
                    agentId: selected.id,
                    title: `Test: ${selected.name}`,
                  });
                  sessionStorage.setItem("conversation", c.id);
                  navigate("AI Workspace");
                }}
              >
                Test in playground
              </Action>
              <Action
                className="primary"
                run={async () => {
                  setPublication(
                    await api(`/agents/${selected.id}/publish`, "POST", {
                      createKey: true,
                    }),
                  );
                  await resource.refresh();
                  await versions.refresh();
                }}
              >
                Publish and create key
              </Action>
              <Action
                run={async () =>
                  setDocs((await api(`/agents/${selected.id}/docs`)).markdown)
                }
              >
                API documentation
              </Action>
              {selected.status === "published" && (
                <Action
                  run={async () => {
                    await api(`/agents/${selected.id}/unpublish`, "POST");
                    await resource.refresh();
                  }}
                >
                  Unpublish
                </Action>
              )}
            </div>
          )}
          {publication && (
            <Notice>
              <b>Published version {publication.version}</b>
              <p>{publication.baseUrl}</p>
              <p>Copy this key now. It is shown only once.</p>
              <code className="secret">{publication.key}</code>
              <Action
                run={() => navigator.clipboard.writeText(publication.key)}
              >
                Copy key
              </Action>
              <button
                className="text-button"
                onClick={() => setPublication(null)}
              >
                Dismiss key
              </button>
            </Notice>
          )}
          {selected && !!versions.data?.versions?.length && (
            <details>
              <summary>Published versions and rollback</summary>
              {versions.data.versions.map((v: Row) => (
                <div className="list-row" key={v.version}>
                  <div className="grow">
                    <b>Version {v.version}</b>
                    <small>{v.note || v.createdAt}</small>
                  </div>
                  <Action
                    run={async () => {
                      setSelected(
                        await api(`/agents/${selected.id}/rollback`, "POST", {
                          version: v.version,
                        }),
                      );
                      await resource.refresh();
                      await versions.refresh();
                    }}
                  >
                    Use version {v.version}
                  </Action>
                </div>
              ))}
            </details>
          )}
        </section>
      </div>
      {docs && (
        <section className="panel">
          <Markdown text={docs} />
        </section>
      )}
    </>
  );
}

function Projects({ navigate }: { navigate: (page: string) => void }) {
  const resource = useResource<Row[]>("/projects");
  const conversations = useResource<Row[]>("/conversations");
  const [selected, setSelected] = useState<Row | null>(null);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Projects</h1>
          <p>
            Organize related conversations and reusable project instructions.
          </p>
        </div>
        <button className="primary" onClick={() => setSelected(null)}>
          New project
        </button>
      </div>
      <div className="grid two">
        <section className="panel">
          <h2>Your projects</h2>
          {resource.error && <Notice error>{resource.error}</Notice>}
          {resource.data?.map((project) => (
            <button
              className="list-row"
              key={project.id}
              onClick={() => setSelected(project)}
            >
              <div className="grow">
                <b>{project.name}</b>
                <small>{project.description}</small>
              </div>
              <Badge>{project.conversations} conversations</Badge>
            </button>
          ))}
          {!resource.data?.length && (
            <Empty title="Give your work a home">
              Group conversations around an idea, team, or ongoing project.
            </Empty>
          )}
        </section>
        <section className="panel">
          <h2>{selected ? "Project settings" : "Create a project"}</h2>
          <Form
            key={selected?.id || "new"}
            label={selected ? "Save project" : "Create project"}
            submit={async (values) => {
              const project = await api(
                selected ? `/projects/${selected.id}` : "/projects",
                selected ? "PATCH" : "POST",
                values,
              );
              setSelected(project);
              await resource.refresh();
            }}
          >
            <Field label="Project name" name="name" value={selected?.name} />
            <Field
              label="Description"
              name="description"
              required={false}
              value={selected?.description}
            />
            <label>
              Project instructions
              <textarea
                name="instructions"
                defaultValue={selected?.instructions}
                placeholder="Context and preferences for conversations in this project."
              />
            </label>
          </Form>
          {selected && (
            <>
              <h3>Conversations</h3>
              {conversations.data?.map((c) => (
                <div className="list-row" key={c.id}>
                  <div className="grow">
                    <b dir="auto">{c.title}</b>
                  </div>
                  <Action
                    run={async () => {
                      await api(`/conversations/${c.id}/project`, "PUT", {
                        projectId: selected.id,
                      });
                      await resource.refresh();
                    }}
                  >
                    Add to project
                  </Action>
                  <button
                    className="text-button"
                    onClick={() => {
                      sessionStorage.setItem("conversation", c.id);
                      navigate("AI Workspace");
                    }}
                  >
                    Open
                  </button>
                </div>
              ))}
              <Action
                run={async () => {
                  if (
                    window.confirm(
                      "Remove this project, its memories, source snapshot and saved patches? Its conversations will be kept.",
                    )
                  ) {
                    await api(`/projects/${selected.id}`, "DELETE");
                    setSelected(null);
                    await resource.refresh();
                  }
                }}
              >
                Remove project
              </Action>
            </>
          )}
        </section>
      </div>
    </>
  );
}

function ApiCenter({ agentId = "" }: { agentId?: string } = {}) {
  const resource = useResource("/keys");
  const agents = useResource<Row[]>("/agents");
  const [key, setKey] = useState("");
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>API Center</h1>
          <p>Connect your applications with scoped, revocable access.</p>
        </div>
      </div>
      {key && (
        <Notice>
          <b>Copy your new key. It won’t be shown again.</b>
          <code className="secret">{key}</code>
          <Action run={() => navigator.clipboard.writeText(key)}>Copy</Action>
          <button className="text-button" onClick={() => setKey("")}>
            Dismiss
          </button>
        </Notice>
      )}
      <section className="panel">
        <Form
          label="Create access key"
          submit={async (values) => {
            const r = await api("/keys", "POST", {
              name: values.name,
              scopes: values.agentId
                ? ["agents.invoke", ...(values.tasks === "on" ? ["tasks"] : [])]
                : ["models.invoke"],
              agentIds: values.agentId ? [values.agentId] : [],
              rateLimitPerMinute: Number(values.rateLimit),
            });
            setKey(r.key);
            await resource.refresh();
          }}
        >
          <div className="grid three">
            <Field name="name" label="Key name" />
            <label>
              Access
              <select name="agentId" defaultValue={agentId}>
                <option value="">Direct model access (administrator)</option>
                {agents.data?.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <Field
              name="rateLimit"
              label="Requests per minute"
              type="number"
              value={60}
            />
          </div>
          <label className="checkbox">
            <input type="checkbox" name="tasks" />
            Allow background tasks for the selected specialist
          </label>
        </Form>
      </section>
      {resource.error && <Notice error>{resource.error}</Notice>}
      <section className="panel">
        <h2>Access keys</h2>
        {resource.data?.keys
          .filter((k: Row) => !agentId || k.agentIds.includes(agentId))
          .map((k: Row) => (
            <div className="list-row" key={k.id}>
              <div className="grow">
                <b>{k.name}</b>
                <small>
                  {k.prefix}… · {k.agentNames.join(", ") || "Direct models"}
                </small>
              </div>
              <Badge>{k.revokedAt ? "Revoked" : "Active"}</Badge>
              {!k.revokedAt && (
                <>
                  <Action
                    run={async () => {
                      const r = await api(`/keys/${k.id}/rotate`, "POST");
                      setKey(r.key);
                      await resource.refresh();
                    }}
                  >
                    Rotate
                  </Action>
                  <Action
                    run={async () => {
                      if (window.confirm(`Revoke ${k.name} immediately?`)) {
                        await api(`/keys/${k.id}`, "DELETE");
                        await resource.refresh();
                      }
                    }}
                  >
                    Revoke
                  </Action>
                </>
              )}
            </div>
          ))}
      </section>
      <Notice>
        Specialist-specific integration examples are available in Specialists →
        API documentation. Keep long-lived keys on your application server.
      </Notice>
    </>
  );
}

function Clients({ refreshSession }: { refreshSession: () => Promise<void> }) {
  const resource = useResource<Row[]>("/tenants");
  const members = useResource("/members");
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Clients</h1>
          <p>
            Independent workspaces with separate knowledge, specialists, and
            access.
          </p>
        </div>
      </div>
      {resource.error && <Notice error>{resource.error}</Notice>}
      <section className="panel">
        <Form
          label="Create client workspace"
          submit={async (v) => {
            await api("/tenants", "POST", v);
            await resource.refresh();
            await refreshSession();
          }}
        >
          <Field name="name" label="Organization name" />
        </Form>
        {resource.data?.map((t) => (
          <div className="list-row" key={t.id}>
            <div className="grow">
              <b>{t.name}</b>
              <small>
                {t.agents} specialists · {t.members} members · {t.keys} active
                keys
              </small>
            </div>
            <Badge>{t.status}</Badge>
            {t.kind !== "owner" && (
              <Action
                run={async () => {
                  await api(`/tenants/${t.id}`, "PATCH", {
                    status: t.status === "active" ? "suspended" : "active",
                  });
                  await resource.refresh();
                }}
              >
                {" "}
                {t.status === "active" ? "Suspend" : "Activate"}
              </Action>
            )}
          </div>
        ))}
      </section>
      <section className="panel">
        <h2>Members of the current workspace</h2>
        {members.data?.members.map((m: Row) => (
          <div className="list-row" key={m.user_id}>
            <b>{m.display_name}</b>
            <Badge>{m.roleLabel}</Badge>
          </div>
        ))}
        <details>
          <summary>Add a member</summary>
          <Form
            label="Add member"
            submit={async (v) => {
              await api("/members", "POST", v);
              await members.refresh();
            }}
          >
            <Field label="Username" name="username" />
            <Field label="Display name" name="displayName" />
            <Field
              label="Initial password for a new user"
              name="password"
              type="password"
              required={false}
            />
            <label>
              Role
              <select name="role">
                {members.data?.roles.map((r: Row) => (
                  <option value={r.id} key={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
          </Form>
        </details>
      </section>
    </>
  );
}

function Settings({
  session,
  refreshSession,
  navigate,
}: {
  session: Row;
  refreshSession: () => Promise<void>;
  navigate: (page: string) => void;
}) {
  const resource = useResource("/system", 10000);
  const [totp, setTotp] = useState<Row | null>(null);
  const [nexus, setNexus] = useState<Row | null>(null);
  if (resource.error) return <Notice error>{resource.error}</Notice>;
  if (!resource.data) return <Notice>Checking your server…</Notice>;
  const d = resource.data;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>System Settings</h1>
          <p>Understand your server and keep resource use in your control.</p>
        </div>
        <Badge>Version {d.version}</Badge>
      </div>
      <SystemAssistant navigate={navigate} onConfigured={resource.refresh} />
      <div className="grid two">
        <section className="panel">
          <h2>Readiness and persistence</h2>
          <dl>
            <dt>Database</dt>
            <dd>
              {d.readiness.database.engine} ·{" "}
              {d.readiness.database.connected ? "Connected" : "Unavailable"}
            </dd>
            <dt>Migrations</dt>
            <dd>
              {d.readiness.database.migrationsCurrent
                ? "Current"
                : "Incomplete"}
            </dd>
            <dt>Persistent data</dt>
            <dd>{d.paths.data}</dd>
            <dt>Models</dt>
            <dd>{d.paths.models}</dd>
            <dt>Model directory</dt>
            <dd>
              {d.readiness.modelsDirectory
                ? "Readable and writable"
                : "Unavailable"}
            </dd>
            <dt>Free model storage</dt>
            <dd>{bytes(d.disk.models?.freeBytes)}</dd>
            <dt>Runtime</dt>
            <dd>{d.readiness.runtime ? "Installed" : "Not installed"}</dd>
            <dt>Chat model</dt>
            <dd>{d.readiness.chatModel ? "Available" : "Not available"}</dd>
            <dt>Hosting</dt>
            <dd>{d.nexus.mode}</dd>
          </dl>
          <Action run={async () => setNexus(await api("/system/nexus"))}>
            Check Nexus connection
          </Action>
          {nexus && <JsonDetails data={nexus} />}
          <JsonDetails data={d.database.migrations} label="Migration history" />
        </section>
        <section className="panel">
          <h2>Resource limits</h2>
          <p>{d.engine.hardware.cpuModel}</p>
          <p>
            {bytes(d.engine.hardware.availableMemoryBytes)} available of{" "}
            {bytes(d.engine.hardware.totalMemoryBytes)}
          </p>
          <Form
            label="Save resource limits"
            key={JSON.stringify(d.resources)}
            submit={async (v) => {
              await api("/settings/resources", "PUT", {
                threads: Number(v.threads),
                ramBudgetMb: Number(v.ramBudgetMb),
                idleUnloadMinutes: Number(v.idleUnloadMinutes),
                chatSlots: Number(v.chatSlots),
                maxContext: Number(v.maxContext),
                allowOversized: false,
                accelerator: "cpu",
              });
              await resource.refresh();
            }}
          >
            <div className="grid two">
              <Field
                label="CPU threads"
                name="threads"
                type="number"
                value={d.engine.budget.threads}
              />
              <Field
                label="AI memory budget (MB)"
                name="ramBudgetMb"
                type="number"
                value={Math.floor(d.engine.budget.ramBytes / 1024 ** 2)}
              />
              <Field
                label="Idle unload (minutes)"
                name="idleUnloadMinutes"
                type="number"
                value={d.engine.budget.idleUnloadMs / 60000}
              />
              <Field
                label="Concurrent chat slots"
                name="chatSlots"
                type="number"
                value={d.engine.budget.chatSlots}
              />
              <Field
                label="Maximum context"
                name="maxContext"
                type="number"
                value={d.engine.budget.maxContext}
              />
            </div>
          </Form>
        </section>
      </div>
      <section className="panel">
        <h2>Account security</h2>
        <p>
          Two-step verification:{" "}
          {session.user.totpEnabled ? "Enabled" : "Not enabled"}
        </p>
        {!session.user.totpEnabled && (
          <Action run={async () => setTotp(await api("/totp/begin", "POST"))}>
            Set up two-step verification
          </Action>
        )}
        {totp && (
          <>
            <Notice>
              Add this secret to your authenticator, then enter the verification
              code.<code className="secret">{totp.secret}</code>
            </Notice>
            <Form
              label="Verify and enable"
              submit={async (v) => {
                await api("/totp/confirm", "POST", v);
                setTotp(null);
                await refreshSession();
              }}
            >
              <Field label="Verification code" name="code" />
            </Form>
          </>
        )}
        <details>
          <summary>Remote Studio access</summary>
          <Form
            label="Save access settings"
            submit={async (v) => {
              await api("/settings/security", "PUT", {
                publicStudio: v.publicStudio === "on",
                publicBaseUrl: v.publicBaseUrl || null,
              });
              await resource.refresh();
            }}
          >
            <label className="check">
              <input
                type="checkbox"
                name="publicStudio"
                defaultChecked={d.security.publicStudio}
              />
              Allow remote Studio access with two-step verification
            </label>
            <Field
              label="Public base URL configured in Nexus"
              name="publicBaseUrl"
              type="url"
              value={d.publicBaseUrl || ""}
              required={false}
            />
          </Form>
        </details>
        <details>
          <summary>Change password</summary>
          <Form
            label="Change password and sign out"
            submit={async (v) => {
              await api("/password", "POST", v);
              await refreshSession();
            }}
          >
            <Field label="Current password" name="current" type="password" />
            <Field label="New password" name="next" type="password" />
          </Form>
        </details>
      </section>
      {d.warnings.map((w: string) => (
        <Notice key={w}>{w}</Notice>
      ))}
      <section className="panel">
        <h2>Inference workers</h2>
        <JsonDetails
          data={d.engine.workers}
          label={`${d.engine.workers.length} active workers`}
        />
      </section>
    </>
  );
}

function Activity() {
  const audit = useResource("/audit", 10000);
  const usage = useResource("/usage");
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Activity</h1>
          <p>Background work, API usage, and your security audit trail.</p>
        </div>
      </div>
      <Jobs />
      {audit.error && <Notice error>{audit.error}</Notice>}
      <section className="panel">
        <h2>Audit trail</h2>
        {audit.data?.entries.map((e: Row) => (
          <div className="list-row" key={e.seq}>
            <div className="grow">
              <b>{e.action}</b>
              <small>
                {e.actor.name || e.actor.type} ·{" "}
                {new Date(e.at).toLocaleString()}
              </small>
            </div>
            <Badge>{e.target?.type || "Platform"}</Badge>
          </div>
        ))}
      </section>
      {usage.error && <Notice error>{usage.error}</Notice>}
      {usage.data && (
        <section className="panel">
          <h2>API usage · last 7 days</h2>
          <JsonDetails
            data={usage.data}
            label="Usage by day, key, and specialist"
          />
        </section>
      )}
    </>
  );
}
function TaskBuilder({
  workflow,
  created,
  canRemember,
  integrations,
  mcpServers,
  databaseTools,
  canDatabase,
}: {
  workflow: boolean;
  created: (id: string) => Promise<void>;
  canRemember: boolean;
  integrations: ApiIntegration[];
  mcpServers: McpServer[];
  databaseTools: DatabaseLookup[];
  canDatabase: boolean;
}) {
  const models = useResource("/models"),
    knowledge = useResource<{ knowledgeBases: Row[] }>("/knowledge"),
    specialists = useResource<Row[]>("/agents");
  const [tools, setTools] = useState(["calculate", "knowledge"]),
    [kbIds, setKbIds] = useState<string[]>([]),
    [agentIds, setAgentIds] = useState<string[]>([]),
    [integrationIds, setIntegrationIds] = useState<string[]>([]),
    [mcpToolIds, setMcpToolIds] = useState<string[]>([]),
    [databaseToolIds, setDatabaseToolIds] = useState<string[]>([]);
  const toggle = (items: string[], id: string) =>
    items.includes(id) ? items.filter((x) => x !== id) : [...items, id];
  return (
    <section className="panel">
      <h2>{workflow ? "Build a workflow" : "Give your agent a task"}</h2>
      <Form
        label={workflow ? "Save workflow" : "Start task"}
        submit={async (values) => {
          const configuration = {
            objective: values.objective,
            modelId: values.modelId || null,
            tools,
            knowledgeBaseIds: kbIds,
            specialistIds: agentIds,
            integrationIds: tools.includes("http")
              ? integrationIds.filter((id) =>
                  integrations.some((item) => item.id === id),
                )
              : [],
            mcpToolIds: tools.includes("mcp")
              ? mcpToolIds.filter((id) =>
                  mcpServers.some((s) =>
                    s.tools.some((t) => t.id === id && t.approved),
                  ),
                )
              : [],
            maxSteps: Number(values.maxSteps),
            databaseToolIds: tools.includes("database")
              ? databaseToolIds.filter((id) =>
                  databaseTools.some((item) => item.id === id),
                )
              : [],
            maxTokens: Number(values.maxTokens),
            timeoutSeconds: Number(values.timeoutSeconds),
          };
          const result = await api(
            workflow ? "/workflows" : "/tasks",
            "POST",
            workflow
              ? {
                  name: values.name,
                  configuration,
                  intervalMinutes: Number(values.intervalMinutes) || null,
                }
              : configuration,
          );
          await created(result.id);
        }}
      >
        {workflow && <Field label="Workflow name" name="name" />}
        <label>
          Objective
          <textarea
            name="objective"
            required
            minLength={4}
            maxLength={6000}
            placeholder="Check our return policy, calculate a refund total, and prepare a response."
            rows={4}
          />
        </label>
        <label>
          Planning model
          <select name="modelId">
            <option value="">Automatic model</option>
            {models.data?.installed
              .filter((m: Row) => m.kind === "chat" && m.enabled)
              .map((m: Row) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        </label>
        <fieldset>
          <legend>Allowed tools</legend>
          {[
            ["calculate", "Calculate and verify arithmetic"],
            ["knowledge", "Search selected knowledge"],
            ["memory", "Read my approved memories"],
            ["specialist", "Ask selected specialists"],
            ["http", "Call selected HTTPS APIs (sends query data)"],
            ["mcp", "Use selected MCP read tools (sends arguments)"],
            ...(canDatabase
              ? [["database", "Read selected database lookups"]]
              : []),
            ...(canRemember
              ? [["remember", "Propose a memory for my approval"]]
              : []),
          ].map(([id, label]) => (
            <label className="check" key={id}>
              <input
                type="checkbox"
                checked={tools.includes(id!)}
                onChange={() => setTools(toggle(tools, id!))}
              />
              {label}
            </label>
          ))}
        </fieldset>
        {tools.includes("knowledge") && (
          <fieldset>
            <legend>Knowledge access</legend>
            {knowledge.data?.knowledgeBases.map((k) => (
              <label className="check" key={k.id}>
                <input
                  type="checkbox"
                  checked={kbIds.includes(k.id)}
                  onChange={() => setKbIds(toggle(kbIds, k.id))}
                />
                {k.name}
              </label>
            ))}
            {!knowledge.data?.knowledgeBases.length && (
              <small>
                Create a knowledge base to give this task reference material.
              </small>
            )}
          </fieldset>
        )}
        {tools.includes("database") && (
          <fieldset>
            <legend>Database access</legend>
            {databaseTools.map((item) => (
              <label className="check" key={item.id}>
                <input
                  type="checkbox"
                  checked={databaseToolIds.includes(item.id)}
                  onChange={() =>
                    setDatabaseToolIds(toggle(databaseToolIds, item.id))
                  }
                />
                {item.name}
              </label>
            ))}
            {!databaseTools.length && (
              <Notice>
                Verify and approve a read-only lookup below first.
              </Notice>
            )}
          </fieldset>
        )}
        {tools.includes("specialist") && (
          <fieldset>
            <legend>Delegation</legend>
            {specialists.data
              ?.filter((a) => a.status === "published")
              .map((a) => (
                <label className="check" key={a.id}>
                  <input
                    type="checkbox"
                    checked={agentIds.includes(a.id)}
                    onChange={() => setAgentIds(toggle(agentIds, a.id))}
                  />
                  {a.name}
                </label>
              ))}
            <small>
              Each delegation produces one answer. Specialists cannot start more
              tasks.
            </small>
          </fieldset>
        )}
        {tools.includes("http") && (
          <fieldset>
            <legend>Approved API access</legend>
            {integrations.map((item) => (
              <label className="check" key={item.id}>
                <input
                  type="checkbox"
                  checked={integrationIds.includes(item.id)}
                  onChange={() =>
                    setIntegrationIds(toggle(integrationIds, item.id))
                  }
                />
                {item.name}
              </label>
            ))}
            {!integrations.length && (
              <small>Create an API tool below, then select it here.</small>
            )}
            <small>
              The selected providers receive the query values generated for this
              task. API replies are saved in your private task history.
            </small>
          </fieldset>
        )}
        {tools.includes("mcp") && (
          <fieldset>
            <legend>Approved MCP access</legend>
            {mcpServers.flatMap((server) =>
              server.tools
                .filter((tool) => tool.approved)
                .map((tool) => (
                  <label className="check" key={tool.id}>
                    <input
                      type="checkbox"
                      checked={mcpToolIds.includes(tool.id)}
                      onChange={() =>
                        setMcpToolIds(toggle(mcpToolIds, tool.id))
                      }
                    />
                    {server.name}: {tool.name}
                  </label>
                )),
            )}
            <small>
              Connect and approve tools below, then select them here. Providers
              receive generated arguments; observations stay in your private
              task history.
            </small>
          </fieldset>
        )}
        <details>
          <summary>Execution limits</summary>
          <div className="form-grid">
            <label>
              Maximum steps
              <input
                name="maxSteps"
                type="number"
                min="2"
                max="12"
                defaultValue="6"
                required
              />
            </label>
            <label>
              Output token budget
              <input
                name="maxTokens"
                type="number"
                min="512"
                max="12000"
                defaultValue="4096"
                required
              />
            </label>
            <label>
              Attempt timeout (seconds)
              <input
                name="timeoutSeconds"
                type="number"
                min="15"
                max="600"
                defaultValue="180"
                required
              />
            </label>
          </div>
        </details>
        {workflow && (
          <label>
            Schedule
            <select name="intervalMinutes">
              <option value="0">Run manually</option>
              <option value="5">Every 5 minutes</option>
              <option value="60">Every hour</option>
              <option value="1440">Every day</option>
              <option value="10080">Every week</option>
            </select>
          </label>
        )}
        <small>
          Tasks use only these tools and resources. Suggested memories wait for
          your approval. Selected API tools can make bounded HTTPS GET requests.
        </small>
      </Form>
    </section>
  );
}
function Tasks({
  session,
  workflow = false,
}: {
  session: Row;
  workflow?: boolean;
}) {
  const runs = useResource<Row[]>("/tasks", 2000),
    flows = useResource<Row[]>(workflow ? "/workflows" : null, 5000);
  const integrations = useResource<ApiIntegration[]>(
    session.permissions.includes("agents.write") ? "/integrations" : null,
  );
  const mcpServers = useResource<McpServer[]>(
    session.permissions.includes("agents.write") ? "/mcp" : null,
  );
  const databaseTools = useResource<DatabaseLookup[]>(
    session.permissions.includes("models.manage") ? "/database-tools" : null,
  );
  const [selected, setSelected] = useState("");
  const detail = useResource<Row>(selected ? `/tasks/${selected}` : null, 1500);
  if (!session.permissions.includes("agents.write"))
    return (
      <>
        <h1>{workflow ? "Automations" : "Agents"}</h1>
        <Notice>
          Your role does not allow agent tasks. Ask your workspace administrator
          for access.
        </Notice>
      </>
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{workflow ? "Automations" : "Agents"}</h1>
          <p>
            {workflow
              ? "Reusable tasks with controlled schedules."
              : "Plan, use approved tools, and keep a record of each step."}
          </p>
        </div>
        <Badge>LOCAL EXECUTION</Badge>
      </div>
      {workflow && (
        <>
          <Reminders />
          <SkillSchedule />
        </>
      )}
      <div className="two-column">
        <TaskBuilder
          workflow={workflow}
          canRemember={session.permissions.includes("memory.write")}
          integrations={integrations.data ?? []}
          mcpServers={mcpServers.data ?? []}
          databaseTools={databaseTools.data ?? []}
          canDatabase={session.permissions.includes("models.manage")}
          created={async (id) => {
            await runs.refresh();
            if (workflow) await flows.refresh();
            else setSelected(id);
          }}
        />
        <section className="panel">
          <h2>{workflow ? "Saved workflows" : "Your tasks"}</h2>
          {runs.error && <Notice error>{runs.error}</Notice>}
          {flows.error && <Notice error>{flows.error}</Notice>}
          {workflow
            ? flows.data?.map((f) => (
                <article className="list-row" key={f.id}>
                  <div>
                    <b>{f.name}</b>
                    <p>{f.configuration.objective}</p>
                    <small>
                      {f.interval_minutes
                        ? `Every ${f.interval_minutes} minutes · ${f.enabled ? "scheduled" : "paused"}`
                        : "Manual"}
                    </small>
                    {f.enabled && (
                      <small>
                        Next: {new Date(f.next_run_at).toLocaleString()}
                      </small>
                    )}
                  </div>
                  <div className="row-actions">
                    <Action
                      run={async () => {
                        const r = await api(`/workflows/${f.id}/run`, "POST");
                        setSelected(r.id);
                        await runs.refresh();
                      }}
                    >
                      Run now
                    </Action>
                    {!!f.interval_minutes && (
                      <Action
                        run={async () => {
                          await api(
                            `/workflows/${f.id}/${f.enabled ? "pause" : "resume"}`,
                            "POST",
                          );
                          await flows.refresh();
                        }}
                      >
                        {f.enabled ? "Pause" : "Resume"}
                      </Action>
                    )}
                  </div>
                </article>
              ))
            : runs.data?.map((r) => (
                <button
                  className={`conversation ${selected === r.id ? "selected" : ""}`}
                  key={r.id}
                  onClick={() => setSelected(r.id)}
                >
                  <b>{r.configuration.objective.slice(0, 100)}</b>
                  <small>
                    {r.status.replaceAll("_", " ")} ·{" "}
                    {new Date(r.created_at).toLocaleString()}
                  </small>
                </button>
              ))}
          {workflow && (
            <details>
              <summary>Recent runs</summary>
              {runs.data?.map((r) => (
                <button
                  key={r.id}
                  className="conversation"
                  onClick={() => setSelected(r.id)}
                >
                  {r.configuration.objective.slice(0, 80)} · {r.status}
                </button>
              ))}
            </details>
          )}
        </section>
      </div>
      {detail.error && <Notice error>{detail.error}</Notice>}
      {integrations.error && <Notice error>{integrations.error}</Notice>}
      <ApiIntegrations
        items={integrations.data ?? []}
        refresh={integrations.refresh}
      />
      {mcpServers.error && <Notice error>{mcpServers.error}</Notice>}
      <McpIntegrations
        servers={mcpServers.data ?? []}
        refresh={mcpServers.refresh}
      />
      {databaseTools.error && <Notice error>{databaseTools.error}</Notice>}
      {session.permissions.includes("models.manage") && (
        <DatabaseIntegrations
          items={databaseTools.data ?? []}
          refresh={databaseTools.refresh}
        />
      )}
      {detail.data && (
        <section className="panel">
          <div className="section-heading">
            <h2>Task progress</h2>
            <Badge>{detail.data.status.replaceAll("_", " ")}</Badge>
            {["queued", "running", "awaiting_approval"].includes(
              detail.data.status,
            ) && (
              <Action
                run={async () => {
                  await api(`/tasks/${selected}/cancel`, "POST");
                  await detail.refresh();
                  await runs.refresh();
                }}
              >
                Cancel task
              </Action>
            )}
          </div>
          <p>{detail.data.configuration.objective}</p>
          <small>
            Output tokens used or reserved: {detail.data.tokens_used} /{" "}
            {detail.data.configuration.maxTokens}
          </small>
          {detail.data.error && <Notice error>{detail.data.error}</Notice>}
          {detail.data.steps.map((step: Row) => (
            <article className="panel" key={step.ordinal}>
              <div className="section-heading">
                <h3>
                  {step.ordinal}. {step.action.summary}
                </h3>
                <Badge>{step.status.replaceAll("_", " ")}</Badge>
              </div>
              <p>
                <b>{step.action.tool}</b>: {step.action.input}
              </p>
              {step.status === "awaiting_approval" ? (
                <Notice>
                  <p>
                    This exact text will be saved as a personal memory only if
                    you approve it.
                  </p>
                  <div className="row-actions">
                    <Action
                      run={async () => {
                        await api(
                          `/tasks/${selected}/steps/${step.ordinal}/decision`,
                          "POST",
                          { approve: true },
                        );
                        await detail.refresh();
                      }}
                    >
                      Approve memory
                    </Action>
                    <Action
                      run={async () => {
                        await api(
                          `/tasks/${selected}/steps/${step.ordinal}/decision`,
                          "POST",
                          { approve: false },
                        );
                        await detail.refresh();
                      }}
                    >
                      Deny
                    </Action>
                  </div>
                </Notice>
              ) : (
                step.result && (
                  <JsonDetails data={step.result} label="Tool result" />
                )
              )}
            </article>
          ))}
          {detail.data.output && (
            <div
              className="markdown"
              dangerouslySetInnerHTML={{
                __html: DOMPurify.sanitize(
                  marked.parse(detail.data.output) as string,
                ),
              }}
            />
          )}
        </section>
      )}
    </>
  );
}
function TrainingCenter({
  session,
  navigate,
  project,
}: {
  session: Row;
  navigate: (page: string) => void;
  project?: Row;
}) {
  const resource = useResource("/training", 2000),
    data = resource.data;
  const [jsonl, setJsonl] = useState("");
  const [feedback, setFeedback] = useState("");
  const [fileError, setFileError] = useState("");
  const [trainingDevice, setTrainingDevice] = useState("cpu");
  const [trainingBaseId, setTrainingBaseId] = useState("");
  const availableBases = (data?.baseModels ?? []).filter((m: Row) =>
    data?.bases?.some(
      (b: Row) =>
        b.ready &&
        b.ggufCatalogId === m.catalogId &&
        (b.supportedDevices ?? ["cpu"]).includes(trainingDevice),
    ),
  );
  const selectedBase =
    availableBases.find((m: Row) => m.id === trainingBaseId) ??
    availableBases[0];
  const baseRequirements = data?.bases?.find(
    (b: Row) => b.ggufCatalogId === selectedBase?.catalogId,
  );
  const minimumRam =
    (trainingDevice === "cuda"
      ? baseRequirements?.minimumCudaRamMb
      : baseRequirements?.minimumCpuRamMb) ?? 4096;
  const minimumVram = Math.max(8192, baseRequirements?.minimumVramMb ?? 4096);
  useEffect(() => {
    if (data && !data.runtime.ready && data.gpuRuntime?.ready)
      setTrainingDevice("cuda");
  }, [data?.runtime.ready, data?.gpuRuntime?.ready]);
  const manageModels = session.permissions.includes("models.manage");
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Training Center</h1>
          <p>
            Teach a small model with approved examples, measure held-out
            results, and review before deployment.
          </p>
        </div>
        <Badge>CPU / optional GPU LoRA</Badge>
      </div>
      {!project && session.user.platformRole==="owner" && <button onClick={()=>navigate("Intelligence Evolution Center")}>Compare candidates in Evolution Center →</button>}
      {data && !project && <Continuous data={data} navigate={navigate}/>}
      {resource.error && <Notice error>{resource.error}</Notice>}
      {feedback && <Notice>{feedback}</Notice>}
      {data && (
        <>
          <div className="grid two">
            <section className="panel">
              <h2>Training runtime</h2>
              <p>
                {data.runtime.ready
                  ? "The isolated CPU training runtime is installed."
                  : "Install the isolated Python and PyTorch runtime once on this server."}
              </p>
              <Badge>
                {data.runtime.ready ? "Ready" : "Installation required"}
              </Badge>
              {manageModels && !data.runtime.ready && (
                <Action
                  run={async () => {
                    await api("/training/runtime/install", "POST");
                    await resource.refresh();
                  }}
                >
                  Install CPU training runtime
                </Action>
              )}
              <p>
                Train Qwen2.5 0.5B or 1.5B on the CPU. Qwen3 4B requires
                optional CUDA training. CUDA requires a compatible NVIDIA GPU
                with bfloat16 support.
              </p>
              <Badge>
                {data.gpuRuntime?.ready
                  ? "GPU runtime installed"
                  : "Optional GPU runtime not installed"}
              </Badge>
              {manageModels && !data.gpuRuntime?.ready && (
                <Action
                  run={async () => {
                    await api("/training/runtime/install", "POST", {
                      device: "cuda",
                    });
                    await resource.refresh();
                  }}
                >
                  Install optional GPU training runtime
                </Action>
              )}
              <p>
                <small>
                  The separate GPU installation needs at least 12 GB of free
                  disk space. GPU memory is checked again for each run. NVIDIA
                  runtime terms apply; CPU training does not require it.
                </small>
              </p>
            </section>
            <section className="panel">
              <h2>Verified training base</h2>
              {(data.bases ?? [data.base]).map((base: Row) => (
                <div key={base.id}>
                  <p>
                    {base.name} · {base.license} · {bytes(base.downloadBytes)}
                  </p>
                  <Badge>
                    {base.ready
                      ? "Verified files available"
                      : "Download required"}
                  </Badge>
                  {manageModels && !base.ready && (
                    <Action
                      run={async () => {
                        await api("/training/base/install", "POST", {
                          baseId: base.id,
                        });
                        await resource.refresh();
                      }}
                    >
                      Download {base.name} training base
                    </Action>
                  )}
                </div>
              ))}
              <p>
                Training uses the original weights. Deployment uses the matching
                GGUF model from Model Manager.
              </p>
              <button
                className="text-button"
                onClick={() => navigate("Model Manager")}
              >
                Open Model Manager
              </button>
            </section>
          </div>
          {data.jobs
            .filter((j: Row) => j.type.startsWith("training."))
            .map((j: Row) => (
              <section className="panel compact" key={j.id}>
                <b>{j.title}</b> <Badge>{j.status}</Badge>
                <p>
                  {j.progress?.phase || "Queued"}
                  {j.progress?.receivedBytes
                    ? ` · ${bytes(j.progress.receivedBytes)}`
                    : ""}
                </p>
              </section>
            ))}
          <div className="grid two">
            <section className="panel">
              <h2>1. Prepare examples</h2>
              <ReviewedExamples
                jsonl={jsonl}
                append={setJsonl}
                projectId={project?.id}
                knowledgeBaseId={project?.knowledge_base_id}
              />
              <p>
                Upload 6–10,000 approved prompt/response pairs as JSONL. A
                deterministic split reserves at least two examples for
                validation. Datasets and checkpoints stay in private, backed-up
                application storage.
              </p>
              <Form
                label="Validate and save dataset"
                submit={async (v) => {
                  const result = await api("/training/datasets", "POST", {
                    name: v.name,
                    jsonl,
                    approved: v.approved === "on",
                  });
                  setFeedback(
                    `Dataset saved: ${result.trainExamples} training and ${result.validationExamples} held-out examples.`,
                  );
                  await resource.refresh();
                }}
              >
                <Field
                  label="Dataset name"
                  name="name"
                  placeholder="Approved support examples"
                />
                <details open={!project}>
                  <summary>Advanced dataset import or editing</summary>
                  <label>
                    JSONL file
                    <input
                      type="file"
                      accept=".jsonl,.txt"
                      onChange={async (e) => {
                        try {
                          setFileError("");
                          const f = e.target.files?.[0];
                          if (f) {
                            if (f.size > 8 * 1024 ** 2)
                              throw new Error(
                                "The maximum dataset size is 8 MB.",
                              );
                            setJsonl(await f.text());
                          }
                        } catch (err) {
                          setFileError((err as Error).message);
                        }
                      }}
                    />
                  </label>
                  <label>
                    Examples
                    <textarea
                      aria-label="Training examples"
                      rows={5}
                      required
                      value={jsonl}
                      onChange={(e) => setJsonl(e.target.value)}
                      placeholder={
                        '{"prompt":"How do I contact support?","response":"Email our support team."}'
                      }
                    />
                  </label>
                </details>
                <p>
                  {jsonl.split(/\r?\n/).filter(Boolean).length} examples
                  prepared for validation.
                </p>
                {fileError && <Notice error>{fileError}</Notice>}
                <label className="check">
                  <input type="checkbox" name="approved" required />
                  These examples are approved and I am authorized to use them
                  for training.
                </label>
              </Form>
              {data.datasets.map((d: Row) => (
                <div className="list-row" key={d.id}>
                  <div className="grow">
                    <b>{d.name}</b>
                    <small>
                      {d.train_examples} training · {d.validation_examples}{" "}
                      validation
                    </small>
                  </div>
                </div>
              ))}
            </section>
            <section className="panel">
              <h2>2. Train an adapter</h2>
              <p>
                The base weights remain frozen. Each run creates a separate LoRA
                adapter and retains recoverable checkpoints. Start with a short
                run and compare held-out loss.
              </p>
              {!(data.runtime.ready || data.gpuRuntime?.ready) ||
              !data.datasets.length ||
              !availableBases.length ? (
                <Notice>
                  Install the runtime and training base, import the matching
                  GGUF model, and save a dataset to begin.
                </Notice>
              ) : (
                <Form
                  label="Start training"
                  submit={async (v) => {
                    await api("/training/runs", "POST", {
                      name: v.name,
                      datasetId: v.datasetId,
                      baseModelId: v.baseModelId,
                      configuration: {
                        rank: Number(v.rank),
                        steps: Number(v.steps),
                        maxLength: Number(v.maxLength),
                        learningRate: Number(v.learningRate),
                        ramBudgetMb: Number(v.ramBudgetMb),
                        timeoutSeconds: Number(v.timeoutSeconds),
                        device: trainingDevice,
                        seed: Number(v.seed),
                        vramBudgetMb: Number(v.vramBudgetMb ?? 8192),
                        retentionWeight: Number(v.retentionWeight),
                      },
                    });
                    setFeedback(
                      "Training queued. You can leave this page and return to its progress.",
                    );
                    await resource.refresh();
                  }}
                >
                  <Field
                    label="Adapter name"
                    name="name"
                    placeholder="Support adapter v1"
                  />
                  <label>
                    Approved dataset
                    <select name="datasetId">
                      {data.datasets.map((d: Row) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Deployment base
                    <select
                      name="baseModelId"
                      value={selectedBase?.id ?? ""}
                      onChange={(e) => setTrainingBaseId(e.target.value)}
                    >
                      {availableBases.map((m: Row) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Training device
                    <select
                      name="device"
                      value={trainingDevice}
                      onChange={(e) => setTrainingDevice(e.target.value)}
                    >
                      <option value="cpu" disabled={!data.runtime.ready}>
                        CPU
                      </option>
                      <option value="cuda" disabled={!data.gpuRuntime?.ready}>
                        NVIDIA GPU
                      </option>
                    </select>
                  </label>
                  <div className="grid two">
                    <Field
                      label="Training steps"
                      name="steps"
                      type="number"
                      value={20}
                    />
                    <Field
                      label="LoRA rank"
                      name="rank"
                      type="number"
                      value={4}
                    />
                    <Field
                      label="Sequence length"
                      name="maxLength"
                      type="number"
                      value={128}
                    />
                    <label>
                      Learning rate
                      <input
                        name="learningRate"
                        type="number"
                        step="0.000001"
                        min="0.000001"
                        max="0.01"
                        defaultValue="0.0002"
                        required
                      />
                    </label>
                    <Field
                      label="RAM limit (MB)"
                      name="ramBudgetMb"
                      type="number"
                      key={`ram-${minimumRam}`}
                      value={minimumRam}
                    />
                    <Field
                      label="Time limit (seconds)"
                      name="timeoutSeconds"
                      type="number"
                      value={1800}
                    />
                    <Field
                      label="Random seed"
                      name="seed"
                      type="number"
                      value={42}
                    />
                    {trainingDevice === "cuda" && (
                      <Field
                        label="GPU memory limit (MB)"
                        name="vramBudgetMb"
                        type="number"
                        key={`vram-${minimumVram}`}
                        value={minimumVram}
                      />
                    )}
                    <label>
                      Replay retention strength
                      <input
                        name="retentionWeight"
                        type="number"
                        min="0"
                        max="10"
                        step="0.1"
                        defaultValue="0"
                        required
                      />
                    </label>
                  </div>
                  <Notice>
                    Reserve at least {minimumRam} MB of host RAM plus 1.5 GB of
                    free system memory. GPU runs also keep 2 GB of device memory
                    free. The job stops at its resource limits. Mix approved
                    general examples into your dataset to rehearse existing
                    skills. Mark them with {`"purpose":"replay"`} to enable
                    optional retention regularization. Keep independent domain
                    and general checks for the final comparison.
                  </Notice>
                </Form>
              )}
            </section>
          </div>
          <section className="panel">
            <h2>3. Review and deploy</h2>
            {!data.runs.length && (
              <Empty title="Your first adapter starts here">
                Completed runs include measurements from examples held out of
                training.
              </Empty>
            )}
            {data.runs.map((r: Row) => (
              <section className="panel" key={r.id}>
                <div className="list-row">
                  <div className="grow">
                    <h3>{r.name}</h3>
                    <small>{r.created_at}</small>
                  </div>
                  <Badge>{r.status}</Badge>
                </div>
                {r.error && <Notice error>{r.error}</Notice>}
                {r.progress?.step && (
                  <p>
                    Step {r.progress.step} / {r.configuration.steps} ·{" "}
                    {r.progress.phase}
                  </p>
                )}
                {r.metrics && (
                  <>
                    <div className="grid three">
                      <div>
                        <small>Base held-out loss</small>
                        <h3>{r.metrics.baselineValidationLoss.toFixed(4)}</h3>
                      </div>
                      <div>
                        <small>Adapter held-out loss</small>
                        <h3>{r.metrics.adapterValidationLoss.toFixed(4)}</h3>
                      </div>
                      <div>
                        <small>Change (lower is better)</small>
                        <h3>{r.metrics.validationDelta.toFixed(4)}</h3>
                      </div>
                    </div>
                    <p>
                      {r.metrics.validationExamples} held-out examples ·{" "}
                      {r.metrics.trainableParameters.toLocaleString()} trained
                      parameters. This measures this dataset, not general answer
                      quality.
                    </p>
                  </>
                )}
                <div className="button-row">
                  {["queued", "running"].includes(r.status) && (
                    <Action
                      run={async () => {
                        await api(`/training/runs/${r.id}/cancel`, "POST");
                        await resource.refresh();
                      }}
                    >
                      Cancel training
                    </Action>
                  )}
                  {!r.research_archived && ["failed", "cancelled"].includes(r.status) && (
                    <Action
                      run={async () => {
                        await api(`/training/runs/${r.id}/retry`, "POST");
                        await resource.refresh();
                      }}
                    >
                      Resume from checkpoint
                    </Action>
                  )}
                  {r.status === "approved" && (
                    <button onClick={() => navigate("Specialists")}>
                      Use in a specialist
                    </button>
                  )}
                </div>
                {r.status === "trained" && !r.configuration.method && (
                  <AdapterReview
                    id={r.id}
                    lossRegressed={r.metrics?.validationDelta > 0}
                    onApproved={resource.refresh}
                    onEvaluate={() => navigate("Evaluation")}
                  />
                )}
                <JsonDetails
                  data={{ configuration: r.configuration, metrics: r.metrics }}
                  label="Training details"
                />
              </section>
            ))}
          </section>
        </>
      )}
    </>
  );
}

function Evaluations({ session, project }: { session: Row; project?: Row }) {
  const resource = useResource("/evaluation", 2000),
    models = useResource("/models"),
    agents = useResource<Row[]>("/agents"),
    adapters = useResource<Row[]>("/training/adapters"),
    candidates = useResource<Row[]>(
      session.permissions.includes("training.manage")
        ? "/training/candidates"
        : null,
    );
  const [cases, setCases] = useState([
    {
      prompt: "What is 12 times 12? Reply with only the number.",
      expected: "144",
      rule: "number",
    },
  ]);
  const [selected, setSelected] = useState("");
  const [notice, setNotice] = useState("");
  const options = [
    ...(models.data?.installed || [])
      .filter((m: Row) => m.kind === "chat" && m.enabled)
      .map((m: Row) => ({ value: `model:${m.id}`, label: m.name })),
    ...(agents.data || []).map((a) => ({
      value: `agent:${a.id}`,
      label: `${a.name} (saved draft)`,
    })),
    ...(adapters.data || []).map((a) => ({
      value: `adapter:${a.id}`,
      label: `${a.name} (approved adapter)`,
    })),
    ...(candidates.data || []).map((a) => ({
      value: `candidate:${a.id}`,
      label: `${a.name} (private candidate)`,
    })),
  ];
  const target = (value: string) => {
    const [kind, id] = value.split(":");
    return {
      label: options.find((o) => o.value === value)?.label || id,
      ...(kind === "agent"
        ? { agentId: id }
        : kind === "adapter" || kind === "candidate"
          ? {
              adapterId: id,
              modelId: [
                ...(adapters.data || []),
                ...(candidates.data || []),
              ].find((a) => a.id === id)?.base_model_id,
            }
          : { modelId: id }),
    };
  };
  const run = resource.data?.runs.find((r: Row) => r.id === selected),
    suite = resource.data?.suites.find((s: Row) => s.id === run?.suite_id);
  const localModels: Row[] = (models.data?.installed ?? []).filter(
    (m: Row) => m.enabled && m.kind === "chat",
  );
  const baseline = localModels.find((m) => m.id === project?.agent?.draft?.modelId)
    ?? localModels.find((m) => m.isDefault)
    ?? localModels.find((m) => m.catalogId === "qwen3-4b-instruct-2507-q4km")
    ?? localModels[0];
  const challenger = localModels.find((m) => m.id !== baseline?.id && m.catalogId === "qwen3.5-9b-q4km")
    ?? localModels.find((m) => m.id !== baseline?.id && m.capabilities?.includes("coding"))
    ?? localModels.find((m) => m.id !== baseline?.id);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Evaluation</h1>
          <p>
            Completed comparisons with at least four checks and verified base
            models are available as measured model choices in AI Workspace.
            Choose tests representative of your task; specialist and adapter
            scores do not select base models.
          </p>
          <p>
            Compare repeatable answers against criteria you define. Every result
            includes the actual answer and measured latency.
          </p>
        </div>
      </div>
      {resource.error && <Notice error>{resource.error}</Notice>}
      {notice && <Notice>{notice}</Notice>}
      {baseline && challenger && session.permissions.includes("agents.write") && (
        <section className="panel">
          <h2>Coding checks</h2>
          <p>
            Compare two local base models on {codingCases.length} short tasks covering
            debugging, program behavior and data processing. Inspect the answers and
            latency below. These checks do not run generated code or change the project model.
          </p>
          <Form
            label="Compare coding models"
            submit={async (values) => {
              if (values.base === values.candidate && values.baseEffort === values.candidateEffort)
                throw Error("Choose different models or reasoning settings.");
              const codingTarget = (id: string, effort: string) => {
                const model = target("model:" + id);
                return effort ? { ...model, effort, label: model.label.slice(0, 68) + " · " + effort } : model;
              };
              const saved = resource.data.suites.find(matchesCodingSuite);
              const chosen = saved ?? await api("/evaluation/suites", "POST", {
                name: codingSuite,
                cases: codingCases,
              });
              const result = await api("/evaluation/runs", "POST", {
                suiteId: chosen.id,
                targets: [codingTarget(values.base, values.baseEffort), codingTarget(values.candidate, values.candidateEffort)],
              });
              setSelected(result.id);
              await resource.refresh();
              setNotice("Coding comparison started. Follow its progress under Saved evaluations.");
            }}
          >
            <div className="grid two">
              {[["base", "Baseline", baseline.id], ["candidate", "Candidate", challenger.id]].map(([name, label, id]) => (
                <div key={name}>
                  <label>
                    {label}
                    <select name={name} defaultValue={id}>
                      {localModels.map((m) => <option value={m.id} key={m.id}>{m.name}</option>)}
                    </select>
                  </label>
                  <label>
                    {label} reasoning
                    <select name={name + "Effort"} defaultValue="">
                      <option value="">Automatic</option>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                    </select>
                  </label>
                </div>
              ))}
            </div>
            <p>Reasoning applies to supported models. Medium can take longer. Compare the same model twice to isolate the setting.</p>
          </Form>
        </section>
      )}
      <div className="grid two">
        <section className="panel">
          <h2>1. Define a test suite</h2>
          <Form
            label="Save test suite"
            submit={async (v) => {
              await api("/evaluation/suites", "POST", { name: v.name, cases });
              setNotice("Test suite saved. Select it for a comparison.");
              await resource.refresh();
            }}
          >
            <Field
              label="Test suite name"
              name="name"
              placeholder="Support policy checks"
            />
            {cases.map((c, index) => (
              <fieldset key={index}>
                <legend>Question {index + 1}</legend>
                <label>
                  Prompt
                  <textarea
                    required
                    value={c.prompt}
                    rows={2}
                    onChange={(e) =>
                      setCases(
                        cases.map((r, i) =>
                          i === index ? { ...r, prompt: e.target.value } : r,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  Expected answer
                  <textarea
                    required
                    value={c.expected}
                    rows={2}
                    onChange={(e) =>
                      setCases(
                        cases.map((r, i) =>
                          i === index ? { ...r, expected: e.target.value } : r,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  Check
                  <select
                    value={c.rule}
                    onChange={(e) =>
                      setCases(
                        cases.map((r, i) =>
                          i === index ? { ...r, rule: e.target.value } : r,
                        ),
                      )
                    }
                  >
                    <option value="contains">Contains expected text</option>
                    <option value="exact">
                      Exact text (ignores case and whitespace)
                    </option>
                    <option value="number">Numeric answer only</option>
                    <option value="json">Equivalent JSON value</option>
                  </select>
                </label>
                {cases.length > 1 && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      setCases(cases.filter((_, i) => i !== index))
                    }
                  >
                    Remove question {index + 1}
                  </button>
                )}
              </fieldset>
            ))}
            {cases.length < 20 && (
              <button
                type="button"
                onClick={() =>
                  setCases([
                    ...cases,
                    { prompt: "", expected: "", rule: "contains" },
                  ])
                }
              >
                Add question
              </button>
            )}
          </Form>
        </section>
        <section className="panel">
          <h2>2. Run a comparison</h2>
          <p>
            Specialists use a snapshot of their saved draft, including any
            approved adapter. Personal memory is excluded. Knowledge retrieval
            uses the current collection contents.
          </p>
          <p>
            To review training, compare a private candidate with its matching
            base model on at least four independent questions. Add general
            checks to detect lost capabilities. Candidate results are private
            and do not approve the adapter.
          </p>
          {!resource.data?.suites.length || !options.length ? (
            <Notice>
              Save a test suite and install a chat model or create a specialist
              to begin.
            </Notice>
          ) : (
            <Form
              label="Run evaluation"
              submit={async (v) => {
                const result = await api("/evaluation/runs", "POST", {
                  suiteId: v.suiteId,
                  targets: [
                    target(v.first),
                    ...(v.second ? [target(v.second)] : []),
                  ],
                });
                setSelected(result.id);
                await resource.refresh();
              }}
            >
              <label>
                Test suite
                <select name="suiteId">
                  {resource.data.suites.map((s: Row) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.cases.length} questions
                    </option>
                  ))}
                </select>
              </label>
              <label>
                First model or specialist
                <select
                  name="first"
                  defaultValue={
                    project?.agent_id ? `agent:${project.agent_id}` : undefined
                  }
                >
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Compare with (optional)
                <select name="second">
                  <option value="">Single target</option>
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <Notice>
                Up to 20 questions, two targets, and 512 answer tokens per
                question. Each run has a ten-minute limit. Text matching checks
                the specified criteria; it does not establish overall model
                quality.
              </Notice>
            </Form>
          )}
          <h3>Saved evaluations</h3>
          {resource.data?.runs.map((r: Row) => (
            <button
              key={r.id}
              className="list-row"
              onClick={() => setSelected(r.id)}
            >
              <div className="grow">
                <b>{r.targets.map((t: Row) => t.label).join(" / ")}</b>
                <small>
                  {r.results.length} completed answers · {r.created_at}
                </small>
              </div>
              <Badge>{r.status}</Badge>
            </button>
          ))}
        </section>
      </div>
      {run && (
        <section className="panel">
          <div className="page-heading">
            <div>
              <h2>{suite?.name || "Evaluation results"}</h2>
              <Badge>{run.status}</Badge>
            </div>
            <div className="button-row">
              {["queued", "running"].includes(run.status) && (
                <Action
                  run={async () => {
                    await api(`/evaluation/runs/${run.id}/cancel`, "POST");
                    await resource.refresh();
                  }}
                >
                  Cancel evaluation
                </Action>
              )}
              <button
                onClick={() => {
                  const blob = new Blob(
                      [JSON.stringify({ suite, run }, null, 2)],
                      { type: "application/json" },
                    ),
                    url = URL.createObjectURL(blob),
                    link = document.createElement("a");
                  link.href = url;
                  link.download = `evaluation-${run.id}.json`;
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                Export results
              </button>
            </div>
          </div>
          {run.error && <Notice error>{run.error}</Notice>}
          <div className="grid two">
            {run.targets.map((t: Row, index: number) => {
              const results = run.results.filter(
                (r: Row) => r.target === index,
              );
              return (
                <div className="stat" key={index}>
                  <small>{t.label}</small>
                  <h3>
                    {results.filter((r: Row) => r.passed).length} /{" "}
                    {results.length} passed
                  </h3>
                  <small>
                    {results.length
                      ? (
                          results.reduce(
                            (sum: number, r: Row) => sum + r.latencyMs,
                            0,
                          ) /
                          results.length /
                          1000
                        ).toFixed(2)
                      : "—"}{" "}
                    seconds average
                  </small>
                </div>
              );
            })}
          </div>
          {run.results.map((r: Row) => (
            <details key={`${r.target}:${r.case}`}>
              <summary>
                {r.passed ? "Passed" : "Failed"} · {run.targets[r.target].label}{" "}
                · Question {r.case + 1}
              </summary>
              <p>
                <b>Prompt:</b> {suite?.cases[r.case]?.prompt}
              </p>
              <p>
                <b>Expected:</b> {suite?.cases[r.case]?.expected}
              </p>
              <Markdown text={r.answer} />
              <small>
                {r.reason} · {(r.latencyMs / 1000).toFixed(2)} seconds ·{" "}
                {r.tokens} output tokens
              </small>
            </details>
          ))}
        </section>
      )}
    </>
  );
}

function Unavailable({ page }: { page: string }) {
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{page}</h1>
          <p>This capability is not available in this development build.</p>
        </div>
        <Badge>Not implemented</Badge>
      </div>
      <section className="panel">
        <Empty title="Implementation in progress">
          {page === "Training Center"
            ? "Actual model-weight training requires a verified training worker, dataset validation, and held-out evaluation. Knowledge uploads are not fine-tuning."
            : "This section is explicitly unavailable until its execution, persistence, and security checks are implemented and tested."}
        </Empty>
      </section>
    </>
  );
}

function IntegrationSettings({ session }: { session: Row }) {
  const rest = useResource<ApiIntegration[]>(
      session.permissions.includes("agents.write") ? "/integrations" : null,
    ),
    mcp = useResource<McpServer[]>(
      session.permissions.includes("agents.write") ? "/mcp" : null,
    ),
    database = useResource<DatabaseLookup[]>(
      session.permissions.includes("models.manage") ? "/database-tools" : null,
    );
  return (
    <>
      {session.permissions.includes("agents.write") && (
        <>
          <ApiIntegrations items={rest.data ?? []} refresh={rest.refresh} />
          <McpIntegrations servers={mcp.data ?? []} refresh={mcp.refresh} />
        </>
      )}
      {session.permissions.includes("models.manage") && (
        <DatabaseIntegrations
          items={database.data ?? []}
          refresh={database.refresh}
        />
      )}
    </>
  );
}
function App() {
  const session = useResource<Row>("/session");
  const [page, setPage] = useState(
    () => decodeURIComponent(location.hash.slice(1)) || "Home",
  );
  useEffect(() => {
    const change = () =>
      setPage(decodeURIComponent(location.hash.slice(1)) || "Home");
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const [mobile, setMobile] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  useEffect(() => setRailOpen(false), [page]);
  const [chatFocus, setChatFocus] = useState(
    () => sessionStorage.getItem("chat-focus") === "true",
  );
  function navigate(next: string) {
    setPage(next);
    location.hash = encodeURIComponent(next);
    setMobile(false);
  }
  if (session.error)
    return (
      <main className="auth">
        <section className="auth-panel">
          <h1>Unable to connect to Studio</h1>
          <Notice error>{session.error}</Notice>
          <p>
            Check the application health and PostgreSQL connection in Nexus.
          </p>
          <Action run={session.refresh}>Try again</Action>
        </section>
      </main>
    );
  if (!session.data)
    return (
      <main className="auth">
        <Notice>Opening Nexus LLM Studio…</Notice>
      </main>
    );
  if (session.data.setupRequired || !session.data.user)
    return <Auth session={session.data} refresh={session.refresh} />;
  const s = session.data;
  const renderFeature = (name: string, p: Row): ReactNode =>
    name === "AI Workspace" ? (
      <Workspace
        project={p}
        navigate={navigate}
        testing={p.playgroundTesting}
      />
    ) : name === "Coding Workspace" ? (
      <CodingWorkspace initialProjectId={p.id} />
    ) : name === "Training Center" ? (
      <TrainingCenter
        session={s}
        navigate={(name) =>
          navigate(
            name === "Evaluation"
              ? `Project:${p.id}:Evaluation`
              : name === "Specialists"
                ? `Project:${p.id}:Model & Training`
                : name,
          )
        }
        project={p}
      />
    ) : name === "API Center" ? (
      <ApiCenter agentId={p.agent_id} />
    ) : name === "Memory" ? (
      <ProjectMemory project={p} userId={s.user.id} />
    ) : name === "Evaluation" ? (
      <Evaluations session={s} project={p} />
    ) : null;
  const projectRoute = /^(Project|Build):([^:]+):(.+)$/.exec(page);
  const primary = [
    "Home",
    "AI Workspace",
    ...(s.user.platformRole==="owner"?["Control Center"]:[]),
    "My Projects",
    ...(s.permissions.includes("agents.write")?["Task Center"]:[]),
    ...(s.permissions.includes("memory.write")&&s.permissions.includes("chat.use")?["Learning Center"]:[]),
    "Automations",
    "Skills & Integrations",
    "Downloads",
    "Administration",
  ];
  return (
    <div
      className={`shell ${page === "AI Workspace" ? "workspace-shell" : ""} ${mobile ? "nav-open" : ""} ${page === "AI Workspace" && chatFocus ? "chat-focused" : ""}`}
    >
      <aside
        className="sidebar"
        data-expanded={railOpen}
        onPointerEnter={() => {
          if (page === "AI Workspace") setRailOpen(true);
        }}
        onPointerLeave={() => setRailOpen(false)}
      >
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate("Home");
          }}
        >
          <span className="brand-mark">N</span>
          <b>
            NEXUS <span>LLM</span>
          </b>
        </a>
        <div className="workspace-switch">
          <small>WORKSPACE</small>
          <select
            aria-label="Switch workspace"
            value={s.tenant.id}
            onChange={async (e) => {
              await api("/workspace", "POST", { tenantId: e.target.value });
              await session.refresh();
              navigate("Home");
            }}
          >
            {s.workspaces.map((w: Row) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <button
          className="primary create-project"
          aria-label="Create AI Project"
          onClick={() => navigate("Create AI Project")}
        >
          Create AI Project
        </button>
        <nav aria-label="Main navigation">
          {primary.map((item) => (
            <button
              key={item}
              className={
                page === item || (item === "My Projects" && !!projectRoute)
                  ? "active"
                  : ""
              }
              title={item}
              aria-current={page === item ? "page" : undefined}
              onClick={() => navigate(item)}
            >
              {page === "AI Workspace" && <StudioIcon name={item} />}
              {item}
            </button>
          ))}
          <details className="advanced-navigation">
            <summary>Workspace tools</summary>
            {nav
              .filter((item) => !primary.includes(item) && (!["Intelligence Evolution Center","Nexus Virtual Neural Memory"].includes(item)||s.user.platformRole==="owner") && (item!=="Intelligence Laboratory"||s.permissions.includes("training.manage")))
              .map((item) => (
                <button
                  key={item}
                  className={page === item ? "active" : ""}
                  onClick={() => navigate(item)}
                >
                  {item}
                </button>
              ))}
          </details>
        </nav>
        <div className="sidebar-footer">
          <span className="avatar">{s.user.displayName.slice(0, 1)}</span>
          <div>
            <b>{s.user.displayName}</b>
            <small>{s.user.roleLabel}</small>
          </div>
          <button
            aria-label="Sign out"
            onClick={async () => {
              await api("/logout", "POST");
              await session.refresh();
            }}
          >
            ⏻
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          {page === "AI Workspace" && (
            <button
              className="chat-focus-toggle chat-icon-button"
              aria-label={
                chatFocus ? "Show Studio navigation" : "Hide Studio navigation"
              }
              title={chatFocus ? "Show Studio navigation" : "Focus on chat"}
              onClick={() => {
                setChatFocus(!chatFocus);
                sessionStorage.setItem("chat-focus", String(!chatFocus));
              }}
            >
              <ChatIcon name="history" />
            </button>
          )}
          <button
            className="menu-button"
            aria-label="Toggle navigation"
            onClick={() => setMobile(!mobile)}
          >
            ☰
          </button>
          <span>
            Studio{" "}
            <span className="breadcrumb">
              / {projectRoute ? `AI Project / ${projectRoute[3]}` : page}
            </span>
          </span>
          <div>
            <Badge>LOCAL AI</Badge>
            <span className="workspace-label">{s.tenant.name}</span>
          </div>
        </header>
        <main
          className={`content ${page === "AI Workspace" ? "workspace-content" : ""} ${projectRoute && ["Test", "Chat"].includes(projectRoute[3]!) ? "project-chat-content" : ""}`}
          key={s.tenant.id + page}
        >
          <Reminders compact />
          {projectRoute ? (
            <ManagedProject
              id={projectRoute[2]!}
              tab={projectRoute[3]!}
              builder={projectRoute[1] === "Build"}
              navigate={navigate}
              renderFeature={renderFeature}
            />
          ) : page === "Create AI Project" ? (
            <CreateProject navigate={navigate} />
          ) : page === "My Projects" ? (
            <ProjectList navigate={navigate} />
          ) : page === "Skills & Integrations" ? (
            <SkillsCenter integrations={<IntegrationSettings session={s} />} />
          ) : page === "Administration" ? (
            <>
              <div className="page-heading">
                <div>
                  <h1>Administration</h1>
                  <p>Models, hardware, clients and application health.</p>
                </div>
              </div>
              <div className="grid three">
                {[
                  "Model Manager",
                  "System Settings",
                  "Clients",
                  "API Center",
                  "Activity",
                  "Training Center",
                  "Evaluation",
                ].map((name) => (
                  <button
                    className="panel"
                    key={name}
                    onClick={() => navigate(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <SystemAssistant
                navigate={navigate}
                onConfigured={session.refresh}
              />
            </>
          ) : page === "Home" ? (
            <Home navigate={navigate} session={s} />
          ) : page === "Downloads" ? (
            <DesktopDownload />
          ) : page === "AI Workspace" ? (
            <Workspace
              key={JSON.stringify([s.tenant.id, s.user.id])}
              navigate={navigate}
              canLoadModel={s.permissions.includes("models.manage")}
              canStudy={["agents.write", "chat.use", "memory.write"].every(k => s.permissions.includes(k))}
            />
          ) : page === "Coding Workspace" ? (
            <CodingWorkspace />
          ) : page === "Projects" ? (
            <Projects navigate={navigate} />
          ) : page === "Model Manager" ? (
            <Models />
          ) : page === "Knowledge Bases" ? (
            <Knowledge />
          ) : page === "Memory" ? (
            <Memory />
          ) : page === "Specialists" ? (
            <Specialists navigate={navigate} />
          ) : page === "API Center" ? (
            <ApiCenter />
          ) : page === "Clients" ? (
            <Clients refreshSession={session.refresh} />
          ) : page === "System Settings" ? (
            <Settings
              session={s}
              refreshSession={session.refresh}
              navigate={navigate}
            />
          ) : page==="Learning Center"&&s.permissions.includes("memory.write")&&s.permissions.includes("chat.use")?(
            <LearningCenter canStudy={s.permissions.includes("agents.write")}/>
          ) : page==="Task Center"&&s.permissions.includes("agents.write")?(
            <TaskCenter/>
          ) : page === "Activity" ? (
            <Activity />
          ) : page === "Agents" || page === "Automations" ? (
            <>
              <Tasks session={s} workflow={page === "Automations"} />
            </>
          ) : page === "Training Center" ? (
            <TrainingCenter session={s} navigate={navigate} />
          ) : page === "Control Center" && s.user.platformRole==="owner" ? (
            <ControlCenter navigate={navigate} />
          ) : page === "Nexus Virtual Neural Memory" && s.user.platformRole==="owner" ? (
            <Nvnm />
          ) : page === "Intelligence Evolution Center" && s.user.platformRole==="owner" ? (
            <EvolutionCenter navigate={navigate}/>
          ) : page === "Intelligence Laboratory" && s.permissions.includes("training.manage") ? (
            <Laboratory />
          ) : page === "Evaluation" ? (
            <Evaluations session={s} />
          ) : (
            <Unavailable page={page} />
          )}
        </main>
      </div>
    </div>
  );
}
class ErrorBoundary extends React.Component<
  { children: ReactNode },
  { error: string }
> {
  override state = { error: "" };
  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }
  override render() {
    return this.state.error ? (
      <main className="auth">
        <section className="auth-panel">
          <h1>Studio could not display this view</h1>
          <Notice error>{this.state.error}</Notice>
          <button className="primary" onClick={() => window.location.reload()}>
            Reload Studio
          </button>
        </section>
      </main>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
