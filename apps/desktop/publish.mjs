import { createHash, randomUUID } from "node:crypto";
import { createReadStream, constants } from "node:fs";
import {
  readFile,
  writeFile,
  rename,
  copyFile,
  lstat,
  rm,
  mkdir,
} from "node:fs/promises";
import { join, isAbsolute } from "node:path";
import updates from "./updates.cjs";
import makeClient from "../vscode/client-release.cjs";

const runtime = process.argv[2];
if (!runtime || !isAbsolute(runtime) || !(await lstat(runtime)).isDirectory())
  throw Error(
    "Provide the absolute path of the Nexus server runtime directory.",
  );
async function publish(editor) {
  const base = new URL(editor ? "../vscode/" : "./", import.meta.url);
  const client = editor
    ? makeClient(
        await readFile(new URL("update-key.pem", import.meta.url)),
        true,
      )
    : updates;
  const release = JSON.parse(
    await readFile(new URL("release.json", base), "utf8"),
  );
  client.verifyRelease(release);
  const source = new URL("dist/" + release.name, base);
  const dir = join(runtime, editor ? "vscode-releases" : "desktop-releases");
  await mkdir(dir, { recursive: true });
  const target = join(dir, release.sha256 + (editor ? ".vsix" : ".exe")),
    latest = join(dir, "latest.json");
  const optional = async (file) =>
    lstat(file).catch((e) => {
      if (e.code !== "ENOENT") throw e;
      return null;
    });
  async function verifyFile(file) {
    const info = await lstat(file);
    if (!info.isFile() || info.size !== release.bytes)
      throw Error("Unexpected installer size.");
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if (hash.digest("hex") !== release.sha256)
      throw Error("Installer does not match the signed release.");
  }
  await verifyFile(source);
  if (await optional(latest)) {
    const prior = JSON.parse(await readFile(latest, "utf8"));
    client.verifyRelease(prior);
    if (
      !client.newer(release.version, prior.version) &&
      release.sha256 !== prior.sha256
    )
      throw Error(
        "Publish a higher desktop version to replace the current release.",
      );
  }
  const tmp = join(dir, randomUUID() + ".part");
  try {
    if (!(await optional(target))) {
      await copyFile(source, tmp, constants.COPYFILE_EXCL);
      await verifyFile(tmp);
      await rename(tmp, target);
    }
    await verifyFile(target);
    await writeFile(tmp, JSON.stringify(release), { flag: "wx" });
    await rename(tmp, latest);
    console.log(
      "Published " + release.name + " " + release.version + " to " + dir,
    );
  } finally {
    await rm(tmp, { force: true });
  }
}
await publish(false);
if (process.argv.includes("--both")) await publish(true);
