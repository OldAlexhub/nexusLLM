import { afterEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
} from "node:fs";
import { join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { downloadVerified } from "../../apps/server/src/modules/engine/download";
const directories: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  for (const path of directories.splice(0)) {
    const target = resolve(path);
    if (
      !target.startsWith(resolve(tmpdir()) + sep) ||
      !target.includes("nxllm-download-")
    )
      throw new Error("Unsafe cleanup target");
    rmSync(target, { recursive: true, force: true });
  }
});
function fixture() {
  const path = mkdtempSync(join(tmpdir(), "nxllm-download-"));
  directories.push(path);
  return {
    url: "https://huggingface.co/pinned/file",
    dest: join(path, "weights.bin"),
    size: 6,
    sha256: createHash("sha256").update("abcdef").digest("hex"),
  };
}
it("resumes a genuinely interrupted body and installs only checksum-verified complete bytes", async () => {
  const spec = fixture();
  let pulls = 0;
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          pull(c) {
            if (!pulls++) c.enqueue(new TextEncoder().encode("abc"));
            else c.error(new TypeError("terminated"));
          },
        }),
        { headers: { "content-length": "6" } },
      ),
    )
    .mockResolvedValueOnce(
      new Response("def", {
        status: 206,
        headers: { "content-range": "bytes 3-5/6", "content-length": "3" },
      }),
    );
  vi.stubGlobal("fetch", fetch);
  await downloadVerified(spec);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1]![1].headers.Range).toBe("bytes=3-");
  expect(readFileSync(spec.dest, "utf8")).toBe("abcdef");
  expect(existsSync(spec.dest + ".part")).toBe(false);
});
it("refuses a mismatched range without appending or retrying", async () => {
  const spec = fixture();
  writeFileSync(spec.dest + ".part", "abc");
  const fetch = vi
    .fn()
    .mockResolvedValue(
      new Response("ef", {
        status: 206,
        headers: { "content-range": "bytes 4-5/6" },
      }),
    );
  vi.stubGlobal("fetch", fetch);
  await expect(downloadVerified(spec)).rejects.toThrow(/unexpected byte range/);
  expect(readFileSync(spec.dest + ".part", "utf8")).toBe("abc");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(existsSync(spec.dest)).toBe(false);
});
it("cancels an ignored resume response, restarts once and bounds the received bytes", async () => {
  const spec = fixture();
  writeFileSync(spec.dest + ".part", "abc");
  const cancel = vi.fn();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(new ReadableStream({ cancel }), { status: 200 }),
    )
    .mockResolvedValueOnce(
      new Response("abcdef", { headers: { "content-length": "6" } }),
    );
  vi.stubGlobal("fetch", fetch);
  await downloadVerified(spec);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  const oversized = fixture();
  fetch.mockResolvedValue(new Response("abcdefg"));
  await expect(downloadVerified(oversized)).rejects.toThrow(/pinned file size/);
  expect(existsSync(oversized.dest)).toBe(false);
});
it("never retries integrity failures and refuses concurrent writers and cancellation", async () => {
  const spec = fixture();
  const fetch = vi.fn().mockResolvedValue(new Response("xxxxxx"));
  vi.stubGlobal("fetch", fetch);
  await expect(downloadVerified(spec)).rejects.toThrow(/integrity/);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(existsSync(spec.dest + ".part")).toBe(false);
  const cancelled = fixture(),
    controller = new AbortController();
  fetch.mockImplementation(
    async (_url, options) =>
      new Promise((_resolve, reject) =>
        options.signal.addEventListener(
          "abort",
          () => reject(options.signal.reason),
          { once: true },
        ),
      ),
  );
  const first = downloadVerified({ ...cancelled, signal: controller.signal });
  await expect(downloadVerified(cancelled)).rejects.toThrow(/already/);
  controller.abort(new Error("owner cancelled"));
  await expect(first).rejects.toThrow(/owner cancelled/);
});
