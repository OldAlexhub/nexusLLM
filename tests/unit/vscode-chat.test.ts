import { it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
  mkdir,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const load = createRequire(
  new URL("../../apps/vscode/extension.cjs", import.meta.url),
);
const { applyPlan, snapshot, safePath } = load("./builder.cjs");
const { readStream, recent } = load("./conversation.cjs");
const { validateAttachment } = load("./panel.cjs");
const { optionsFor } = load("./browser-agent.cjs");
const { route, prepare, commit, canWrite } = load("./agent.cjs");
it("recovers a dropped build stream without replaying previous files or accepting a partial response", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-dropped-stream-"));
  const progress: string[] = [];
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    if (req.url?.endsWith("/info")) {
      res.end(
        JSON.stringify({
          version: 1,
          capabilities: { desktopSkills: ["vscode"] },
        }),
      );
      return;
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    requests.push(JSON.parse(raw).messages.at(-1).content);
    const frame = (content: string) =>
      "data: " +
      JSON.stringify({
        choices: [{ delta: { content }, finish_reason: "stop" }],
      }) +
      "\n\n";
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    if (requests.length === 3) {
      // Even valid JSON must be discarded if the stream dies before [DONE].
      res.write(frame(JSON.stringify({ content: "const incomplete = true;" })));
      setTimeout(() => res.destroy(), 50);
      return;
    }
    const result =
      requests.length === 1
        ? { paths: ["index.html", "app.js"] }
        : {
            content:
              requests.length === 2
                ? "<main>Earth</main>"
                : "const complete = true;",
          };
    res.end(frame(JSON.stringify(result)) + "data: [DONE]\n\n");
  });
  try {
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string")
      throw Error("missing test address");
    const connection = {
      url: "http://127.0.0.1:" + address.port + "/agents/dev/v1",
      user: "u",
      key: "fixture",
    };
    await writeFile(join(root, "index.html"), "old calculator");
    const plan = await prepare(connection, {
      root,
      prompt: "Replace this project with a 3D Earth",
      signal: AbortSignal.timeout(8000),
      progress: (text: string) => progress.push(text),
    });
    expect(requests).toHaveLength(4);
    expect(requests[2]).toEqual(requests[3]);
    expect(progress.join(" ")).toContain("Retrying app.js");
    expect(plan.changes[1].after).toBe("const complete = true;");
    expect(plan.review).toBe(true);
    expect(await snapshot(root, "index.html")).toBe("old calculator");
    expect(await snapshot(root, "app.js")).toBeNull();
  } finally {
    server.closeAllConnections();
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("uses Deep for the design once and keeps file generation constrained", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-design-"));
  const calls: any[] = [];
  const server = createServer(async (req, res) => {
    if (req.url?.endsWith("/info")) {
      res.end(JSON.stringify({version: 1, capabilities: { desktopSkills: ["vscode"] }}));
      return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    calls.push(JSON.parse(body));
    const content = [
      "Use a pure double function. Input 7 returns 14.",
      JSON.stringify({ paths: ["double.js"], summary: "Double a number." }),
      JSON.stringify({ content: "export const double = n => n * 2;" }),
    ][calls.length - 1];
    const frame = JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] });
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end("data: " + frame + "\n\ndata: [DONE]\n\n");
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw Error("No address");
    const connection = {
      url: "http://127.0.0.1:" + address.port + "/agents/dev/v1",
      key: "fixture", user: "u", routingMode: "deep",
    };
    const plan = await prepare(connection, {
      root, prompt: "Write a doubling function in double.js", signal: AbortSignal.timeout(8000),
    });
    expect(calls.map((r) => r.reasoning_effort)).toEqual(["medium", "low", "low"]);
    expect(calls[0].response_format).toBeUndefined();
    expect(calls[1].messages.at(-1).content).toContain("Input 7 returns 14");
    expect(calls[2].response_format.type).toBe("json_schema");
    expect(plan.changes[0].name).toBe("double.js");
    expect(await snapshot(root, "double.js")).toBeNull();
  } finally {
    server.closeAllConnections();
    server.close();
    await rm(root, {recursive: true, force: true});
  }
});

