import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import manifest from "../../../../../workers/training/runtime-manifest.json";
import packages from "../../../../../workers/training/packages-win32.json";
import cudaPackages from "../../../../../workers/training/packages-win32-cuda.json";
import { diskSpace, downloadVerified } from "../engine";
import { AppError } from "../shared";

export const trainingWorker = fileURLToPath(
  new URL("./training-worker.py", import.meta.url),
);

export function trainingEnvironment(extra: Record<string, string> = {}) {
  const env: NodeJS.ProcessEnv = {};
  for (const name of [
    "SystemRoot",
    "SYSTEMROOT",
    "windir",
    "PATH",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "HOME",
    "LOCALAPPDATA",
  ])
    if (process.env[name]) env[name] = process.env[name];
  return {
    ...env,
    HF_HUB_DISABLE_TELEMETRY: "1",
    HF_HUB_OFFLINE: "1",
    TRANSFORMERS_OFFLINE: "1",
    TOKENIZERS_PARALLELISM: "false",
    CUDA_VISIBLE_DEVICES: "",
    PYTHONUTF8: "1",
    PYTHONUNBUFFERED: "1",
    PIP_DISABLE_PIP_VERSION_CHECK: "1",
    ...extra,
  };
}

export async function runPython(
  python: string,
  args: string[],
  options: {
    signal: AbortSignal;
    timeoutMs?: number;
    onEvent?: (event: Record<string, unknown>) => void;
    onStart?: (pid: number) => void;
    env?: Record<string, string>;
  },
): Promise<string> {
  options.signal.throwIfAborted();
  return new Promise((done, reject) => {
    const child = spawn(python, args, {
      windowsHide: true,
      env: trainingEnvironment(options.env),
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (child.pid) options.onStart?.(child.pid);
    let tail = "",
      buffer = "",
      out = "",
      timedOut = false;
    const abort = () => child.kill();
    options.signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, options.timeoutMs ?? 3600000);
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      out = (out + chunk).slice(-12000);
      let end: number;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        try {
          options.onEvent?.(JSON.parse(line));
        } catch {
          /* Trusted worker and package installer may also print plain diagnostic lines. */
        }
      }
    });
    child.stderr.on("data", (chunk) => {
      tail = (tail + chunk).slice(-2000);
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", abort);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", abort);
      if (options.signal.aborted)
        return reject(
          new Error(
            "Training operation was interrupted; completed checkpoints remain available.",
          ),
        );
      if (timedOut)
        return reject(new Error("Training operation exceeded its time limit."));
      if (code !== 0)
        return reject(
          new Error(
            `Training worker exited (${code}). ${tail.slice(-600) || out.slice(-600)}`,
          ),
        );
      done(out);
    });
  });
}

