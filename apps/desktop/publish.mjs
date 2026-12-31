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

const runtime = process.argv[2];
if (!runtime || !isAbsolute(runtime) || !(await lstat(runtime)).isDirectory())
  throw Error(
    "Provide the absolute path of the Nexus server runtime directory.",
  );
const release = JSON.parse(
  await readFile(new URL("release.json", import.meta.url), "utf8"),
);
updates.verifyRelease(release);
const source = new URL("dist/" + release.name, import.meta.url);
const dir = join(runtime, "desktop-releases");
await mkdir(dir, { recursive: true });
const target = join(dir, release.sha256 + ".exe"),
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
  updates.verifyRelease(prior);
  if (
    !updates.newer(release.version, prior.version) &&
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
  console.log("Published Nexus AI Workspace " + release.version + " to " + dir);
} finally {
  await rm(tmp, { force: true });
}
