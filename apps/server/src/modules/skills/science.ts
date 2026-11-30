import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { AppError } from "../shared";
import { runnerSha256, type StudioRuntimes } from "./studio-runtime";
import { readTables } from "./data";

export const scienceInput = z.object({
  language: z.enum(["python", "r"]).default("python"),
  question: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .default(
      "Summarize the data, report missing values and save a cleaned CSV.",
    ),
  code: z.string().max(20000).optional(),
  attachmentId: z.string().max(100).optional(),
  sheet: z.number().int().min(0).max(29).default(0),
  databaseToolId: z.string().max(100).optional(),
  databaseInput: z.record(z.string(), z.unknown()).optional(),
});
export const scienceResult = z.object({
  ok: z.boolean(),
  output: z.string().max(100000),
  error: z.string().max(5000).optional(),
  files: z
    .array(
      z.object({
        name: z
          .string()
          .regex(
            /^[a-zA-Z0-9][a-zA-Z0-9_. -]{0,100}\.(csv|json|txt|md|png|svg|pdf)$/i,
          ),
        base64: z.string().max(7 * 1024 ** 2),
      }),
    )
    .max(8)
    .default([]),
});
export const SCIENCE_MEMORY_MB = 1536;
export async function runScience(
  runtime: StudioRuntimes,
  input: { language: "python" | "r"; code: string; csv: string },
  signal: AbortSignal,
  limits: { timeoutMs?: number; memoryMb?: number } = {},
) {
  if (!runtime.describe("science").ready)
    throw AppError.unavailable(
      "Install the Python & R runtime in Skills & Integrations first.",
    );
  // Permissions use the canonical runtime directory so legitimate storage junctions
  // cannot make a worker import fail or accidentally widen its filesystem grant.
  const root = await realpath(runtime.path("science")),
    runner = join(root, "job-runner.exe");
  if (
    createHash("sha256")
      .update(await readFile(runner))
      .digest("hex") !== runnerSha256
  )
    throw AppError.unavailable(
      "Resource isolation runner verification failed. Reinstall the runtime.",
    );
  const timeoutMs = Math.min(120000, Math.max(1000, limits.timeoutMs ?? 60000)),
    memoryMb = limits.memoryMb ?? SCIENCE_MEMORY_MB;
  signal.throwIfAborted();
  return new Promise<
    z.infer<typeof scienceResult> & {
      durationMs: number;
      peakMemoryBytes: number;
    }
  >((done, reject) => {
    const start = Date.now();
    const child = spawn(
      runner,
      [
        String(memoryMb),
        "2500",
        String(timeoutMs),
        join(root, "deno.exe"),
        "run",
        "--no-prompt",
        "--no-config",
        "--no-lock",
        "--cached-only",
        "--no-remote",
        "--no-npm",
        "--v8-flags=--max-old-space-size=256,--wasm-max-mem-pages=16384",
        "--allow-read=" + root,
        "--allow-env=TEXT_ENCODING,TEXT_DECODER",
        join(root, "science-worker.mjs"),
      ],
      {
        cwd: root,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          SystemRoot: process.env.SystemRoot ?? "C:\\Windows",
          DENO_DIR: join(root, "deno-cache"),
          DENO_NO_UPDATE_CHECK: "1",
          DENO_NO_PROMPT: "1",
          NO_COLOR: "1",
        },
      },
    );
    let stdout = "",
      stderr = "",
      oversize = false;
    const stop = () => child.kill();
    const timer = setTimeout(stop, timeoutMs + 5000);
    signal.addEventListener("abort", stop, { once: true });
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    };
    child.stdout.on("data", (b) => {
      stdout += b;
      if (Buffer.byteLength(stdout) > 8 * 1024 ** 2) {
        oversize = true;
        stop();
      }
    });
    child.stderr.on("data", (b) => {
      stderr = (stderr + b).slice(-16000);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(input));
    child.once("error", (e) => {
      cleanup();
      reject(e);
    });
    child.once("close", (code) => {
      cleanup();
      if (signal.aborted)
        return reject(signal.reason ?? new Error("Analysis cancelled."));
      if (oversize)
        return reject(AppError.invalid("Analysis exceeded its output limit."));
      if (code === 124)
        return reject(
          AppError.invalid("Analysis exceeded its execution-time limit."),
        );
      const line = stdout
        .split(/\r?\n/)
        .findLast((s) => s.startsWith("NEXUS_SCIENCE_RESULT "));
      const usage = stderr.match(/NEXUS_RESOURCE_USAGE (\{[^\n]+\})/);
      if (!line || !usage)
        return reject(
          AppError.unavailable(
            "The isolated analysis stopped before returning a result (resource limit or runtime failure).",
          ),
        );
      try {
        const result = scienceResult.parse(JSON.parse(line.slice(21)));
        const peakMemoryBytes = Number(JSON.parse(usage[1]!).peakMemoryBytes);
        if (code !== 0 && result.ok)
          throw new Error("Analysis process failed.");
        done({ ...result, durationMs: Date.now() - start, peakMemoryBytes });
      } catch (e) {
        reject(e);
      }
    });
  });
}

export function csvForScience(rows: (string | number | boolean | null)[][]) {
  const csv = rows
    .map((row) =>
      row.map((v) => '"' + String(v ?? "").replace(/"/g, '""') + '"').join(","),
    )
    .join("\n");
  if (Buffer.byteLength(csv) > 5 * 1024 ** 2)
    throw AppError.invalid("Analysis input must fit within 5 MB.");
  return csv;
}

/** Generated CSVs retain the same formula protection as ordinary Studio exports. */
export async function protectScienceCsv(content: Buffer) {
  const [table] = await readTables("result.csv", content);
  let escapedCells = 0;
  const rows = table!.rows.map((row) =>
    row.map((value) => {
      if (
        typeof value === "string" &&
        /^\s*[=+@-]/.test(value) &&
        !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(value.trim())
      ) {
        escapedCells++;
        return "'" + value;
      }
      return value;
    }),
  );
  return {
    content: escapedCells ? Buffer.from(csvForScience(rows)) : content,
    escapedCells,
  };
}
