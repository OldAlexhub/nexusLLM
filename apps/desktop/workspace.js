const $ = (id) => document.getElementById(id),
  api = window.workspace,
  main = document.querySelector("main");
let state = {},
  busy = false;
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
  $("send").disabled = value && !["send", "run"].includes(action);
  $("send").textContent = value ? "Stop ■" : "Send ↑";
}
function mode() {
  const name = $("mode").value;
  $("start").hidden = name !== "Browser";
  $("web").hidden = $("attach").hidden = ["Browser", "Task"].includes(name);
  if ($("web").hidden) $("query").hidden = true;
  $("prompt").placeholder = {
    Agent: "Ask a question or describe a project…",
    Chat: "Ask Nexus…",
    Build: "Describe what to create or change…",
    Browser: "What should I find on the site?",
    Task: "Open Calculator then open Notepad",
  }[name];
}
function render(s) {
  state = s;
  $("app").hidden = !s.project;
  $("login").hidden = !!s.project;
  $("choices").replaceChildren(
    ...s.choices.map((slug, i) =>
      button(slug + " →", () => invoke("choose", i)),
    ),
  );
  if (!s.project) return;
  $("project").textContent = s.project;
  $("access").value = s.access;
  $("scope").textContent = {
    "Read only": "Chat with attachments. No file changes or PC actions.",
    Review: "Review all file changes before writing. PC actions are off.",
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
  $("title").textContent =
    s.threads.find((t) => t.id === s.active)?.title || "New chat";
  $("history").replaceChildren(
    ...s.threads.map((t) =>
      button(
        t.title,
        () => invoke("thread", t.id),
        s.active === t.id ? "active" : "",
      ),
    ),
  );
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
    turn.answer
      .split("\x60\x60\x60")
      .forEach((part, index) =>
        reply.append(
          index % 2 ? el("pre", part) : document.createTextNode(part),
        ),
      );
    messages.append(reply);
    turn.written?.files.forEach((f) =>
      messages.append(el("div", "✓  " + f.name, "file")),
    );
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
    review.append(el("strong", "Proposed changes · " + s.root));
    for (const f of s.changes) {
      const detail = el("details");
      detail.append(
        el("summary", (f.before === null ? "Create " : "Edit ") + f.name),
      );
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
    $("welcome").hidden = true;
    $("live").textContent = data.prompt;
    $("progress").textContent = "Connecting to project…";
    bottom();
  } else if (action === "run")
    $("progress").textContent = "Running npm " + data + " on this PC…";
  try {
    const result = await api.invoke(action, data);
    if (result.error) error(result.error);
    else if (["send", "new", "thread", "logout"].includes(action)) {
      $("prompt").value = $("query").value = $("start").value = "";
      $("query").hidden = true;
      if (action !== "send") $("mode").value = "Agent";
    }
    $("live").textContent = "";
    render(result.state);
  } catch (e) {
    error(e.message);
  } finally {
    lock(false);
    $("progress").textContent = "";
  }
}
api.listen((value) => {
  if (typeof value === "string") $("progress").textContent = value;
  else {
    $("live").textContent = value.text;
    $("progress").textContent = "";
    bottom();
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
for (const name of ["folder", "new", "logout", "attach", "show"])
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
  if (busy) return api.invoke("stop");
  if (!$("prompt").value.trim()) return $("prompt").focus();
  if (!$("query").hidden && !$("query").value.trim())
    return error("Enter a public query.");
  invoke("send", {
    mode: $("mode").value,
    prompt: $("prompt").value,
    query: $("query").hidden ? "" : $("query").value.trim(),
    start: $("start").value.trim(),
  });
};
$("prompt").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!busy) $("send").click();
  }
};
invoke("state");
