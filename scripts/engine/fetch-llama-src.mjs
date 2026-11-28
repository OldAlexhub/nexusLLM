// Checks out the pinned llama.cpp source (tag + commit from workers/inference/engine-manifest.json) into
// .nxllm-dev/src/llama.cpp and refuses to continue if the commit does not match.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const m = JSON.parse(readFileSync(join(root, "workers", "inference", "engine-manifest.json"), "utf8"));
const dest = process.argv[2] ?? join(root, ".nxllm-dev", "src", "llama.cpp");
const git = (args, cwd) => execFileSync("git", ["-c", "safe.directory=*", ...args], { cwd, encoding: "utf8" }).trim();

if (!existsSync(join(dest, ".git"))) {
  mkdirSync(dirname(dest), { recursive: true });
  git(["-c", "advice.detachedHead=false", "clone", "--depth", "1", "--branch", m.build, "https://github.com/ggml-org/llama.cpp.git", dest], dirname(dest));
}
const head = git(["rev-parse", "HEAD"], dest);
if (head !== m.commit) {
  console.error(`commit mismatch: checkout has ${head}, manifest pins ${m.commit}`);
  process.exit(1);
}
if (git(["status", "--porcelain"], dest)) {
  console.error("the checkout has local modifications; refusing to treat it as the pinned baseline");
  process.exit(1);
}
console.log(`llama.cpp ${m.build} at ${head} (clean) in ${dest}`);
