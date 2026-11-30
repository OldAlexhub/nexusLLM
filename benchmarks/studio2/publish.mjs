// Publish synthetic acceptance receipts; omit private paths and full third-party webpages.
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const sha = (x) => createHash("sha256").update(x).digest("hex");
const source = ".nxllm-dev/studio2-acceptance";
const target = "benchmarks/results";
const names = [
  "browser",
  "browser-initial",
  "browser-second",
  "browser-third",
  "browser-fourth",
  "browser-fifth",
  "mobile",
  "security",
  "data-science",
  "media",
  "media-vulkan",
  "semantic",
  "semantic-heldout",
  "semantic-grounding",
  "semantic-initial",
  "semantic-second",
  "research",
  "advisories",
  "advisories-initial",
];
const extraReceipts = [
  "regression",
  "regression-initial",
  "production-probe",
  "asset-verification",
  "validation",
];
const receipts = [];
function minimize(x, key = "") {
  if (typeof x === "string") {
    if (
      /postgres(?:ql)?:\/\//i.test(x) ||
      /(?:nx_live_|nxllm_(?:sk|key)_)[A-Za-z0-9_-]{20,}/.test(x)
    )
      throw Error("Potential credential in receipt");
    if (key === "excerpt") return { sha256: sha(x), preview: x.slice(0, 180) };
    return x
      .replaceAll(process.cwd(), "<workspace>")
      .replaceAll(process.cwd().replaceAll("\\", "/"), "<workspace>");
  }
  if (Array.isArray(x)) return x.map((y) => minimize(y));
  if (x && typeof x === "object")
    return Object.fromEntries(
      Object.entries(x).map(([k, v]) => [k, minimize(v, k)]),
    );
  return x;
}
for (const name of [...names, ...extraReceipts]) {
  const file = `${source}/${name}${extraReceipts.includes(name) ? "" : "-evidence"}.json`;
  let raw;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch {
    continue;
  }
  const data = JSON.parse(raw);
  if (data.research?.answer) {
    const text = data.research.answer;
    data.research.answerSha256 = sha(text);
    data.research.answer = text.includes("Sources and retrieved evidence:")
      ? text.split("Sources and retrieved evidence:")[0].trim()
      : "Retrieved evidence only; no verified generated summary in this trial.";
  }
  const published = `${target}/2026-11-30-studio2-${name}.json`;
  await fs.writeFile(published, JSON.stringify(minimize(data), null, 2) + "\n");
  receipts.push({
    file: published,
    sha256: sha(await fs.readFile(published)),
    localRawSha256: sha(raw),
  });
}
const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard"],
  { encoding: "utf8" },
)
  .trim()
  .split(/\r?\n/)
  .filter(
    (p) =>
      /^(apps\/|workers\/studio\/|benchmarks\/studio2\/|tests\/|scripts\/build|package)/.test(
        p,
      ) && !p.endsWith(".obj"),
  );
const hashes = {};
for (const file of [...new Set(files)].sort())
  hashes[file] = sha(await fs.readFile(file));
await fs.writeFile(
  `${target}/2026-11-30-studio2-inventory.json`,
  JSON.stringify(
    {
      at: new Date().toISOString(),
      baseCommit: execFileSync("git", ["rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim(),
      scope:
        "Development-workstation measurements, synthetic policy/data/media. Source hashes identify the uncommitted implementation checkpoint. Web excerpts are hashed with short previews, not republished in full. Runtime/model archives use checked-in SHA-256 manifests. No production credentials or real company documents.",
      runtimeManifest: "workers/studio/runtime-manifest.json",
      mediaManifest: "workers/studio/media-manifest.json",
      chatModel: JSON.parse(
        await fs.readFile(
          "infrastructure/nexus/server-oah-qwen3-4b.json",
          "utf8",
        ),
      ),
      receipts,
      sourceHashes: hashes,
    },
    null,
    2,
  ) + "\n",
);
console.log(`Published ${receipts.length} receipts and implementation hashes.`);
