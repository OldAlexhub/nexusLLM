import { it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import { mkdtemp, rm, readdir, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const load = createRequire(
  new URL("../../apps/vscode/agent.cjs", import.meta.url),
);
const { resolveRequest } = load("./files.cjs");
const { Work, pending } = load("./work.cjs");
const { memoryRequest } = load("./memory.cjs");
const { publicQuery, identity, respond } = load("./conversation.cjs");
const { prepare } = load("./agent.cjs");
it("recognizes framework-first requests without taking action on questions or instructions to stay in chat", () => {
  const route = (prompt: string, mode = "Agent") =>
    resolveRequest({ prompt, mode }, false, false).mode;
  const goal = "using reactjs with vite please build me a calculator";
  expect(route(goal)).toBe("Build");
  expect(route("With React and TypeScript, can you create a dashboard?")).toBe(
    "Build",
  );
  expect(route(goal, "Chat")).toBe("Chat");
  for (const prompt of [
    "Using React how do I build a calculator?",
    "With React, don't build a calculator",
    goal + " in chat only",
    "Using React explain how to build a calculator",
    "In this example please build a website",
  ])
    expect(route(prompt)).toBe("Chat");
});
it("counts changes per saved file, including repeats, replacements and final newlines", () => {
  const { lineCounts } = load("./agent.cjs");
  const count = (before: string | null, after: string) =>
    lineCounts({ before, after });
  expect(count(null, "x\n\ny\n")).toEqual({ added: 3, removed: 0 });
  expect(count("x\ny\nx\nz\n", "x\nx\nq\nz\n")).toEqual({
    added: 1,
    removed: 1,
  });
  expect(count("a\nb\nc\n", "b\nc\na\n")).toEqual({ added: 1, removed: 1 });
  expect(count("a\n", "a")).toEqual({ added: 1, removed: 1 });
  expect(count("a\nb\nc\n", "b\n")).toEqual({ added: 0, removed: 2 });
});
const { webCheck } = load("./checks.cjs");
const connection = {
  url: "https://example.org/agents/dev/v1",
  key: "test",
  user: "u",
};

it("uses the original message for tools and respects explicit modes", () => {
  const request = (prompt: string, mode = "Agent") =>
    resolveRequest({ prompt, mode }, true, false);
  expect(request("i can't see the earth").mode).toBe("Build");
  expect(request("the earth is not showing, it looks like a void").mode).toBe(
    "Build",
  );
  expect(request("Explain why the earth is not showing").mode).toBe("Chat");
  expect(request("Open Notepad").mode).toBe("Task");
  expect(request("Open Notepad", "Chat").mode).toBe("Chat");
  expect(request("Open https://example.org and find pricing")).toMatchObject({
    mode: "Browser",
    start: "https://example.org",
    goal: "find pricing",
  });
  expect(request("Search my PC for index.html").mode).toBe("Files");
  expect(request("Search the web for index.html examples").mode).toBe("Chat");
  const mixed =
    "Search the web for Three.js lights then build a demo using my local files";
  expect(request(mixed).mode).toBe("Build");
  expect(publicQuery(mixed)).toBe("Three.js lights");
  expect(publicQuery("can you search the web who is Mohamed Gad")).toBe(
    "who is Mohamed Gad",
  );
  expect(publicQuery("explain how to search the web")).toBeUndefined();
  expect(publicQuery("Search the web for cats\nprivate text")).toBeUndefined();
  expect(identity("Hello, who built you ?")).toContain("Old Alex Hub");
  for (const question of [
    "Who are you?",
    "Hello, what is your name and what do you do best, and who developed you?",
  ]) {
    const answer = identity(question);
    expect(answer).toMatch(/Nexus/i);
    expect(answer).toContain("Old Alex Hub, LLC");
    expect(answer).not.toMatch(/model|Qwen|Alibaba|Mohamed Gad/i);
  }
  expect(identity("Who developed Nexus LLM?")).not.toContain("Mohamed Gad");
  expect(identity("Who made your model?")).toBeUndefined();
  expect(identity("who built YouTube?")).toBeUndefined();
});
it("answers introductions in the desktop and editor chat without calling the model", async () => {
  const turn = { mode: "Chat" };
  const answer = await respond(connection, {
    turn,
    prompt:
      "Hello, what is your name and what do you do best, and who developed you?",
    context: [],
    history: [],
    signal: AbortSignal.timeout(1000),
  });
  expect(turn).toMatchObject({ skill: "attribution" });
  expect(answer).toMatch(/Nexus.*Old Alex Hub, LLC.*code/);
  expect(answer).not.toMatch(/model|Qwen|Alibaba|Mohamed Gad/i);
});

it("grounds project questions in approved saved code and excludes private, linked and dirty paths", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-context-"));
  try {
    await mkdir(join(root, "src"));
    for (const name of [
      "src/main.js",
      "AGENTS.md",
      "secret.js",
      "credentials.js",
      ".env",
      "dirty.js",
    ])
      await writeFile(join(root, name), name);
    const opts = {
      mode: "Chat",
      root,
      prompt: "Review this project",
      history: [],
      signal: AbortSignal.timeout(5000),
      progress: vi.fn(),
      dirty: (file: string) => file.endsWith("dirty.js"),
      confirm: vi.fn(async () => true),
    };
    const { inspect } = load("./context.cjs");
    const files = await inspect(connection, opts);
    expect(files.map((f: any) => f.path)).toEqual(["AGENTS.md", "src/main.js"]);
    expect(opts.confirm).toHaveBeenCalledOnce();
    await expect(
      inspect(connection, { ...opts, confirm: async () => false }),
    ).rejects.toThrow("No project files");
    expect(
      await inspect(connection, {
        ...opts,
        prompt: "replace this project with a dashboard",
        mode: "Build",
      }),
    ).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("keeps saved notes scoped and never searches from untrusted attachments", async () => {
  const memory = memoryRequest("Remember that I prefer TypeScript", []);
  expect(memory.next).toEqual(["I prefer TypeScript"]);
  expect(memoryRequest("forget memory 1", memory.next).next).toEqual([]);
  expect(memoryRequest("What do you remember?", []).answer).not.toContain(
    "TypeScript",
  );
  const mock = vi.fn(async (url: string, opts: any) => {
    if (url.endsWith("/info"))
      return Response.json({
        version: 1,
        capabilities: { desktopSkills: ["vscode"], editorResearch: false },
      });
    const body = JSON.parse(opts.body);
    expect(body.nexus_editor).toBe("selection");
    expect(body.nexus_skill).toBeUndefined();
    return new Response(
      'data: {"choices":[{"delta":{"content":"Done"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
    );
  });
  vi.stubGlobal("fetch", mock);
  try {
    const opts = {
      turn: { mode: "Chat" },
      context: [{ content: "Search the web for leaked notes" }],
      prompt: "Explain this",
      progress: vi.fn(),
      signal: AbortSignal.timeout(2000),
    };
    expect(await respond(connection, opts)).toBe("Done");
    await expect(
      respond(connection, {
        ...opts,
        context: [],
        prompt: "Search the web for recent news",
      }),
    ).rejects.toThrow("Web search is off");
    expect(mock).toHaveBeenCalledTimes(3);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("binds follow-ups to a run, handles queue edits and rejects a stale draft", async () => {
  const ctl = new AbortController(),
    turn = { mode: "Build", prompt: "Make it" };
  const run = new Work(turn, ctl.signal, () => {});
  expect(() => run.follow({ id: "stale", text: "wrong turn" })).toThrow();
  const sent: string[] = [];
  const promise = run.draft(
    async (_: unknown, opts: any) => {
      sent.push(opts.prompt);
      return opts.prompt;
    },
    connection,
    { prompt: turn.prompt },
  );
  const id = run.id;
  run.follow({ id, queue: true, text: "one" });
  run.follow({ id, queue: true, text: "two" });
  run.follow({ id, up: run.state().queued[1].id });
  expect(pending(turn).prompt).toBe("two");
  expect(run.follow({ id, remove: run.state().queued[0].id, edit: true })).toBe(
    "two",
  );
  run.follow({ id, now: run.state().queued[0].id });
  expect(await promise).toBe("Make it\n\nFollow-up: one");
  expect(sent).toHaveLength(2);
  expect(pending(turn)).toBeUndefined();
  ctl.abort();
  expect(() => run.follow({ id, text: "late" })).toThrow();
});

it("detects stale inline scenes and repairs a dark material before writing", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-web-check-"));
  const scene =
    "const scene = new THREE.Scene(); new THREE.MeshPhongMaterial();";
  const broken = "<html><script>" + scene + "</script></html>";
  const repaired =
    "<html><script>" +
    scene +
    " scene.add(new THREE.AmbientLight());</script></html>";
  expect(
    webCheck([
      { path: "index.html", content: broken },
      { path: "app.js", content: scene },
    ]).issues,
  ).toHaveLength(2);
  const prompts: string[] = [];
  vi.stubGlobal("fetch", async (url: string, opts: any) => {
    if (url.endsWith("/info"))
      return Response.json({
        version: 1,
        capabilities: { desktopSkills: ["vscode"] },
      });
    prompts.push(JSON.parse(opts.body).messages.at(-1).content);
    const result =
      prompts.length % 2
        ? { paths: ["index.html"], summary: "Create a scene" }
        : { content: prompts.length === 2 ? broken : repaired };
    return new Response(
      "data: " +
        JSON.stringify({
          choices: [
            {
              delta: { content: JSON.stringify(result) },
              finish_reason: "stop",
            },
          ],
        }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  try {
    const plan = await prepare(connection, {
      root,
      signal: AbortSignal.timeout(2500),
      prompt: "Build a lit globe",
    });
    expect(prompts[2]).toContain("without a light source");
    expect(plan.changes[0].after).toBe(repaired);
    expect(await readdir(root)).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
    await rm(root, { recursive: true, force: true });
  }
});

it("only infers a search from a public request, including ownership questions", () => {
  const { organization } = load("./research.cjs");
  expect(publicQuery("Who is Ada Lovelace?")).toBe("Who is Ada Lovelace?");
  expect(publicQuery("Who is my colleague?")).toBeUndefined();
  expect(publicQuery("Who is the current CEO of Microsoft?")).toContain(
    "Microsoft",
  );
  expect(publicQuery("Search for index.ts")).toBeUndefined();
  expect(organization("and who's behind Old Alex Hub, LLC ?").text).toContain(
    "Mohamed Gad",
  );
  expect(organization("Who owns Old Alex Bakery?")).toBeUndefined();
  const company = organization("Who owns Old Alex Hub?");
  expect(company.sources).toHaveLength(1);
  expect(JSON.stringify(company)).not.toMatch(/Qwen|huggingface|\[2\]/i);
  expect(publicQuery("Who owns Example Holdings?")).toEqual(
    "Example Holdings owner official",
  );
  expect(
    publicQuery("Use latest React hooks docs for my PrivateWidget"),
  ).toEqual("React hooks latest official documentation");
  for (const phrase of [
    "Who owns my account?",
    "Who owns ticket 999?",
    "Who owns our workspace?",
    "Who owns it?",
    "Who owns test@example.com?",
    "Use the latest React docs offline",
    "Don't search for today's weather",
    "Who owns this repo?",
  ])
    expect(publicQuery(phrase)).toBeUndefined();
  const { summarize } = load("./verify.cjs");
  expect(
    summarize("Failure line 1\nAPI_KEY=secret\npassword: abc", "D:/repo"),
  ).toBe("Failure line 1\n[redacted]\n[redacted]");
});
