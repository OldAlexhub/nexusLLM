// Parse JSX as data before a draft reaches the filesystem. Never execute
// model output to decide whether it is ready for review.
function checkJsx(file, source) {
  const tree = require("@babel/parser").parse(source, {
    sourceType: "module",
    plugins: file.endsWith(".tsx") ? ["typescript", "jsx"] : ["jsx"],
  });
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
module.exports = { webCheck, checkJsx };
