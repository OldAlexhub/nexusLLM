import { it, expect } from "vitest";
import { createRequire } from "node:module";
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
