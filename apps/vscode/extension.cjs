const vscode = require("vscode");
const { authorize, ask, makeConnection } = require("./client.cjs");
const routines = require("./routines.cjs");
const tasks = require("./tasks.cjs");
const ui = vscode.window;
const { commands } = require("./package.json").contributes;
const icons = [
  "plug",
  "comment-discussion",
  "code",
  "diff",
  "record",
  "play",
  "trash",
  "run-all",
  "history",
  "trash",
  "sign-out",
];
const secret = "nexusProject";
const show = async (content) =>
  ui.showTextDocument(
    await vscode.workspace.openTextDocument({ language: "plaintext", content }),
    { preview: false },
  );
async function browserTask(visible, run) {
  const { chromium } = require("playwright-core");
  const browser = await chromium.launch({
    headless: !visible,
    channel: "msedge",
  });
  try {
    return await run(browser);
  } finally {
    await browser.close();
  }
}
async function connect(context, suggested) {
  const url = await ui.showInputBox({
    title: "Connect a published Nexus project",
    prompt: "Paste the API base URL from Publish",
    value: suggested,
    placeHolder: "https://server/agents/my-project/v1",
    ignoreFocusOut: true,
  });
  if (!url) return;
  const key = await ui.showInputBox({
    title: "Project access key",
    password: true,
    ignoreFocusOut: true,
    prompt: "Enter a key for " + require("./client.cjs").projectUrl(url),
  });
  if (!key) return;
  const connection = makeConnection(url, key);
  const info = await authorize(connection);
  await context.secrets.store(secret, JSON.stringify(connection));
  ui.showInformationMessage(
    "Connected to " +
      info.name +
      ". Enabled desktop skills: " +
      (info.capabilities.desktopSkills.join(", ") || "none"),
  );
  return connection;
}
async function editorTask(id, connection) {
  const editor = ui.activeTextEditor;
  const range = editor?.selection,
    doc = editor?.document,
    version = doc?.version;
  const selection = id === "ask" ? "" : doc?.getText(range);
  if (id !== "ask" && (!selection || range.isEmpty))
    throw Error("Select the code to review first.");
  if (selection.length > 12000) throw Error("Select up to 12,000 characters.");
  const edit = id === "edit";
  const prompt = await ui.showInputBox({
    title:
      id === "ask"
        ? "Ask Nexus"
        : edit
          ? "What should change?"
          : "Explain this selection",
    value:
      id === "explain" ? "Explain this code and point out any problems." : "",
    prompt:
      "Send " +
      (selection
        ? selection.length + " selected characters and your request"
        : "only this question") +
      " to " +
      connection.url,
    ignoreFocusOut: true,
  });
  if (!prompt?.trim()) return;
  const result = await ui.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "Asking Nexus",
      cancellable: true,
    },
    async (_, token) => {
      const ctl = new AbortController();
      token.onCancellationRequested(() => ctl.abort());
      return ask(connection, prompt, selection, edit, ctl.signal);
    },
  );
  if (!edit) return show(result);
  const replacement = result.replace(/^```[^\n]*\n([\s\S]*?)\n```\s*$/, "$1");
  if (!replacement.trim() || doc.isClosed || doc.version !== version)
    throw Error(
      "Empty proposal or document changed. Request a fresh proposal.",
    );
  const before = await vscode.workspace.openTextDocument({
    language: doc.languageId,
    content: selection,
  });
  const after = await vscode.workspace.openTextDocument({
    language: doc.languageId,
    content: replacement,
  });
  const afterVersion = after.version;
  await vscode.commands.executeCommand(
    "vscode.diff",
    before.uri,
    after.uri,
    "Nexus · Selected code ↔ Proposal",
  );
  if (
    (await ui.showInformationMessage(
      "Review the diff before replacing the original selection.",
      "Apply to selection",
    )) !== "Apply to selection"
  )
    return;
  await authorize(connection, "vscode");
  if (
    doc.isClosed ||
    doc.version !== version ||
    doc.getText(range) !== selection ||
    after.isClosed ||
    after.version !== afterVersion
  )
    throw Error("The original or preview changed. Request a new proposal.");
  const change = new vscode.WorkspaceEdit();
  change.replace(doc.uri, range, replacement);
  if (!(await vscode.workspace.applyEdit(change)))
    throw Error("Editor declined the change.");
  await ui.showTextDocument(doc);
}
async function browserCommand(id, context, connection, named) {
  const storage = "read:" + connection.url;
  const list = context.globalState.get(storage, []);
  if (id === "teach") {
    await authorize(connection, "browser_read");
    const raw = await ui.showInputBox({
      title: "Teach a reading routine",
      prompt: "Public HTTPS page, no sign-in. Opens a separate Edge window.",
      placeHolder: "https://example.org/",
    });
    if (!raw) return;
    const url = routines.pageUrl(raw);
    const routine = await browserTask(true, async (browser) => {
      const page = await routines.openPage(browser, url);
      await routines.teach(page);
      const result = await ui.showInformationMessage(
        "Alt-click up to 12 text elements in Edge. Come back here when ready.",
        { modal: true },
        "Finish",
      );
      if (result !== "Finish") return;
      const steps = routines.validate(
        await page.evaluate(() => window.__nexusReadingSteps),
      );
      const values = await routines.read(page, { url, steps });
      const detail = values
        .map((v, i) => i + 1 + ". " + v.slice(0, 75) + "\n" + steps[i])
        .join("\n\n");
      if (
        (await ui.showInformationMessage(
          "Save these reading steps for " + url + "?",
          { modal: true, detail },
          "Save steps",
        )) !== "Save steps"
      )
        return;
      const name = await ui.showInputBox({
        title: "Name the routine",
        value: new URL(url).hostname,
      });
      if (name?.trim()) return { name: name.trim(), url, steps };
    });
    if (routine) await context.globalState.update(storage, [...list, routine]);
    return;
  }
  if (!list.length)
    throw Error("Teach a browser routine for this project first.");
  const choice = named
    ? { index: list.indexOf(named) }
    : await ui.showQuickPick(
        list.map((item, index) => ({
          label: item.name,
          description: item.url,
          index,
        })),
        {
          title: id === "remove" ? "Delete routine" : "Run a read-only routine",
        },
      );
  if (!choice) return;
  const routine = list[choice.index];
  if (id === "remove") {
    if (
      (await ui.showWarningMessage(
        "Delete " + routine.name + "?",
        { modal: true },
        "Delete",
      )) === "Delete"
    )
      await context.globalState.update(
        storage,
        list.filter((_, i) => i !== choice.index),
      );
    return;
  }
  await authorize(connection, "browser_read");
  if (
    (await ui.showInformationMessage(
      "Read " + routine.url + "?",
      { modal: true, detail: routines.validate(routine.steps).join("\n") },
      "Run",
    )) !== "Run"
  )
    return;
  const results = await browserTask(false, async (browser) =>
    routines.read(await routines.openPage(browser, routine.url), routine),
  );
  await show(
    [routine.name, routine.url, new Date().toISOString(), ...results].join(
      "\n\n",
    ),
  );
}
async function taskCommand(id, context, connection, request) {
  const storage = "tasks:" + connection.url;
  const saved = context.globalState.get(storage, []);
  const matching = (list, name) =>
    list.find((item) => item.name.toLowerCase() === name.toLowerCase());
  let task, name;
  if (id === "task") {
    task =
      request ??
      (await ui.showInputBox({
        title: "What should Nexus do on this PC?",
        prompt:
          "Open a Windows app, visit a public page, follow a link, read text or run a named routine.",
        placeHolder:
          "Open Calculator then open https://example.org and read the page",
      }));
    if (!task) return;
    const parsed = tasks.parseTask(task);
    if (parsed.saved) {
      const entry = matching(saved, parsed.saved);
      if (!entry) {
        const routine = matching(
          context.globalState.get("read:" + connection.url, []),
          parsed.saved,
        );
        if (routine)
          return browserCommand("replay", context, connection, routine);
        throw Error(
          "No saved automation with this name in the connected project.",
        );
      }
      ({ task, name } = entry);
    }
  } else {
    if (!saved.length)
      throw Error("Use Nexus: Do Task and choose Run and save first.");
    const choice = await ui.showQuickPick(
      saved.map((entry) => ({
        label: entry.name,
        description: entry.task,
        entry,
      })),
      {
        title:
          id === "forget" ? "Delete saved automation" : "Run saved automation",
      },
    );
    if (!choice) return;
    ({ task, name } = choice.entry);
    if (id === "forget") {
      if (
        (await ui.showWarningMessage(
          "Delete " + name + "?",
          { modal: true },
          "Delete",
        )) === "Delete"
      )
        await context.globalState.update(
          storage,
          saved.filter((item) => item.name !== name),
        );
      return;
    }
  }
  const { steps, skills } = tasks.parseTask(task);
  if (!steps) throw Error("Choose a concrete task.");
  const detail =
    connection.url +
    "\n\n" +
    steps
      .map(({ type, value }, i) => i + 1 + ". " + type + " " + value)
      .join("\n") +
    "\n\nResults stay on this PC. Only save public URLs and non-sensitive text.";
  const action = await ui.showInformationMessage(
    name ? "Run " + name + "?" : "Run these steps on this PC?",
    { modal: true, detail },
    "Run",
    ...(name ? [] : ["Run and save"]),
  );
  if (!action) return;
  if (action === "Run and save") {
    const answer = await ui.showInputBox({
      title: "Name this automation",
      placeHolder: "Morning check",
    });
    if (!answer?.trim()) return;
    name = tasks.literal(answer);
    if (
      matching(saved, name) ||
      matching(context.globalState.get("read:" + connection.url, []), name)
    )
      throw Error("That name is already in use.");
  }
  const info = await authorize(connection);
  for (const skill of skills)
    if (!info.capabilities.desktopSkills.includes(skill))
      throw Error(
        "Enable " +
          (skill === "desktop_apps" ? "Windows apps" : "Browser routines") +
          " in project skills and publish again.",
      );
  const execute = async (browser) =>
    tasks.perform(steps, {
      visit: (url) => routines.openPage(browser, url),
      progress: (message) => ui.setStatusBarMessage("Nexus · " + message, 2500),
    });
  const result = skills.includes("browser_read")
    ? await browserTask(true, async (browser) => {
        const report = await execute(browser);
        if (steps.at(-1).type === "visit" || steps.at(-1).type === "follow")
          await ui.showInformationMessage(
            "Page opened in isolated Edge. Finish to close it.",
            { modal: true },
            "Finish",
          );
        return report;
      })
    : await execute();
  if (action === "Run and save")
    await context.globalState.update(storage, [...saved, { task, name }]);
  await show(
    [
      name || "Nexus task",
      new Date().toLocaleString(),
      ...result,
      ...(action === "Run and save"
        ? ["Saved. Say or type: Run automation " + name]
        : []),
    ].join("\n\n"),
  );
}
exports.activate = (context) => {
  const refresh = new vscode.EventEmitter();
  context.subscriptions.push(
    refresh,
    ui.registerTreeDataProvider("nexus.home", {
      onDidChangeTreeData: refresh.event,
      getTreeItem: (item) => item,
      async getChildren() {
        const stored = await context.secrets.get(secret);
        return commands.flatMap(({ title, command }, i) => {
          if (!stored && i !== 0) return [];
          const item = new vscode.TreeItem(
            i === 0 && stored ? "Change project" : title,
          );
          item.command = { command, title };
          item.iconPath = new vscode.ThemeIcon(icons[i]);
          if (i === 0 && stored)
            item.description = new URL(JSON.parse(stored).url).pathname.split(
              "/",
            )[2];
          return [item];
        });
      },
    }),
  );
  let busy = false;
  async function dispatch({ id, task, url }) {
    if (busy)
      return ui.showInformationMessage("Finish the current Nexus task first.");
    busy = true;
    try {
      if (!vscode.workspace.isTrusted)
        throw Error("Nexus requires a trusted workspace.");
      if (id === "disconnect") {
        await context.secrets.delete(secret);
        return;
      }
      const raw = await context.secrets.get(secret);
      if (id === "connect") return void (await connect(context, url));
      let connection = raw && JSON.parse(raw);
      if (!connection || (url && connection.url !== url)) {
        connection = await connect(context, url);
        if (!connection) return;
        if (url && connection.url !== url)
          throw Error("Use the same published project for this task.");
      }
      if (["task", "saved", "forget"].includes(id))
        return await taskCommand(id, context, connection, task);
      if (["ask", "explain", "edit"].includes(id))
        await editorTask(id, connection);
      else await browserCommand(id, context, connection);
    } catch (error) {
      ui.showErrorMessage("Nexus · " + error.message);
    } finally {
      busy = false;
      refresh.fire();
    }
  }
  context.subscriptions.push(
    ui.registerUriHandler({
      async handleUri(uri) {
        try {
          await dispatch(tasks.decodeLink(uri));
        } catch (error) {
          ui.showErrorMessage("Nexus · " + error.message);
        }
      },
    }),
  );
  for (const { command } of commands) {
    context.subscriptions.push(
      vscode.commands.registerCommand(command, () =>
        dispatch({ id: command.slice(6) }),
      ),
    );
  }
};
