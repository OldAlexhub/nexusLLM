import { posix } from "node:path";
import type { CodeFile } from "./parser";

export function dependencies(
  file: Pick<CodeFile, "path" | "imports">,
  paths: Set<string>,
) {
  return file.imports.map((specifier) => {
    if (!specifier.startsWith("."))
      return { specifier, path: null, external: true };
    const path = posix.normalize(
      posix.join(posix.dirname(file.path), specifier),
    );
    const candidates = [
      path,
      ...[
        ".ts",
        ".tsx",
        ".js",
        ".jsx",
        ".mjs",
        ".mts",
        ".cjs",
        ".cts",
        "/index.ts",
        "/index.tsx",
        "/index.js",
        "/index.mjs",
        "/index.cjs",
      ].map((suffix) => path + suffix),
      path.replace(/\.js$/, ".ts"),
      path.replace(/\.js$/, ".tsx"),
      path.replace(/\.mjs$/, ".mts"),
      path.replace(/\.cjs$/, ".cts"),
    ];
    return {
      specifier,
      path: candidates.find((candidate) => paths.has(candidate)) ?? null,
      external: false,
    };
  });
}
const stop = new Set(
  "the and for are this that with from into should would could file files code fix change update make please need error bug function test tests".split(
    " ",
  ),
);
const words = (text: string) =>
  [
    ...new Set(
      (
        text
          .replace(/([a-z])([A-Z])/g, "$1 $2")
          .toLowerCase()
          .match(/[\p{L}\p{N}]{2,}/gu) ?? []
      ).filter((word) => !stop.has(word)),
    ),
  ].slice(0, 32);
const isTest = (path: string) =>
  /(?:^|\/)(?:tests?|__tests__)(?:\/|$)|\.(?:test|spec)\./i.test(path);

/** Bounded lexical and import-graph selection. This is evidence for context, not a correctness verdict. */
export function selectRepositoryContext(
  files: CodeFile[],
  instruction: string,
  anchors: string[] = [],
  maxChars = 8000,
) {
  const paths = new Set(files.map((file) => file.path));
  const graph = new Map(
    files.map((file) => [file.path, dependencies(file, paths)]),
  );
  const terms = words(instruction);
  const documents = files.map((file) => ({
    file,
    lower: file.content.toLowerCase(),
    names: words(file.path + " " + file.symbols.map((s) => s.name).join(" ")),
  }));
  const frequencies = new Map(
    terms.map((term) => [
      term,
      documents.filter(
        (doc) => doc.lower.includes(term) || doc.names.includes(term),
      ).length,
    ]),
  );
  const ranked = documents.map(({ file, lower, names }) => {
    let score = 0;
    const reasons: string[] = [];
    if (anchors.includes(file.path)) {
      score += 1000;
      reasons.push("Selected source file");
    }
    if (instruction.toLowerCase().includes(file.path.toLowerCase())) {
      score += 100;
      reasons.push("Path named in the request");
    }
    for (const term of terms) {
      const importance =
        1 + Math.log((files.length + 1) / (1 + (frequencies.get(term) ?? 0)));
      if (names.includes(term)) {
        score += 6 * importance;
        reasons.push(`Path or symbol matches ${term}`);
      } else if (lower.includes(term)) {
        score += importance;
        reasons.push(`Source mentions ${term}`);
      }
    }
    return { file, score, reasons };
  });
  const seeds = ranked
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path))
    .slice(0, 3);
  const seedPaths = new Set(seeds.map((row) => row.file.path));
  for (const row of ranked)
    if (!seedPaths.has(row.file.path)) {
      for (const seed of seeds) {
        if (
          graph.get(seed.file.path)!.some((edge) => edge.path === row.file.path)
        ) {
          row.score += 12;
          row.reasons.push(`Imported by ${seed.file.path}`);
        }
        if (
          graph.get(row.file.path)!.some((edge) => edge.path === seed.file.path)
        ) {
          row.score += isTest(row.file.path) ? 24 : 12;
          row.reasons.push(
            `${isTest(row.file.path) ? "Test imports" : "Imports"} ${seed.file.path}`,
          );
        }
      }
    }
  ranked.sort(
    (a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path),
  );
  const selected: typeof ranked = [],
    omitted: { path: string; reason: string }[] = [];
  let chars = 0;
  for (const row of ranked) {
    if (!row.score) continue;
    if (selected.length >= 3) {
      if (omitted.length < 30)
        omitted.push({
          path: row.file.path,
          reason: "Three-file context limit",
        });
      continue;
    }
    if (chars + row.file.content.length > maxChars) {
      if (omitted.length < 30)
        omitted.push({
          path: row.file.path,
          reason: "Complete file exceeds the remaining context budget",
        });
      continue;
    }
    selected.push(row);
    chars += row.file.content.length;
  }
  const chosen = new Set(selected.map((row) => row.file.path));
  const dependents = files.filter(
    (file) =>
      !chosen.has(file.path) &&
      graph.get(file.path)!.some((edge) => edge.path && chosen.has(edge.path)),
  );
  return {
    scannedFiles: files.length,
    sourceCharacters: chars,
    maxSourceCharacters: maxChars,
    selected: selected.map(({ file, score, reasons }) => ({
      path: file.path,
      sha256: file.sha256,
      characters: file.content.length,
      score: Number(score.toFixed(3)),
      reasons: [...new Set(reasons)].slice(0, 6),
      test: isTest(file.path),
      syntaxErrors: file.diagnostics.length,
    })),
    omitted,
    affectedDependents: dependents
      .slice(0, 50)
      .map((file) => ({ path: file.path, test: isTest(file.path) })),
    unresolvedImports: selected
      .flatMap((row) =>
        graph
          .get(row.file.path)!
          .filter((edge) => !edge.external && !edge.path)
          .map((edge) => ({ path: row.file.path, specifier: edge.specifier })),
      )
      .slice(0, 50),
  };
}
