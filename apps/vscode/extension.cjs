const vscode = require("vscode");
const { authorize, ask, makeConnection } = require("./client.cjs");
const routines = require("./routines.cjs");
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
async function connect(context) {
  const url = await ui.showInputBox({
    title: "Connect a published Nexus project",
    prompt: "Paste the API base URL from Publish",
    placeHolder: "https://server/agents/my-project/v1",
    ignoreFocusOut: true,
  });
  if (!url) return;
  const key = await ui.showInputBox({
    title: "Project access key",
    password: true,
    ignoreFocusOut: true,
    prompt: "Use a key limited to this project",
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
async function browserCommand(id, context, connection) {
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
  const choice = await ui.showQuickPick(
    list.map((item, index) => ({
      label: item.name,
      description: item.url,
      index,
    })),
    { title: id === "remove" ? "Delete routine" : "Run a read-only routine" },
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
  for (const { command } of commands) {
    context.subscriptions.push(
      vscode.commands.registerCommand(command, async () => {
        if (busy)
          return ui.showInformationMessage(
            "Finish the current Nexus task first.",
          );
        busy = true;
        try {
          const id = command.slice(6);
          if (id === "disconnect") {
            await context.secrets.delete(secret);
            return;
          }
          const raw = await context.secrets.get(secret);
          if (id === "connect" || !raw) return await connect(context);
          const connection = JSON.parse(raw);
          if (["ask", "explain", "edit"].includes(id))
            await editorTask(id, connection);
          else await browserCommand(id, context, connection);
        } catch (error) {
          ui.showErrorMessage("Nexus · " + error.message);
        } finally {
          busy = false;
          refresh.fire();
        }
      }),
    );
  }
};
