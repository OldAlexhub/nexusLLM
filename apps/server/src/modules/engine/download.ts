import { createHash } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { open } from "node:fs/promises";
import { dirname } from "node:path";
import { AppError } from "../shared";

export interface DownloadProgress {
  receivedBytes: number;
  totalBytes: number | null;
  bytesPerSecond: number;
}

export interface DownloadSpec {
  url: string;
  /** Final path. The partial file is `${dest}.part` and is resumed with an HTTP Range request. */
  dest: string;
  sha256: string;
  size?: number | null;
  signal?: AbortSignal;
  onProgress?: (p: DownloadProgress) => void;
  /** Allowed hosts (redirect targets are checked too). */
  allowHosts?: string[];
}

/** Approved sources (suffix match): GitHub releases and the Hugging Face hub with their CDNs. */
export const DEFAULT_ALLOWED_HOSTS = [
  "github.com",
  "githubusercontent.com",
  "huggingface.co",
  "hf.co",
];

function hostAllowed(url: string, allow: string[]): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    return allow.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

async function hashFile(
  path: string,
  signal?: AbortSignal,
): Promise<ReturnType<typeof createHash>> {
  signal?.throwIfAborted();
  const h = createHash("sha256");
  await new Promise<void>((resolve, reject) => {
    const s = createReadStream(path, { highWaterMark: 4 * 1024 * 1024 });
    const onAbort = () => s.destroy(new Error("cancelled"));
    signal?.addEventListener("abort", onAbort, { once: true });
    s.once("close", () => signal?.removeEventListener("abort", onAbort));
    s.on("data", (c) => h.update(c));
    s.on("end", () => resolve());
    s.on("error", reject);
  });
  return h;
}

export async function sha256OfFile(
  path: string,
  signal?: AbortSignal,
): Promise<string> {
  return (await hashFile(path, signal)).digest("hex");
}

/**
 * Downloads with resume, size check and SHA-256 verification. Nothing is written to `dest` unless the hash matches.
 * Only HTTPS hosts on the allow-list are contacted (including redirect targets).
 */
export async function downloadVerified(spec: DownloadSpec): Promise<void> {
  const allow = spec.allowHosts ?? DEFAULT_ALLOWED_HOSTS;
  if (!hostAllowed(spec.url, allow))
    throw AppError.invalid(
      `Downloads are only allowed from approved HTTPS sources (${new URL(spec.url).hostname} is not one).`,
    );
  mkdirSync(dirname(spec.dest), { recursive: true });
  const part = `${spec.dest}.part`;

  if (existsSync(spec.dest)) {
    if ((await sha256OfFile(spec.dest, spec.signal)) === spec.sha256) return;
    rmSync(spec.dest, { force: true });
  }

  let offset = existsSync(part) ? statSync(part).size : 0;
  if (spec.size && offset > spec.size) {
    rmSync(part, { force: true });
    offset = 0;
  }
  const hash =
    offset > 0 ? await hashFile(part, spec.signal) : createHash("sha256");

  // Follow redirects manually so every hop is checked against the allow-list.
  let url = spec.url;
  let res: Response | null = null;
  for (let hop = 0; hop < 6; hop++) {
    res = await fetch(url, {
      redirect: "manual",
      headers: {
        "User-Agent": "nexus-llm/0.1",
        ...(offset > 0 ? { Range: `bytes=${offset}-` } : {}),
      },
      ...(spec.signal ? { signal: spec.signal } : {}),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url).toString();
      if (!hostAllowed(url, allow))
        throw AppError.invalid(
          `The download redirected to an unapproved host (${new URL(url).hostname}).`,
        );
      await res.body?.cancel();
      continue;
    }
    break;
  }
  if (!res) throw AppError.unavailable("The download could not start.");
  if (res.status === 416 && spec.size && offset === spec.size) {
    await res.body?.cancel();
  } else if (res.status === 200 && offset > 0) {
    // Server ignored the range: start over.
    offset = 0;
    rmSync(part, { force: true });
    return await downloadVerified(spec);
  } else if (res.status !== 200 && res.status !== 206) {
    await res.body?.cancel();
    throw AppError.unavailable(
      `The download source answered ${res.status}. Check the internet connection and try again.`,
    );
  }

  const totalBytes =
    spec.size ??
    (Number(res.headers.get("content-length") ?? 0) + offset || null);
  const fh = await open(part, offset > 0 ? "a" : "w");
  let received = offset;
  const started = Date.now();
  let lastReport = 0;
  try {
    if (res.body && res.status !== 416) {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        hash.update(chunk);
        await fh.write(chunk);
        received += chunk.byteLength;
        const now = Date.now();
        if (now - lastReport > 500) {
          lastReport = now;
          spec.onProgress?.({
            receivedBytes: received,
            totalBytes,
            bytesPerSecond:
              ((received - offset) * 1000) / Math.max(1, now - started),
          });
        }
      }
    }
  } finally {
    await fh.close();
  }
  spec.onProgress?.({ receivedBytes: received, totalBytes, bytesPerSecond: 0 });
  if (spec.size && received !== spec.size)
    throw AppError.unavailable(
      `The download stopped early (${received} of ${spec.size} bytes). It will resume when retried.`,
    );
  const digest = hash.digest("hex");
  if (digest !== spec.sha256) {
    rmSync(part, { force: true });
    throw new AppError(
      "invalid_request",
      "The downloaded file failed its integrity check and was deleted. Nothing was installed.",
      { detail: `expected ${spec.sha256}, got ${digest}` },
    );
  }
  renameSync(part, spec.dest);
}
