import { it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import {
  mkdtemp,
  writeFile,
  readFile,
  mkdir,
  link,
  symlink,
  rm,
  realpath,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const local = createRequire(import.meta.url)("../../apps/desktop/files.cjs");

it("answers PC questions without mistaking them for commands", () => {
  for (const q of [
    "can you see my pc ?",
    "if i ask you to search something in my pc, can you do it ?",
    "can you access my files?",
    "can you rename files?",
  ])
    expect(local.intent("Agent", q)).toEqual({ type: "help" });
  expect(local.intent("Chat", "rename notes.txt to file.txt")).toEqual({
    type: "help",
  });
  expect(local.intent("Agent", "Find all pdf files on my pc").query).toBe(
    "*.pdf",
  );
  expect(
    local.intent("Agent", "search the web for local files"),
  ).toBeUndefined();
  expect(local.intent("Agent", "find files containing budget")).toMatchObject({
    text: true,
    query: "budget",
  });
  expect(
    local.intent("Agent", 'rename "how to read.txt" to "read.txt"').name,
  ).toBe("how to read.txt");
});
it("limits searches and renames to regular files in the chosen folder", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "nexus-fs-")));
  const root = join(dir, "project");
  const signal = AbortSignal.timeout(5000);
  try {
    await mkdir(join(root, "docs"), { recursive: true });
    await writeFile(join(root, "docs", "notes.txt"), "a new idea");
    await writeFile(join(root, ".env"), "private");
    await writeFile(join(dir, "outside.txt"), "private");
    await symlink(dir, join(root, "escape"), "junction");
    await link(join(dir, "outside.txt"), join(root, "link.txt"));
    const match = await local.search(root, { query: "*.txt" }, signal);
    expect(match.matches).toEqual([join("docs", "notes.txt")]);
    for (const path of [
      "../outside.txt",
      "escape/outside.txt",
      "link.txt",
      ".env",
    ])
      await expect(local.preview(root, path)).rejects.toThrow();
    const name = "docs/notes.txt";
    const confirm = vi.fn(async () => false);
    await expect(
      local.rename(root, name, "../escape.txt", confirm, signal),
    ).rejects.toThrow();
    await expect(
      local.rename(root, name, "notes.exe", confirm, signal),
    ).rejects.toThrow();
    expect(confirm).not.toHaveBeenCalled();
    await expect(
      local.rename(root, name, "new.txt", confirm, signal),
    ).rejects.toThrow("canceled");
    const dest = join(root, "docs", "new.txt");
    await expect(
      local.rename(
        root,
        name,
        "new.txt",
        async () => {
          await writeFile(dest, "other");
          return true;
        },
        signal,
      ),
    ).rejects.toThrow();
    expect(await readFile(dest, "utf8")).toBe("other");
    expect(await readFile(join(root, name), "utf8")).toBe("a new idea");
    await expect(
      local.search(root, { query: "notes" }, AbortSignal.abort()),
    ).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
