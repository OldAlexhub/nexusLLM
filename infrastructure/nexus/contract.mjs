// Read-only access to Nexus's actual detection, wiring and runtime functions.
// A shipped main.mjs.map can be used when the installed server differs from its checkout.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

export async function loadNexusContract({ nexusRoot, sourceMap, outputDir }) {
  const entries = {
    detection: "packages/detection/src/analyze.ts",
    wiring: "packages/database/src/wiring.ts",
    environment: "packages/runtime/src/env.ts",
    command: "packages/runtime/src/resolve.ts",
  };
  let sources, evidence;
  if (sourceMap) {
    const bytes = readFileSync(sourceMap);
    const map = JSON.parse(bytes.toString("utf8"));
    sources = new Map();
    for (let i = 0; i < map.sources.length; i++) {
      const path = map.sources[i]
        .replaceAll("\\", "/")
        .match(/(?:^|\/)(packages\/.*)$/)?.[1];
      if (path && typeof map.sourcesContent?.[i] === "string")
        sources.set(path, map.sourcesContent[i]);
    }
    evidence = {
      kind: "installed-source-map",
      path: sourceMap,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  } else evidence = { kind: "source-checkout", path: nexusRoot };

  const outfile = join(outputDir, "nexus-contract.mjs");
  await build({
    stdin: {
      contents: [
        'export { analyzeProject, primary } from "contract:detection";',
        'export { planDatabaseWiring } from "contract:wiring";',
        'export { buildIsolatedEnv } from "contract:environment";',
        'export { resolveCommand } from "contract:command";',
      ].join("\n"),
      resolveDir: outputDir,
    },
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    plugins: [
      {
        name: "nexus-contract-sources",
        setup(plugin) {
          plugin.onResolve(
            { filter: /^(contract:|@nexus\/shared$)/ },
            ({ path }) => {
              const file =
                path === "@nexus/shared"
                  ? "packages/shared/src/brand.ts"
                  : entries[path.slice(9)];
              if (!file)
                throw new Error(`Unsupported Nexus contract module: ${path}`);
              return sources
                ? { path: file, namespace: "nexus-source-map" }
                : { path: join(nexusRoot, file) };
            },
          );
          if (!sources) return;
          plugin.onResolve(
            { filter: /.*/, namespace: "nexus-source-map" },
            ({ path, importer }) => {
              if (path.startsWith("node:")) return { path, external: true };
              if (!path.startsWith("."))
                throw new Error(
                  `Unsupported Nexus contract dependency: ${path}`,
                );
              const base = posix.normalize(
                posix.join(posix.dirname(importer), path),
              );
              const file = [base, base + ".ts", base + "/index.ts"].find((p) =>
                sources.has(p),
              );
              if (!file) throw new Error(`Nexus source map is missing ${base}`);
              return { path: file, namespace: "nexus-source-map" };
            },
          );
          plugin.onLoad(
            { filter: /.*/, namespace: "nexus-source-map" },
            ({ path }) => {
              const contents = sources.get(path);
              if (contents === undefined)
                throw new Error(`Nexus source map is missing ${path}`);
              return { contents, loader: "ts" };
            },
          );
        },
      },
    ],
  });
  return { ...(await import(pathToFileURL(outfile).href)), evidence };
}
