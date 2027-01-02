const fs = require("node:fs/promises");
const path = require("node:path");
const { safePath, snapshot } = require("./builder.cjs");

// Only enumerate regular source files. Names, like contents, stay local until
// the user approves this set. Never load a whole tree into a model prompt.
async function gather(
  root,
  prompt,
  { signal, dirty = () => false, confirm, progress },
) {
  const candidates = [];
  const queue = [""];
  const tokens = new Set(
    prompt
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2),
  );
  let scanned = 0;
  progress("Finding relevant project files…");
  outer: for (const dir of queue) {
    signal.throwIfAborted();
    const folder = path.join(root, dir);
    if (
      (await fs.realpath(folder)) !== folder ||
      (await fs.lstat(folder)).isSymbolicLink()
    )
      continue;
    for await (const entry of await fs.opendir(folder)) {
      if (++scanned > 2500) break outer;
      if (
        entry.isSymbolicLink() ||
        /^(?:\.|node_modules$|build$|dist$|coverage$|target$|vendor$|__pycache__|secrets?|credentials?|auth[.-]|private[.-])/i.test(
          entry.name,
        )
      )
        continue;
      const name = dir ? dir + "/" + entry.name : entry.name;
      try {
        safePath(name);
      } catch {
        continue;
      }
      if (entry.isDirectory() && name.split("/").length < 5) queue.push(name);
      if (
        !entry.isFile() ||
        !/^(?:AGENTS\.md|README\.md|package\.json|[\w .-]+\.(?:[cm]?[jt]sx?|html?|css|vue|svelte|py|go|rs|java))$/i.test(
          entry.name,
        ) ||
        /\.min\./i.test(entry.name)
      )
        continue;
      const words = entry.name.toLowerCase().split(/[^a-z0-9]+/);
      const rank =
        (prompt.toLowerCase().includes(name.toLowerCase()) ? 40 : 0) +
        (name === "AGENTS.md" ? 30 : 0) +
        words.filter((w) => tokens.has(w)).length * 10 +
        (/^(?:index|app|main|style|package|readme)\./i.test(entry.name)
          ? 6
          : 0) -
        name.split("/").length;
      candidates.push({ name, rank });
    }
  }
  // Search saved source locally before asking which files may leave the editor.
  const ranked = [];
  const terms = [...tokens]
    .filter(
      (w) =>
        w.length >= 3 &&
        !/^(?:the|with|and|this|that|how|what|why|where|fix|additions|from|for|file|project|function|plan|code|review|explain|does|are|our|app|src|you|please|can|test|tests)$/.test(
          w,
        ),
    )
    .slice(0, 16);
  let scannedChars = 0;
  for (const { name, rank } of candidates
    .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name))
    .slice(0, 180)) {
    signal.throwIfAborted();
    if (dirty(path.join(root, name))) continue;
    try {
      const content = await snapshot(root, name);
      if (!content) continue;
      scannedChars += content.length;
      if (scannedChars > 2500000) break;
      if (content.length > 20000) continue;
      const words = new Set(content.toLowerCase().split(/[^a-z0-9]+/));
      const score = terms.reduce(
        (n, t) =>
          n +
          (words.has(t)
            ? /\b(?:function|class|const|let|def|fn|func|interface|type)\s+$/i.test(
                content.slice(0, content.toLowerCase().indexOf(t)),
              )
              ? 16
              : 7
            : 0),
        0,
      );
      ranked.push({ name, rank: rank + score, content });
    } catch {
      /* Unsupported paths are never included. */
    }
  }
  const files = [];
  let budget = 20000;
  for (const { name, content } of ranked.sort((a, b) => b.rank - a.rank)) {
    if (content.length > budget) continue;
    files.push({ path: name, content });
    budget -= content.length;
    if (files.length === 6) break;
  }
  if (!files.length) return [];
  if (!(await confirm(files.map((f) => f.path))))
    throw Error("No project files were shared.");
  signal.throwIfAborted();
  return files;
}

async function inspect(
  connection,
  { mode, root, prompt, history, signal, progress, confirm, dirty },
) {
  if (
    !root ||
    !/^(?:(?:please|can you|could you|would you)\s+)*(?:explain|review|audit|inspect|analyze|debug|plan|where|which|what|how|why|trace|find|fix|refactor|edit|update|patch|improve|change|repair|upgrade|optimize|migrate|implement|add|use)\b/i.test(
      prompt,
    )
  )
    return [];
  if (
    mode === "Build" &&
    history.some((t) => t.written?.root === root) &&
    !/\b(?:repo|project|codebase|function|class|module|tests?)\b|\.\w{1,5}\b/i.test(
      prompt,
    )
  )
    return [];
  if (
    mode === "Chat" &&
    !/\b(?:repo|repository|project|folder|workspace|codebase|this app|this code|implemented|defined|function|method|module|tests?|imported)\b|\.\w{1,5}\b/i.test(
      prompt,
    )
  )
    return [];
  return gather(root, prompt, {
    signal,
    progress,
    dirty,
    confirm: (names) =>
      confirm(
        "Include relevant source files?",
        [
          root,
          ...names,
          "",
          "Share these saved files with " +
            connection.url +
            " for this request. Changes require review.",
        ].join("\n"),
        "Include files",
      ),
  });
}
module.exports = { inspect };
