const { readFileSync } = require("node:fs");
const { rm, rmdir } = require("node:fs/promises");
const { join, dirname } = require("node:path");
const { tmpdir } = require("node:os");
const { projectUrl } = require("./client.cjs");
const releases = require("./client-release.cjs")(
  readFileSync(join(__dirname, "update-key.pem")),
  true,
);

// Use the editor's VSIX installer. Never reload workspaces, launch a shell,
// or accept a package location or signing key supplied by a project.
function watch(context, vscode, secret, busy) {
  if (
    !context.extension ||
    context.extensionMode !== vscode.ExtensionMode.Production
  )
    return;
  const enabled = () =>
    vscode.workspace.isTrusted &&
    vscode.workspace.getConfiguration("nexus").get("automaticUpdates", true);
  const installed = context.extension.packageJSON.version;
  let active,
    retry,
    stopped = false;
  const key = "nexusInstalledUpdate";
  async function check() {
    if (stopped || active || busy() || !enabled()) return;
    const ctrl = (active = new AbortController());
    let file;
    try {
      const raw = await context.secrets.get(secret);
      if (!raw) return;
      const account = JSON.parse(raw);
      const base = projectUrl(account.url);
      const next = await releases.check(
        base,
        account.key,
        installed,
        ctrl.signal,
      );
      if (
        !next ||
        !releases.newer(next.version, context.globalState.get(key, installed))
      )
        return;
      file = await releases.download(
        base,
        account.key,
        next,
        tmpdir(),
        ctrl.signal,
        () => {},
      );
      if (
        stopped ||
        busy() ||
        !enabled() ||
        ctrl.signal.aborted ||
        raw !== (await context.secrets.get(secret))
      )
        return;
      await vscode.commands.executeCommand(
        "workbench.extensions.installExtension",
        vscode.Uri.file(file),
      );
      await context.globalState.update(key, next.version);
      vscode.window.setStatusBarMessage(
        "Nexus Companion " +
          next.version +
          " installed. Reload the window when convenient.",
        15000,
      );
    } catch (err) {
      if (!ctrl.signal.aborted) console.warn("Nexus update deferred", err.name);
    } finally {
      if (file) {
        await rm(file, { force: true }).catch(() => {});
        await rmdir(dirname(file)).catch(() => {});
      }
      active = undefined;
    }
  }
  const interval = setInterval(check, 15 * 60 * 1000);
  interval.unref?.();
  context.subscriptions.push(
    context.secrets.onDidChange((e) => {
      if (e.key === secret) {
        active?.abort();
        clearTimeout(retry);
        retry = setTimeout(check, 3000);
        retry.unref?.();
      }
    }),
    {
      dispose() {
        stopped = true;
        clearTimeout(retry);
        clearInterval(interval);
        active?.abort();
      },
    },
  );
  void check();
}
module.exports = { watch };
