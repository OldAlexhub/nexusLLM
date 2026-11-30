import fs from "node:fs/promises";
import path from "node:path";
const runtime = JSON.parse(
  await fs.readFile("workers/studio/runtime-manifest.json"),
);
const media = JSON.parse(
  await fs.readFile("workers/studio/media-manifest.json"),
);
const packages = new Map();
const add = (ecosystem, name, version) => {
  packages.set(`${ecosystem}:${name}:${version}`, {
    package: { ecosystem, name },
    version,
  });
};
for (const p of runtime.search.packages) add("PyPI", p.name, p.version);
for (const f of [...runtime.science.files, ...media.speech.files]) {
  const filename = path.basename(new URL(f.url).pathname);
  if (!filename.endsWith(".whl")) continue;
  const [name, version] = filename.split("-");
  add("PyPI", name.replaceAll("_", "-"), version);
}
add("npm", "pyodide", runtime.science.version.match(/^pyodide-(.*?)_webr/)[1]);
add("npm", "webr", "0.6.1");
const queries = [...packages.values()];
const response = await fetch("https://api.osv.dev/v1/querybatch", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ queries }),
  signal: AbortSignal.timeout(60000),
});
if (!response.ok) throw Error(`OSV lookup failed: ${response.status}`);
const { results } = await response.json();
if (results.length !== queries.length) throw Error("Incomplete OSV response");
const evidence = {
  at: new Date().toISOString(),
  provider: "https://api.osv.dev/v1/querybatch",
  scope:
    "Known advisories for optional runtime Python wheels and Pyodide/webR npm packages. Does not audit embedded CPython, Deno, R, SearXNG source, native libraries, GPU drivers or model weights; not proof of absence of vulnerabilities.",
  packages: queries.map((q, i) => ({
    ...q,
    advisories: results[i].vulns ?? [],
    nextPageToken: results[i].next_page_token ?? null,
  })),
};
evidence.passed = evidence.packages.every(
  (p) => !p.advisories.length && !p.nextPageToken,
);
await fs.mkdir(".nxllm-dev/studio2-acceptance", { recursive: true });
await fs.writeFile(
  ".nxllm-dev/studio2-acceptance/advisories-evidence.json",
  JSON.stringify(evidence, null, 2),
);
console.log(
  JSON.stringify({
    packages: queries.length,
    passed: evidence.passed,
    findings: evidence.packages
      .filter((p) => p.advisories.length || p.nextPageToken)
      .map((p) => ({ ...p, advisories: p.advisories.length })),
  }),
);
if (!evidence.passed) process.exitCode = 1;
