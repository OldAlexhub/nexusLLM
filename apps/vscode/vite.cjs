const path = require("node:path");
const net = require("node:net");
const fs = require("node:fs/promises");
const { setTimeout: delay } = require("node:timers/promises");
const { snapshot } = require("./builder.cjs");

function runIntent(prompt) {
  const goal = prompt
    .trim()
    .replace(/[.!?]+$/, "")
    .trim()
    .replace(/^(?:(?:please|now|can you|could you|would you)[, ]+)+/i, "");
  if (
    /^how (?:to|(?:do|can|should) (?:i|we)) (?:run|start|launch|preview|open|test)(?: (?:this|that|my|our|the|it))?(?: (?:project|code|app|site|website|program|locally|in the browser))?$/i.test(
      goal,
    )
  )
    return "help";
  if (/^(?:open|start)$/i.test(goal)) return;
  if (
    /^(?:npm run dev|(?:run|start|launch|preview|open)(?: (?:this|that|my|the|our|it))?(?: (?:vite|dev server|development server|project|code|app|site|website|program))?(?: (?:for me|locally|in (?:the )?browser))?)$/i.test(
      goal,
    )
  )
    return "run";
}
function vitePackage(text) {
  try {
    const pkg = JSON.parse(text);
    if (
      pkg?.scripts?.dev?.trim() === "vite" &&
      (pkg.devDependencies?.vite || pkg.dependencies?.vite)
    )
      return pkg;
  } catch {}
}
function previewPlan(plan, prompt = "") {
  if (
    !plan ||
    plan.issues?.length ||
    /\b(?:do not|don't|never|skip|no|without)\s+(?:run|running|install|installing|launch|launching|starting|preview|executing|start|tests?|checks?)\b/i.test(
      prompt,
    )
  )
    return false;
  return !!vitePackage(
    plan.changes.find((f) => f.name === "package.json")?.after,
  );
}

