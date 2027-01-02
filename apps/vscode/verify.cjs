const { spawn, execFile } = require("node:child_process");
const path = require("node:path");
const { stripVTControlCharacters } = require("node:util");
const { snapshot } = require("./builder.cjs");

function summarize(output, root) {
  return stripVTControlCharacters(output)
    .replaceAll(root, "<project>")
    .replace(
      /^.*(?:password|secret|token|authorization|api[_-]?key|bearer|credential|private key|:\/\/\S+:\S+@).*$/gim,
      "[redacted]",
    )
    .replace(/\b[\w-]{36,}\b/g, "[redacted]")
    .trim()
    .slice(-2000);
}
async function verify({
  root,
  script,
  confirm,
  signal,
  progress,
  validate,
  optional,
}) {
  if (!["test", "build"].includes(script)) throw Error("Unsupported check");
  const source = await snapshot(root, "package.json");
  const scripts = JSON.parse(source || "{}").scripts;
  if (!scripts?.[script]) {
    if (optional) return;
    throw Error("No npm " + script + " script in this folder.");
  }
  const commands = ["pre" + script, script, "post" + script]
    .filter((s) => scripts[s])
    .map((s) => s + " — " + scripts[s]);
  if (
    !(await confirm(
      "Run npm run " + script + "?",
      [
        root,
        ...commands,
        "This runs project code with your user permissions. Only run code you trust.",
      ].join("\n\n"),
      "Run",
    ))
  )
    return;
  await validate();
  signal.throwIfAborted();
  if (source !== (await snapshot(root, "package.json")))
    throw Error("Project scripts changed. Review them again.");
  progress("Running npm run " + script + "…");
  const windows = process.platform === "win32";
  const sys = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
  const result = await new Promise((resolve, reject) => {
    const child = spawn(
      windows ? path.join(sys, "cmd.exe") : "npm",
      windows ? ["/d", "/c", "npm.cmd run " + script] : ["run", script],
      {
        cwd: root,
        windowsHide: true,
        detached: !windows,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, CI: "true", NO_COLOR: "1" },
      },
    );
    let output = "",
      stopped = false;
    const read = (chunk) => {
      output = (output + chunk).slice(-8192);
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    const stop = () => {
      if (stopped || !child.pid || child.exitCode !== null) return;
      stopped = true;
      if (windows)
        execFile(
          path.join(sys, "taskkill.exe"),
          ["/pid", String(child.pid), "/t", "/f"],
          { windowsHide: true },
          (err) => {
            if (err) child.kill();
          },
        );
      else
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill();
        }
    };
    const timer = setTimeout(stop, 90000);
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
    child.once("error", reject);
    child.once("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      const state = signal.aborted
        ? "stopped"
        : stopped
          ? "timed out"
          : code === 0
            ? "passed"
            : code === null
              ? "interrupted"
              : "failed (exit " + code + ")";
      resolve({
        status: "npm run " + script + " · " + state,
        failed: !stopped && code !== null && code !== 0,
        output: summarize(output, root),
      });
    });
  });
  return result;
}
module.exports = { verify, summarize };
