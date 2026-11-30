// Maintainer-only lock generation; end-user installation never resolves floating versions.
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
const root = ".nxllm-dev/studio2-prototype";
const hash = (b) => createHash("sha256").update(b).digest("hex");
const file = async (path, url, destination, archive) => {
  const b = await fs.readFile(path);
  return {
    url,
    sha256: hash(b),
    size: b.length,
    destination,
    ...(archive ? { archive } : {}),
  };
};
const pyodideVersion = "314.0.8";
const downloadFile = async (url, destination, archive, expectedHash) => {
  const response = await fetch(url);
  if (!response.ok) throw Error(url + ": " + response.status);
  const b = Buffer.from(await response.arrayBuffer());
  if (expectedHash && hash(b) !== expectedHash)
    throw Error("Upstream package hash mismatch");
  return {
    url,
    sha256: hash(b),
    size: b.length,
    destination,
    ...(archive ? { archive } : {}),
  };
};
const science = [
  {
    url: "https://github.com/denoland/deno/releases/download/v2.9.8/deno-x86_64-pc-windows-msvc.zip",
    sha256: "cba84b26e0df5ae7f74fc66b86a95b866872a86292ebd84fa1e959927edd93bf",
    size: 42917472,
    destination: ".",
    archive: "zip",
  },
  await downloadFile(
    `https://registry.npmjs.org/pyodide/-/pyodide-${pyodideVersion}.tgz`,
    "pyodide",
    "tgz",
  ),
  await file(
    root + "/webr-0.6.1.tgz",
    "https://registry.npmjs.org/webr/-/webr-0.6.1.tgz",
    "webr",
    "tgz",
  ),
];
const lock = await (
  await fetch(
    `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full/pyodide-lock.json`,
  )
).json();
const names = new Set();
function add(n) {
  if (names.has(n)) return;
  names.add(n);
  lock.packages[n].depends.forEach(add);
}
["numpy", "pandas", "scipy", "scikit-learn", "matplotlib"].forEach(add);
for (const n of names) {
  const p = lock.packages[n];
  science.push(
    await downloadFile(
      `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full/` + p.file_name,
      "pyodide/" + p.file_name,
      undefined,
      p.sha256,
    ),
  );
}
const training = JSON.parse(
  await fs.readFile("workers/training/runtime-manifest.json"),
);
const source = "ac80ddb032691c723bdf0ecb4ab71848036a6cb7";
const search = [
  { ...training.python.file, destination: "python", archive: "zip" },
  await file(
    root + "/searx.tar.gz",
    `https://codeload.github.com/searxng/searxng/tar.gz/${source}`,
    "source",
    "tgz",
  ),
];
const report = JSON.parse(await fs.readFile(root + "/searx-report.json"));
const packages = [];
for (const p of report.install) {
  const url = p.download_info.url;
  const size = Number(
    (await fetch(url, { method: "HEAD" })).headers.get("content-length"),
  );
  search.push({
    url,
    sha256: p.download_info.archive_info.hashes.sha256,
    size,
    destination: "packages",
    archive: "zip",
  });
  packages.push({
    name: p.metadata.name,
    version: p.metadata.version,
    license:
      p.metadata.license_expression ||
      p.metadata.license ||
      "See package dist-info license",
  });
}
await fs.writeFile(
  "workers/studio/runtime-manifest.json",
  JSON.stringify(
    {
      version: 1,
      platform: "win32-x64",
      runnerSha256: hash(await fs.readFile("workers/studio/job-runner.exe")),
      science: {
        version: `pyodide-${pyodideVersion}_webr-0.6.1_deno-2.9.8`,
        license:
          "Deno MIT; Pyodide MPL-2.0; CPython PSF-2.0; webR binaries GPL-3.0, JavaScript MIT; R GPL-2.0-or-later; scientific packages retain their bundled licenses",
        files: science,
      },
      search: {
        version: source,
        license:
          "SearXNG AGPL-3.0-or-later; Waitress ZPL-2.1; CPython PSF-2.0; dependencies retain their bundled licenses",
        source: `https://github.com/searxng/searxng/tree/${source}`,
        packages,
        files: search,
      },
    },
    null,
    2,
  ) + "\n",
);
console.log(
  "Pinned science and search manifests written. Review licenses and upstream hashes before release.",
);
