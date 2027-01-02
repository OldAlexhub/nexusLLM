import { localLibrary } from "./library.js";
const renderLibrary = localLibrary(invoke);
const $ = (id) => document.getElementById(id),
  api = window.workspace,
  main = document.querySelector("main");
await import(
  location.search === "?packaged"
    ? "./core/followups.js"
    : "../vscode/followups.js"
);
const shared = location.search === "?packaged" ? "./core/" : "../vscode/";
await import(shared + "reply.js");
const replyCss = document.createElement("link");
replyCss.rel = "stylesheet";
replyCss.href = shared + "reply.css";
document.head.append(replyCss);
const liveReply = window.nexusReply.streamView((text) => {
  window.nexusReply.render($("live"), text, true);
  bottom();
});
let showTiming = false;
$("timing").onclick = () => {
  showTiming = !showTiming;
  $("timing").setAttribute("aria-pressed", String(showTiming));
  $("timing").textContent = "Response timing · " + (showTiming ? "On" : "Off");
  render(state);
};
let work,
  state = {},
  busy = false;
const follow = window.nexusFollowups({
  submit: async (data) => {
    try {
      const result = await api.invoke("follow", data);
      if (result.error) return error(result.error);
      if (result.restore) follow.restore(result.restore);
      follow.accepted(data.text);
    } catch (e) {
      error(e.message);
    }
  },
  notice: error,
  stop: () => api.invoke("stop"),
});
function el(tag, text, cls) {
  const node = document.createElement(tag);
  node.textContent = text ?? "";
  if (cls) node.className = cls;
  return node;
}
function button(text, click, cls) {
  const b = el("button", text, cls);
  b.onclick = click;
  return b;
}
function error(text) {
  $("notice").textContent = text;
  $("notice").hidden = !text;
}
function bottom() {
  main.scrollTop = main.scrollHeight;
}
function lock(value, action) {
  busy = value;
  for (const target of document.querySelectorAll(
    "input,select,button,textarea",
  ))
    target.disabled = value;
  $("notice").disabled = false;
  follow.render(
    work,
    value && ["send", "run", "update"].includes(action),
    value || !!state.changes,
  );
  if (value && !work) $("send").textContent = "Working…";
  if (value && action === "send") $("prompt").disabled = false;
  if (!value) mode();
}
function mode() {
  const name = $("mode").value;
  $("start").hidden = name !== "Browser";
  $("web").hidden = $("attach").hidden = ["Browser", "Task", "Files"].includes(
    name,
  );
  if ($("web").hidden) $("query").hidden = true;
  $("prompt").placeholder = {
    Agent: "Ask a question or describe a project…",
    Chat: "Ask Nexus…",
    Files:
      "Search names like invoice or *.pdf, or use text:budget to search inside text files…",
    Build: "Describe what to create or change…",
    Browser: "What should I find on the site?",
    Task: "Open Calculator then open Notepad",
  }[name];
}
function displayUpdate(next, staged = false) {
  $("update").textContent = next
    ? (staged ? "On exit · v" : "↑ Update to ") + next
    : "v" + state.version + " · Check for updates";
  $("update").classList.toggle("primary", !!next);
}
function render(s, action, error) {
  state = s;
  renderLibrary(s, action, error);
  $("app").hidden = !s.project;
  $("login").hidden = !!s.project;
  $("choices").replaceChildren(
    ...s.choices.map((slug, i) =>
      button(slug + " →", () => invoke("choose", i)),
    ),
  );
  if (!s.project) return;
  displayUpdate(s.availableUpdate, s.updateReady);
  $("project").textContent = s.project;
  $("access").value = s.access;
  $("scope").textContent = {
    "Read only": "Chat with attachments. No file changes or PC actions.",
    Review:
      "Search and preview locally. Review every rename and code change before saving.",
    Workspace:
      "Save new code and update unchanged Nexus files in this folder. Review other edits.",
    Computer:
      "Workspace access plus individually approved browser, Windows and npm actions.",
  }[s.access];
  $("folder").textContent =
    "▱  " + (s.root ? s.root.split(/[\\/]/).pop() : "Choose folder");
  $("folder").title = s.root || "Choose a folder to build in";
  $("show").hidden = !s.root;
  $("scripts").hidden = s.access !== "Computer";
  $("welcome").hidden = !!s.turns.length;
  $("chips").replaceChildren(
    ...s.attachments.map((name, i) =>
      button(name + " ×", () => invoke("detach", i)),
    ),
  );
  const messages = $("messages");
  messages.replaceChildren();
  s.turns.forEach((turn, i) => {
    const user = el("div", turn.prompt, "user");
    if (turn.names?.length)
      user.append(el("div", turn.names.join(" · "), "small"));
    messages.append(user, el("strong", "Nexus  /  " + turn.mode, "tag"));
    const reply = el("div", "", turn.failed ? "reply failed" : "reply");
    window.nexusReply.activity(messages, turn, showTiming);
    if (turn.analysis) reply.append(el("div", turn.answer, "ranking"));
    else window.nexusReply.render(reply, turn.answer || "");
    messages.append(reply);
    if (turn.workbook)
      messages.append(
        button("Show workbook", () =>
          invoke("reveal", { turn: i, workbook: true }),
        ),
      );
    if (turn.interruption)
      messages.append(el("div", turn.interruption, "failed"));
    follow.paused(turn, messages);
    if (turn.preview !== undefined)
      messages.append(el("pre", turn.preview || "(Empty file)"));
    if (turn.mode === "Access" && !turn.failed)
      messages.append(
        button(
          "Find files on this PC",
          () => {
            $("mode").value = "Files";
            mode();
            $("prompt").focus();
          },
          "source",
        ),
      );
    turn.matches?.forEach((name, index) => {
      const row = el("div", "", "match");
      const label = el("span", name);
      label.title = name;
      row.append(label);
      const compose = (verb) => {
        const rename = verb === "Rename";
        if (turn.folder !== state.root)
          return error("Choose the original folder first.");
        if ($("prompt").value.trim())
          return error("Finish your current message first.");
        if (state.attachments.length || $("query").value.trim())
          return error("Remove attachments and clear Web first.");
        $("mode").value = "Agent";
        $("query").hidden = true;
        mode();
        const box = $("prompt");
        const base = name.split(/[\\/]/).pop();
        box.value = rename
          ? 'Rename "' + name + '" to "' + base + '"'
          : verb + ' "' + name + '"';
        box.focus();
        if (rename) {
          const start = box.value.length - base.length - 1;
          box.setSelectionRange(
            start,
            start +
              (base.lastIndexOf(".") > 0 ? base.lastIndexOf(".") : base.length),
          );
        } else $("send").click();
      };
      row.append(
        button("Preview", () => compose("Read")),
        button("Summarize", () => compose("Summarize")),
        button("Rename", () => compose("Rename")),
        button("Explorer ↗", () => invoke("reveal", { turn: i, index })),
      );
      messages.append(row);
    });
    window.nexusReply.changes(messages, turn.written?.files);
    if (turn.routingNotice)
      messages.append(
        el(
          "p",
          "Project defaults used. Enable Adaptive models in Studio, save and publish the project.",
          "small",
        ),
      );
    if (turn.execution) {
      const x = turn.execution,
        details = el("details", "", "small");
      details.append(
        el(
          "summary",
          "Execution · " + x.category + " · " + x.elapsedMs + " ms",
        ),
        el(
          "p",
          [
            x.mode,
            "Level " + x.level,
            x.model,
            x.tools?.join(", "),
            x.sources + " sources",
            x.verification,
            x.reasoning?.strategy,
            x.reasoning?.strategy !== "direct" && x.reasoning?.confidence,
            ...(x.reasoning?.operations || []),
            ...(x.reasoning?.methods || []),
            ...(x.reasoning?.failures || []),
            ...(x.reasoning?.corrections || []).map((v) => "Corrected · " + v),
            ...(x.reasoning?.limitations || []),
            x.reason,
            ...(x.fallbacks || []),
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      );
      messages.append(details);
    }
    turn.sources?.forEach((source, n) =>
      messages.append(
        button(
          "[" + source.number + "] " + (source.title || source.url),
          () => invoke("source", { turn: i, index: n }),
          "source",
        ),
      ),
    );
    if (turn.retry && i === s.turns.length - 1)
      messages.append(
        button(
          "Resume build",
          () =>
            invoke("send", {
              mode: "Build",
              prompt: turn.prompt,
              query: turn.query,
            }),
          "outline",
        ),
      );
  });
  const review = $("review");
  review.replaceChildren();
  if (s.changes) {
    review.append(
      el("strong", "Proposed changes · " + s.root + "  "),
      window.nexusReply.totals(s.changes),
    );
    for (const f of s.changes) {
      const detail = el("details");
      const heading = el(
        "summary",
        (f.before === null ? "Create " : "Edit ") + f.name + "  ",
      );
      heading.append(window.nexusReply.totals([f]));
      detail.append(heading);
      if (f.before !== null)
        detail.append(
          el("div", "Before"),
          el("pre", f.before),
          el("div", "After"),
        );
      detail.append(el("pre", f.after));
      review.append(detail);
    }
    review.append(
      button("Apply files", () => invoke("apply"), "primary"),
      button("Discard", () => invoke("discard")),
    );
  }
  mode();
  bottom();
}
async function invoke(action, data) {
  if (busy) return;
  lock(true, action);
  error("");
  if (action === "send") {
    liveReply.reset();
    $("welcome").hidden = true;
    $("live").textContent = data.prompt;
    window.nexusReply.status($("progress"), "Checking access…");
    bottom();
  } else if (action === "run")
    $("progress").textContent = "Running npm " + data + " on this PC…";
  try {
    const result = await api.invoke(action, data);
    if (result.error) error(result.error);
    else if (
      ["send", "new", "thread", "logout"].includes(action) ||
      (action === "library" && data.kind === "create")
    ) {
      if (action !== "send") $("prompt").value = "";
      else if (!work) follow.accepted(data.prompt);
      $("query").value = $("start").value = "";
      $("query").hidden = true;
      if (action !== "send" || $("mode").value === "Files")
        $("mode").value = "Agent";
    }
    $("live").textContent = "";
    render(result.state, action, result.error);
  } catch (e) {
    error(e.message);
  } finally {
    liveReply.reset();
    window.nexusReply.buildFiles($("drafts"));
    work = undefined;
    lock(false);
    window.nexusReply.status($("progress"), "");
  }
}
api.listen((value) => {
  if (value?.snapshot) {
    liveReply.reset();
    $("live").textContent = "";
    render(value.snapshot);
    lock(true, "send");
    return;
  }
  if (value?.work) {
    if (!work) {
      follow.accepted(value.work.prompt);
      $("query").hidden = true;
    }
    if (work?.prompt !== value.work.prompt)
      $("live").textContent = value.work.prompt;
    work = value.work;
    window.nexusReply.buildFiles($("drafts"), work.files);
    if (work.files) bottom();
    follow.render(work, true, true);
    return;
  }
  if (typeof value === "object" && "update" in value)
    return displayUpdate(value.update, value.staged);
  if (typeof value === "string") window.nexusReply.status($("progress"), value);
  else if (busy && typeof value?.delta === "string") {
    liveReply.append(value.delta);
    window.nexusReply.status($("progress"), "");
  }
});
$("notice").onclick = () => error("");
$("connect").onclick = () => {
  const key = $("key").value;
  $("key").value = "";
  invoke("login", { url: $("url").value.trim(), key });
};
$("key").onkeydown = (e) => {
  if (e.key === "Enter") $("connect").click();
};
for (const name of ["folder", "new", "logout", "attach", "show", "update"])
  $(name).onclick = () => invoke(name);
for (const script of ["build", "test"])
  $(script).onclick = () => invoke("run", script);
$("access").onchange = () => invoke("access", $("access").value);
$("mode").onchange = mode;
document.querySelectorAll("[data-mode]").forEach(
  (b) =>
    (b.onclick = () => {
      $("mode").value = b.dataset.mode;
      mode();
      if (
        ["Browser", "Task"].includes(b.dataset.mode) &&
        state.access !== "Computer"
      )
        error("Select Computer in the upper right to enable this action.");
      ($("start").hidden ? $("prompt") : $("start")).focus();
    }),
);
$("web").onclick = () => {
  $("query").hidden = !$("query").hidden;
  if (!$("query").hidden) $("query").focus();
};
$("send").onclick = () => {
  if (busy) return follow.follow(false);
  if (!$("prompt").value.trim()) return $("prompt").focus();
  if (!$("query").hidden && !$("query").value.trim())
    return error("Enter a public query.");
  invoke("send", {
    measureReply: showTiming,
    mode: $("mode").value,
    routingMode: $("routingMode").value,
    prompt: $("prompt").value,
    query: $("query").hidden ? "" : $("query").value.trim(),
    start: $("start").value.trim(),
  });
};
invoke("state");
