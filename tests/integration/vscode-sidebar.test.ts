import { it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import { chromium } from "@playwright/test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
const load = createRequire(
  new URL("../../apps/vscode/extension.cjs", import.meta.url),
);
const { register } = load("./panel.cjs");
const { navigate } = load("./browser-agent.cjs");
it("runs a full sidebar request with a text attachment and applies reviewed files only", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-sidebar-"));
  const viteEntry =
    '<main id="root"></main><script type="module" src="/src/main.jsx"></script>';
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: 330, height: 715 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const requests: any[] = [];
  let holdPlan = false;
  let releaseCss: (() => void) | undefined;
  const waitForCss = new Promise<void>((resolve) => {
    releaseCss = resolve;
  });
  const comparisons: string[][] = [];
  let readPreview: (uri: string) => string;
  const key = "fake-project-key";
  const memory = new Map<string, unknown>();
  memory.set("chat:fixture", [
    {
      id: "old",
      turns: [
        {
          prompt: "build me the funniest calculator using javascript",
          mode: "Build",
          failed: true,
          answer: "Project output limit reached. Try a smaller change.",
        },
      ],
    },
  ]);
  let receive: any,
    provider: any,
    connected = false;
  const view: any = {
    onDidDispose: () => {},
    webview: {
      onDidReceiveMessage: (fn: any) => {
        receive = fn;
      },
      postMessage: (m: unknown) =>
        page.evaluate((data) => window.postMessage(data, "*"), m),
    },
  };
  const ctx = {
    secrets: {
      get: async () =>
        connected
          ? JSON.stringify({
              user: "fixture",
              url: "https://server.example.org/agents/developer/v1",
              key,
            })
          : undefined,
    },
    subscriptions: [],
    workspaceState: {
      get: (k: string, d: unknown) => memory.get(k) ?? d,
      update: (k: string, v: unknown) => memory.set(k, v),
    },
  };
  const vscode = {
    Uri: { from: ({ path }: { path: string }) => path },
    commands: {
      executeCommand: (id: string, left: string, right: string) => {
        if (id === "vscode.diff")
          comparisons.push([readPreview(left), readPreview(right)]);
      },
    },
    workspace: {
      registerTextDocumentContentProvider: (_scheme: string, p: any) => {
        readPreview = p.provideTextDocumentContent;
      },
      textDocuments: [],
      isTrusted: true,
      workspaceFolders: [
        { uri: { scheme: "file", fsPath: root }, name: "Workspace" },
      ],
    },
    window: {
      registerWebviewViewProvider: (_: string, p: any) => {
        provider = p;
      },
      showWarningMessage: vi.fn(async (_title, _opts, button) => button),
    },
  };
  const panel = register(ctx, vscode, {
    dispatch: async () => {
      connected = true;
      await panel.sync();
    },
  });
  provider.resolveWebviewView(view);
  vi.stubGlobal("fetch", async (url: string, options: any) => {
    if (url.endsWith("/info"))
      return Response.json({
        version: 1,
        capabilities: { desktopSkills: ["vscode"] },
      });
    const body = JSON.parse(options.body);
    requests.push(body);
    if (holdPlan && body.response_format?.json_schema.schema.properties.paths) {
      holdPlan = false;
      return new Promise<Response>((_, reject) => {
        options.signal.addEventListener(
          "abort",
          () => reject(options.signal.reason),
          { once: true },
        );
      });
    }
    if (body.nexus_skill) {
      return Response.json({
        nexus: {
          skill: "research",
          citations: [
            { url: "https://example.com/doc", title: "Documentation" },
          ],
        },
        choices: [{ message: { content: "Confirmed by a source [1]" } }],
      });
    }
    const calculator = body.messages
      .at(-1)
      .content.includes("using reactjs with vite please build me a calculator");
    const css =
      calculator &&
      body.messages.at(-1).content.includes("Write only style.css");
    if (css) await waitForCss;
    const content = body.response_format
      ? JSON.stringify(
          body.response_format.json_schema.schema.properties.paths
            ? {
                summary: "Done",
                paths: calculator
                  ? ["index.html", "package.json", "src/main.jsx", "style.css"]
                  : ["index.html"],
              }
            : {
                content: css
                  ? "body {\n color: red;\n}\n"
                  : calculator &&
                      body.messages
                        .at(-1)
                        .content.includes("Write only package.json")
                    ? JSON.stringify({
                        scripts: { dev: "vite", build: "vite build" },
                        dependencies: {
                          vite: "*",
                          react: "*",
                          "react-dom": "*",
                        },
                      })
                    : calculator &&
                        body.messages
                          .at(-1)
                          .content.includes("Write only src/main.jsx")
                      ? "import React from 'react'; import {createRoot} from 'react-dom/client'; import '../style.css'; createRoot(document.getElementById('root')).render(<main>result</main>);"
                      : calculator
                        ? viteEntry
                        : body.messages.at(-1).content.includes("add the sun")
                          ? "<main>Earth and Sun</main>"
                          : body.messages.at(-1).content.includes("3d earth")
                            ? "<main>Earth</main>"
                            : "<main>result</main>",
              },
        )
      : "Answer <img src=x> ✓";
    return new Response(
      "data: " +
        JSON.stringify({
          choices: [{ delta: { content }, finish_reason: "stop" }],
        }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  try {
    await page.exposeFunction("sendToHost", (m: unknown) => receive(m));
    await page.addInitScript(
      "window.acquireVsCodeApi=()=>({postMessage:window.sendToHost})",
    );
    await page.route("**/*", (route) =>
      route.fulfill({ contentType: "text/html", body: view.webview.html }),
    );
    await page.goto("https://sidebar.invalid/");
    page.setDefaultTimeout(4000);
    await page.click("#start");
    await page.getByRole("button", { name: "Retry build" }).click();
    await page.waitForSelector(".reply:has-text('Saved in')");
    expect(requests[0].messages.at(-1).content).toContain(
      "funniest calculator",
    );
    expect(await readFile(join(root, "index.html"), "utf8")).toBe(
      "<main>result</main>",
    );
    await rm(join(root, "index.html"));
    requests.length = 0;
    await page.click("#new");
    await page.waitForSelector("#build");
    if (process.env.NXLLM_CAPTURE_CHAT)
      await page.screenshot({ path: ".nxllm-dev/nexus-sidebar.png" });
    await page.setInputFiles("#picker", {
      name: "example.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("attachment sample"),
    });
    await page.waitForSelector(".chip");
    await page.fill("#prompt", "Explain the note");
    await page.press("#prompt", "Enter");
    await page.waitForSelector(".reply:has-text('Answer')");
    expect(await page.locator("img").count()).toBe(0);
    expect(requests[0].messages[0].content).toContain("attachment sample");
    expect(await page.content()).not.toContain(key);
    expect(await page.inputValue("#mode")).toBe("Agent");
    await page.selectOption("#access", "Review");
    await page.fill(
      "#prompt",
      "using reactjs with vite please build me a calculator",
    );
    await page.click("#send");
    await page.waitForSelector(
      "#drafts .nx-file:has-text('Writing'):has-text('style.css')",
    );
    expect(await page.locator("#drafts .nx-file").count()).toBe(4);
    expect(await page.locator("#drafts").textContent()).toContain(
      "3/4 checked",
    );
    if (process.env.NXLLM_CAPTURE_CHAT)
      await page.screenshot({ path: ".nxllm-dev/sidebar-drafts.png" });
    await page.click("#drafts .nx-diff");
    await vi.waitFor(() => expect(comparisons).toEqual([["", viteEntry]]));
    expect(await page.locator(".nx-saved").count()).toBe(0);
    await expect(readFile(join(root, "index.html"))).rejects.toThrow();
    releaseCss!();
    await page.waitForSelector("#proposal .file");
    expect(await page.locator("#proposal > .nx-counts").textContent()).toBe(
      "+6-0",
    );
    expect(requests[1].messages[0].content).toBe("Explain the note");
    await expect(readFile(join(root, "index.html"))).rejects.toThrow();
    expect(await page.locator("#proposal .primary").textContent()).toBe(
      "Apply and run",
    );
    await page.click("#proposal button:has-text('Apply files')");
    await page.waitForSelector(".reply:has-text('Applied')");
    await page.waitForSelector(".nx-saved");
    expect(await page.locator(".nx-saved summary").textContent()).toContain(
      "Changed 4 files",
    );
    expect(
      await page.locator(".nx-saved summary .nx-counts").textContent(),
    ).toBe("+6-0");
    await page.click(".nx-saved summary");
    if (process.env.NXLLM_CAPTURE_CHAT)
      await page.screenshot({ path: ".nxllm-dev/sidebar-saved.png" });
    await page.locator(".nx-saved .nx-diff").last().click();
    await vi.waitFor(() =>
      expect(comparisons.at(-1)).toEqual(["", "body {\n color: red;\n}\n"]),
    );
    expect(JSON.stringify([...memory.values()])).not.toContain("color: red");
    await rm(join(root, "style.css"));
    expect(await readFile(join(root, "index.html"), "utf8")).toBe(viteEntry);
    expect(await readFile(join(root, "src/main.jsx"), "utf8")).toContain(
      "createRoot",
    );
    await rm(join(root, "src/main.jsx"));
    await rm(join(root, "package.json"));
    await writeFile(join(root, "index.html"), "<main>result</main>");
    await page.selectOption("#access", "Workspace");
    await page.click("#new");
    await page.waitForSelector("#build");
    await page.fill(
      "#prompt",
      "build me the funniest calculator using javascript",
    );
    await page.click("#send");
    await page.waitForSelector(".failed:has-text('unchanged')");
    expect(vscode.window.showWarningMessage).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({
        detail: expect.stringContaining("index.html"),
      }),
      "Include files",
    );
    expect(await readFile(join(root, "index.html"), "utf8")).toBe(
      "<main>result</main>",
    );
    await rm(join(root, "index.html"));
    await page.fill(
      "#prompt",
      "build me the funniest calculator using javascript",
    );
    await page.click("#send");
    await page.waitForSelector(".reply:has-text('Saved in')");
    expect(await readFile(join(root, "index.html"), "utf8")).toBe(
      "<main>result</main>",
    );
    expect(JSON.stringify([...memory.values()])).not.toContain(
      "attachment sample",
    );
    await writeFile(
      join(root, "index.html"),
      "<main>manually edited calculator</main>",
    );
    requests.length = 0;
    vscode.window.showWarningMessage.mockClear();
    await page.fill(
      "#prompt",
      "ok delete this project, and build me a html, css and javascript 3d earth in the galaxy that i can control",
    );
    await page.click("#send");
    await page.waitForSelector("#proposal .file");
    expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
    expect(JSON.stringify(requests)).not.toContain("calculator");
    expect(await readFile(join(root, "index.html"), "utf8")).toContain(
      "manually edited",
    );
    await page.click("#proposal .primary");
    await page.waitForSelector(".reply:has-text('Applied')");
    expect(await readFile(join(root, "index.html"), "utf8")).toBe(
      "<main>Earth</main>",
    );
    await page.fill("#prompt", "Hello, who built you ?");
    await page.press("#prompt", "Enter");
    await page.waitForSelector(".reply:has-text('Old Alex Hub')");
    expect(await page.locator(".reply").last().innerText()).not.toContain(
      "Mohamed Gad",
    );
    const beforeIntro = requests.length;
    await page.fill(
      "#prompt",
      "Hello, what is your name and what do you do best, and who developed you?",
    );
    await page.press("#prompt", "Enter");
    await page.waitForSelector(".reply:has-text('explaining complex topics')");
    const intro = await page.locator(".reply").last().innerText();
    expect(intro).toMatch(/Nexus.*Old Alex Hub, LLC.*code/);
    expect(intro).not.toMatch(/Qwen|Alibaba|Mohamed Gad|base model/i);
    expect(requests).toHaveLength(beforeIntro);
    await page.fill("#prompt", "Search the web who is Mohamed Gad");
    await page.press("#prompt", "Enter");
    await page.waitForSelector(".source:has-text('Documentation')");
    expect(requests.at(-1).nexus_skill.input.query).toBe("who is Mohamed Gad");
    expect(JSON.stringify(requests.at(-1))).not.toContain("Earth");
    holdPlan = true;
    await page.fill(
      "#prompt",
      "the earth is not showing, it looks like a void",
    );
    await page.press("#prompt", "Enter");
    await page.waitForSelector("#status:has-text('Planning project')");
    await page.fill("#prompt", "Discard this");
    await page.click("#queue");
    await page.click("#queued [aria-label='Remove from queue']");
    await page.fill("#prompt", "Explain the lighting");
    await page.press("#prompt", "Control+Shift+Enter");
    await page.waitForSelector(
      "#queued button:has-text('Explain the lighting')",
    );
    await page.fill("#prompt", "maybe add the sun");
    await page.press("#prompt", "Enter");
    await page.fill("#prompt", "my unsent draft");
    await page.waitForFunction(
      () =>
        document.querySelector(".request:last-of-type") ||
        [...document.querySelectorAll(".request")].at(-1)?.textContent ===
          "Explain the lighting",
    );
    await page.waitForSelector("#send[aria-label='Send']");
    expect(await page.inputValue("#prompt")).toBe("my unsent draft");
    expect(await page.locator(".reply").last().innerText()).toContain("Answer");
    expect(await readFile(join(root, "index.html"), "utf8")).toBe(
      "<main>Earth and Sun</main>",
    );
    expect(requests.at(-1).nexus_editor).toBe("ask");
    expect(JSON.stringify(requests)).not.toContain("Discard this");
    expect(await page.locator(".failed:has-text('Stopped')").count()).toBe(0);
    holdPlan = true;
    await page.fill("#prompt", "Fix the lighting");
    await page.press("#prompt", "Enter");
    await page.waitForSelector("#status:has-text('Planning project')");
    await page.fill("#prompt", "A paused question");
    await page.click("#queue");
    await page.waitForSelector("#queued button");
    await page.click("#stop");
    await page.waitForSelector(".failed:has-text('Stopped')");
    await page.click("button:has-text('Paused')");
    expect(await page.inputValue("#prompt")).toBe("A paused question");
    expect(JSON.stringify(requests)).not.toContain("A paused question");
    await page.click("#new");
    await page.waitForSelector("#build");
    expect(await page.locator("#history option").count()).toBe(4);
    await page.fill("#prompt", "who owns old alex ?");
    await page.press("#prompt", "Enter");
    await page.waitForSelector(".reply:has-text('Mohamed Gad')");
    await page.fill("#prompt", "Who owns Example Holdings?");
    await page.press("#prompt", "Enter");
    await page.waitForSelector(".source:has-text('Documentation')");
    expect(requests.at(-1).nexus_skill.input.query).toBe(
      "Example Holdings owner official",
    );
    await page.click("#menu");
    expect(await page.getAttribute("#timing", "aria-pressed")).toBe("false");
    await page.click("#timing");
    await page.selectOption("#mode", "Plan");
    await page.fill("#prompt", "Improve the page structure");
    await page.press("#prompt", "Enter");
    await page.waitForSelector("button:has-text('Implement plan')");
    expect(await page.locator(".nexus-activity").last().textContent()).toMatch(
      /First text .* · Reply /,
    );
    expect(requests.at(-1).messages.at(-1).content).toContain("Plan only.");
    await page.click("#new");
    await page.waitForSelector("#build");
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({ scripts: { test: "node check.cjs" } }),
    );
    await writeFile(
      join(root, "check.cjs"),
      "if(!require('node:fs').readFileSync('index.html','utf8').includes('result')) {console.error('Missing result');process.exitCode=1;}",
    );
    await page.fill("#prompt", "Run tests and fix failures");
    await page.press("#prompt", "Enter");
    await page.waitForSelector("#proposal .file", { timeout: 15000 });
    expect(await readFile(join(root, "index.html"), "utf8")).toContain(
      "Earth and Sun",
    );
    expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        detail: expect.stringContaining("Missing result"),
      }),
      "Share and repair",
    );
    await page.click("#proposal .primary");
    await page.waitForSelector("summary:has-text('npm run test · passed')", {
      timeout: 15000,
    });
    expect(await readFile(join(root, "index.html"), "utf8")).toContain(
      "result",
    );
    // The active editor resolves an otherwise ambiguous pair of tables.
    // Neither an analysis nor the export should start a model request.
    const beforeLocal = requests.length;
    const table = join(root, "Chart data.csv");
    await writeFile(
      table,
      "Content,Video title,Views\nx,Example,21\ny,Other,29\nx,Example,18\n",
    );
    await writeFile(join(root, "Totals.csv"), "Title,Views\nWrong,120");
    Object.assign(vscode.window, {
      activeTextEditor: {
        document: { uri: { scheme: "file", fsPath: table } },
      },
    });
    await page.selectOption("#mode", "Agent");
    await page.fill(
      "#prompt",
      "analyze this data please and give me the top 10 views videos",
    );
    await page.press("#prompt", "Enter");
    await page.waitForSelector(".ranking:has-text('Example [x] — 39')", {
      timeout: 5000,
    });
    await page.fill("#prompt", "give me the analyzed data in a new excel file");
    await page.press("#prompt", "Enter");
    await page.waitForSelector("button:has-text('Show workbook')", {
      timeout: 5000,
    });
    expect(
      (await readFile(join(root, "Chart data - Top 2.xlsx")))
        .subarray(0, 2)
        .toString(),
    ).toBe("PK");
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        scripts: { dev: "vite" },
        devDependencies: { vite: "*" },
      }),
    );
    await page.fill("#prompt", "how to run this code ?");
    await page.press("#prompt", "Enter");
    await page.waitForSelector("#preview button:has-text('Run project')", {
      timeout: 5000,
    });
    expect(await page.locator(".reply").last().innerText()).toContain(
      "npm run dev",
    );
    expect(requests.length).toBe(beforeLocal);
    await page.evaluate(() => {
      const sample = document.createElement("div");
      sample.id = "fold-test";
      document.body.prepend(sample);
      (window as any).nexusReply.render(
        sample,
        [
          "---",
          "### Steps to Set Up the Project",
          "**Install Vite**",
          "### src/App.jsx",
          "\x60\x60\x60jsx",
          "1",
          "2",
          "3",
          "4",
          "5",
          "6",
          "\x60\x60\x60",
        ].join("\n"),
      );
      (window as any).nexusReply.activity(sample, {
        steps: ["Compacted context"],
        usage: { input: 41, output: 23 },
      });
    });
    const sample = page.locator("#fold-test");
    expect(await sample.locator("details:not([open])").count()).toBe(3);
    for (const section of ["setup", "code", "activity"])
      await sample
        .locator(".nexus-" + section + " summary")
        .evaluate((el: HTMLElement) => el.click());
    expect(await sample.innerText()).toContain("Install Vite");
    expect(await sample.innerText()).toContain("41 input tokens");
    expect(await sample.locator("pre").textContent()).toContain("5\n6");
    expect(errors).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
    await browser.close();
    await rm(root, { force: true, recursive: true });
  }
});
it("requires click approval to expand a section in Edge and re-reads the result", async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  try {
    const page = await browser.newPage();
    const start = "https://browser.invalid/";
    await page.route("**/*", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<main><details><summary>Pricing</summary>Annual rate $29</details><form><button aria-expanded="false">Pay now</button></form></main>',
      }),
    );
    const approveClick = vi.fn(async () => true);
    const result = await navigate({
      start,
      goal: "Find annual rate",
      signal: AbortSignal.timeout(10000),
      progress: () => {},
      visit: async (url: string) => {
        await page.goto(url);
        return page;
      },
      approveClick,
      choose: async (prompt: string) =>
        prompt.includes("$29")
          ? { action: "finish", answer: "$29" }
          : { action: "click_1" },
    });
    expect(approveClick).toHaveBeenCalledWith(start, "Pricing");
    expect(result.answer).toBe("$29");
    expect(result.sources[0].number).toBe(1);
  } finally {
    await browser.close();
  }
});