it("honors Stop during reconnection and never retries permission failures", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-stop-"));
  const connection = {
    url: "https://example.org/agents/dev/v1",
    user: "u",
    key: "fixture",
  };
  const ctl = new AbortController();
  const mock = vi
    .fn()
    .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
    .mockResolvedValueOnce(
      Response.json({ error: { message: "Forbidden" } }, { status: 403 }),
    );
  vi.stubGlobal("fetch", mock);
  try {
    const opts = {
      root,
      prompt: "Build a site",
      signal: ctl.signal,
      progress: (message: string) => {
        if (message.includes("Retrying")) ctl.abort();
      },
    };
    await expect(prepare(connection, opts)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(mock).toHaveBeenCalledTimes(1);
    await expect(
      prepare(connection, { ...opts, signal: AbortSignal.timeout(5000) }),
    ).rejects.toThrow("Forbidden");
    expect(mock).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
    await rm(root, { recursive: true, force: true });
  }
});

it("assembles a 21-part source file before review without writing partial data", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-many-parts-"));
  const lines = Array.from(
    { length: 20 },
    (_, i) => "const part" + i + " = " + i + ";\n",
  );
  const ending = "console.log(part19);";
  const chunks = [
    { content: '{"paths":["app.js"]}', finish_reason: "stop" },
    ...lines.map((line) => ({
      content: JSON.stringify({ content: line }).slice(0, -2),
      finish_reason: "length",
    })),
    { content: JSON.stringify({ content: ending }), finish_reason: "stop" },
  ];
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.endsWith("/info"))
      return Response.json({
        version: 1,
        capabilities: { desktopSkills: ["vscode"] },
      });
    const { content, finish_reason } = chunks.shift()!;
    return new Response(
      "data: " +
        JSON.stringify({ choices: [{ delta: { content }, finish_reason }] }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  try {
    const plan = await prepare(
      { url: "https://example.org/agents/dev/v1", user: "u", key: "fixture" },
      {
        root,
        history: [],
        prompt: "Build a JavaScript project",
        signal: AbortSignal.timeout(4000),
        checkpoint: {},
      },
    );
    expect(chunks).toHaveLength(0);
    expect(plan.changes[0].after).toBe(lines.join("") + ending);
    expect(await snapshot(root, "app.js")).toBeNull();
  } finally {
    vi.unstubAllGlobals();
    await rm(root, { recursive: true, force: true });
  }
});

it("recovers from empty length frames and resumes long single-line output across an interruption", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-continuation-"));
  const fixture = {
    url: "https://example.org/agents/dev/v1",
    user: "u",
    key: "fixture",
  };
  const responses = [
    ["", "length"],
    ['{"paths":["app.js"]}', "stop"],
    ["", "length"],
    ['{"content":"const first = 2;const seco', "length"],
    null,
    [
      '{"content":"const second = 3; document.body.textContent = first + secon',
      "length",
    ],
    [
      JSON.stringify({
        content: "document.body.textContent = first + second;",
      }),
      "stop",
    ],
  ];
  const opts = {
    root,
    history: [],
    prompt: "Build a JavaScript project",
    signal: new AbortController().signal,
    checkpoint: {},
  };
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.endsWith("/info"))
      return Response.json({
        version: 1,
        capabilities: { desktopSkills: ["vscode"] },
      });
    const pair = responses.shift();
    if (!pair) throw Error("interrupted");
    const [content, finish_reason] = pair;
    return new Response(
      "data: " +
        JSON.stringify({ choices: [{ delta: { content }, finish_reason }] }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  try {
    await expect(prepare(fixture, opts)).rejects.toThrow("interrupted");
    expect(await snapshot(root, "app.js")).toBeNull();
    const plan = await prepare(fixture, opts);
    expect(plan.changes[0].after).toBe(
      "const first = 2;const second = 3;document.body.textContent = first + second;",
    );
    expect(responses).toHaveLength(0);
  } finally {
    vi.unstubAllGlobals();
    await rm(root, { recursive: true, force: true });
  }
});

