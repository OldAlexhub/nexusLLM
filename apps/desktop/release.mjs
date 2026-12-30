import { createHash } from "node:crypto";
import {
  createReadStream,
  readFileSync,
  writeFileSync,
  statSync,
} from "node:fs";
const name = "Nexus-AI-Workspace-Setup.exe";
const path = new URL("dist/" + name, import.meta.url);
const { version } = JSON.parse(
  readFileSync(new URL("package.json", import.meta.url), "utf8"),
);
const hash = createHash("sha256");
for await (const chunk of createReadStream(path)) hash.update(chunk);
const release = {
  name,
  version,
  bytes: statSync(path).size,
  sha256: hash.digest("hex"),
};
writeFileSync(
  new URL("release.json", import.meta.url),
  JSON.stringify(release, null, 2) + "\n",
);
