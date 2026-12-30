import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile, readFile, copyFile, lstat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { unzipSync } from "fflate";
import manifest from "../../../../../workers/studio/runtime-manifest.json";
import mediaManifest from "../../../../../workers/studio/media-manifest.json";
import { diskSpace, downloadVerified } from "../engine";
import { AppError } from "../shared";

export const STUDIO_RUNTIME_KINDS = [
  "science",
  "search",
  "ocr",
  "speech",
  "kokoro",
  "vision",
] as const;
export type StudioRuntimeKind = (typeof STUDIO_RUNTIME_KINDS)[number];
type RuntimeFile = {
  url: string;
  sha256: string;
  size: number;
  destination: string;
  archive?: string;
  storage?: string;
};
const registry: Record<
  StudioRuntimeKind,
  { version: string; license: string; files: RuntimeFile[] }
> = { science: manifest.science, search: manifest.search, ...mediaManifest };
const compiledAssets = fileURLToPath(
  new URL("./studio-assets/", import.meta.url),
);
export const studioAssets = existsSync(
  join(compiledAssets, "science-worker.mjs"),
)
  ? compiledAssets
  : resolve(
      dirname(fileURLToPath(import.meta.url)),
      "../../../../../workers/studio",
    );
const hash = (b: string | Buffer) =>
  createHash("sha256").update(b).digest("hex");
export const runnerSha256 = manifest.runnerSha256;
function runtimeLock(kind: StudioRuntimeKind) {
  const worker =
    kind === "science"
      ? "science-worker.mjs"
      : kind === "search"
        ? "search-worker.py"
        : null;
  return hash(
    JSON.stringify({
      spec: registry[kind],
      ...(worker
        ? {
            worker: hash(readFileSync(join(studioAssets, worker))),
            runner: kind === "science" ? runnerSha256 : null,
          }
        : {}),
      ...(kind === "science" ? { adapterVersion: 2 } : {}),
    }),
  );
}

function safe(root: string, name: string) {
  const dest = resolve(root, name),
    rel = relative(root, dest);
  if (
    !name ||
    name.includes(":") ||
    name.includes("\\") ||
    isAbsolute(rel) ||
    rel === ".." ||
    rel.startsWith(".." + sep)
  )
    throw new Error("Unsafe runtime archive path.");
  return dest;
}
/** Pinned archives only; reject links/devices and Windows path escapes. No shell extractor. */
export async function unpackRuntime(
  bytes: Buffer,
  root: string,
  kind: "tgz" | "zip",
  include: (name: string) => boolean = () => true,
) {
  let total = 0,
    count = 0;
  const put = async (name: string, data: Uint8Array) => {
    if (!include(name)) return;
    total += data.length;
    if (total > 512 * 1024 ** 2 || ++count > 30000)
      throw new Error("Runtime extraction limit exceeded.");
    const dest = safe(root, name);
    // Never follow a leftover symlink/junction from a previous installation.
    for (let part = dest; part !== dirname(root); part = dirname(part)) {
      const stat = await lstat(part).catch(() => null);
      if (stat?.isSymbolicLink())
        throw new Error("Runtime path contains a symbolic link.");
      if (part === root) break;
    }
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, data);
  };
  await mkdir(root, { recursive: true });
  if (kind === "zip") {
    let expanded = 0;
    const entries = unzipSync(bytes, {
      filter(f) {
        expanded += f.originalSize;
        if (expanded > 512 * 1024 ** 2 || f.originalSize > 256 * 1024 ** 2)
          throw new Error("Oversized runtime entry");
        return !f.name.endsWith("/");
      },
    });
    for (const [name, data] of Object.entries(entries)) await put(name, data);
  } else {
    const tar = gunzipSync(bytes, { maxOutputLength: 512 * 1024 ** 2 });
    let paxPath: string | undefined;
    for (let pos = 0; pos + 512 <= tar.length;) {
      const header = tar.subarray(pos, pos + 512);
      pos += 512;
      if (header.every((x) => x === 0)) break;
      const text = (a: number, b: number) =>
        header.subarray(a, b).toString("utf8").replace(/\0.*$/s, "");
      const n = Number.parseInt(text(124, 136).trim(), 8),
        type = text(156, 157);
      if (!Number.isSafeInteger(n) || n < 0 || pos + n > tar.length)
        throw new Error("Invalid runtime archive");
      const name = (
        paxPath ?? [text(345, 500), text(0, 100)].filter(Boolean).join("/")
      )
        .split("/")
        .slice(1)
        .join("/");
      if (type === "x") {
        const meta = tar.subarray(pos, pos + n).toString("utf8");
        paxPath = meta.match(/(?:^|\n)\d+ path=([^\n]+)\n/)?.[1];
      } else paxPath = undefined;
      if ((type === "0" || type === "") && name)
        await put(name, tar.subarray(pos, pos + n));
      else if (!["5", "x", "g", "2", "1"].includes(type))
        throw new Error("Unsupported runtime archive entry");
      // Links are deliberately omitted; neither runtime needs them on Windows.
      pos += Math.ceil(n / 512) * 512;
    }
  }
}