it("plans and continues a short reply, then resumes after a failed request without replaying completed files", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-agent-"));
  const prompt = "build me the funniest calculator using javascript";
  expect(route("Agent", prompt)).toBe("Build");
  expect(route("Agent", "How can I build a calculator?")).toBe("Chat");
  expect(route("Agent", "Do not build any files")).toBe("Chat");
  expect(route("Chat", prompt)).toBe("Chat");
  const connection = {
    user: "u",
    key: "fixture",
    url: "https://example.org/agents/test/v1",
  };
  const replies = [
    JSON.stringify({ summary: "Plan", paths: ["index.html", "app.js"] }),
    JSON.stringify({ content: '<script src="app.js"></script>' }),
    null,
    '{"content":"const x = 1;\\ncon',
    JSON.stringify({ content: "console.log(x);" }),
  ];
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.endsWith("/info"))
      return Response.json({
        version: 1,
        capabilities: { desktopSkills: ["vscode"] },
      });
    const content = replies.shift();
    if (!content) throw Error("temporary outage");
    return new Response(
      "data: " +
        JSON.stringify({
          choices: [
            {
              delta: { content },
              finish_reason: content.endsWith("con") ? "length" : "stop",
            },
          ],
        }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  try {
    const opts = {
      root,
      prompt,
      signal: new AbortController().signal,
      checkpoint: {},
    };
    await expect(prepare(connection, opts)).rejects.toThrow("temporary outage");
    expect(await snapshot(root, "index.html")).toBeNull();
    const plan = await prepare(connection, opts);
    expect(canWrite(plan, "Review", [])).toBe(false);
    expect(canWrite(plan, "Read only", [])).toBe(false);
    expect(canWrite(plan, "Workspace", [])).toBe(true);
    await commit(connection, plan, opts);
    expect(await snapshot(root, "app.js")).toBe(
      "const x = 1;\nconsole.log(x);",
    );
    expect(replies).toHaveLength(0);
  } finally {
    vi.unstubAllGlobals();
    await rm(root, { recursive: true, force: true });
  }
});

