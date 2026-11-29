import { createHash } from "node:crypto";
import { Worker } from "node:worker_threads";
import { AppError } from "../shared";

export type SandboxFile = { path: string; content: string };
export type SandboxResult = {
  passed: boolean;
  tests: {
    name: string;
    passed: boolean;
    assertions: number;
    error: string | null;
  }[];
  assertions: number;
  logs: string[];
  error: string | null;
  snapshotSha256: string;
  elapsedMs: number;
  runner: "quickjs-0.32.0";
};
export function testSnapshot(files: SandboxFile[], entries: string[]) {
  const selected = files
    .filter((f) => /\.(?:[cm]?js|ts|json)$/.test(f.path))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (
    !selected.length ||
    selected.length > 100 ||
    selected.reduce((sum, f) => sum + Buffer.byteLength(f.content), 0) >
      1024 ** 2
  )
    throw AppError.invalid(
      "Isolated tests support at most 100 JavaScript, TypeScript and JSON files totaling 1 MiB.",
    );
  if (
    selected.some(
      (f) =>
        f.path.length > 240 ||
        f.path.startsWith("/") ||
        /[\\\x00-\x1f:]/.test(f.path) ||
        f.path.split("/").some((p) => !p || p === "." || p === ".."),
    ) ||
    new Set(selected.map((f) => f.path)).size !== selected.length
  )
    throw AppError.invalid("Unsafe sandbox source path.");
  if (
    !entries.length ||
    entries.length > 10 ||
    new Set(entries).size !== entries.length ||
    entries.some(
      (path) =>
        !/\.(?:[cm]?js|ts)$/.test(path) ||
        !selected.some((f) => f.path === path),
    )
  )
    throw AppError.invalid(
      "Select one to ten existing JavaScript or TypeScript test entries.",
    );
  return {
    files: selected,
    entries,
    snapshotSha256: createHash("sha256")
      .update(JSON.stringify({ files: selected, entries }))
      .digest("hex"),
  };
}
let active = false;
export async function runSandbox(
  files: SandboxFile[],
  entries: string[],
  signal?: AbortSignal,
): Promise<SandboxResult> {
  const snapshot = testSnapshot(files, entries);
  signal?.throwIfAborted();
  if (active)
    throw AppError.unavailable(
      "An isolated test run is already active. Retry when it finishes.",
    );
  active = true;
  const started = Date.now();
  try {
    return await new Promise((resolve, reject) => {
      const worker = new Worker(new URL("./test-worker.mjs", import.meta.url), {
        workerData: { files: snapshot.files, entries },
        env: {},
        resourceLimits: {
          maxOldGenerationSizeMb: 192,
          maxYoungGenerationSizeMb: 16,
        },
      });
      let settled = false;
      const finish = (
        error?: Error,
        value?: Omit<SandboxResult, "runner" | "snapshotSha256" | "elapsedMs">,
      ) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        void worker
          .terminate()
          .then(
            () =>
              error
                ? reject(error)
                : resolve({
                    ...value!,
                    runner: "quickjs-0.32.0",
                    snapshotSha256: snapshot.snapshotSha256,
                    elapsedMs: Date.now() - started,
                  }),
            reject,
          );
      };
      const abort = () =>
        finish(AppError.unavailable("Isolated test run was cancelled."));
      const timer = setTimeout(
        () =>
          finish(
            AppError.unavailable(
              "Isolated test run exceeded its 30-second worker deadline.",
            ),
          ),
        30000,
      );
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) abort();
      worker.once("message", (value) => finish(undefined, value));
      worker.once("error", () =>
        finish(
          AppError.unavailable(
            "Isolated test worker failed or exceeded its resource limit.",
          ),
        ),
      );
      worker.once("exit", () => {
        if (!settled)
          finish(
            AppError.unavailable(
              "Isolated test worker stopped before completion.",
            ),
          );
      });
    });
  } finally {
    active = false;
  }
}
