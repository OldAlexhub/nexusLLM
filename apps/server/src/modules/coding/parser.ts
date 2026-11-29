import { Worker } from "node:worker_threads";
import { AppError } from "../shared";

export interface CodeFile {
  path: string;
  content: string;
  sha256: string;
  language: string;
  symbols: { name: string; kind: string; line: number }[];
  imports: string[];
  diagnostics: {
    line: number;
    column: number;
    code: string | number;
    message: string;
  }[];
}
let active = 0;
export async function parseRepository(
  input:
    | { zip: Buffer; stripRoot?: boolean; allowedPaths?: string[] }
    | { files: { path: string; content: string }[] },
): Promise<{ files: CodeFile[]; skipped: number }> {
  if (active)
    throw AppError.unavailable(
      "A repository is already being indexed. Retry when indexing finishes.",
    );
  active++;
  try {
    return await new Promise((resolve, reject) => {
      const worker = new Worker(
        new URL("./repository-worker.mjs", import.meta.url),
        {
          workerData: input,
          resourceLimits: {
            maxOldGenerationSizeMb: 256,
            maxYoungGenerationSizeMb: 32,
          },
        },
      );
      let settled = false;
      const finish = (
        error?: Error,
        value?: { files: CodeFile[]; skipped: number },
      ) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        void worker
          .terminate()
          .then(
            () =>
              error ? reject(AppError.invalid(error.message)) : resolve(value!),
            reject,
          );
      };
      const timer = setTimeout(
        () =>
          finish(
            new Error(
              "Repository indexing exceeded 30 seconds. Upload a smaller source snapshot.",
            ),
          ),
        30000,
      );
      worker.once("message", (value) =>
        value.error ? finish(new Error(value.error)) : finish(undefined, value),
      );
      worker.once("error", () =>
        finish(
          new Error(
            "Repository indexing failed or exceeded its resource limit.",
          ),
        ),
      );
      worker.once("exit", () => {
        if (!settled)
          finish(new Error("Repository indexer stopped before completion."));
      });
    });
  } finally {
    active--;
  }
}
