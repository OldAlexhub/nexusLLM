import { z } from "zod";
import type { Settings } from "../tenancy";

// This controls one transfer, never the number of documents in a collection.
export const MAX_KNOWLEDGE_FILE_MB = 1024;
export const uploadSettingsSchema = z.object({
  maxFileMb: z.number().int().min(1).max(MAX_KNOWLEDGE_FILE_MB),
});
export const DEFAULT_UPLOAD_SETTINGS = { maxFileMb: 256 };
export async function knowledgeUploadSettings(settings: Settings) {
  const saved = uploadSettingsSchema.safeParse(
    await settings.get("knowledge.uploads", DEFAULT_UPLOAD_SETTINGS),
  );
  return saved.success ? saved.data : DEFAULT_UPLOAD_SETTINGS;
}