async function describe(root) {
  const source = await snapshot(root, "package.json");
  const pkg = vitePackage(source);
  if (!pkg) return;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  let install = false;
  for (const name of Object.keys(deps)) {
    if (
      !/^(?:@[\w.-]+\/)?[\w.-]+$/.test(name) ||
      name.split("/").some((p) => p === "." || p === "..")
    )
      throw Error("Review the dependency names in package.json.");
    try {
      await fs.access(path.join(root, "node_modules", name, "package.json"));
    } catch {
      install = true;
    }
  }
  return { source, install };
}
async function loopbackPort() {
  for (const preferred of [5173, 0]) {
    const server = net.createServer();
    const port = await new Promise((resolve, reject) => {
      server.once("error", (e) =>
        preferred && e.code === "EADDRINUSE" ? resolve(null) : reject(e),
      );
      server.listen(preferred, "127.0.0.1", () => {
        const n = server.address().port;
        server.close(() => resolve(n));
      });
    });
    if (port) return port;
  }
}
function createRunner(vscode, changed) {
  let live;
  function stop() {
    const prev = live;
    live = undefined;
    prev?.stop();
  }
  // Use fixed argument lists in a visible VS Code task. Never interpolate
  // model text, a script body or the workspace path into a shell command.
  async function launch(root, port, signal) {
    const args = port
      ? [
          "--ignore-scripts",
          "run",
          "dev",
          "--",
          "--host",
          "127.0.0.1",
          "--port",
          String(port),
          "--strictPort",
        ]
      : ["install", "--ignore-scripts", "--no-audit", "--no-fund"];
    const proc =
      process.platform === "win32"
        ? new vscode.ProcessExecution(
            path.join(
              process.env.SystemRoot || "C:\\Windows",
              "System32",
              "cmd.exe",
            ),
            ["/d", "/c", "npm.cmd", ...args],
            { cwd: root },
          )
        : new vscode.ProcessExecution("npm", args, { cwd: root });
    const task = new vscode.Task(
      { type: "nexus", project: root, action: port ? "dev" : "install" },
      vscode.TaskScope.Workspace,
      port ? "Vite preview" : "Install project dependencies",
      "Nexus",
      proc,
      [],
    );
    task.presentationOptions = {
      reveal: vscode.TaskRevealKind.Always,
      focus: false,
      panel: vscode.TaskPanelKind.Dedicated,
    };
    task.isBackground = !!port;
    let execution, finished, resolve;
    const done = new Promise((r) => {
      resolve = r;
    });
    const subscription = vscode.tasks.onDidEndTaskProcess((event) => {
      if (event.execution !== execution && event.execution.task !== task)
        return;
      finished = true;
      subscription.dispose();
      resolve(event.exitCode);
      if (live?.execution === event.execution) {
        live = undefined;
        changed();
      }
    });
    try {
      signal.throwIfAborted();
      execution = await vscode.tasks.executeTask(task);
    } catch (e) {
      subscription.dispose();
      throw e;
    }
    const end = () => {
      subscription.dispose();
      if (!finished) execution.terminate();
    };
    if (signal.aborted) {
      end();
      signal.throwIfAborted();
    }
    return {
      execution,
      done,
      stop: end,
      get finished() {
        return finished;
      },
    };
  }
  async function start(
    root,
    configuration,
    { progress, validate, signal, installOnly },
  ) {
    const verify = async () => {
      signal.throwIfAborted();
      await validate();
      if ((await snapshot(root, "package.json")) !== configuration.source)
        throw Error(
          "The project scripts changed. Review the saved project before running it.",
        );
    };
    await verify();
    if (live?.root === root && live.source === configuration.source)
      return live.url;
    if (live)
      throw Error("Stop the current preview before starting another project.");
    if (configuration.install) {
      progress("Installing project dependencies…");
      const install = await launch(root, 0, signal);
      const timeout = AbortSignal.timeout(180000);
      const cancel = AbortSignal.any([signal, timeout]);
      try {
        const code = await Promise.race([
          install.done,
          new Promise((_, reject) => {
            const abort = () =>
              reject(
                Error(
                  signal.aborted
                    ? "Stopped."
                    : "Dependency installation timed out.",
                ),
              );
            if (cancel.aborted) abort();
            else cancel.addEventListener("abort", abort, { once: true });
          }),
        ]);
        if (code !== 0)
          throw Error(
            "Dependency installation failed. See the Nexus task terminal.",
          );
      } finally {
        install.stop();
      }
      await verify();
    }
    if (installOnly) return;
    const port = await loopbackPort();
    const url = "http://127.0.0.1:" + port + "/";
    progress("Starting Vite on this computer…");
    const running = await launch(root, port, signal);
    try {
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        signal.throwIfAborted();
        if (running.finished)
          throw Error("Vite exited. See the Nexus task terminal.");
        const ready = await fetch(url + "@vite/client", {
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]),
        })
          .then(async (r) => {
            await r.body?.cancel();
            return (
              r.ok && /javascript/.test(r.headers.get("content-type") || "")
            );
          })
          .catch(() => false);
        if (ready) {
          await verify();
          const page = await fetch(url, {
            redirect: "error",
            signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
          });
          await page.body?.cancel();
          if (
            !page.ok ||
            !/text\/html/.test(page.headers.get("content-type") || "")
          )
            throw Error(
              "Vite started but the home page did not load. Check index.html and the Nexus task terminal.",
            );
          const html = await snapshot(root, "index.html");
          for (const [, src] of (html || "").matchAll(
            /<script\b[^>]*\bsrc=["'](?:\.?\/)?([\w./-]+\.[jt]sx?)["']/gi,
          )) {
            const target = new URL(src, url);
            if (target.origin !== new URL(url).origin) continue;
            const entry = await fetch(target, {
              redirect: "error",
              signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
            });
            await entry.body?.cancel();
            if (
              !entry.ok ||
              !/javascript/.test(entry.headers.get("content-type") || "")
            )
              throw Error(
                "Vite could not load " +
                  src +
                  ". Check the Nexus task terminal.",
              );
          }
          signal.throwIfAborted();
          if (running.finished) break;
          live = {
            root,
            url,
            source: configuration.source,
            stop: running.stop,
            execution: running.execution,
          };
          return url;
        }
        await delay(250, undefined, { signal });
      }
      throw Error("Vite did not become ready. See the Nexus task terminal.");
    } finally {
      if (live?.execution !== running.execution) running.stop();
    }
  }
  return {
    start,
    stop,
    url: (root) => (root && live?.root === root ? live.url : undefined),
  };
}
module.exports = {
  runIntent,
  vitePackage,
  previewPlan,
  describe,
  createRunner,
};
