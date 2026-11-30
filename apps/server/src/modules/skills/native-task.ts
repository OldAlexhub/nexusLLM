import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { studioAssets, runnerSha256 } from "./studio-runtime";
import { AppError } from "../shared";

/** Fixed, application-authored parsers/inference tools only. Never accepts executable user code. */
export async function nativeTask(
  exe: string,
  args: string[],
  opts: {
    cwd: string;
    signal: AbortSignal;
    memoryMb: number;
    timeoutMs: number;
    stdin?: string;
  },
) {
  const runner = join(studioAssets, "job-runner.exe");
  if (
    createHash("sha256")
      .update(await readFile(runner))
      .digest("hex") !== runnerSha256
  )
    throw AppError.unavailable("Resource isolation verification failed.");
  opts.signal.throwIfAborted();
  const start = Date.now();
  return new Promise<{
    stdout: string;
    stderr: string;
    durationMs: number;
    peakMemoryBytes: number;
  }>((done, reject) => {
    const child = spawn(
      runner,
      [String(opts.memoryMb), "2500", String(opts.timeoutMs), exe, ...args],
      {
        cwd: opts.cwd,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          SystemRoot: process.env.SystemRoot ?? "C:\\Windows",
          PATH: process.env.SystemRoot
            ? join(process.env.SystemRoot, "System32")
            : "C:\\Windows\\System32",
          TEMP: opts.cwd,
          TMP: opts.cwd,
          PYTHONUTF8: "1",
          PYTHONDONTWRITEBYTECODE: "1",
          HF_HUB_OFFLINE: "1",
          TRANSFORMERS_OFFLINE: "1",
          CUDA_VISIBLE_DEVICES: "",
          NO_COLOR: "1",
        },
      },
    );
    let stdout = "",
      stderr = "",
      tooLarge = false;
    const stop = () => child.kill(),
      timer = setTimeout(stop, opts.timeoutMs + 5000);
    opts.signal.addEventListener("abort", stop, { once: true });
    const cleanup = () => {
      clearTimeout(timer);
      opts.signal.removeEventListener("abort", stop);
    };
    child.stdout.on("data", (b) => {
      stdout += b;
      if (Buffer.byteLength(stdout) > 2 * 1024 ** 2) {
        tooLarge = true;
        stop();
      }
    });
    child.stderr.on("data", (b) => (stderr = (stderr + b).slice(-24000)));
    child.stdin.on("error", () => {});
    child.stdin.end(opts.stdin ?? "");
    child.once("error", (e) => {
      cleanup();
      reject(e);
    });
    child.once("close", (code) => {
      cleanup();
      if (opts.signal.aborted)
        return reject(opts.signal.reason ?? new Error("Cancelled"));
      if (tooLarge)
        return reject(
          AppError.invalid("The local tool exceeded its output limit."),
        );
      if (code !== 0)
        return reject(
          AppError.unavailable(
            code === 124
              ? "The local tool exceeded its time limit."
              : `The local tool could not complete within its resource limits. ${stderr.replace(/NEXUS_RESOURCE_USAGE .*/g, "").slice(-1500)}`,
          ),
        );
      const match = stderr.match(/NEXUS_RESOURCE_USAGE (\{[^\n]+\})/);
      if (!match)
        return reject(
          AppError.unavailable(
            "The local tool did not report resource isolation.",
          ),
        );
      done({
        stdout,
        stderr,
        durationMs: Date.now() - start,
        peakMemoryBytes: Number(JSON.parse(match[1]!).peakMemoryBytes),
      });
    });
  });
}
