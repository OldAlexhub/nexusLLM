const $ = (id) => document.getElementById(id);
const dragType = "application/x-nexus-chat";
function button(label, click, cls) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.onclick = click;
  if (cls) b.className = cls;
  return b;
}
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute(
    "d",
    name === "pin"
      ? "m14 3 7 7-3 1-4 4-1 4-8-8 4-1 4-4 1-3ZM9 15l-6 6"
      : "M3 7V5a1 1 0 0 1 1-1h5l3 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 2h18",
  );
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.append(path);
  return svg;
}
export function localLibrary(invoke) {
  const modal = $("organize"),
    search = $("search");
  let state, edit;
  const change = (data) => invoke("library", data);
  function dialog(kind, type, item = {}, groupId = item.groupId) {
    const title = item.name || item.title;
    const isName = ["create", "rename"].includes(kind);
    edit = { kind, type, id: item.id };
    $("library-error").hidden = true;
    $("organize-title").textContent = {
      options: title,
      create: "New project",
      rename: "Rename " + type,
      move: "Move to project",
      remove: "Remove project?",
    }[kind];
    $("name-label").hidden = !isName;
    $("item-name").value = title || "";
    $("item-name").required = isName;
    $("save-library").hidden = kind === "options";
    $("save-library").textContent =
      {
        create: "Create project",
        rename: "Save name",
        move: "Move chat",
        remove: "Remove project",
      }[kind] || "";
    $("destination-label").hidden = kind !== "move";
    $("destination").replaceChildren(
      new Option("No project", ""),
      new Option("New project…", "new"),
      ...state.groups.map((g) => new Option(g.name, g.id)),
    );
    $("destination").value = groupId ?? (state.groups.length ? "" : "new");
    if (kind === "move") {
      $("item-name").value = "";
      $("destination").onchange = () => {
        const creating = $("destination").value === "new";
        $("name-label").hidden = !creating;
        $("item-name").required = creating;
        $("save-library").textContent = creating
          ? "Create and move"
          : "Move chat";
      };
      $("destination").onchange();
    }
    $("library-hint").textContent =
      kind === "remove"
        ? "All chats will be kept. Only the local project is removed."
        : kind === "options"
          ? ""
          : "Projects organize chats on this PC. Your connected model, working folder and permissions stay the same.";
    const options = $("library-options");
    options.replaceChildren();
    if (kind === "options") {
      options.append(
        button((item.pinned ? "Unpin " : "Pin ") + type, () =>
          change({ kind: "pin", type, id: item.id }),
        ),
        button("Rename " + type, () => dialog("rename", type, item)),
        type === "project"
          ? button("Remove project", () => dialog("remove", type, item))
          : button("Move to project", () => dialog("move", type, item)),
      );
    }
    if (!modal.open) modal.showModal();
    if (isName) $("item-name").select();
    if (kind === "move") $("destination").focus();
  }
  $("create-group").onclick = () => dialog("create", "project");
  $("cancel-library").onclick = () => modal.close();
  $("library-form").onsubmit = (e) => {
    e.preventDefault();
    if (edit.kind !== "options")
      change({
        ...edit,
        name: $("item-name").value,
        groupId: $("destination").value || null,
      });
  };
  $("toggle-sidebar").onclick = () => {
    const closed = $("app").classList.toggle("sidebar-closed");
    $("toggle-sidebar").setAttribute("aria-expanded", String(!closed));
    $("toggle-sidebar").setAttribute(
      "aria-label",
      closed ? "Show sidebar" : "Hide sidebar",
    );
  };
  function row(type, item) {
    const project = type === "project",
      title = project ? item.name : item.title;
    const selected = item.id === (project ? state.selected : state.active);
    const line = document.createElement("div");
    line.className = "library-row" + (selected ? " active" : "");
    const open = button(
      "",
      () => invoke(project ? "new" : "thread", item.id),
      "open-item",
    );
    open.title = title;
    open.setAttribute("aria-label", title);
    if (selected) open.setAttribute("aria-current", "true");
    if (project) open.append(icon("folder"));
    const text = document.createElement("span");
    text.textContent = title;
    open.append(text);
    if (item.pinned) open.append(icon("pin"));
    const more = button("•••", () => dialog("options", type, item), "more");
    more.setAttribute("aria-label", "Options for " + title);
    line.append(open, more);
    if (project) {
      line.ondragover = (e) => {
        if (e.dataTransfer.types.includes(dragType)) {
          e.preventDefault();
          line.classList.add("drop");
        }
      };
      line.ondragleave = () => line.classList.remove("drop");
      line.ondrop = (e) => {
        e.preventDefault();
        line.classList.remove("drop");
        const chat = state.threads.find(
          (t) => t.id === e.dataTransfer.getData(dragType),
        );
        if (chat && chat.groupId !== item.id)
          dialog("move", "chat", chat, item.id);
      };
    } else {
      line.draggable = true;
      line.ondragstart = (e) => e.dataTransfer.setData(dragType, item.id);
    }
    return line;
  }
  function draw() {
    const q = search.value.trim().toLowerCase();
    const match = (text) => text.toLowerCase().includes(q);
    const active = state.groups.find((g) => g.id === state.selected);
    $("title").textContent = [
      active?.name,
      state.threads.find((t) => t.id === state.active)?.title || "New chat",
    ]
      .filter(Boolean)
      .join("  /  ");
    $("welcome-title").textContent = active?.name || "What are we building?";
    $("groups").replaceChildren(
      ...state.groups
        .filter((g) => match(g.name))
        .map((g) => row("project", g)),
    );
    const list = $("threads");
    list.replaceChildren();
    if (active)
      list.append(
        button("All chats", () => invoke("new"), "all-chats"),
        button(
          "＋  New chat in " + active.name,
          () => invoke("new", active.id),
          "in-project",
        ),
      );
    const results = state.threads.filter(
      (t) => (q || !active || t.groupId === active.id) && match(t.title),
    );
    for (const pinned of [true, false]) {
      const chats = results.filter((t) => !!t.pinned === pinned);
      if (!chats.length) continue;
      const h = document.createElement("h4");
      h.textContent = pinned
        ? "Pinned"
        : q
          ? "Chats"
          : active
            ? "Project chats"
            : "Recent";
      list.append(h, ...chats.map((t) => row("chat", t)));
    }
    if (!results.length) {
      const hint = document.createElement("p");
      hint.className = "small";
      hint.textContent = q
        ? "No matching chats"
        : active
          ? "Start a chat in this project."
          : "Your chats will appear here.";
      list.append(hint);
    }
  }
  search.oninput = draw;
  return (s, action, error) => {
    state = s;
    if (action === "library" && modal.open) {
      if (error) {
        $("library-error").textContent = error;
        $("library-error").hidden = false;
      } else modal.close();
    }
    if (
      !error &&
      ["thread", "new", "library", "login", "choose"].includes(action)
    )
      search.value = "";
    if (s.project) draw();
    else {
      search.value = "";
      $("groups").replaceChildren();
      $("threads").replaceChildren();
    }
  };
}
