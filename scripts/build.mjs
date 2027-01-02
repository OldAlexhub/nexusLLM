import { build } from "esbuild";
import { prepareClients, distributeClients } from "./build-clients.mjs";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  readdirSync,
  cpSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { parse } from "pgsql-parser";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const required = [
  "apps/studio/index.html",
  "apps/studio/src/main.tsx",
  "apps/studio/vite.config.ts",
  "apps/server/src/modules/db/migrations/pg_001_core.sql",
];
for (const file of required)
  if (!existsSync(join(root, file)))
    throw new Error(`Required release source is missing: ${file}`);
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
for (const dep of Object.keys(pkg.dependencies))
  require.resolve(
    dep === "@modelcontextprotocol/sdk" ? `${dep}/client/index.js` : dep,
  );
const migrations = join(root, "apps/server/src/modules/db/migrations");
for (const file of readdirSync(migrations).filter((file) =>
  file.endsWith(".sql"),
)) {
  try {
    await parse(readFileSync(join(migrations, file), "utf8"));
  } catch {
    throw new Error(`Invalid PostgreSQL migration: ${file}`);
  }
}
function run(script, args) {
  const result = spawnSync(process.execPath, [join(root, script), ...args], {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.status !== 0)
    throw new Error(`${script} failed; no deployable release was produced.`);
}
await prepareClients();
run("node_modules/typescript/bin/tsc", ["-p", "tsconfig.json", "--noEmit"]);
await build({
  entryPoints: ["main", "migrate", "validate-config"].map((name) =>
    join(root, "apps/server/src", `${name}.ts`),
  ),
  outdir: join(root, "apps/server/dist"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  sourcemap: true,
  legalComments: "none",
});
cpSync(
  join(root, "apps/server/src/modules/knowledge/document-worker.mjs"),
  join(root, "apps/server/dist/document-worker.mjs"),
);
cpSync(
  join(root, "apps/server/src/modules/skills/web-worker.mjs"),
  join(root, "apps/server/dist/web-worker.mjs"),
);
cpSync(
  join(root, "apps/server/src/modules/skills/export-worker.mjs"),
  join(root, "apps/server/dist/export-worker.mjs"),
);
mkdirSync(join(root, "apps/server/dist/studio-assets"), { recursive: true });
for (const name of [
  "job-runner.exe",
  "science-worker.mjs",
  "search-worker.py",
  "speech-worker.py",
])
  cpSync(
    join(root, "workers/studio", name),
    join(root, "apps/server/dist/studio-assets", name),
  );
cpSync(
  join(root, "apps/server/src/modules/skills/media-worker.mjs"),
  join(root, "apps/server/dist/media-worker.mjs"),
);
cpSync(
  join(root, "apps/server/src/modules/training/training-worker.py"),
  join(root, "apps/server/dist/training-worker.py"),
);
cpSync(
  join(root, "apps/server/src/modules/coding/repository-worker.mjs"),
  join(root, "apps/server/dist/repository-worker.mjs"),
);
cpSync(
  join(root, "apps/server/src/modules/evaluation/sql-worker.mjs"),
  join(root, "apps/server/dist/sql-worker.mjs"),
);
cpSync(
  join(root, "apps/server/src/modules/coding/test-worker.mjs"),
  join(root, "apps/server/dist/test-worker.mjs"),
);
cpSync(
  join(root, "apps/server/src/modules/db/migrations"),
  join(root, "apps/server/dist/migrations"),
  { recursive: true },
);
run("node_modules/vite/bin/vite.js", [
  "build",
  "--config",
  join(root, "apps/studio/vite.config.ts"),
]);
for (const file of [
  "apps/server/dist/main.js",
  "apps/server/dist/migrate.js",
  "apps/server/dist/validate-config.js",
  "apps/server/dist/repository-worker.mjs",
  "apps/server/dist/test-worker.mjs",
  "apps/studio/dist/index.html",
])
  if (!existsSync(join(root, file)))
    throw new Error(`Required artifact is missing: ${file}`);
const html = readFileSync(join(root, "apps/studio/dist/index.html"), "utf8");
const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(
  (m) => m[1],
);
if (
  !assets.some((path) => path.endsWith(".js")) ||
  !assets.some((path) => path.endsWith(".css"))
)
  throw new Error("Studio JavaScript or stylesheet is missing.");
for (const asset of assets)
  if (!existsSync(join(root, "apps/studio/dist", asset)))
    throw new Error(`Missing Studio asset: ${asset}`);
writeFileSync(
  join(root, "apps/server/dist/release.json"),
  JSON.stringify(
    {
      version: pkg.version,
      builtAt: new Date().toISOString(),
      node: pkg.engines.node,
      dependencies: pkg.dependencies,
      studio: assets,
      database: "postgresql",
    },
    null,
    2,
  ),
);
distributeClients();
console.log(
  "Complete release built: backend, Studio, PostgreSQL migrations, and configuration validator.",
);
