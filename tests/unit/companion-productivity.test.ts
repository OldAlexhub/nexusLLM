import { expect, it, vi, afterEach, beforeEach } from "vitest";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { mkdtemp, realpath, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
const load = createRequire(
  new URL("../../apps/vscode/extension.cjs", import.meta.url),
);
const files = load("./files.cjs"),
  agent = load("./agent.cjs"),
  vite = load("./vite.cjs");
const { buildHistory, appendTurn, continuingProject } =
  load("./conversation.cjs");
const { checkJsx, webCheck } = load("./checks.cjs");
let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "nexus product ")));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});
const signal = new AbortController().signal;
it("compacts on a context rejection without losing the edit target or replaying a write", async () => {
  const target = "export const original = 123;";
  await writeFile(join(root, "lib.ts"), target);
  const prompts: string[] = [];
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (url.endsWith("/info"))
      return Response.json({
        version: 1,
        capabilities: { desktopSkills: ["vscode"] },
      });
    prompts.push(JSON.parse(String(options.body)).messages.at(-1).content);
    if (prompts.length === 2)
      return Response.json(
        {
          error: {
            message: "The conversation is too long for this model's context.",
          },
        },
        { status: 400 },
      );
    const content = JSON.stringify(
      prompts.length === 1
        ? { paths: ["lib.ts"] }
        : { content: "export const original = 456;" },
    );
    return new Response(
      "data: " +
        JSON.stringify({
          choices: [{ delta: { content }, finish_reason: "stop" }],
        }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  const plan = await agent.prepare(
    { url: "https://example.org/agents/test/v1", key: "test", user: "u" },
    {
      root,
      history: [],
      prompt: "Update the exported constant to 456",
      signal,
      files: [
        { path: "lib.ts", content: target },
        { path: "context.ts", content: "const contextOnly=0;" },
      ],
    },
  );
  expect(prompts).toHaveLength(3);
  expect(prompts[1]).toContain("contextOnly");
  expect(prompts[2]).not.toContain("contextOnly");
  expect(prompts[2]).toContain(target);
  expect(plan.changes[0].after).toContain("456");
  expect(await readFile(join(root, "lib.ts"), "utf8")).toBe(target);
});
it("checks JS and TS module syntax and cross-file links without running drafts", async () => {
  const { parseSource, projectIssues } = load("./checks.cjs");
  expect(() => parseSource("main.mjs", "export const value = ;")).toThrow();
  expect(() => parseSource("x.ts", "export const t: number = 2")).not.toThrow();
  const entries = new Map([
    [
      "package.json",
      JSON.stringify({ scripts: { dev: "vite" }, dependencies: { vite: "*" } }),
    ],
    ["index.html", '<script src="/src/main.jsx"></script>'],
    [
      "src/main.jsx",
      "import React from 'react'; import Widget from './Widget'; import './theme.css';",
    ],
    ["src/Widget.jsx", "export const Widget=()=> <div/>;"],
  ]);
  const changes = [...entries.keys()].map((name) => ({ name, before: null }));
  const issues = await projectIssues(entries, changes, async () => false);
  expect(issues.join("\n")).toMatch(/as a module/);
  expect(issues.join("\n")).toMatch(/imports default/);
  expect(issues.join("\n")).toMatch(/theme.css/);
  expect(issues.join("\n")).toMatch(/does not declare/);
  entries.set(
    "index.html",
    '<script type="module" src="/src/main.jsx"></script>',
  );
  entries.set(
    "src/main.jsx",
    "import {Widget} from './Widget'; import './theme.css';",
  );
  expect(
    await projectIssues(
      entries,
      changes,
      async (p: string) => p === "src/theme.css",
    ),
  ).toEqual([]);
});
it("repairs an inconsistent export and keeps the rest of the draft for review", async () => {
  const first = { paths: ["lib.ts", "entry.ts"], summary: "Wire the entry" };
  const second = { paths: ["entry.ts"], summary: "Correct the import" };
  const queue = [
    first,
    { content: "export const parse = (x:string)=>Number(x);" },
    { content: "import parse from './lib'; export const x=parse('7');" },
    second,
    { content: "import {parse} from './lib'; export const x=parse('7');" },
  ];
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (url.endsWith("/info"))
      return Response.json({
        version: 1,
        capabilities: { desktopSkills: ["vscode"] },
      });
    requests.push(JSON.parse(String(options.body)).messages.at(-1).content);
    const content = JSON.stringify(queue.shift());
    return new Response(
      "data: " +
        JSON.stringify({
          choices: [{ delta: { content }, finish_reason: "stop" }],
        }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  const plan = await agent.prepare(
    { url: "https://example.org/agents/test/v1", key: "test", user: "u" },
    {
      root,
      history: [],
      prompt: "Create a TypeScript library and entry point",
      signal,
      checkpoint: {},
    },
  );
  expect(requests[3]).toContain("imports default");
  expect(plan.changes.map((f: { name: string }) => f.name)).toEqual([
    "lib.ts",
    "entry.ts",
  ]);
  expect(plan.changes[1].after).toContain("import {parse}");
  expect(plan.issues).toBeUndefined();
  await expect(readFile(join(root, "lib.ts"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});
const csv =
  "\ufeffDate,Content,Video title,Video publish time,Duration,Views\n" +
  '2025-01-01,x,"Sample, A","Jan 7, 2025",30,800\n' +
  '2025-01-02,x,"Sample, A","Jan 7, 2025",30,800\n' +
  '2025-01-01,y,"Sample, A","Jan 7, 2025",45,"1,399"\n' +
  "2025-01-01,z,=1+2,,60,10\n" +
  "2025-01-01,t,Skipped,,10,N/A\n" +
  ",Total,,,,3009\n";
function setup() {
  const network = vi.fn(async (url: string) => {
    expect(url.endsWith("/info")).toBe(true);
    return Response.json({
      version: 1,
      capabilities: { desktopSkills: ["vscode"] },
    });
  });
  vi.stubGlobal("fetch", network);
  return {
    connection: { url: "http://localhost/agents/test/v1", key: "test" },
    access: "Workspace",
    root,
    progress: vi.fn(),
    signal,
  };
}
const prompt = "analyze this data please and give me the top 10 views videos";
function route(text: string, context: object = {}, mode = "Agent") {
  const r = files.resolveRequest({ mode, prompt: text }, true, 0, context);
  expect(r.mode).toBe("Files");
  expect(r.action.type).toBe("data");
  return r.action;
}
it("ranks the active CSV by video across dates, then safely exports the same ranking", async () => {
  const ctx = setup();
  const activeFile = join(root, "Chart data.csv");
  await writeFile(activeFile, csv);
  await writeFile(join(root, "Totals.csv"), "Title,Views\nOther,111111");
  const prior: any = { local: true };
  await files.localAction(route(prompt, { activeFile }), prior, ctx);
  expect(prior.answer).toContain("Sample, A [x] — 1,600");
  expect(prior.answer).toContain("2 skipped");
  expect(prior.answer).not.toContain("Other");
  const name = "Chart data - Top 3.xlsx";
  await writeFile(join(root, name), "existing");
  const msg = "give me the analyzed data in a new excel file";
  const turn: any = {};
  await files.localAction(
    route(msg, { prior, activeFile: join(root, "Totals.csv") }),
    turn,
    { ...ctx, prior },
  );
  expect(turn.workbook).toBe("Chart data - Top 3 (2).xlsx");
  expect(await readFile(join(root, name), "utf8")).toBe("existing");
  const book = new (load("exceljs").Workbook)();
  await book.xlsx.readFile(join(root, turn.workbook));
  const ranking = book.getWorksheet("Ranking");
  expect(ranking.getCell("D2").value).toBe(1600);
  expect(ranking.getCell("C3").value).toBe("y");
  expect(ranking.getCell("D3").value).toBe(1399);
  expect(ranking.getCell("B4").value).toBe("=1+2");
  expect(book.getWorksheet("Analysis").getCell("B6").value).toBe(3009);
  await writeFile(activeFile, csv.replace("800", "400"));
  await expect(
    files.localAction(route(msg, { prior }), {}, { ...ctx, prior }),
  ).rejects.toThrow(/changed/);
  expect(fetch).toHaveBeenCalledTimes(3);
});
it("routes a pasted path with spaces and a combined Excel request directly to local files", async () => {
  const ctx = setup();
  const name = join(root, "Chart data.csv");
  await writeFile(name, csv);
  const text =
    "analyze this data please and give me the top 10 highest views please\n" +
    name +
    "\nFollow-up: give me the analyzed data in a new excel file";
  const turn: any = {};
  await files.localAction(route(text, {}, "Build"), turn, ctx);
  expect(turn.workbook).toMatch(/\.xlsx$/);
  await expect(
    files.localAction(
      route(prompt, { activeFile: join(root, "..", "out.csv") }),
      {},
      ctx,
    ),
  ).rejects.toThrow(/inside/);
  await expect(
    files.localAction(route(text), {}, { ...ctx, dirty: () => true }),
  ).rejects.toThrow(/Save/);
  await expect(
    files.localAction(route(text), {}, { ...ctx, access: "Read only" }),
  ).rejects.toThrow(/Review/);
});
it("supports another metric, local attachments, queueing and non-data intentions", async () => {
  const ctx = setup(),
    prior: any = { local: true, queued: [{ text: "export to Excel" }] };
  const attachments = [
    { name: "items.tsv", content: "Name\tCost\nA\t8\nB\t13\nC\t1" },
  ];
  await files.localAction(
    route("bottom 2 by Cost", { attachments }, "Chat"),
    prior,
    ctx,
  );
  expect(prior.answer).toContain("1. C — 1");
  expect(load("./work.cjs").pending(prior).prompt).toBe("export to Excel");
  const turn: any = {};
  await files.localAction(route("export to Excel", { prior }), turn, {
    ...ctx,
    prior,
  });
  expect(turn.workbook).toMatch(/Bottom 2/);
  expect(
    files.resolveRequest(
      { mode: "Agent", prompt: "build a React app to show the top 10 views" },
      true,
      0,
      { activeFile: "a.csv" },
    ).mode,
  ).toBe("Build");
});
it("remembers completed builds after compaction and isolates them by folder", () => {
  const thread: any = { turns: [] };
  appendTurn(thread, {
    prompt: "Build my project",
    answer: "saved",
    written: { root, files: [{ name: "index.html", digest: "hash" }] },
  });
  for (let i = 0; i < 35; i++)
    appendTurn(thread, { prompt: "question", answer: "ok" });
  const saved = JSON.parse(JSON.stringify(thread));
  expect(continuingProject(saved, root)).toBe(true);
  expect(
    agent.priorFiles(buildHistory(saved, root), root).get("index.html"),
  ).toBe("hash");
  expect(continuingProject(saved, "other")).toBe(false);
  expect(agent.route("Agent", "continue where we left off", true)).toBe(
    "Build",
  );
  expect(
    agent.route(
      "Agent",
      "using reactjs with vite please build me a calculator",
    ),
  ).toBe("Build");
});
it("checks JSX and reads how-to and launch requests without scaffolding twice", () => {
  expect(() =>
    checkJsx("test.jsx", "const App = () => <button onClick={missing}/>"),
  ).toThrow(/missing/);
  expect(() =>
    checkJsx("test.jsx", "const App = ({go}) => <button onClick={go}/>"),
  ).not.toThrow();
  expect(() => checkJsx("test.jsx", "const App = () => <button>")).toThrow();
  expect(
    webCheck([
      {
        path: "index.html",
        content: '<script type="module" src="/main.jsx"></script>',
      },
      {
        path: "main.jsx",
        content: 'import React from "react"; const App=()=> <div/>',
      },
    ]).issues[0],
  ).toMatch(/mount/);
  expect(vite.runIntent("how to run this code ?")).toBe("help");
  expect(vite.runIntent("run it")).toBe("run");
  expect(vite.runIntent("don't run it")).toBeUndefined();
  expect(
    vite.vitePackage(
      JSON.stringify({
        scripts: { dev: "vite && echo nope" },
        dependencies: { vite: "*" },
      }),
    ),
  ).toBeUndefined();
});
it("runs a real loopback Vite preview via the task interface, checks entry, reuses and stops it", async () => {
  const source = JSON.stringify({
    scripts: { dev: "vite" },
    devDependencies: { vite: "*" },
  });
  await writeFile(join(root, "package.json"), source);
  await writeFile(
    join(root, "index.html"),
    '<script type="module" src="/main.js"></script>',
  );
  await writeFile(join(root, "main.js"), 'document.title="OK"');
  const listeners = new Set<(e: unknown) => void>();
  let exit: Promise<void> | undefined;
  const executions: string[][] = [];
  const api = {
    TaskScope: {},
    TaskRevealKind: {},
    TaskPanelKind: {},
    ProcessExecution: class {
      constructor(
        public program: string,
        public args: string[],
      ) {}
    },
    Task: class {
      constructor(
        public def: any,
        _s: any,
        _n: any,
        _p: any,
        public proc: any,
      ) {}
    },
    tasks: {
      onDidEndTaskProcess(fn: (e: unknown) => void) {
        listeners.add(fn);
        return { dispose: () => listeners.delete(fn) };
      },
      async executeTask(task: any) {
        const args = task.proc.args;
        executions.push(args);
        const execution = { task, terminate: () => {} };
        if (task.def.action === "install") {
          setTimeout(
            () => listeners.forEach((fn) => fn({ execution, exitCode: 0 })),
            5,
          );
        } else {
          const child = spawn(
            process.execPath,
            [
              resolve("node_modules/vite/bin/vite.js"),
              ...args.slice(args.indexOf("--") + 1),
            ],
            { cwd: root, windowsHide: true, stdio: "ignore" },
          );
          exit = new Promise<void>((done) =>
            child.once("close", (code) => {
              listeners.forEach((fn) => fn({ execution, exitCode: code }));
              done();
            }),
          );
          execution.terminate = () => {
            child.kill();
          };
        }
        return execution;
      },
    },
  };
  const runner = vite.createRunner(api, vi.fn());
  try {
    const config = await vite.describe(root),
      options = { signal, validate: vi.fn(), progress: vi.fn() };
    const url = await runner.start(root, config, options);
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(await runner.start(root, config, options)).toBe(url);
    expect(executions).toHaveLength(2);
    expect(executions[0]).toContain("--ignore-scripts");
    expect(await (await fetch(url + "main.js")).text()).toContain(
      "document.title",
    );
    await writeFile(join(root, "package.json"), "{}");
    await expect(runner.start(root, config, options)).rejects.toThrow(
      /scripts changed/,
    );
  } finally {
    runner.stop();
    await exit;
  }
  expect(runner.url(root)).toBeUndefined();
}, 40000);
