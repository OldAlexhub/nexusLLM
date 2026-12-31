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
module.exports = { webCheck };
