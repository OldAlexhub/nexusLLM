const { createHash, verify } = require("node:crypto");
const { createWriteStream } = require("node:fs");
const { mkdtemp, rm } = require("node:fs/promises");
const { pipeline } = require("node:stream/promises");
const { join } = require("node:path");

module.exports = function clientRelease(key, editor = false) {
  const channel = editor ? "nexus-vscode" : "nexus-win-x64";
  const filename = editor
    ? "Nexus-Companion.vsix"
    : "Nexus-AI-Workspace-Setup.exe";
  const endpoint = editor ? "/vscode" : "/desktop";
  function message({ name, version, bytes, sha256 }) {
    return Buffer.from(JSON.stringify([channel, name, version, bytes, sha256]));
  }
  function newer(version, current) {
    for (const v of [version, current])
      if (typeof v !== "string" || !/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(v))
        throw Error("Invalid desktop version.");
    const a = version.split(".").map(Number),
      b = current.split(".").map(Number);
    return (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0;
  }
  function verifyRelease(release) {
    if (
      !release ||
      release.name !== filename ||
      !Number.isSafeInteger(release.bytes) ||
      release.bytes < 1 ||
      release.bytes > (editor ? 64 : 512) * 1024 * 1024 ||
      !/^[0-9a-f]{64}$/.test(release.sha256) ||
      typeof release.signature !== "string" ||
      !verify(
        null,
        message(release),
        key,
        Buffer.from(release.signature, "base64"),
      )
    )
      throw Error(
        "The release signature could not be verified. Update blocked.",
      );
  }
  async function check(url, token, current, signal) {
    const res = await fetch(url + endpoint, {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    });
    if (res.status === 404)
      throw Error("This server does not offer desktop updates yet.");
    if (!res.ok)
      throw Error("Could not check for updates (HTTP " + res.status + ").");
    const release = await res.json();
    verifyRelease(release);
    if (!newer(release.version, current)) return null;
    if (release.available !== true)
      throw Error("The next installer has not been published yet.");
    return release;
  }
  async function download(url, token, release, base, signal, progress) {
    verifyRelease(release);
    const dir = await mkdtemp(join(base, "nexus-update-"));
    const file = join(dir, release.name);
    try {
      const timeout = AbortSignal.any([signal, AbortSignal.timeout(300000)]);
      const res = await fetch(
        url + endpoint + (editor ? "/vsix" : "/windows"),
        {
          headers: { Authorization: "Bearer " + token },
          redirect: "error",
          signal: timeout,
        },
      );
      if (!res.ok || !res.body)
        throw Error("Update download failed. Check your connection.");
      const hash = createHash("sha256");
      let size = 0,
        last = -1;
      await pipeline(
        res.body,
        async function* (source) {
          for await (const chunk of source) {
            size += chunk.length;
            if (size > release.bytes) throw Error("Unexpected installer size.");
            hash.update(chunk);
            const percent = Math.floor((size / release.bytes) * 100);
            if (percent !== last)
              progress("Downloading update · " + (last = percent) + "%");
            yield chunk;
          }
        },
        createWriteStream(file, { flags: "wx" }),
        { signal: timeout },
      );
      if (size !== release.bytes || hash.digest("hex") !== release.sha256)
        throw Error("Update verification failed. The installer was discarded.");
      return file;
    } catch (e) {
      await rm(file, { force: true });
      await require("node:fs/promises")
        .rmdir(dir)
        .catch(() => {});
      throw e;
    }
  }
  return { message, verifyRelease, newer, check, download };
};
