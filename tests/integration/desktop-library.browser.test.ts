import { chromium } from "@playwright/test";
import { expect, it } from "vitest";
import { readFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

// Run the desktop IPC handler and renderer with disposable storage. The
// Electron window, encryption and filesystem are substituted, no live keys.
const dir = resolve("apps/desktop");
const load = createRequire(resolve(dir, "main.cjs"));
function desktop(disk: { saved: string }) {
  let handler: Function;
  const frame = { url: "" };
  const webContents = {
    mainFrame: frame,
    setWindowOpenHandler() {},
    on() {},
    once() {},
  };
  const electron = {
    app: {
      isPackaged: false,
      setAppUserModelId() {},
      on() {},
      getPath: () => dir,
      whenReady: () => ({ then: (start: Function) => start() }),
    },
    BrowserWindow: class {
      webContents = webContents;
      loadURL(url: string) {
        frame.url = url;
      }
    },
    ipcMain: { handle: (_name: string, fn: Function) => (handler = fn) },
    safeStorage: {
      isEncryptionAvailable: () => true,
      decryptString: String,
      encryptString: String,
    },
    session: { defaultSession: { setPermissionRequestHandler() {} } },
  };
  const fs = {
    existsSync: () => true,
    readFileSync: () => disk.saved,
    writeFileSync: (_: string, v: string) => (disk.saved = v),
    renameSync() {},
  };
  runInNewContext(readFileSync(resolve(dir, "main.cjs"), "utf8"), {
    __dirname: dir,
    AbortController,
    setInterval: () => ({ unref() {} }),
    require: (name: string) => {
      if (name === "electron") return electron;
      if (name === "node:fs") return fs;
      if (name.endsWith("files.cjs"))
        return {
          resolveRequest: () => ({ mode: "Access", action: { type: "help" } }),
          localAction: (_: unknown, turn: { answer: string }) => {
            turn.answer = "Test reply";
          },
        };
      if (name.endsWith("agent.cjs")) return { localScript: () => false };
      if (
        name.startsWith("node:") ||
        name.endsWith("work.cjs") ||
        name.endsWith("conversation.cjs") ||
        name === "./library.cjs" ||
        name === "./package.json"
      )
        return load(name);
      return {};
    },
    URL,
    Buffer,
  });
  return (action: string, data?: unknown) =>
    handler({ sender: webContents, senderFrame: frame }, action, data);
}

it("organizes legacy desktop history and persists project and chat pins across startup", async () => {
  const disk = {
    saved: JSON.stringify({
      connection: {
        url: "https://example.org/agents/local/v1",
        key: "fixture",
      },
      threads: Array.from({ length: 24 }, (_, i) => ({
        id: "id" + i,
        turns: [
          { mode: "Chat", prompt: "Plan " + i, answer: "Saved draft " + i },
        ],
      })),
      notes: [],
    }),
  };
  let invoke = desktop(disk);
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1110, height: 780 },
  });
  page.setDefaultTimeout(4000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.exposeFunction("desktopIPC", (action: string, data: unknown) =>
      invoke(action, data),
    );
    await page.addInitScript(
      "window.workspace={invoke:window.desktopIPC,listen(fn){window.progressEvent=fn}}",
    );
    await page.route("**/*", (route) => {
      const file = new URL(route.request().url()).pathname.slice(1);
      if (
        ![
          "desktop/index.html",
          "desktop/workspace.css",
          "desktop/workspace.js",
          "desktop/library.js",
          "vscode/followups.js",
          "vscode/reply.js",
          "vscode/reply.css",
        ].includes(file)
      )
        return route.abort();
      return route.fulfill({ path: resolve("apps", file) });
    });
    await page.goto("https://fixture.invalid/desktop/index.html");
    const timing = page.locator("#timing");
    expect(await timing.getAttribute("aria-pressed")).toBe("false");
    await timing.click();
    expect(await timing.getAttribute("aria-pressed")).toBe("true");
    await timing.click();
    await page.evaluate(() => {
      const emit = (window as any).progressEvent;
      emit({
        work: {
          id: "demo",
          prompt: "",
          steer: true,
          files: [
            { name: "src/main.jsx", stage: "Checked", added: 7, removed: 2 },
            { name: "src/App.jsx", stage: "Writing" },
          ],
        },
      });
      for (const n of [120, 240, 360])
        emit("Writing 2/2 · src/App.jsx · " + n + " characters");
    });
    expect(await page.locator("#drafts .nx-file").count()).toBe(2);
    expect(await page.locator("#drafts summary .nx-counts").textContent()).toBe(
      "+7-2",
    );
    expect(await page.locator("#progress details > div").count()).toBe(1);
    await page.reload();
    await page.waitForSelector("#timing");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const create = async (name: string) => {
      await page.locator("#create-group").click();
      await page.getByLabel("Name", { exact: true }).fill(name);
      await button("Create project").click();
      await button(name).waitFor();
    };
    await create("Design");
    await button("Options for Design").click();
    await button("Pin project").click();
    await create("Travel");
    await button("All chats").click();
    await page.locator("#search").fill("Plan 23");
    await button("Options for Plan 23").click();
    await button("Pin chat").click();
    await page.getByRole("heading", { name: "Pinned" }).waitFor();
    await button("Plan 23").click();
    await page.getByText("Saved draft 23", { exact: true }).waitFor();
    await button("Plan 23").dragTo(button("Design"));
    await button("Move chat").click();
    await page
      .locator(".in-project")
      .filter({ hasText: "New chat in Design" })
      .waitFor();
    await page.getByText("Saved draft 23", { exact: true }).waitFor();
    await button("Options for Plan 23").click();
    await button("Rename chat").click();
    await page.locator("#item-name").fill("Design review");
    await button("Save name").click();
    await button("Design review").waitFor();
    invoke = desktop(disk);
    await page.reload();
    await button("Design review").click();
    await page.getByText("Saved draft 23", { exact: true }).waitFor();
    const { state } = await invoke("state");
    expect(state.threads.length).toBe(24);
    expect(state.groups[0]).toMatchObject({ name: "Design", pinned: true });
    expect(state.threads[0]).toMatchObject({
      title: "Design review",
      pinned: true,
      groupId: state.groups[0].id,
    });
    expect(state.project).toBe("local");
    expect(state.access).toBe("Review");
    expect((await invoke("new", "invalid")).error).toContain(
      "existing project",
    );
    mkdirSync(".nxllm-dev/workspace-ux", { recursive: true });
    await page.screenshot({
      path: ".nxllm-dev/workspace-ux/desktop-library.png",
    });
    await button("Options for Design").click();
    await button("Remove project").click();
    await button("Remove project").click();
    await button("Design").waitFor({ state: "detached" });
    expect(JSON.parse(disk.saved).threads[23]).toMatchObject({
      groupId: null,
      title: "Design review",
      pinned: true,
    });
    await button("Travel").click();
    await page.locator("#prompt").fill("Trip plan");
    await page.locator("#send").click();
    await page.getByText("Test reply", { exact: true }).waitFor();
    const after = JSON.parse(disk.saved);
    expect(after.threads).toHaveLength(25);
    expect(after.threads[0].groupId).toBe(after.groups[0].id);
    expect(after.threads[24]).toMatchObject({
      title: "Design review",
      pinned: true,
    });
    await button("Options for Trip plan").click();
    await button("Move to project").click();
    await page.getByLabel("Destination").selectOption("new");
    await page.locator("#item-name").fill("Trip planning");
    await button("Create and move").click();
    await button("Trip planning").waitFor();
    expect(JSON.parse(disk.saved).threads[0].groupId).toBe(
      JSON.parse(disk.saved).groups[0].id,
    );
    await button("Hide sidebar").click();
    await button("Show sidebar").click();
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}, 30000);
