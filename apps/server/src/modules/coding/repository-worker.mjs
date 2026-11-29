import { parentPort, workerData } from "node:worker_threads";
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { unzipSync } from "fflate";
import ts from "typescript";

// Uploaded source is parsed as data. No repository module, hook, script or configuration is executed.
const MAX_FILE = 200_000,
  MAX_TOTAL = 20 * 1024 ** 2,
  MAX_FILES = 1000;
const ignored =
  /(?:^|\/)(?:\.git|node_modules|vendor|dist|build|coverage|\.next|__pycache__|\.venv|venv)(?:\/|$)/i;
const extensions = new Set(
  "js mjs cjs jsx ts tsx mts cts py rb go rs c h cc cpp hpp cs java kt swift php sh ps1 sql md mdx txt json yaml yml toml ini xml html css scss vue svelte".split(
    " ",
  ),
);
function pathOf(value) {
  const path = value.replaceAll("\\", "/");
  if (
    !path ||
    path.length > 240 ||
    /[\x00-\x1f\x7f:*?"<>|]/.test(path) ||
    path.startsWith("/") ||
    path
      .replace(/\/$/, "")
      .split("/")
      .some(
        (part) =>
          !part ||
          part === ".." ||
          part === "." ||
          part.endsWith(" ") ||
          part.endsWith(".") ||
          /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
      )
  )
    throw new Error("Repository contains an unsafe filename.");
  return path;
}
function allowed(path) {
  const name = posix.basename(path);
  return (
    !ignored.test(path) &&
    !/^\.env(?:$|\.)/i.test(name) &&
    !/\.(pem|key|pfx|p12)$/i.test(name) &&
    (extensions.has(posix.extname(name).slice(1).toLowerCase()) ||
      ["Dockerfile", "Makefile", "LICENSE", ".gitignore"].includes(name))
  );
}
function analyze(path, content) {
  if (
    Buffer.byteLength(content, "utf8") > MAX_FILE ||
    content.includes("\0") ||
    Buffer.from(content).toString("utf8") !== content
  )
    throw new Error(
      "Source files must be valid UTF-8 text no larger than 200 KB each.",
    );
  const ext = posix.extname(path).slice(1).toLowerCase();
  const symbols = [],
    imports = [],
    diagnostics = [];
  if (["js", "jsx", "ts", "tsx", "mjs", "cjs", "mts", "cts"].includes(ext)) {
    const source = ts.createSourceFile(
      path,
      content,
      ts.ScriptTarget.Latest,
      true,
    );
    function visit(node) {
      if (
        symbols.length < 300 &&
        node.name &&
        (ts.isFunctionDeclaration(node) ||
          ts.isClassDeclaration(node) ||
          ts.isInterfaceDeclaration(node) ||
          ts.isTypeAliasDeclaration(node) ||
          ts.isEnumDeclaration(node) ||
          ts.isMethodDeclaration(node) ||
          ts.isVariableDeclaration(node))
      ) {
        const position = source.getLineAndCharacterOfPosition(
          node.getStart(source),
        );
        symbols.push({
          name: node.name.getText(source).slice(0, 120),
          kind: ts.SyntaxKind[node.kind],
          line: position.line + 1,
        });
      }
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      )
        imports.push(node.moduleSpecifier.text);
      if (
        ts.isCallExpression(node) &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0]) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === "require"))
      )
        imports.push(node.arguments[0].text);
      ts.forEachChild(node, visit);
    }
    visit(source);
    for (const diagnostic of source.parseDiagnostics.slice(0, 50)) {
      const position = source.getLineAndCharacterOfPosition(
        diagnostic.start ?? 0,
      );
      diagnostics.push({
        line: position.line + 1,
        column: position.character + 1,
        code: diagnostic.code,
        message: ts.flattenDiagnosticMessageText(diagnostic.messageText, " "),
      });
    }
  } else if (ext === "json") {
    try {
      JSON.parse(content);
    } catch (error) {
      diagnostics.push({
        line: 1,
        column: 1,
        code: "json",
        message: String(error.message).slice(0, 250),
      });
    }
  }
  return {
    path,
    content,
    sha256: createHash("sha256").update(content).digest("hex"),
    language: ext || "text",
    symbols,
    imports: [...new Set(imports)].slice(0, 200),
    diagnostics,
  };
}
try {
  let files = [],
    skipped = 0;
  if (workerData.zip) {
    const data = new Uint8Array(workerData.zip);
    if (data.byteLength > 10 * 1024 ** 2)
      throw new Error("Repository ZIP is limited to 10 MB.");
    let entries = 0,
      expanded = 0;
    const names = new Set();
    let archiveRoot;
    const selected = workerData.allowedPaths
      ? new Set(workerData.allowedPaths)
      : null;
    const sourcePath = (name) => {
      const path = pathOf(name);
      if (!workerData.stripRoot) return path;
      const slash = path.indexOf("/");
      if (slash < 1)
        throw new Error("Remote archive must have one enclosing folder.");
      const root = path.slice(0, slash);
      archiveRoot ??= root;
      if (root !== archiveRoot)
        throw new Error("Remote archive has conflicting enclosing folders.");
      return path.slice(slash + 1);
    };
    const included = (path) =>
      allowed(path) && (!selected || selected.has(path));
    unzipSync(data, {
      filter(file) {
        const path = sourcePath(file.name);
        if (++entries > 5000)
          throw new Error("Repository ZIP has too many entries.");
        if (!path || path.endsWith("/")) return false;
        if (!included(path)) {
          skipped++;
          return false;
        }
        const folded = path.toLocaleLowerCase("en-US");
        if (names.has(folded))
          throw new Error(
            "Repository contains duplicate or case-colliding paths.",
          );
        names.add(folded);
        expanded += file.originalSize;
        if (
          file.originalSize > MAX_FILE ||
          expanded > MAX_TOTAL ||
          names.size > MAX_FILES
        )
          throw new Error(
            "Repository exceeds 1000 files, 200 KB per file or 20 MB expanded text. Upload a smaller source snapshot.",
          );
        return false;
      },
    });
    const archive = unzipSync(data, {
      filter: (file) =>
        !file.name.endsWith("/") && included(sourcePath(file.name)),
    });
    for (const [name, bytes] of Object.entries(archive)) {
      if (bytes.byteLength > MAX_FILE)
        throw new Error("Expanded source file exceeds its declared limit.");
      const content = new TextDecoder("utf-8", {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes);
      files.push(analyze(sourcePath(name), content));
    }
  } else {
    if (!Array.isArray(workerData.files) || workerData.files.length > 10)
      throw new Error("Analyze at most ten changed files at once.");
    files = workerData.files.map((file) => {
      const path = pathOf(file.path);
      if (!allowed(path))
        throw new Error(
          "This file type is excluded from repository snapshots.",
        );
      return analyze(path, file.content);
    });
  }
  if (!files.length) throw new Error("No supported source files were found.");
  parentPort.postMessage({ files, skipped });
} catch (error) {
  parentPort.postMessage({ error: String(error.message).slice(0, 500) });
}
