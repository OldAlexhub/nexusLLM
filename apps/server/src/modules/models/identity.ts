import { stat } from "node:fs/promises";
import { sha256OfFile } from "../engine/download";
import { AppError } from "../shared";
import type { InstalledModel } from ".";

export type ModelIdentity = { sha256: string; fileSize: number };
const verified = new Map<string, string>();
const checking = new Set<string>();
/** File metadata invalidates this bounded verification cache; failures are never cached. */
export async function verifiedIdentity(
  model: InstalledModel,
  signal: AbortSignal,
): Promise<ModelIdentity | null> {
  signal.throwIfAborted();
  if (!model.sha256) return null;
  const before = await stat(model.filePath);
  const stamp = (s: typeof before) =>
    JSON.stringify([
      model.filePath,
      s.dev,
      s.ino,
      s.size,
      s.mtimeMs,
      s.ctimeMs,
    ]);
  if (!before.isFile() || before.size !== model.fileSize)
    throw AppError.conflict(
      "The evaluated model file changed. Reimport it and run a new evaluation.",
    );
  const key = stamp(before);
  let digest = verified.get(key);
  if (!digest) {
    if (checking.has(key) || checking.size >= 2)
      throw AppError.conflict("Model verification is busy. Retry shortly.");
    checking.add(key);
    try {
      signal.throwIfAborted();
      digest = await sha256OfFile(model.filePath, signal);
    } finally {
      checking.delete(key);
    }
  }
  signal.throwIfAborted();
  if (stamp(await stat(model.filePath)) !== key || digest !== model.sha256)
    throw AppError.conflict(
      "The evaluated model checksum changed. Reimport it and run a new evaluation.",
    );
  if (verified.size >= 64) verified.delete(verified.keys().next().value!);
  verified.set(key, digest);
  return { sha256: digest, fileSize: before.size };
}
