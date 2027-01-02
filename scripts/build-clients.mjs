// Runs on the Windows release builder only. Never export the signing identity.
import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  readdirSync,
  mkdirSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import makeClient from "../apps/vscode/client-release.cjs";
const apps = fileURLToPath(new URL("../apps/", import.meta.url));
const npm = process.env.npm_execpath;
const signing =
  process.platform === "win32" &&
  process.env.LOCALAPPDATA &&
  existsSync(
    join(
      process.env.LOCALAPPDATA,
      "Nexus Release Signing",
      "desktop-key.dpapi",
    ),
  );
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const bytes = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
function fingerprint(cwd, editor) {
  const files = readdirSync(cwd, { withFileTypes: true })
    .filter((f) => f.isFile() && f.name !== "release.json")
    .map((f) => join(cwd, f.name));
  if (!editor)
    for (const file of json(join(cwd, "package.json")).build.files.at(-1)
      .filter)
      files.push(join(apps, "vscode", file));
  const hash = createHash("sha256");
  for (const file of files.sort())
    hash.update(
      file.slice(apps.length).replaceAll("\\", "/") + "\0" + bytes(file) + "\n",
    );
  return hash.digest("hex");
}
async function prepare(editor) {
  const folder = editor ? "vscode" : "desktop";
  const cwd = join(apps, folder);
  const name = editor ? "Nexus-Companion.vsix" : "Nexus-AI-Workspace-Setup.exe";
  const target = join(cwd, "dist", name);
  const manifest = join(cwd, "release.json");
  const pkg = join(cwd, "package.json");
  const verifier = makeClient(
    readFileSync(join(cwd, "update-key.pem")),
    editor,
  );
  const previous = existsSync(manifest) ? json(manifest) : null;
  if (previous) verifier.verifyRelease(previous);
  const current = json(pkg).version;
  if (
    previous &&
    previous.version === current &&
    previous.sourceSha256 === fingerprint(cwd, editor) &&
    existsSync(target) &&
    bytes(target) === previous.sha256
  ) {
    console.log(folder + " " + current + " unchanged and verified.");
    return;
  }
  if (!npm)
    throw Error(
      "Run npm run build or npm run build:clients from the repository root.",
    );
  const run = (...args) =>
    execFileSync(process.execPath, [npm, ...args], {
      cwd,
      stdio: "inherit",
      windowsHide: true,
    });
  if (previous && !verifier.newer(current, previous.version)) {
    if (current !== previous.version)
      throw Error("Client version is behind the signed release.");
    run("version", "patch", "--no-git-tag-version", "--ignore-scripts");
  }
  if (!existsSync(join(cwd, "node_modules", "playwright-core")))
    run("ci", "--no-audit", "--no-fund");
  mkdirSync(join(cwd, "dist"), { recursive: true });
  const version = json(pkg).version;
  const sourceSha256 = fingerprint(cwd, editor);
  if (editor)
    run(
      "exec",
      "--yes",
      "--package=@vscode/vsce@4.1.1",
      "--",
      "vsce",
      "package",
      "--allow-missing-repository",
      "--out",
      target,
    );
  else
    run(
      "exec",
      "--offline",
      "--",
      "electron-builder",
      "--win",
      "nsis",
      "--x64",
    );
  if (sourceSha256 !== fingerprint(cwd, editor))
    throw Error(
      "Client sources changed during packaging. Rebuild before signing.",
    );
  const artifact = readFileSync(target);
  const release = {
    name,
    version,
    bytes: artifact.length,
    sha256: createHash("sha256").update(artifact).digest("hex"),
    sourceSha256,
  };
  const { signRelease } = await import("../apps/desktop/signing.mjs");
  release.signature = signRelease(verifier.message(release));
  verifier.verifyRelease(release);
  writeFileSync(manifest + ".part", JSON.stringify(release, null, 2) + "\n");
  renameSync(manifest + ".part", manifest);
  console.log(folder + " " + version + " signed and verified.");
}
export async function buildClients() {
  if (!signing)
    throw Error("Build the clients on the original Windows signing account.");
  await prepare(true);
  await prepare(false);
}
export async function prepareClients() {
  if (signing) await buildClients();
  else
    console.log(
      "Using previously signed client manifests. No release key on this builder.",
    );
}
export function distributeClients() {
  const runtime = process.env.NXLLM_CLIENT_RELEASE_RUNTIME;
  if (!signing || !runtime) return;
  execFileSync(
    process.execPath,
    [join(apps, "desktop", "publish.mjs"), runtime, "--both"],
    { stdio: "inherit", windowsHide: true },
  );
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await buildClients();
