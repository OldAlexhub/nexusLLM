import { it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Exercise the real VS Code command handlers with an in-memory UI and a fake
// Windows launcher. No external process or desktop permission is needed.
it("reviews, saves and replays a task only under the connected project's current permissions", async () => {
  const load = createRequire(
    new URL("../../apps/vscode/extension.cjs", import.meta.url),
  );
  const tasks = load("./tasks.cjs");
  const launch = vi.fn();
  const store = new Map<string, unknown>();
  const commands = new Map<string, () => Promise<void>>();
  const prompts = [
    "Open Notepad then open Calculator",
    "Morning check",
    "Run automation Morning check",
    "Run automation Morning check",
    "Run automation Morning check",
  ];
  const decisions = ["Run and save", "Run", "Run", undefined];
  const errors: string[] = [];
  const connection = { url: "https://example.org/agents/work/v1" };
  let enabled = true;
  const vscode = {
    EventEmitter: class {
      fire() {}
    },
    commands: {
      registerCommand: (name: string, fn: () => Promise<void>) =>
        commands.set(name, fn),
    },
    workspace: {
      registerTextDocumentContentProvider: vi.fn(),
      isTrusted: true,
      openTextDocument: vi.fn(),
    },
    window: {
      registerWebviewViewProvider: vi.fn(),
      registerUriHandler: vi.fn(),
      showInputBox: async () => prompts.shift(),
      showInformationMessage: async () => decisions.shift(),
      showTextDocument: vi.fn(),
      setStatusBarMessage: vi.fn(),
      showErrorMessage: (s: string) => errors.push(s),
    },
  };
  const extension: any = {};
  runInNewContext(readFileSync(load.resolve("./extension.cjs"), "utf8"), {
    exports: extension,
    require: (name: string) => {
      if (name === "vscode") return vscode;
      if (name === "./client.cjs")
        return {
          authorize: async () => ({
            capabilities: { desktopSkills: enabled ? ["desktop_apps"] : [] },
          }),
        };
      if (name === "./tasks.cjs")
        return {
          ...tasks,
          perform: (steps: unknown, options: object) =>
            tasks.perform(steps, { ...options, start: launch }),
        };
      return load(name);
    },
  });
  extension.activate({
    subscriptions: [],
    secrets: { get: async () => JSON.stringify(connection) },
    globalState: {
      get: (key: string, fallback: unknown) => store.get(key) ?? fallback,
      update: (key: string, v: unknown) => store.set(key, v),
    },
  });
  const run = commands.get("nexus.task")!;
  await run();
  expect(errors).toEqual([]);
  expect(store.get("tasks:" + connection.url)).toEqual([
    { name: "Morning check", task: "Open Notepad then open Calculator" },
  ]);
  await run();
  expect(launch.mock.calls.flat()).toEqual([
    "Notepad",
    "Calculator",
    "Notepad",
    "Calculator",
  ]);
  enabled = false;
  await run();
  expect(errors[0]).toContain("Windows apps");
  enabled = true;
  await run();
  expect(launch).toHaveBeenCalledTimes(4);
});
