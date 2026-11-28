// Production build used by Nexus Server's deploy step (`npm run build`) and by developers.
// 1) Bundles the server (TypeScript → one ESM file; npm packages stay external in node_modules).
// 2) Builds the Studio SPA with Vite.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const started = Date.now();

rmSync(join(root, "apps", "server", "dist"), { recursive: true, force: true });
await build({
  entryPoints: [join(root, "apps", "server", "src", "main.ts")],
  outfile: join(root, "apps", "server", "dist", "main.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  sourcemap: true,
  legalComments: "none",
  logLevel: "warning",
});
console.log(`server bundle: apps/server/dist/main.js`);

if (existsSync(join(root, "apps", "studio", "index.html"))) {
  // Run Vite through the current Node so the minimal PATH Nexus provides is enough.
  const vite = join(root, "node_modules", "vite", "bin", "vite.js");
  const r = spawnSync(process.execPath, [vite, "build", "--config", join(root, "apps", "studio", "vite.config.ts")], { cwd: root, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log(`build finished in ${((Date.now() - started) / 1000).toFixed(1)} s`);