it("asks once for changed files, protects unsaved edits and invalidates stale staged work", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-edits-"));
  const index = join(root, "index.html");
  const css = join(root, "style.css");
  const connection = {
    url: "https://example.org/agents/dev/v1",
    user: "u",
    key: "fixture",
  };
  const confirmRead = vi.fn(async () => true);
  const opts = {
    root,
    prompt: "Update the site",
    checkpoint: {},
    signal: AbortSignal.timeout(10000),
    confirmRead,
    history: [
      { written: { root, files: [{ name: "index.html", digest: "old" }] } },
    ],
  };
  const prompts: string[] = [];
  let interrupt = true;
  vi.stubGlobal("fetch", async (url: string, options: any) => {
    if (url.endsWith("/info"))
      return Response.json({
        version: 1,
        capabilities: { desktopSkills: ["vscode"] },
      });
    const prompt = JSON.parse(options.body).messages.at(-1).content;
    prompts.push(prompt);
    if (prompt.includes("Write only style.css") && interrupt) {
      interrupt = false;
      throw Error("interrupted");
    }
    const content = JSON.stringify(
      prompt.includes("planner")
        ? { paths: ["index.html", "style.css"] }
        : {
            content: prompt.includes("Write only index.html")
              ? "<main>new</main>"
              : "main {color:red}",
          },
    );
    return new Response(
      "data: " +
        JSON.stringify({
          choices: [{ delta: { content }, finish_reason: "stop" }],
        }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  try {
    await writeFile(index, "local edit");
    await writeFile(css, "main {color:blue}");
    await expect(
      prepare(connection, { ...opts, dirty: () => true }),
    ).rejects.toThrow("unsaved");
    expect(confirmRead).not.toHaveBeenCalled();
    confirmRead.mockResolvedValueOnce(false);
    await expect(prepare(connection, opts)).rejects.toThrow("declined");
    expect(prompts.join(" ")).not.toContain("local edit");
    expect(confirmRead).toHaveBeenCalledWith(["index.html", "style.css"]);
    await expect(prepare(connection, opts)).rejects.toThrow("interrupted");
    expect(prompts[1]).toContain("local edit");
    await writeFile(index, "newer saved version");
    const plan = await prepare(connection, opts);
    expect(
      prompts.filter((p) => p.includes("Write only index.html")),
    ).toHaveLength(2);
    expect(prompts.at(-2)).toContain("newer saved version");
    expect(canWrite(plan, "Workspace", opts.history)).toBe(false);
    expect(await readFile(index, "utf8")).toBe("newer saved version");
    await writeFile(css, "changed after review");
    await expect(applyPlan(plan)).rejects.toThrow("changed");
    expect(await readFile(index, "utf8")).toBe("newer saved version");
  } finally {
    vi.unstubAllGlobals();
    await rm(root, { force: true, recursive: true });
  }
});

it("reassembles split UTF-8, rejects truncated model output and excludes local activity from history", async () => {
  const bytes = Buffer.from(
    'data: {"choices":[{"delta":{"content":"✓"}}]}\r\n\r\ndata: {"choices":[{"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
  );
  const result = await readStream(
    Array.from(bytes, (x) => Buffer.from([x])),
    () => {},
  );
  expect(result.text).toBe("✓");
  await expect(readStream([bytes.subarray(0, -5)], () => {})).rejects.toThrow(
    /complete/,
  );
  expect(
    recent([
      { local: true, prompt: "a", answer: "b" },
      { prompt: "c", answer: "d" },
      { failed: true, prompt: "e", answer: "f" },
    ]),
  ).toEqual([
    { role: "user", content: "c" },
    { role: "assistant", content: "d" },
  ]);
});
it("blocks invalid files and attachment metadata", () => {
  for (const path of [
    "../app",
    "C:/tmp/a",
    "CON",
    "a\\b",
    ".vscode/tasks.json",
    "ab/c.cmd",
    "a. /x",
    "/app",
    "node_modules/x",
  ]) {
    expect(() => safePath(path)).toThrow();
  }
  for (const name of [
    ".env",
    "credentials.json",
    "secrets.yaml",
    "id_ed25519",
    "private.pem",
  ]) {
    expect(() => validateAttachment({ name, content: "test" })).toThrow();
  }
  expect(() =>
    validateAttachment({ name: "file.txt", content: "\0" }),
  ).toThrow();
  expect(() =>
    validateAttachment({ name: "file.ts", content: "code" }),
  ).not.toThrow();
});
it("checks the entire proposal before writing, including dirty documents, newer edits and junctions", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-check-"));
  try {
    const changes = [
      { name: "src/index.html", before: null, after: "first" },
      { name: "app.js", before: "old", after: "edited" },
    ];
    await writeFile(join(root, "app.js"), "newer");
    await expect(applyPlan({ root, changes })).rejects.toThrow(/changed/);
    expect(await snapshot(root, "src/index.html")).toBeNull();
    await writeFile(join(root, "app.js"), "old");
    await expect(applyPlan({ root, changes }, () => true)).rejects.toThrow(
      /changed/,
    );
    await mkdir(join(root, "real"));
    await symlink(join(root, "real"), join(root, "alias"), "junction");
    await expect(snapshot(root, "alias/test.txt")).rejects.toThrow(/linked/);
    await applyPlan({ root, changes });
    expect(await readFile(join(root, "app.js"), "utf8")).toBe("edited");
    expect(await snapshot(root, "src/index.html")).toBe("first");
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
it("offers only unvisited links on the current origin", () => {
  const base = "https://example.org/";
  expect(
    optionsFor(
      base,
      [
        base,
        "https://other.org/",
        base + "file?key",
        base + "delete",
        base + "public",
        base + "public",
      ].map((url) => ({ title: "Go", url })),
      new Set([base]),
    ),
  ).toEqual([{ url: base + "public", title: "Go" }]);
});
