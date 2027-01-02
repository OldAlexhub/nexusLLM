const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  safeStorage,
  shell,
  session,
} = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const { randomUUID } = require("node:crypto");
const { execFile } = require("node:child_process");
const core = (name) =>
  require(
    path.join(__dirname, app.isPackaged ? "core" : "../vscode", name + ".cjs"),
  );
const agent = core("agent"),
  { makeConnection, authorize, projectUrl } = core("client");
const { Work, pending, accept } = core("work");
const {
    respond,
    describe,
    appendTurn,
    recordUsage,
    displayTurns,
    buildHistory,
    continuingProject,
  } = core("conversation"),
  { snapshot } = core("builder");
const tasks = core("tasks"),
  { browse } = core("browser-agent");
const localFiles = core("files");
const { inspect } = core("context");
const updates = require("./updates.cjs");
const { editLibrary, groupId, summarize } = require("./library.cjs");
const entry =
  pathToFileURL(path.join(__dirname, "index.html")).href +
  (app.isPackaged ? "?packaged" : "");
let win,
  connection,
  root,
  access = "Review",
  threads = [],
  groups = [],
  selected = null,
  notes = [],
  active,
  plan,
  job,
  work,
  storage,
  attached = [],
  candidates = [];
const drafts = new WeakMap();
const version = require("./package.json").version;
app.setAppUserModelId("com.oldalexhub.nexus.workspace");
let availableUpdate, staged, checking;
function clearStaged() {
  checking?.abort();
  if (staged) fs.rmSync(staged.file, { force: true });
  staged = undefined;
}
function installOnExit() {
  if (!app.isPackaged || !staged || staged.account !== connection) return;
  const { file, release } = staged;
  updates.verifyRelease(release);
  const stat = fs.lstatSync(file);
  if (
    !stat.isFile() ||
    stat.size !== release.bytes ||
    !updates.newer(release.version, version)
  )
    return;
  if (
    require("node:crypto")
      .createHash("sha256")
      .update(fs.readFileSync(file))
      .digest("hex") !== release.sha256
  )
    return;
  const installer = require("node:child_process").spawn(
    file,
    ["/S", "/currentuser", "--updated"],
    { windowsHide: true, detached: true, stdio: "ignore" },
  );
  installer.on("error", () => {});
  installer.unref();
}
async function checkUpdates(signal) {
  const account = connection;
  if (!account) return;
  const release = await updates.check(
    projectUrl(account.url),
    account.key,
    version,
    signal,
  );
  if (connection !== account || win.isDestroyed()) return;
  availableUpdate = release?.version;
  win.webContents.send("progress", {
    update: availableUpdate || null,
    staged: !!release && staged?.release.sha256 === release.sha256,
  });
  return release;
}
async function autoCheck() {
  if (!app.isPackaged || !connection || job || checking || win.isDestroyed())
    return;
  const account = connection,
    ctrl = (checking = new AbortController());
  try {
    const release = await checkUpdates(ctrl.signal);
    if (!release || staged?.release.sha256 === release.sha256) return;
    const folder = path.join(app.getPath("userData"), "updates");
    fs.mkdirSync(folder, { recursive: true });
    const file = await updates.download(
      projectUrl(account.url),
      account.key,
      release,
      folder,
      ctrl.signal,
      () => {},
    );
    if (account !== connection || win.isDestroyed() || ctrl.signal.aborted) {
      fs.rmSync(file, { force: true });
      return;
    }
    if (staged) fs.rmSync(staged.file, { force: true });
    staged = { file, release, account };
    win.webContents.send("progress", { update: release.version, staged: true });
  } catch {
    /* Offline and older servers remain usable. Retry on the next check. */
  } finally {
    checking = undefined;
  }
}
async function installUpdate(signal) {
  progress("Checking for updates…");
  const release = await checkUpdates(signal);
  if (!release) {
    await dialog.showMessageBox(win, {
      message: "Nexus is up to date",
      detail: "Installed version " + version,
    });
    return;
  }
  if (!app.isPackaged)
    throw Error("Install updates from the packaged desktop app.");
  if (
    !(await confirm(
      "Update Nexus AI Workspace to " + release.version + "?",
      "Download " +
        (release.bytes / 1048576).toFixed(1) +
        " MB from " +
        new URL(connection.url).origin +
        ". Nexus will verify the release signature and file, then close and start Windows setup. This installer has no Windows publisher signature. Saved chats stay. Unsent text and unfinished drafts will be lost.",
      "Update",
    ))
  )
    return;
  clearStaged();
  const file = await updates.download(
    projectUrl(connection.url),
    connection.key,
    release,
    app.getPath("temp"),
    signal,
    progress,
  );
  signal.throwIfAborted();
  const result = await shell.openPath(file);
  if (result)
    throw Error("Windows could not start the verified installer. " + result);
  app.quit();
}
let activityTurn;
function progress(text) {
  if (activityTurn && typeof text === "string") {
    const step = text.replace(/ · \d+ characters$/, "").slice(0, 180);
    if (step && activityTurn.steps?.at(-1) !== step)
      activityTurn.steps = [...(activityTurn.steps || []).slice(-17), step];
  }
  if (!win.isDestroyed()) win.webContents.send("progress", text);
}
function save(snapshot = { groups, threads }) {
  if (!connection) return;
  if (!safeStorage.isEncryptionAvailable())
    throw Error("Windows secure storage is unavailable.");
  const tmp = storage + ".tmp";
  fs.writeFileSync(
    tmp,
    safeStorage.encryptString(
      JSON.stringify({
        connection,
        groups: snapshot.groups,
        threads: snapshot.threads,
        notes,
      }),
    ),
  );
  fs.renameSync(tmp, storage);
}
function current() {
  return threads.find((t) => t.id === active);
}
function state() {
  return {
    version,
    availableUpdate,
    updateReady: !!staged,
    access,
    root,
    project: connection ? new URL(connection.url).pathname.split("/")[2] : "",
    choices: candidates.map((c) => new URL(c.url).pathname.split("/")[2]),
    active,
    selected,
    ...summarize(groups, threads),
    turns: displayTurns(current()?.turns || []),
    attachments: attached.map((a) => a.name),
    changes: plan?.changes.map((c) => ({
      ...agent.lineCounts(c),
      name: c.name,
      before: c.before,
      after: c.after,
    })),
  };
}
async function confirm(title, detail, button = "Allow") {
  const result = await dialog.showMessageBox(win, {
    type: "question",
    message: title,
    detail,
    buttons: ["Cancel", button],
    defaultId: 0,
    cancelId: 0,
  });
  return result.response === 1;
}
async function selectFolder(keepChat = false) {
  const result = await dialog.showOpenDialog(win, {
    title: "Choose a project folder",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled) throw Error("Choose a folder when you’re ready.");
  root = await agent.workspaceRoot(result.filePaths[0]);
  access = "Review";
  attached = [];
  if (!keepChat) active = undefined;
}
async function connect(candidate) {
  await authorize(candidate, "vscode");
  if (!safeStorage.isEncryptionAvailable())
    throw Error("Windows secure storage is unavailable.");
  if (connection?.url !== candidate.url || connection?.key !== candidate.key) {
    threads = [];
    groups = [];
    selected = null;
    notes = [];
    clearStaged();
    connection = candidate;
    active = undefined;
    attached = [];
    access = "Review";
  }
  candidates = [];
  save();
  setTimeout(autoCheck, 1000);
}
async function login({ url, key }) {
  const target = new URL(url.trim());
  if (target.search || target.hash || target.username || target.password)
    throw Error("Use the published project URL without credentials.");
  const secret = key.trim().replace(/^Bearer\s+/i, "");
  if (!secret || !/^[!-~]+$/.test(secret))
    throw Error("Paste your project key.");
  if (/^\/(?:v1\/?)?$/.test(target.pathname)) {
    const probe = makeConnection(target.origin + "/agents/check/v1", secret);
    const response = await fetch(target.origin + "/v1/models", {
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + probe.key },
    });
    if (!response.ok)
      throw Error("Unable to load published projects. Check your URL and key.");
    candidates = (await response.json()).data
      .filter(
        (m) => m.nexus?.type === "specialist" && /^[a-z0-9-]+$/.test(m.id),
      )
      .map((m) =>
        makeConnection(target.origin + "/agents/" + m.id + "/v1", secret),
      );
    if (!candidates.length)
      throw Error(
        "No published projects are available to this key. Publish a project with VS Code enabled.",
      );
    if (candidates.length === 1) await connect(candidates[0]);
  } else await connect(makeConnection(url, secret));
}
async function attach() {
  const pick = await dialog.showOpenDialog(win, {
    properties: ["openFile", "multiSelections"],
    defaultPath: root,
  });
  if (pick.canceled) return;
  for (const filename of pick.filePaths) {
    const name = path.basename(filename);
    if (
      attached.length >= 6 ||
      /^(?:\.|secrets|credentials|id_)|\.(?:key|pem|pfx)$/i.test(name)
    )
      throw Error("Choose up to six non-sensitive files.");
    const stat = await fs.promises.lstat(filename);
    if (
      root &&
      stat.isFile() &&
      stat.size > 20000 &&
      /\.(csv|tsv)$/i.test(name)
    ) {
      if (stat.size > 64 * 1024 * 1024)
        throw Error("Choose a CSV or TSV up to 64 MiB.");
      const localCsv = path.relative(root, filename);
      await localFiles.inspect(root, localCsv);
      attached.push({ name, localCsv });
      continue;
    }
    if (!stat.isFile() || stat.size > 2097152)
      throw Error("Choose files under 2 MiB.");
    const bytes = await fs.promises.readFile(filename);
    if (/\.(?:png|jpe?g|webp)$/i.test(name)) {
      if (attached.some((a) => a.format))
        throw Error("Attach one image at a time.");
      attached.push({
        name,
        format: path
          .extname(name)
          .slice(1)
          .toLowerCase()
          .replace(/^jpg$/, "jpeg"),
        base64: bytes.toString("base64"),
      });
    } else {
      const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (
        bytes.includes(0) ||
        attached.reduce(
          (n, a) => n + (a.content?.length || 0),
          content.length,
        ) > 20000
      )
        throw Error("Choose UTF-8 files totaling up to 20,000 characters.");
      const local = root
        ? path.relative(root, filename).split(path.sep).join("/")
        : "";
      const editable =
        local &&
        !local.startsWith("..") &&
        !path.isAbsolute(local) &&
        (await snapshot(root, local)) === content;
      attached.push({ name: editable ? local : name, content, editable });
    }
  }
}
function requireComputer() {
  if (access !== "Computer")
    throw Error("Choose Computer access for this action.");
}
async function task(prompt, signal) {
  requireComputer();
  const { steps, skills } = tasks.parseTask(prompt);
  if (!steps)
    throw Error("Enter a sequence such as Open Calculator then open Notepad.");
  const info = await authorize(connection, "vscode", signal);
  for (const skill of skills)
    if (!info.capabilities.desktopSkills.includes(skill))
      throw Error("Enable " + skill + " in the published project.");
  if (
    !(await confirm(
      "Run these steps on this PC?",
      steps.map((s) => s.type + " " + s.value).join("\n"),
      "Run",
    ))
  )
    throw Error("Canceled.");
  signal.throwIfAborted();
  const b = skills.includes("browser_read")
    ? await require("playwright-core").chromium.launch({
        channel: "msedge",
        headless: false,
      })
    : undefined;
  try {
    return (
      await tasks.perform(steps, {
        progress: (text) => {
          signal.throwIfAborted();
          progress(text);
        },
        visit: (url) => core("routines").openPage(b, url),
      })
    ).join("\n");
  } finally {
    await b?.close();
  }
}
async function send(data, signal, previous) {
  const prompt = data.prompt?.trim();
  if (/^\/assignment\b/i.test(prompt || "")) {
    if (previous || access === "Read only")
      throw Error("Choose Review access for this assignment.");
    const text = await core("client").assignmentControl(
      connection,
      prompt,
      confirm,
      signal,
    );
    await dialog.showMessageBox(win, { message: text });
    return;
  }
  if (/^\/pair\b/i.test(prompt || "")) {
    if (previous || access === "Read only")
      throw Error("Choose Review access for this assignment.");
    if (!root) await selectFolder(true);
    const text = await core("client").pairInventory(
      connection,
      prompt,
      "desktop",
      root,
      confirm,
      signal,
    );
    await dialog.showMessageBox(win, { message: text });
    return;
  }
  if (
    !prompt ||
    prompt.length > 12000 ||
    !["Agent", "Build", "Chat", "Browser", "Task", "Files"].includes(data.mode)
  )
    throw Error("Enter a request up to 12,000 characters.");
  const { mode, action, goal, start } = localFiles.resolveRequest(
    data,
    continuingProject(current(), root),
    attached.length,
    { attachments: attached, prior: current()?.turns.at(-1) },
  );
  if (action?.type !== "data" && attached.some((a) => a.localCsv))
    throw Error(
      "Use a local ranking request for a large table, or detach it before using the model.",
    );
  if (action && action.type !== "data" && (attached.length || data.query))
    throw Error("Remove attachments and turn off Web for local file actions.");
  const script = !previous && agent.localScript(data.mode, prompt);
  if (script && !attached.length && !data.query)
    return runScript(script, signal);
  if (access === "Read only" && !action && mode !== "Chat")
    throw Error(
      "Select Review or Workspace to build, or Computer to run tasks.",
    );
  if (mode === "Browser" || mode === "Task") {
    requireComputer();
    if (attached.length || data.query)
      throw Error("Remove attachments and web research first.");
  }
  if (mode === "Build" && !root) {
    if (previous)
      throw Error("Choose a project folder before sending this follow-up.");
    await selectFolder();
  }
  const t = current() || { id: randomUUID(), groupId: selected, turns: [] };
  active = t.id;
  threads = [t, ...threads.filter((x) => x !== t)];
  const history = buildHistory(t, root);
  const turn = {
    prompt,
    mode,
    requestedMode: data.mode,
    routingMode: data.routingMode,
    answer: "",
    query: data.query,
    local: !!action || mode === "Task",
    names: attached.map((a) => a.name),
  };
  const routedConnection = {
    ...connection,
    routingMode: turn.routingMode,
    onProgress: progress,
    compact: t.compact,
    onUsage: (usage) => recordUsage(turn, usage),
    onExecution: (x) => {
      turn.execution = x;
      turn.routingNotice = false;
    },
    onRoutingUnavailable: () => {
      turn.routingNotice = true;
    },
  };
  accept(turn, previous);
  appendTurn(t, turn);
  activityTurn = turn;
  try {
    if (action) {
      if (action.type === "data")
        work = new Work(turn, signal, (value) => progress({ work: value }));
      if (action.type !== "help" && access !== "Read only" && !root)
        await selectFolder(true);
      await localFiles.localAction(action, turn, {
        connection,
        signal,
        root,
        access,
        confirm,
        progress,
        prior: history.at(-1),
      });
    } else if (mode === "Task") turn.answer = await task(prompt, signal);
    else if (mode === "Browser") {
      Object.assign(
        turn,
        await browse(routedConnection, {
          goal: goal || prompt,
          start,
          signal,
          progress,
          confirm: (url) =>
            confirm(
              "Open a separate Edge session?",
              url +
                "\nPublic page excerpts will go to your project model. Up to five actions on this site.",
              "Browse",
            ),
          approveClick: (url, label) =>
            confirm("Click this control?", url + "\n" + label, "Click"),
          launch: () =>
            require("playwright-core").chromium.launch({
              channel: "msedge",
              headless: false,
            }),
        }),
      );
    } else {
      work = new Work(turn, signal, (value) => progress({ work: value }));
      const files = [],
        context = [];
      for (const a of attached) {
        if (a.format) {
          progress("Reading image…");
          context.push({
            name: a.name,
            description: await describe(routedConnection, a, prompt, signal),
          });
        } else if (mode === "Build" && a.editable)
          files.push({ path: a.name, content: a.content });
        else context.push({ name: a.name, content: a.content });
      }
      const gathered =
        data.mode === "Agent" &&
        access !== "Read only" &&
        !attached.length &&
        !data.query
          ? await inspect(connection, {
              mode,
              root,
              prompt,
              history,
              signal,
              progress,
              confirm,
            })
          : [];
      if (gathered.length) {
        turn.names = gathered.map((f) => f.path);
        if (mode === "Build") files.push(...gathered);
        else context.push(...gathered);
      }
      const input = await respond(routedConnection, {
        measureReply: data.measureReply === true,
        turn,
        prompt,
        history,
        context,
        signal,
        progress,
        notes,
        saveNotes: (next) => {
          const previousNotes = notes;
          notes = next;
          try {
            save();
          } catch (err) {
            notes = previousNotes;
            throw err;
          }
        },
        emit: (delta) => progress({ delta }),
      });
      if (mode === "Build") {
        const checkpoint = drafts.get(t) || {};
        drafts.set(t, checkpoint);
        const draft = await work.draft(agent.prepare, routedConnection, {
          prompt: input,
          userPrompt: prompt,
          confirmRead: (names) =>
            confirm(
              "Include current files in this build?",
              [
                root,
                ...names,
                "",
                "Send these saved files to " +
                  connection.url +
                  " for this build. You will review the changes before saving.",
              ].join("\n"),
              "Include files",
            ),
          files,
          root,
          signal,
          history,
          progress,
          checkpoint,
        });
        signal.throwIfAborted();
        if (!gathered.length && agent.canWrite(draft, access, history))
          Object.assign(
            turn,
            await agent.commit(connection, draft, { root, signal, progress }),
          );
        else {
          plan = draft;
          turn.answer = "Review the files below.\n" + draft.summary;
          turn.local = true;
        }
        drafts.delete(t);
      }
    }
    attached = [];
  } catch (e) {
    turn.failed = true;
    turn.answer = signal.aborted ? "Stopped." : e.message;
    if (drafts.has(t) && mode === "Build") {
      turn.retry = true;
      turn.query = data.query;
      turn.answer +=
        "\n" +
        (drafts.get(t).output?.length || 0) +
        " files staged for this session.";
    }
  } finally {
    work = undefined;
    activityTurn = undefined;
  }
  save();
  return signal.aborted ? undefined : pending(turn);
}
async function runScript(script, signal) {
  requireComputer();
  if (!root || !["build", "test"].includes(script))
    throw Error("Choose a project folder.");
  const json = await snapshot(root, "package.json");
  const scripts = JSON.parse(json || "{}").scripts;
  if (!scripts?.[script])
    throw Error("No npm " + script + " script in this folder.");
  const cmds = ["pre" + script, script, "post" + script]
    .filter((s) => scripts[s])
    .map((s) => s + " — " + scripts[s]);
  if (
    !(await confirm(
      "Run npm run " + script + "?",
      [
        root,
        ...cmds,
        "This runs local project code with your Windows user permissions.",
      ].join("\n\n"),
      "Run",
    ))
  )
    return;
  await authorize(connection, "vscode", signal);
  if (json !== (await snapshot(root, "package.json")))
    throw Error("Project scripts changed.");
  const result = await new Promise((resolve) => {
    const child = execFile(
      path.join(process.env.SystemRoot, "System32", "cmd.exe"),
      ["/d", "/c", "npm.cmd run " + script],
      { cwd: root, windowsHide: true, timeout: 300000, maxBuffer: 1024 * 1024 },
      (err, out, stderr) =>
        resolve(
          (err ? "Failed: " + err.message : "Passed") +
            "\n" +
            (out + stderr).slice(-3200),
        ),
    );
    signal.addEventListener(
      "abort",
      () => {
        if (child.pid && child.exitCode === null)
          execFile(
            path.join(process.env.SystemRoot, "System32", "taskkill.exe"),
            ["/PID", String(child.pid), "/T", "/F"],
            { windowsHide: true },
            () => {},
          );
      },
      { once: true },
    );
  });
  const t = current() || { id: randomUUID(), groupId: selected, turns: [] };
  active = t.id;
  t.turns.push({
    prompt: "npm run " + script,
    mode: "Local",
    answer: result,
    local: true,
  });
  threads = [t, ...threads.filter((x) => x !== t)];
  save();
}
async function handle(action, data, signal) {
  if (action === "state") return;
  if (action === "login" && !connection) return login(data);
  if (action === "choose" && !connection && candidates[data])
    return connect(candidates[data]);
  if (!connection) throw Error("Connect to your published project.");
  if (plan && action !== "discard" && action !== "apply")
    throw Error("Review or discard the proposed files first.");
  switch (action) {
    case "update":
      return installUpdate(signal);
    case "logout":
      if (
        !(await confirm(
          "Disconnect this project?",
          "This removes the desktop app’s stored key and local chats.",
          "Disconnect",
        ))
      )
        return;
      fs.rmSync(storage, { force: true });
      clearStaged();
      connection = root = active = undefined;
      availableUpdate = undefined;
      threads = [];
      groups = [];
      selected = null;
      notes = [];
      attached = [];
      access = "Review";
      return;
    case "folder":
      return selectFolder();
    case "access":
      if (!["Read only", "Review", "Workspace", "Computer"].includes(data))
        throw Error("Invalid level.");
      if (["Workspace", "Computer"].includes(data)) {
        if (!root) await selectFolder();
        if (
          !(await confirm(
            "Enable " + data + " access?",
            root +
              "\n\nSave new source files and update unchanged Nexus-created files automatically." +
              (data === "Computer"
                ? " Also allow reviewed app launches, browser tasks and npm build/test."
                : ""),
            "Enable",
          ))
        )
          return;
      }
      access = data;
      return;
    case "library": {
      const next = editLibrary({ groups, threads, selected }, data);
      save(next);
      ({ groups, threads, selected } = next);
      if (data.kind === "create") {
        active = undefined;
        attached = [];
      } else if (active) selected = current()?.groupId ?? null;
      return;
    }
    case "new":
      selected = groupId(groups, data);
      active = undefined;
      attached = [];
      return;
    case "thread":
      active = threads.find((t) => t.id === data)?.id;
      selected = current()?.groupId ?? null;
      attached = [];
      return;
    case "attach":
      return attach();
    case "detach":
      attached.splice(data, 1);
      return;
    case "send": {
      let next = await send(data, signal);
      while (next && !signal.aborted) {
        progress({ snapshot: state() });
        next = await send(next, signal, next.previous);
      }
      return;
    }
    case "apply":
      if (!plan || access === "Read only") throw Error("No applicable change.");
      if (
        !(await confirm(
          "Write files?",
          [root, ...plan.changes.map((f) => f.name)].join("\n"),
          "Apply",
        ))
      )
        return;
      Object.assign(
        current().turns.at(-1),
        await agent.commit(connection, plan, { root, signal, progress }),
      );
      plan = undefined;
      save();
      return;
    case "discard":
      plan = undefined;
      current().turns.at(-1).answer = "Discarded.";
      save();
      return;
    case "show":
      if (!root) throw Error("Choose a folder first.");
      return shell.showItemInFolder(root);
    case "reveal": {
      const turn = current()?.turns[data.turn];
      const name =
        data.workbook === true ? turn?.workbook : turn?.matches?.[data.index];
      if (!root || !name || turn.folder !== root || access === "Read only")
        throw Error("Select the original folder with Review access or higher.");
      const { file } = await localFiles.inspect(root, name);
      return shell.showItemInFolder(file);
    }
    case "source": {
      const url = current()?.turns[data.turn]?.sources?.[data.index]?.url;
      if (url && new URL(url).protocol === "https:")
        await shell.openExternal(url);
      return;
    }
    case "run":
      return runScript(data, signal);
    default:
      throw Error("Unknown action.");
  }
}
app.whenReady().then(() => {
  storage = path.join(app.getPath("userData"), "workspace.bin");
  if (fs.existsSync(storage)) {
    try {
      ({
        connection,
        threads,
        groups = [],
        notes = [],
      } = JSON.parse(safeStorage.decryptString(fs.readFileSync(storage))));
      active = threads[0]?.id;
      selected = current()?.groupId ?? null;
    } catch {
      dialog.showErrorBox(
        "Nexus",
        "Unable to read local data. Sign in to a project again.",
      );
    }
  }
  session.defaultSession.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false),
  );
  win = new BrowserWindow({
    icon: path.join(__dirname, "icon.png"),
    width: 1110,
    height: 780,
    minWidth: 760,
    minHeight: 590,
    backgroundColor: "#111519",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  ipcMain.handle("workspace", async (event, action, data) => {
    if (
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      event.senderFrame.url !== entry
    )
      throw Error("Unknown window.");
    if (action === "follow") {
      try {
        if (!work)
          throw Error("The request finished. Send your message when ready.");
        return { restore: work.follow(data) };
      } catch (e) {
        return { error: e.message };
      }
    }
    if (action === "stop") {
      job?.abort();
      return;
    }
    if (job) throw Error("Finish the current action first.");
    job = new AbortController();
    try {
      await handle(action, data, job.signal);
      return { state: state() };
    } catch (e) {
      return { state: state(), error: e.message };
    } finally {
      job = undefined;
    }
  });
  win.loadURL(entry);
  win.webContents.once("did-finish-load", autoCheck);
  setInterval(autoCheck, 15 * 60 * 1000).unref();
});
app.on("window-all-closed", () => {
  job?.abort();
  checking?.abort();
  try {
    installOnExit();
  } catch {
    /* Leave the current version intact. */
  }
  app.quit();
});
