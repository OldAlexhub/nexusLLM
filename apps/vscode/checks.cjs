// Parse JSX as data before a draft reaches the filesystem. Never execute
// model output to decide whether it is ready for review.
function parseSource(file, source) {
  return require("@babel/parser").parse(source, {
    sourceType: /\.cjs$/i.test(file) ? "commonjs" : "unambiguous",
    plugins: [
      ...(/\.[cm]?tsx?$/i.test(file) ? ["typescript"] : []),
      ...(/\.(?:jsx?|tsx)$/i.test(file) ? ["jsx"] : []),
      "decorators-legacy",
    ],
  });
}
function checkJsx(file, source) {
  const tree = parseSource(file, source);
  const bindings = new Set(),
    handlers = new Set();
  const stack = [tree.program];
  while (stack.length) {
    const n = stack.pop();
    if (!n || typeof n !== "object") continue;
    if (n.type === "Identifier") continue;
    if (
      n.type === "JSXAttribute" &&
      /^on[A-Z]/.test(n.name.name) &&
      n.value?.expression?.type === "Identifier"
    )
      handlers.add(n.value.expression.name);
    if (n.id?.name) bindings.add(n.id.name);
    if (n.local?.name) bindings.add(n.local.name);
    if (n.type === "VariableDeclarator")
      stack.push({ type: "Binding", pattern: n.id });
    for (const param of n.params || [])
      stack.push({ type: "Binding", pattern: param });
    if (n.type === "Binding") {
      const p = n.pattern;
      if (p?.name) bindings.add(p.name);
      if (p?.type === "ObjectPattern")
        for (const prop of p.properties)
          stack.push({ type: "Binding", pattern: prop.value || prop.argument });
      if (p?.type === "ArrayPattern")
        for (const el of p.elements)
          stack.push({ type: "Binding", pattern: el });
      if (p?.type === "AssignmentPattern")
        stack.push({ type: "Binding", pattern: p.left });
      continue;
    }
    for (const child of Object.values(n)) {
      if (Array.isArray(child)) {
        for (const item of child) if (item?.type) stack.push(item);
      } else if (child?.type) stack.push(child);
    }
  }
  for (const name of handlers)
    if (!bindings.has(name))
      throw Error(
        file +
          " uses undeclared event handler " +
          name +
          ". Define it or use an existing handler.",
      );
}
// Check the assembled web entry point, including scripts that will actually
// execute. Indexing a standalone app.js alone misses stale inline copies.
function webCheck(files) {
  const entries = new Map(files.map((f) => [f.path, f.content]));
  const html = entries.get("index.html");
  if (!html || !/<(?:html|script)\b/i.test(html)) return;
  const scripts = [];
  const linked = new Set();
  let external = false;
  for (const [, attrs, body] of html.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
  )) {
    if (/\btype=["'](?:application\/json|importmap)/i.test(attrs)) continue;
    const src = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!src) scripts.push(body);
    else if (/^(?:https?:)?\/\//i.test(src)) external = true;
    else {
      const name = src.split(/[?#]/)[0].replace(/^\.?\//, "");
      linked.add(name);
      if (entries.has(name)) scripts.push(entries.get(name));
    }
  }
  const code = scripts.join("\n");
  const issues = [];
  for (const name of linked) {
    const entry = entries.get(name);
    if (
      entry &&
      /\.[jt]sx$/i.test(name) &&
      /from\s*["']react(?:\/|["'])/.test(entry) &&
      !/\b(?:render|hydrateRoot|hydrate)\s*\(/.test(entry)
    )
      issues.push(
        name +
          " is the React entry point but never mounts the app. Render it into the HTML root with createRoot.",
      );
  }
  if (
    entries.has("app.js") &&
    !linked.has("app.js") &&
    !/\bimport\b|type=["']module/i.test(html) &&
    (!linked.size || code.includes("new THREE.Scene("))
  )
    issues.push(
      "index.html does not load app.js. Use a single entry point, remove duplicate inline logic and link the intended script.",
    );
  if (
    /\bnew\s+THREE\.(?:MeshPhongMaterial|MeshLambertMaterial|MeshStandardMaterial|MeshPhysicalMaterial)\s*\(/.test(
      code,
    ) &&
    /\bnew\s+THREE\.Scene\s*\(/.test(code) &&
    !/\b(?:Ambient|Hemisphere|Directional|Point|Spot|RectArea)Light\b|\.environment\s*=|\bemissive\s*:/.test(
      code,
    )
  )
    issues.push(
      "The active Three.js scene uses a lit material without a light source. Add lighting to the scene and ensure the camera and orbit target face the object.",
    );
  if (
    !/\b(?:innerHTML|outerHTML|insertAdjacentHTML|createElement|document\.write)\b/.test(
      code,
    )
  ) {
    const ids = new Set(
      [...html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]),
    );
    for (const [, id] of code.matchAll(
      /document\.getElementById\(\s*["']([\w-]+)["']\s*\)\.(?:addEventListener|style|value|textContent|classList)\b/g,
    ))
      if (!ids.has(id)) issues.push("Script uses missing HTML id " + id + ".");
  }
  return { issues: [...new Set(issues)].slice(0, 4), external };
}
// Check only static links whose targets are known. A file present on disk
// need not be uploaded just to resolve an import. Never evaluate the draft.
const script = /\.[cm]?[jt]sx?$/i;
function interfaceOf(file, source) {
  const names = new Set(),
    imports = [];
  let opaque = false;
  const name = (n) => n?.name ?? n?.value;
  for (const n of parseSource(file, source).program.body) {
    if (n.type === "ImportDeclaration") {
      if (n.importKind === "type") continue;
      imports.push({
        from: n.source.value,
        symbols: n.specifiers.flatMap((s) =>
          s.type === "ImportDefaultSpecifier"
            ? ["default"]
            : s.type === "ImportSpecifier" && s.importKind !== "type"
              ? [name(s.imported)]
              : [],
        ),
      });
    }
    if (n.type === "ExportDefaultDeclaration") names.add("default");
    if (n.type === "ExportAllDeclaration" || n.type === "TSExportAssignment")
      opaque = true;
    if (n.type === "ExportNamedDeclaration") {
      for (const s of n.specifiers) names.add(name(s.exported));
      const decl = n.declaration;
      if (decl?.id?.name) names.add(decl.id.name);
      for (const d of decl?.declarations || []) {
        if (d.id.name) names.add(d.id.name);
        else opaque = true;
      }
    }
    if (n.type.startsWith("Export") && n.source)
      imports.push({ from: n.source.value, symbols: [] });
  }
  return {
    imports,
    names,
    opaque: opaque || /\b(?:module\.exports|exports\.)/.test(source),
  };
}
async function projectIssues(entries, changes, exists) {
  const posix = require("node:path").posix;
  const modules = new Map(),
    issues = [];
  const changed = new Set(changes.map((c) => c.name));
  const fresh = changes.some(
    (c) => c.name === "package.json" && c.before === null,
  );
  let pkg;
  try {
    pkg = JSON.parse(entries.get("package.json"));
  } catch {}
  const vite = !!(pkg?.devDependencies?.vite || pkg?.dependencies?.vite);
  const html = entries.get("index.html");
  if (
    fresh &&
    vite &&
    pkg?.scripts?.dev === "vite" &&
    !html &&
    !(await exists("index.html"))
  )
    issues.push(
      "package.json starts Vite but index.html is missing. Add the page and load a module entry.",
    );
  for (const [file, src] of entries) {
    if (script.test(file)) {
      try {
        modules.set(file, interfaceOf(file, src));
      } catch {
        // Existing sources may use an unsupported dialect. Generated files
        // are parsed separately during generation with targeted feedback.
      }
    }
  }
  if (html && vite) {
    const imports = [];
    for (const [, attrs] of html.matchAll(/<script\b([^>]*)>/gi)) {
      const src = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
      if (!src || /^(?:[a-z]+:|\/\/)/i.test(src)) continue;
      const from = "./" + src.replace(/^\.?\//, "");
      imports.push({ from, symbols: [] });
      if (
        changed.has("index.html") &&
        /\.[jt]sx$/.test(from) &&
        !/\btype\s*=\s*["']?module\b/i.test(attrs)
      )
        issues.push("index.html must load " + src + " as a module.");
    }
    if (fresh && !imports.length && !/<script\b/i.test(html))
      issues.push("index.html has no script to start the Vite application.");
    modules.set("index.html", { imports });
  }
  let probes = 0;
  for (const [file, mod] of modules) {
    for (const { from, symbols } of mod.imports) {
      if (issues.length >= 5) return issues;
      if (!/^\.{1,2}\//.test(from)) {
        if (fresh && vite && /^(?:react|react-dom)(?:\/|$)/.test(from)) {
          const dep = from.split("/")[0];
          if (!pkg.dependencies?.[dep] && !pkg.devDependencies?.[dep])
            issues.push(
              file +
                " imports " +
                dep +
                " but package.json does not declare it.",
            );
        }
        continue;
      }
      if (/[?#]/.test(from)) continue;
      const base = posix.join(posix.dirname(file), from);
      if (base.startsWith("../") || base === "..") continue;
      const options = [base];
      if (!posix.extname(base)) {
        for (const ext of ["js", "jsx", "ts", "tsx", "mjs", "mts", "json"])
          options.push(base + "." + ext, base + "/index." + ext);
      } else if (/\.js$/.test(base) && /\.tsx?$/.test(file)) {
        options.push(base.slice(0, -2) + "ts", base.slice(0, -2) + "tsx");
      }
      const dest = options.find((p) => entries.has(p));
      if (!dest) {
        if (!changed.has(file) || probes >= 120) continue;
        let found = false;
        for (const p of options) {
          if (++probes > 120 || (await exists(p))) {
            found = true;
            break;
          }
        }
        if (!found)
          issues.push(
            file +
              " imports " +
              from +
              " which is missing. Fix the path or add its implementation.",
          );
        continue;
      }
      if (!changed.has(file) && !changed.has(dest)) continue;
      const target = modules.get(dest);
      if (!target || target.opaque || !target.names.size) continue;
      for (const symbol of symbols) {
        if (!target.names.has(symbol))
          issues.push(
            file +
              " imports " +
              symbol +
              " from " +
              dest +
              " but it exports " +
              [...target.names].slice(0, 12).join(", ") +
              ". Match the imports and exports.",
          );
      }
    }
  }
  return [...new Set(issues)].slice(0, 5);
}
module.exports = { webCheck, checkJsx, parseSource, projectIssues };
