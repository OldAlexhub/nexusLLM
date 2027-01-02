const api = acquireVsCodeApi();
const $ = (id) => document.getElementById(id);
const main = document.querySelector("main"),
  nav = document.querySelector("nav"),
  footer = document.querySelector("footer");
const mode = $("mode"),
  promptBox = $("prompt"),
  query = $("query"),
  url = $("url");
let state = {},
  lastReply;
const send = (type, fields = {}) => api.postMessage({ type, ...fields });
const follow = window.nexusFollowups({
  submit: (fields) => send("follow", fields),
  stop: () => send("stop"),
  notice,
});
function node(tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text ?? "";
  if (cls) el.className = cls;
  return el;
}
function button(text, fn, cls) {
  const el = node("button", text, cls);
  el.onclick = fn;
  return el;
}
function notice(text) {
  $("notice").hidden = !text;
  $("notice").textContent = text;
}
function copy(text) {
  const btn = button(
    "Copy",
    async () => {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied";
      } catch {
        notice("Select text and press Ctrl+C to copy.");
      }
    },
    "copy",
  );
  return btn;
}
const liveReply = window.nexusReply.streamView((text) => {
  if (!lastReply) return;
  const stick = main.scrollHeight - main.scrollTop - main.clientHeight < 55;
  window.nexusReply.render(lastReply, text, true);
  if (stick) main.scrollTop = main.scrollHeight;
});
let showTiming = false;
$("timing").onclick = () => {
  showTiming = !showTiming;
  $("timing").setAttribute("aria-pressed", String(showTiming));
  $("timing").textContent = "Response timing · " + (showTiming ? "On" : "Off");
  render(state);
};
function controls() {
  const code = ["Agent", "Chat", "Build", "Plan"].includes(mode.value);
  $("auto").hidden =
    $("web").hidden =
    $("add").hidden =
    $("selection").hidden =
    $("editor").hidden =
      !code;
  url.hidden = mode.value !== "Browser";
  query.hidden = !code || $("web").getAttribute("aria-pressed") !== "true";
  promptBox.placeholder = {
    Agent: "Ask a question or build a project…",
    Chat: "Ask Nexus anything…",
    Plan: "Outline a change without writing files…",
    Build: "Describe the project or change…",
    Browser: "What should I find on this site?",
    Task: "Open Calculator then open Notepad",
  }[mode.value];
  follow.render(state.work, state.stoppable, !!(state.busy || state.files));
  if (state.work) {
    for (const id of ["mode", "add", "web"]) $(id).hidden = true;
  } else mode.hidden = false;
}
function showDrafts(work) {
  const stick = main.scrollHeight - main.scrollTop - main.clientHeight < 55;
  window.nexusReply.buildFiles($("drafts"), work?.files, (index) =>
    send("draftDiff", { id: work.id, index, name: work.files[index].name }),
  );
  if (stick) main.scrollTop = main.scrollHeight;
}
function render(s) {
  const same =
    s.active &&
    s.active === state.active &&
    s.turns.length === state.turns?.length;
  const top = main.scrollTop;
  const stick = !same || main.scrollHeight - top - main.clientHeight < 55;
  const expanded = new Set(
    same
      ? [...$("messages").querySelectorAll("details[open]")].map(
          (d) => d.dataset.fold,
        )
      : [],
  );
  $("timing").disabled = !!s.busy;
  lastReply = null;
  state = s;
  $("project").textContent = s.project || "Nexus";
  $("connect").title = "Nexus " + s.version + " · Change project";
  $("connect").disabled = s.busy;
  $("history").replaceChildren(new Option("History", ""));
  for (const t of s.threads) $("history").add(new Option(t.title, t.id));
  $("history").disabled = !s.threads.length || s.busy;
  for (const id of ["history", "new", "menu"]) $(id).hidden = !s.project;
  $("delete").disabled = !s.active;
  $("setup").hidden = !!s.project;
  $("ideas").hidden = footer.hidden = !s.project;
  $("welcome").hidden = !!s.turns.length;
  $("folder").textContent = s.folder ? "▱ " + s.folder : "Open folder";
  $("folder").title = s.destination || "Choose a destination folder";
  $("access").value = s.access;
  $("access").disabled = s.busy || !!s.files;
  $("scope").textContent = {
    Workspace: "Saves new code automatically",
    Review: "Review every file first",
    "Read only": "Chat and attachments only",
  }[s.access];
  $("messages").replaceChildren();
  s.turns.forEach((t, i) => {
    const req = node("div", t.prompt, "request");
    if (t.names?.length) req.append(node("div", t.names.join(" · "), "small"));
    if (t.query || t.start)
      req.append(node("div", t.query || t.start, "small"));
    const by = node("div", "Nexus", "byline");
    by.append(
      node(
        "span",
        " / " + (t.requestedMode === "Plan" ? "Plan" : t.mode),
        "small",
      ),
    );
    if (t.answer) by.append(copy(t.answer));
    lastReply = node("div", "", t.failed ? "reply failed" : "reply");
    if (t.analysis) lastReply.append(node("div", t.answer, "ranking"));
    else window.nexusReply.render(lastReply, t.answer || "");
    $("messages").append(req, by);
    window.nexusReply.activity($("messages"), t, showTiming);
    $("messages").append(lastReply);
    if (t.workbook)
      $("messages").append(
        button("Show workbook", () => send("workbook", { turn: i }), "primary"),
      );
    if (t.interruption)
      $("messages").append(node("div", t.interruption, "failed"));
    if (
      t.requestedMode === "Plan" &&
      !t.failed &&
      t.answer &&
      i === s.turns.length - 1
    )
      $("messages").append(
        button("Implement plan", () => {
          mode.value = "Agent";
          controls();
          promptBox.value = "Implement the plan above";
          promptBox.focus();
        }),
      );
    for (const check of t.checks || []) {
      const d = node("details", "", "steps");
      d.append(node("summary", check.status), node("pre", check.output));
      $("messages").append(d);
    }
    if (t.preview !== undefined)
      $("messages").append(node("pre", t.preview || "(Empty file)"));
    for (const name of t.matches || []) {
      const b = button(
        name,
        () => {
          if (!follow.restore('Read "' + name + '"')) return;
          mode.value = "Agent";
          controls();
        },
        "source",
      );
      b.title = "Preview in this folder";
      b.disabled = s.busy || t.folder !== s.destination;
      $("messages").append(b);
    }
    if (!s.busy) follow.paused(t, $("messages"));
    if (
      (t.retry || (t.failed && t.mode === "Build")) &&
      i === s.turns.length - 1 &&
      !s.busy
    )
      $("messages").append(
        button(
          t.retry ? "Resume build" : "Retry build",
          () => {
            mode.value = "Build";
            promptBox.value = t.prompt;
            if (t.query) {
              $("web").setAttribute("aria-pressed", "true");
              query.value = t.query;
            }
            controls();
            $("send").click();
          },
          "primary",
        ),
      );
    window.nexusReply.changes(
      $("messages"),
      t.written?.files,
      (index) => send("openFile", { turn: i, index }),
      t.hasDiff &&
        ((index) =>
          send("savedDiff", {
            turn: i,
            index,
            name: t.written.files[index].name,
          })),
    );
    if (t.mode === "Browser" && t.sources?.length)
      $("messages").append(node("div", "Pages visited", "small"));
    if (t.routingNotice)
      $("messages").append(
        node(
          "p",
          "Project defaults used. Enable Adaptive models in Studio, save and publish the project.",
          "small",
        ),
      );
    if (t.execution) {
      const x = t.execution,
        details = node("details", "", "small");
      details.append(
        node(
          "summary",
          "Execution · " + x.category + " · " + x.elapsedMs + " ms",
        ),
        node(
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
      $("messages").append(details);
    }
    t.sources?.forEach((ref, index) => {
      const link = button(
        "[" + ref.number + "] " + (ref.title || ref.url),
        () => send("source", { turn: i, index }),
        "source",
      );
      link.title = ref.url;
      $("messages").append(link);
    });
  });
  $("messages")
    .querySelectorAll("details")
    .forEach((d, i) => {
      d.dataset.fold = d.className + "-" + i;
      if (expanded.has(d.dataset.fold)) d.open = true;
    });
  showDrafts(s.work);
  const review = $("proposal");
  review.hidden = !s.files;
  review.replaceChildren();
  if (s.files) {
    review.append(
      node(
        "strong",
        "Review " +
          s.files.length +
          (s.files.length === 1 ? " file" : " files") +
          " \u00b7 " +
          s.folder +
          "  ",
      ),
      window.nexusReply.totals(s.files),
    );
    s.files.forEach((f, index) => {
      const link = button(
        (f.create ? "+ " : "\u0394 ") + f.name + "  ",
        () => send("preview", { index }),
        "file",
      );
      link.append(window.nexusReply.totals([f]));
      review.append(link);
    });
    if (s.canLaunch)
      review.append(
        button(
          "Apply and run",
          () => send("apply", { launch: true }),
          "primary",
        ),
      );
    review.append(
      button("Apply files", () => send("apply"), s.canLaunch ? "" : "primary"),
      button("Discard", () => send("discard")),
    );
  }
  const preview = $("preview");
  preview.replaceChildren();
  const runnable = s.turns.some(
    (t) => t.vite && (t.folder || t.written?.root) === s.destination,
  );
  preview.hidden =
    s.busy ||
    !!s.files ||
    (!s.previewUrl && (!runnable || s.access === "Read only"));
  if (s.previewUrl)
    preview.append(
      button("Open preview", () => send("openVite"), "primary"),
      button("Stop preview", () => send("stopVite")),
    );
  else if (runnable)
    preview.append(button("Run project", () => send("launchVite"), "primary"));
  $("chips").replaceChildren(
    ...s.attachments.map((a, index) =>
      button(
        (a.editable ? "✎ " : "") + a.name + "  ×",
        () => send("detach", { index }),
        "chip",
      ),
    ),
  );
  window.nexusReply.status($("status"), s.status);
  for (const id of [
    "new",
    "menu",
    "editor",
    "selection",
    "folder",
    "mode",
    "auto",
    "add",
    "web",
  ])
    $(id).disabled = s.busy;
  liveReply.reset(s.busy ? s.turns.at(-1)?.answer || "" : "");
  controls();
  main.scrollTop = stick ? main.scrollHeight : top;
}
window.addEventListener("message", ({ data: m }) => {
  if (m.type === "state") render(m);
  if (m.type === "work") {
    if (state.work?.id === m.value.id) {
      state.work = m.value;
      showDrafts(m.value);
      const request = $("messages")
        .querySelectorAll(".request")
        .item(state.turns.length - 1);
      if (request?.firstChild) request.firstChild.textContent = m.value.prompt;
      controls();
    }
  }
  if (m.type === "restore") follow.restore(m.text);
  if (m.type === "notice") notice(m.text);
  if (m.type === "accepted" || m.type === "reset") {
    if (m.type === "reset") promptBox.value = "";
    else follow.accepted(m.prompt);
    query.value = url.value = "";
    notice("");
    $("web").setAttribute("aria-pressed", "false");
    if (m.type === "reset") mode.value = "Agent";
    controls();
  }
  if (m.type === "progress") {
    window.nexusReply.status($("status"), m.text);
  }
  if (m.type === "delta" && lastReply && state.busy) {
    liveReply.append(m.text);
    window.nexusReply.status($("status"), "");
  }
});
$("connect").onclick = $("start").onclick = () => send("connect");
$("new").onclick = () => send("new");
$("delete").onclick = () => send("delete");
$("history").onchange = (e) => {
  if (e.target.value) send("switch", { id: e.target.value });
};
$("menu").onclick = () => (nav.hidden = !nav.hidden);
document.addEventListener("click", (e) => {
  if (e.target !== $("menu")) nav.hidden = true;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") nav.hidden = true;
});
nav
  .querySelectorAll("[data-command]")
  .forEach(
    (b) => (b.onclick = () => send("command", { id: b.dataset.command })),
  );
nav
  .querySelectorAll("[data-run]")
  .forEach((b) => (b.onclick = () => send("run", { script: b.dataset.run })));
$("notice").onclick = () => notice("");
$("folder").onclick = () => send("folder");
$("editor").onclick = () => send("editor");
$("selection").onclick = () => send("editor", { selection: true });
$("build").onclick = () => {
  mode.value = "Build";
  controls();
  promptBox.focus();
};
$("browse").onclick = () => {
  mode.value = "Browser";
  controls();
  url.focus();
};
$("explain").onclick = () => {
  mode.value = "Chat";
  controls();
  send("editor", { selection: true });
  promptBox.value = "Explain this selection and suggest improvements.";
  promptBox.focus();
};
$("plan").onclick = () => {
  mode.value = "Plan";
  controls();
  promptBox.focus();
};
$("auto").onclick = () => {
  const on = $("auto").getAttribute("aria-pressed") !== "true";
  $("auto").setAttribute("aria-pressed", String(on));
  $("auto").textContent = on ? "Web auto" : "Web off";
};
mode.onchange = controls;
$("access").onchange = () => send("access", { value: $("access").value });
$("web").onclick = () => {
  $("web").setAttribute(
    "aria-pressed",
    $("web").getAttribute("aria-pressed") === "true" ? "false" : "true",
  );
  controls();
  if (!query.hidden) query.focus();
};
$("send").onclick = () => {
  if (state.busy) return follow.follow(false);
  if (!query.hidden && !query.value.trim())
    return notice("Enter a public query for Web.");
  if (!url.hidden && !url.value.trim())
    return notice("Enter a public HTTPS starting page.");
  if (!promptBox.value.trim()) return promptBox.focus();
  send("send", {
    measureReply: showTiming,
    mode: mode.value,
    web: $("auto").getAttribute("aria-pressed") === "true",
    routingMode: $("routingMode").value,
    prompt: promptBox.value,
    query: query.hidden ? "" : query.value.trim(),
    start: url.hidden ? "" : url.value.trim(),
  });
};
async function files(list) {
  if (state.busy || !state.project || $("add").hidden) return;
  for (const file of Array.from(list).slice(0, 6)) {
    try {
      if (file.size > 20000 && /\.(?:csv|tsv)$/i.test(file.name))
        throw Error(
          "Open this CSV or TSV in your project editor or paste its path in the chat. Nexus can rank up to 64 MiB locally without attaching it.",
        );
      if (file.size > 2097152) throw Error("Choose a file up to 2 MiB.");
      const name = file.name || "clipboard.png";
      const format = /^image\/(png|jpeg|webp)$/.exec(file.type)?.[1];
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (format) {
        let raw = "";
        for (let n = 0; n < bytes.length; n += 8192)
          raw += String.fromCharCode(...bytes.subarray(n, n + 8192));
        send("attach", { name, format, base64: btoa(raw) });
      } else {
        if (bytes.length > 80000 || bytes.includes(0))
          throw Error("Choose text, code, PNG, JPEG or WebP.");
        send("attach", {
          name,
          content: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        });
      }
    } catch (e) {
      notice(e.message);
    }
  }
}
$("add").onclick = () => $("picker").click();
$("picker").onchange = (e) => {
  void files(e.target.files);
  e.target.value = "";
};
document.addEventListener("paste", (e) => {
  if (e.clipboardData.files.length) {
    e.preventDefault();
    void files(e.clipboardData.files);
  }
});
document.ondragover = (e) => {
  e.preventDefault();
  document.body.classList.add("dropping");
};
document.ondragleave = () => document.body.classList.remove("dropping");
document.ondrop = (e) => {
  e.preventDefault();
  document.body.classList.remove("dropping");
  if (e.dataTransfer.files.length) void files(e.dataTransfer.files);
  else if (e.dataTransfer.getData("text/plain"))
    promptBox.setRangeText(
      e.dataTransfer.getData("text/plain"),
      promptBox.selectionStart,
      promptBox.selectionEnd,
      "end",
    );
};
send("ready");
