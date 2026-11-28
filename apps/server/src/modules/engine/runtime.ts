import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import manifest from "../../../../../workers/inference/engine-manifest.json";
import { AppError, type Logger } from "../shared";
import { downloadVerified, type DownloadProgress } from "./download";

export type Accelerator = "cpu" | "vulkan" | "cuda";

interface ManifestFile {
  url: string;
  sha256: string;
  size: number;
  license?: string;
}
interface ManifestVariant {
  label: string;
  accelerator: Accelerator;
  files: ManifestFile[];
}

export const ENGINE_MANIFEST = manifest as unknown as {
  engine: string;
  license: string;
  release: string;
  build: string;
  commit: string;
  variants: Record<string, ManifestVariant>;
};

export interface EngineVariantStatus {
  key: string;
  label: string;
  accelerator: Accelerator;
  downloadBytes: number;
  installed: boolean;
  supportedHere: boolean;
}

const SERVER_EXE = process.platform === "win32" ? "llama-server.exe" : "llama-server";

function findFile(dir: string, name: string, depth = 3): string | null {
  if (!existsSync(dir)) return null;
  const direct = join(dir, name);
  if (existsSync(direct)) return direct;
  if (depth === 0) return null;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      const f = findFile(join(dir, e.name), name, depth - 1);
      if (f) return f;
    }
  }
  return null;
}

function run(cmd: string, args: string[], cwd?: string): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    p.stdout.on("data", (d) => (output = (output + d).slice(-4000)));
    p.stderr.on("data", (d) => (output = (output + d).slice(-4000)));
    p.on("error", (e) => resolve({ code: -1, output: e.message }));
    p.on("exit", (code) => resolve({ code, output }));
  });
}

/** Extracts with the OS's own tar (Windows 10+ ships bsdtar in System32, which reads .zip). */
async function extract(archive: string, into: string): Promise<void> {
  mkdirSync(into, { recursive: true });
  const tar = process.platform === "win32" ? join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  // -m: don't restore archive timestamps (some release zips carry invalid ones).
  const r = await run(tar, ["-m", "-xf", archive, "-C", into]);
  if (r.code !== 0) throw AppError.unavailable("The inference engine archive could not be extracted.", r.output.slice(-500));
}

/**
 * Installs and locates the pinned native inference engine. Binaries live in NXLLM_RUNTIME_PATH (replaceable,
 * not backed up). An owner may point NXLLM_LLAMA_SERVER at a custom build (e.g. a research build).
 */
export class EngineRuntime {
  private installing: Promise<void> | null = null;

  constructor(
    private readonly runtimeDir: string,
    private readonly log: Logger,
    private readonly overridePath: string | null = process.env.NXLLM_LLAMA_SERVER?.trim() || null,
  ) {}

  platformKey(accel: Accelerator): string {
    return `${process.platform}-${process.arch}-${accel}`;
  }

  private dir(key: string): string {
    return join(this.runtimeDir, "llama.cpp", `${ENGINE_MANIFEST.build}-${key}`);
  }

  variants(): EngineVariantStatus[] {
    const prefix = `${process.platform}-${process.arch}-`;
    return Object.entries(ENGINE_MANIFEST.variants).map(([key, v]) => ({
      key,
      label: v.label,
      accelerator: v.accelerator,
      downloadBytes: v.files.reduce((a, f) => a + f.size, 0),
      installed: existsSync(join(this.dir(key), ".complete")),
      supportedHere: key.startsWith(prefix),
    }));
  }

  /** Path of llama-server for the preferred accelerator, falling back to any installed variant for this platform. */
  serverPath(preferred: Accelerator = "cpu"): string | null {
    if (this.overridePath) return existsSync(this.overridePath) ? this.overridePath : null;
    const order = [preferred, "cpu", "vulkan", "cuda"] as Accelerator[];
    for (const accel of order) {
      const key = this.platformKey(accel);
      if (!ENGINE_MANIFEST.variants[key]) continue;
      const d = this.dir(key);
      if (existsSync(join(d, ".complete"))) {
        const f = findFile(d, SERVER_EXE);
        if (f) return f;
      }
    }
    return null;
  }

  installedVariant(preferred: Accelerator = "cpu"): string | null {
    const p = this.serverPath(preferred);
    if (!p) return null;
    if (this.overridePath) return "custom";
    return this.variants().find((v) => v.installed && p.startsWith(this.dir(v.key)))?.key ?? null;
  }

  get busy(): boolean {
    return this.installing !== null;
  }

  async install(key: string, opts: { signal?: AbortSignal; onProgress?: (p: DownloadProgress & { file: string }) => void } = {}): Promise<void> {
    const v = ENGINE_MANIFEST.variants[key];
    if (!v) throw AppError.invalid("Unknown engine variant.");
    if (!key.startsWith(`${process.platform}-${process.arch}-`)) throw AppError.invalid("That engine build is for a different operating system.");
    if (this.installing) throw AppError.conflict("The engine is already being installed.");
    const work = (async () => {
      const finalDir = this.dir(key);
      if (existsSync(join(finalDir, ".complete"))) return;
      const tmp = `${finalDir}.tmp`;
      rmSync(tmp, { recursive: true, force: true });
      for (const f of v.files) {
        const dest = join(this.runtimeDir, "downloads", basename(new URL(f.url).pathname));
        await downloadVerified({
          url: f.url,
          dest,
          sha256: f.sha256,
          size: f.size,
          ...(opts.signal ? { signal: opts.signal } : {}),
          onProgress: (p) => opts.onProgress?.({ ...p, file: basename(dest) }),
        });
        await extract(dest, tmp);
      }
      if (!findFile(tmp, SERVER_EXE)) throw AppError.unavailable("The engine archive did not contain llama-server.");
      rmSync(finalDir, { recursive: true, force: true });
      renameSync(tmp, finalDir);
      writeFileSync(
        join(finalDir, ".complete"),
        JSON.stringify({ build: ENGINE_MANIFEST.build, commit: ENGINE_MANIFEST.commit, files: v.files.map((f) => f.sha256), at: new Date().toISOString() }),
      );
      this.log.info("inference engine installed", { variant: key, build: ENGINE_MANIFEST.build });
    })();
    this.installing = work;
    try {
      await work;
    } finally {
      this.installing = null;
    }
  }

  /** Removes a variant's files (the download cache too). */
  remove(key: string): void {
    rmSync(this.dir(key), { recursive: true, force: true });
    const v = ENGINE_MANIFEST.variants[key];
    for (const f of v?.files ?? []) rmSync(join(this.runtimeDir, "downloads", basename(new URL(f.url).pathname)), { force: true });
  }

  describe(): { build: string; release: string; commit: string; license: string; installedVariant: string | null; custom: boolean } {
    return {
      build: ENGINE_MANIFEST.build,
      release: ENGINE_MANIFEST.release,
      commit: ENGINE_MANIFEST.commit,
      license: ENGINE_MANIFEST.license,
      installedVariant: this.installedVariant(),
      custom: !!this.overridePath,
    };
  }

  diskUsageBytes(): number {
    const root = join(this.runtimeDir, "llama.cpp");
    let total = 0;
    const walk = (d: string) => {
      if (!existsSync(d)) return;
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else total += statSync(p).size;
      }
    };
    walk(root);
    return total;
  }
}

export function readCompleteMarker(dir: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(join(dir, ".complete"), "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}
