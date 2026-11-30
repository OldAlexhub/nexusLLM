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
import { dirname, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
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
class InterruptedDownload extends Error {}
const activeDownloads = new Set<string>();
export async function downloadVerified(spec: DownloadSpec): Promise<void> {
  const key =
    process.platform === "win32"
      ? resolve(spec.dest).toLowerCase()
      : resolve(spec.dest);
  if (activeDownloads.has(key))
    throw AppError.conflict("This file is already being downloaded.");
  activeDownloads.add(key);
  try {
    for (let attempt = 0; ; attempt++) {
      spec.signal?.throwIfAborted();
      try {
        await downloadAttempt(spec);
        return;
      } catch (error) {
        spec.signal?.throwIfAborted();
        const transient =
          error instanceof InterruptedDownload ||
          (error instanceof TypeError &&
            /fetch failed|terminated/.test(error.message));
        if (!transient || attempt >= 3) {
          if (transient)
            throw AppError.unavailable(
              "The download was interrupted after four attempts. Partial progress is retained for retry; nothing is installed until its full checksum matches.",
            );
          throw error;
        }
        await delay(1000 * 2 ** attempt, undefined, { signal: spec.signal });
      }
    }
  } finally {
    activeDownloads.delete(key);
  }
}

async function downloadAttempt(spec: DownloadSpec): Promise<void> {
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
        // Sizes, ranges and hashes refer to artifact bytes, never a CDN compression stream.
        "Accept-Encoding": "identity",
        ...(offset > 0 ? { Range: `bytes=${offset}-` } : {}),
      },
      ...(spec.signal ? { signal: spec.signal } : {}),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url).toString();
      await res.body?.cancel();
      if (!hostAllowed(url, allow))
        throw AppError.invalid(
          `The download redirected to an unapproved host (${new URL(url).hostname}).`,
        );
      continue;
    }
    break;
  }
  if (!res) throw AppError.unavailable("The download could not start.");
  if (res.status === 416 && spec.size && offset === spec.size) {
    await res.body?.cancel();
  } else if (res.status === 200 && offset > 0) {
    // Server ignored the range: start over.
    await res.body?.cancel();
    offset = 0;
    rmSync(part, { force: true });
    return await downloadAttempt(spec);
  } else if (res.status !== 200 && res.status !== 206) {
    await res.body?.cancel();
    if ([408, 429, 500, 502, 503, 504].includes(res.status))
      throw new InterruptedDownload("Temporary download source failure.");
    throw AppError.unavailable(
      `The download source answered ${res.status}. Check the internet connection and try again.`,
    );
  }
  if (res.status === 206) {
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(
      res.headers.get("content-range") ?? "",
    );
    if (
      !range ||
      Number(range[1]) !== offset ||
      Number(range[2]) < offset ||
      Number(range[2]) >= Number(range[3]) ||
      (spec.size && Number(range[3]) !== spec.size)
    ) {
      await res.body?.cancel();
      throw AppError.invalid(
        "The download source returned an unexpected byte range; partial progress was not appended.",
      );
    }
  }
  const length = res.headers.get("content-length");
  if (
    res.status !== 416 &&
    spec.size &&
    length &&
    Number(length) + offset > spec.size
  ) {
    await res.body?.cancel();
    throw AppError.invalid("The download source exceeds the pinned file size.");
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
        if (spec.size && received + chunk.byteLength > spec.size)
          throw AppError.invalid(
            "The download source exceeds the pinned file size.",
          );
        // FileHandle.write may perform a short write; never hash bytes that were not saved.
        let written = 0;
        while (written < chunk.byteLength) {
          const result = await fh.write(
            chunk,
            written,
            chunk.byteLength - written,
          );
          if (!result.bytesWritten)
            throw new Error("The download file could not be written.");
          written += result.bytesWritten;
        }
        hash.update(chunk);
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
    throw new InterruptedDownload(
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