export class StudioRuntimes {
  private installing = new Map<StudioRuntimeKind, Promise<void>>();
  readonly root: string;
  readonly modelsRoot: string;
  constructor(runtimeDir: string, modelsDir?: string) {
    this.root = resolve(runtimeDir, "studio-2");
    this.modelsRoot = resolve(
      modelsDir ?? join(runtimeDir, "studio-models"),
      "studio-2",
    );
  }
  path(kind: StudioRuntimeKind) {
    return join(this.root, kind, registry[kind].version);
  }
  modelPath(kind: StudioRuntimeKind) {
    return join(this.modelsRoot, kind, registry[kind].version);
  }
  describe(kind: StudioRuntimeKind) {
    let receipt: any = null;
    try {
      receipt = JSON.parse(
        readFileSync(join(this.path(kind), "installed.json"), "utf8"),
      );
    } catch {}
    const spec = registry[kind],
      present =
        kind === "science"
          ? existsSync(join(this.path(kind), "deno.exe"))
          : kind === "search"
            ? existsSync(join(this.path(kind), "python/python.exe"))
            : spec.files
                .filter((f) => !f.archive)
                .every((f) =>
                  existsSync(
                    join(
                      f.storage === "models"
                        ? this.modelPath(kind)
                        : this.path(kind),
                      f.destination,
                    ),
                  ),
                );
    return {
      kind,
      version: spec.version,
      supported: process.platform === "win32" && process.arch === "x64",
      ready: receipt?.lock === runtimeLock(kind) && present,
      installing: this.installing.has(kind),
      license: spec.license,
      downloadBytes: spec.files.reduce((n, f) => n + f.size, 0),
      installedAt: receipt?.at ?? null,
    };
  }
  async install(
    kind: StudioRuntimeKind,
    ctx: {
      signal: AbortSignal;
      progress: (p: Record<string, unknown>) => void;
    },
  ) {
    if (this.installing.has(kind)) return this.installing.get(kind);
    if (!this.describe(kind).supported)
      throw AppError.unavailable(
        "Guided runtime installation currently requires Windows x64.",
      );
    if (this.describe(kind).ready) return;
    const task = this.performInstall(kind, ctx).finally(() =>
      this.installing.delete(kind),
    );
    this.installing.set(kind, task);
    return task;
  }
  private async performInstall(
    kind: StudioRuntimeKind,
    ctx: {
      signal: AbortSignal;
      progress: (p: Record<string, unknown>) => void;
    },
  ) {
    const root = this.path(kind),
      cache = join(this.root, "cache");
    await mkdir(cache, { recursive: true });
    if ((diskSpace(cache)?.freeBytes ?? 0) < 2 * 1024 ** 3)
      throw AppError.unavailable(
        "Runtime installation requires 2 GB free disk space.",
      );
    for (const [i, f] of registry[kind].files.entries()) {
      ctx.signal.throwIfAborted();
      const dest = join(cache, f.sha256);
      await downloadVerified({
        ...f,
        dest,
        signal: ctx.signal,
        allowHosts: [
          "github.com",
          "githubusercontent.com",
          "npmjs.org",
          "jsdelivr.net",
          "python.org",
          "pythonhosted.org",
          "huggingface.co",
          "hf.co",
        ],
        onProgress: (p) =>
          ctx.progress({
            phase: "downloading",
            component: kind,
            file: i + 1,
            totalFiles: registry[kind].files.length,
            ...p,
          }),
      });
      ctx.progress({ phase: "extracting", component: kind, file: i + 1 });
      const output = resolve(
        f.storage === "models" ? this.modelPath(kind) : root,
        f.destination,
      );
      if (f.archive)
        await unpackRuntime(
          await readFile(dest),
          output,
          f.archive as "zip" | "tgz",
          f.destination === "source"
            ? (name) =>
                name.startsWith("searx/") ||
                /^(LICENSE|README|NOTICE)/.test(name)
            : undefined,
        );
      else {
        await mkdir(dirname(output), { recursive: true });
        await copyFile(dest, output);
      }
    }
    if (kind === "science") {
      for (const name of ["science-worker.mjs", "job-runner.exe"])
        await copyFile(join(studioAssets, name), join(root, name));
      if (
        hash(await readFile(join(root, "job-runner.exe"))) !==
        manifest.runnerSha256
      )
        throw new Error("Resource runner checksum mismatch.");
      const path = join(root, "webr/dist/webr-worker.js");
      let text = await readFile(path, "utf8");
      const before = 'await import((await import("path")).default.resolve(e))';
      if (!text.includes(before))
        throw new Error(
          "The pinned webR Windows compatibility patch no longer matches.",
        );
      text = text.replace(
        before,
        'globalThis.require=(await import("node:module")).createRequire(import.meta.url);globalThis.__dirname=(await import("node:path")).dirname(e);await import((await import("node:url")).pathToFileURL(e).href)',
      );
      await writeFile(path, text);
      const loader = join(root, "webr/dist/webr.mjs");
      const source = await readFile(loader, "utf8");
      if (!source.includes('import("path")'))
        throw new Error("Pinned webR builtin-import patch no longer matches.");
      await writeFile(
        loader,
        source
          .replaceAll('import("path")', 'import("node:path")')
          .replace(
            /\bfrom (["'])(module|url|path)\1/g,
            (_m, q, name) => `from ${q}node:${name}${q}`,
          ),
      );
    } else if (kind === "search") {
      await writeFile(
        join(root, "python/python312._pth"),
        "python312.zip\n.\n../packages\n../source\nimport site\n",
      );
      const path = join(root, "source/searx/valkeydb.py");
      let text = await readFile(path, "utf8");
      if (!text.includes("import pwd"))
        throw new Error("SearXNG Windows patch no longer matches.");
      text = text
        .replace(
          "import pwd",
          "try:\n    import pwd\nexcept ImportError:  # Windows, no Unix accounts\n    pwd = None",
        )
        .replace(
          "_pw = pwd.getpwuid(os.getuid())",
          '_pw = pwd.getpwuid(os.getuid()) if pwd else type("Account", (), {"pw_name": "Windows service", "pw_uid": "n/a"})()',
        );
      await writeFile(path, text);
      await writeFile(
        join(root, "source/searx/version_frozen.py"),
        `VERSION_STRING = VERSION_TAG = DOCKER_TAG = "${manifest.search.version}"\nGIT_URL = "https://github.com/searxng/searxng"\nGIT_BRANCH = "master"\n`,
      );
      await copyFile(
        join(studioAssets, "search-worker.py"),
        join(root, "search-worker.py"),
      );
      await writeFile(
        join(root, "settings.yml"),
        `use_default_settings: true\ngeneral:\n  debug: false\nserver:\n  secret_key: "${randomBytes(32).toString("hex")}"\n  bind_address: "127.0.0.1"\n  limiter: false\n  public_instance: false\nsearch:\n  formats: [html, json]\n  default_lang: en\nvalkey:\n  url: false\n`,
      );
    } else if (kind === "speech") {
      await writeFile(
        join(root, "python/python312._pth"),
        "python312.zip\n.\n../packages\nimport site\n",
      );
    }
    await mkdir(root, { recursive: true });
    await writeFile(
      join(root, "installed.json"),
      JSON.stringify({
        lock: runtimeLock(kind),
        at: new Date().toISOString(),
      }),
    );
    ctx.progress({ phase: "installed", component: kind });
  }
}
