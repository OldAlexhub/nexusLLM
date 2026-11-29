// Exact wheel inventory; optional public OSV lookup sends package names/versions only.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const locks = [
  "workers/training/packages-win32.json",
  "workers/training/packages-win32-cuda.json",
];
const packages = locks.map((path) => JSON.parse(readFileSync(path, "utf8")));
for (const [index, items] of packages.entries()) {
  const components = items.map((item) => ({
    type: "library",
    name: item.name,
    version: item.version,
    purl: `pkg:pypi/${item.name}@${encodeURIComponent(item.version)}`,
    hashes: [{ alg: "SHA-256", content: item.sha256 }],
    externalReferences: [{ type: "distribution", url: item.url }],
    licenses: [{ license: { name: item.license } }],
    ...(index === 1 && item.name === "torch"
      ? {
          properties: [
            {
              name: "nexus:additional-vendor-terms",
              value:
                "Bundled NVIDIA components and host driver have separate vendor licenses; PyTorch wheel metadata is not a complete license inventory of vendor binaries. See docs/LICENSE_REGISTRY.md.",
            },
          ],
        }
      : {}),
  }));
  writeFileSync(
    `docs/SBOM-training${index ? "-cuda" : ""}.cdx.json`,
    JSON.stringify(
      { bomFormat: "CycloneDX", specVersion: "1.6", version: 1, components },
      null,
      2,
    ) + "\n",
  );
}
if (process.argv.includes("--audit")) {
  const unique = [
    ...new Map(
      packages
        .flat()
        .map((p) => [
          `${p.name}@${p.version.split("+")[0]}`,
          { name: p.name, version: p.version.split("+")[0] },
        ]),
    ).values(),
  ];
  const report = {
    at: new Date().toISOString(),
    provider: "https://api.osv.dev/v1/querybatch",
    scope:
      "Known advisories for pinned Python package versions. Local wheel build tags normalized for PyPI queries; no binary analysis, CUDA/driver audit or proof of absence of vulnerabilities.",
    locks: Object.fromEntries(
      locks.map((path) => [
        path,
        createHash("sha256").update(readFileSync(path)).digest("hex"),
      ]),
    ),
    results: [],
    status: "running",
  };
  try {
    let pending = unique.map((p, index) => ({
      index,
      query: {
        package: { name: p.name, ecosystem: "PyPI" },
        version: p.version,
      },
    }));
    report.results = unique.map((p) => ({ ...p, vulnerabilities: [] }));
    for (let page = 0; pending.length; page++) {
      if (page >= 10)
        throw new Error("OSV pagination exceeded its bounded limit.");
      const response = await fetch(report.provider, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ queries: pending.map((p) => p.query) }),
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok)
        throw new Error(`OSV returned HTTP ${response.status}.`);
      const body = await response.json();
      if (
        !Array.isArray(body.results) ||
        body.results.length !== pending.length
      )
        throw new Error("Incomplete OSV response.");
      const next = [];
      body.results.forEach((result, i) => {
        report.results[pending[i].index].vulnerabilities.push(
          ...(result.vulns ?? []),
        );
        if (result.next_page_token)
          next.push({
            ...pending[i],
            query: { ...pending[i].query, page_token: result.next_page_token },
          });
      });
      pending = next;
    }
    report.status = "queried";
    report.packagesWithAdvisories = report.results.filter(
      (p) => p.vulnerabilities.length,
    ).length;
    if (report.packagesWithAdvisories) process.exitCode = 1;
  } catch (error) {
    report.status = "incomplete";
    report.error = error.message;
    process.exitCode = 1;
  }
  const path = `benchmarks/results/${report.at.replace(/[:.]/g, "-")}-training-advisories.json`;
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n");
  console.log(
    JSON.stringify({
      path,
      status: report.status,
      packages: unique.length,
      packagesWithAdvisories: report.packagesWithAdvisories,
      error: report.error,
    }),
  );
}
