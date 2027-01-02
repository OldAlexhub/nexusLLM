import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import {
  mkdtemp,
  writeFile,
  mkdir,
  readFile,
  symlink,
  rm,
  realpath,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "vite";
const load = createRequire(import.meta.url);
const { verifyProject, browserCheck, parseFlow } = load(
  "../../apps/vscode/project-check.cjs",
);
let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "nexus-verify-")));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});
it("catches both compile errors and startup exceptions, repairs and verifies a real Vite app without touching dist", async () => {
  await mkdir(join(root, "node_modules"));
  await symlink(
    resolve("node_modules/vite"),
    join(root, "node_modules/vite"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist", "user.txt"), "keep");
  await writeFile(
    join(root, "index.html"),
    '<main id="app"></main><script type="module" src="/main.js"></script>',
  );
  await writeFile(join(root, "main.js"), "export const value=;");
  const server = await createServer({
    root,
    server: { host: "127.0.0.1", port: 0, hmr: false },
    configFile: false,
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
  });
  const results: string[] = [];
  const controller = new AbortController();
  const repairs: string[] = [];
  let url = "";
  try {
    const verified = await verifyProject({
      root,
      planTest: async () =>
        parseFlow({
          steps: [
            { action: "click", target: "Check", value: "" },
            { action: "text", target: "Working", value: "" },
          ],
        }),
      signal: controller.signal,
      validate: vi.fn(),
      progress: vi.fn(),
      record: (result: { status: string }) => results.push(result.status),
      start: async () => {
        if (!url) {
          await server.listen();
          url = server.resolvedUrls!.local[0]!;
        }
        return url;
      },
      repair: async (problem: string) => {
        repairs.push(problem);
        await writeFile(
          join(root, "main.js"),
          repairs.length === 1
            ? "unknownHandler()"
            : "const app=document.getElementById('app');app.innerHTML='<button>Check</button>';app.firstChild.onclick=()=>app.textContent='Working'",
        );
        server.moduleGraph.invalidateAll();
      },
    });
    expect(verified).toBe(url);
    expect(repairs).toHaveLength(2);
    expect(repairs[1]).toContain("unknownHandler");
    expect(results).toEqual([
      "Vite production build · failed",
      "Vite production build · passed",
      "Browser startup · failed",
      "Vite production build · passed",
      "Browser startup · passed",
      "Interaction check · passed",
    ]);
    expect(await readFile(join(root, "dist", "user.txt"), "utf8")).toBe("keep");
    await expect(
      readFile(join(root, "dist", "index.html")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await server.close();
  }
}, 65000);
it("stops on repeated errors, cancellation and unapproved destinations", async () => {
  expect(() =>
    parseFlow({
      steps: [
        { action: "shell", target: "bad", value: "" },
        { action: "text", target: "yes", value: "" },
      ],
    }),
  ).toThrow();
  const controller = new AbortController();
  const options = {
    root,
    signal: controller.signal,
    validate: vi.fn(),
    start: vi.fn(),
    progress: vi.fn(),
    record: vi.fn(),
    repair: vi.fn(),
    compile: vi.fn(async () => "same problem"),
  };
  await expect(verifyProject(options)).rejects.toThrow(/same problem/);
  expect(options.repair).toHaveBeenCalledTimes(1);
  expect(options.start).not.toHaveBeenCalled();
  await expect(
    browserCheck("https://example.org", controller.signal),
  ).rejects.toThrow(/local preview/);
  controller.abort();
  await expect(verifyProject(options)).rejects.toThrow();
  expect(options.compile).toHaveBeenCalledTimes(2);
});