export class TrainingRuntime {
  readonly root: string;
  readonly python: string;
  private installing: Promise<void> | null = null;
  private lockHash() {
    return createHash("sha256")
      .update(JSON.stringify(this.device === "cuda" ? cudaPackages : packages))
      .digest("hex");
  }
  constructor(
    runtimeDir: string,
    readonly device: "cpu" | "cuda" = "cpu",
  ) {
    this.root = join(
      runtimeDir,
      device === "cuda" ? "training-cuda" : "training",
    );
    this.python = join(
      this.root,
      `python-${manifest.python.version}`,
      "python.exe",
    );
  }
  describe() {
    let installed: Record<string, unknown> | null = null;
    try {
      installed = JSON.parse(
        readFileSync(join(this.root, "installed.json"), "utf8"),
      );
    } catch {}
    const installedPackages = installed?.packages as
      Record<string, string> | undefined;
    return {
      ready:
        existsSync(this.python) &&
        installed?.lockSha256 === this.lockHash() &&
        installed?.device === this.device &&
        installed?.python === manifest.python.version &&
        Object.entries(manifest.requirements).every(
          ([name, version]) =>
            installedPackages?.[name]?.split("+")[0] === version,
        ),
      installing: !!this.installing,
      supported: process.platform === "win32" && process.arch === "x64",
      device: this.device,
      pythonVersion: manifest.python.version,
      installed,
    };
  }
  async install(context: {
    signal: AbortSignal;
    progress: (value: Record<string, unknown>) => void;
  }) {
    if (this.installing) return this.installing;
    if (this.describe().ready) {
      context.progress({ phase: "ready", device: this.device });
      return;
    }
    if (!this.describe().supported)
      throw AppError.unavailable(
        "Automatic training runtime installation currently supports Windows x64 only.",
      );
    this.installing = this.performInstall(context).finally(() => {
      this.installing = null;
    });
    return this.installing;
  }
  private unpack(archive: string, destination: string) {
    const root = resolve(destination);
    mkdirSync(root, { recursive: true });
    let size = 0;
    const entries = unzipSync(readFileSync(archive), {
      filter(file) {
        size += file.originalSize;
        if (size > 128 * 1024 ** 2)
          throw new Error(
            "Training runtime archive exceeds its extraction limit.",
          );
        return true;
      },
    });
    for (const [name, bytes] of Object.entries(entries)) {
      const path = resolve(root, name),
        rel = relative(root, path);
      if (
        isAbsolute(rel) ||
        rel === ".." ||
        rel.startsWith(".." + sep) ||
        name.includes(":")
      )
        throw new Error("Unsafe training runtime archive entry.");
      if (name.endsWith("/")) {
        mkdirSync(path, { recursive: true });
        continue;
      }
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes);
    }
  }
  private async performInstall(context: {
    signal: AbortSignal;
    progress: (value: Record<string, unknown>) => void;
  }) {
    mkdirSync(join(this.root, "cache"), { recursive: true });
    const free = diskSpace(this.root)?.freeBytes;
    if (
      free === undefined ||
      free < (this.device === "cuda" ? 12 : 3) * 1024 ** 3
    )
      throw AppError.unavailable(
        `Training runtime installation requires at least ${this.device === "cuda" ? 12 : 3} GB of free disk space.`,
      );
    for (const item of [manifest.python, manifest.pip]) {
      const archive = join(this.root, "cache", item.file.name);
      await downloadVerified({
        ...item.file,
        dest: archive,
        signal: context.signal,
        allowHosts: ["python.org", "pythonhosted.org"],
        onProgress: (p) =>
          context.progress({
            phase: "downloading runtime",
            file: item.file.name,
            ...p,
          }),
      });
      this.unpack(
        archive,
        item === manifest.python
          ? dirname(this.python)
          : join(dirname(this.python), "Lib", "site-packages"),
      );
    }
    writeFileSync(
      join(dirname(this.python), "python312._pth"),
      "python312.zip\n.\nLib/site-packages\nimport site\n",
    );
    context.progress({
      phase: `installing ${this.device.toUpperCase()} training dependencies`,
    });
    const common = [
      "-m",
      "pip",
      "install",
      "--disable-pip-version-check",
      "--no-input",
      "--no-warn-script-location",
      "--no-compile",
      "--only-binary=:all:",
    ];
    const lock = join(this.root, "requirements.lock");
    writeFileSync(
      lock,
      (this.device === "cuda" ? cudaPackages : packages)
        .map(
          (item) => `${item.name} @ ${item.url} --hash=sha256:${item.sha256}`,
        )
        .join("\n") + "\n",
    );
    await runPython(
      this.python,
      [
        ...common,
        "--require-hashes",
        "--no-deps",
        "--no-index",
        "--requirement",
        lock,
        "--report",
        join(this.root, "packages-install.json"),
      ],
      { signal: context.signal },
    );
    const output = await runPython(this.python, [trainingWorker, "--check"], {
      signal: context.signal,
      timeoutMs: this.device === "cuda" ? 300000 : 60000,
      onEvent: context.progress,
      env:
        this.device === "cuda"
          ? { NXLLM_TRAINING_DEVICE: "cuda", CUDA_VISIBLE_DEVICES: "0" }
          : {},
    });
    const info = output
      .trim()
      .split(/\r?\n/)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .find((value) => value?.ready);
    if (!info)
      throw new Error(
        "The installed training runtime did not pass its import check.",
      );
    writeFileSync(
      join(this.root, "installed.json"),
      JSON.stringify(
        {
          ...info,
          lockSha256: this.lockHash(),
          installedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
    context.progress({ phase: "ready", device: this.device });
  }
}
