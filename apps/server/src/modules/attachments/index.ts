import { createHash } from "node:crypto";
import type { Db } from "../db";
import { chunkText } from "../knowledge/chunk";
import { delimitedSummary, extractDocument } from "../knowledge/parse";
import type { SearchHit } from "../knowledge";
import { AppError, newId, nowIso } from "../shared";
import { mediaKind } from "../skills/media";
const MB = 1024 ** 2;
type FileRow = {
  id: string;
  filename: string;
  sha256: string;
  size_bytes: number;
  created_at: string;
  extracted_text: string;
  format: string;
  content: Buffer;
};
export class Attachments {
  constructor(private readonly db: Db) {}
  async owned(tenantId: string, userId: string, conversationId: string) {
    if (
      !(await this.db.get(
        "SELECT id FROM conversations WHERE id=? AND tenant_id=? AND user_id=?",
        [conversationId, tenantId, userId],
      ))
    )
      throw AppError.notFound("Conversation");
  }
  private async lock(tenantId: string, userId: string) {
    await this.db.get("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
      `attachments:${tenantId}:${userId}`,
    ]);
  }
  private async available(tenantId: string, userId: string, bytes: number) {
    const usage = await this.db.get<{ bytes: number }>(
      "SELECT COALESCE(SUM(size_bytes),0) AS bytes FROM conversation_attachments WHERE tenant_id=? AND user_id=?",
      [tenantId, userId],
    );
    if (Number(usage?.bytes ?? 0) + bytes > 200 * MB)
      throw AppError.invalid(
        "Your conversation attachments have reached the 200 MB workspace limit. Remove unused attachments first.",
      );
  }
  async list(tenantId: string, userId: string, conversationId: string) {
    await this.owned(tenantId, userId, conversationId);
    return this.db.all<
      Pick<FileRow, "id" | "filename" | "sha256" | "size_bytes" | "created_at">
    >(
      "SELECT id,filename,sha256,size_bytes,created_at FROM conversation_attachments WHERE conversation_id=? AND tenant_id=? AND user_id=? ORDER BY created_at,id",
      [conversationId, tenantId, userId],
    );
  }
  async add(
    tenantId: string,
    userId: string,
    conversationId: string,
    name: string,
    content: Buffer,
  ) {
    await this.owned(tenantId, userId, conversationId);
    const filename = name.split(/[\\/]/).at(-1)?.trim();
    if (!filename || filename.length > 180 || /[\x00-\x1f\x7f]/.test(filename))
      throw AppError.invalid(
        "Choose a filename without control characters and shorter than 180 characters.",
      );
    if (!content.length || content.length > 5 * MB)
      throw AppError.invalid(
        "Conversation attachments must be nonempty and no larger than 5 MB.",
      );
    const kind = mediaKind(filename, content);
    const parsed = kind
      ? {
          text: `[${kind === "image" ? "Image" : "Audio"} attachment awaiting local ${kind === "image" ? "visual analysis or OCR" : "transcription"}. No content has been extracted yet.]`,
          format: "text" as const,
        }
      : await extractDocument(filename, content).catch((error) => {
          if (
            /\.pdf$/i.test(filename) &&
            /PDF has no extractable text/.test(String(error?.message))
          )
            return {
              text: "[Scanned PDF awaiting local OCR. No text has been extracted yet.]",
              format: "text" as const,
            };
          throw error;
        });
    if (!parsed.text.trim() || parsed.text.length > 200000)
      throw AppError.invalid(
        "This attachment must contain searchable text within 200,000 characters. Split a longer document before attaching it.",
      );
    const sha256 = createHash("sha256").update(content).digest("hex");
    return this.db.transaction(async () => {
      await this.lock(tenantId, userId);
      await this.owned(tenantId, userId, conversationId);
      const existing = await this.db.get<{ id: string }>(
        "SELECT id FROM conversation_attachments WHERE conversation_id=? AND sha256=?",
        [conversationId, sha256],
      );
      if (existing) return existing;
      const files = await this.list(tenantId, userId, conversationId);
      if (
        files.length >= 10 ||
        files.reduce((sum, f) => sum + f.size_bytes, 0) + content.length >
          20 * MB
      )
        throw AppError.invalid(
          "Keep at most ten attachments and 20 MB in one conversation.",
        );
      await this.available(tenantId, userId, content.length);
      const id = newId("file");
      await this.db.run(
        "INSERT INTO conversation_attachments (id,conversation_id,tenant_id,user_id,filename,sha256,size_bytes,content,extracted_text,format,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        [
          id,
          conversationId,
          tenantId,
          userId,
          filename,
          sha256,
          content.length,
          content,
          parsed.text,
          parsed.format,
          nowIso(),
        ],
      );
      return { id };
    });
  }
  async download(
    tenantId: string,
    userId: string,
    conversationId: string,
    id: string,
  ) {
    await this.owned(tenantId, userId, conversationId);
    const row = await this.db.get<FileRow>(
      "SELECT * FROM conversation_attachments WHERE id=? AND conversation_id=? AND tenant_id=? AND user_id=?",
      [id, conversationId, tenantId, userId],
    );
    if (!row) throw AppError.notFound("Attachment");
    return row;
  }
  async remove(
    tenantId: string,
    userId: string,
    conversationId: string,
    id: string,
  ) {
    await this.owned(tenantId, userId, conversationId);
    const result = await this.db.run(
      "DELETE FROM conversation_attachments WHERE id=? AND conversation_id=? AND tenant_id=? AND user_id=?",
      [id, conversationId, tenantId, userId],
    );
    if (!result.changes) throw AppError.notFound("Attachment");
  }
  async copy(
    tenantId: string,
    userId: string,
    from: string,
    to: string,
    before: string,
  ) {
    await this.db.transaction(async () => {
      await this.lock(tenantId, userId);
      await this.owned(tenantId, userId, from);
      await this.owned(tenantId, userId, to);
      const files = await this.db.all<{ id: string; size_bytes: number }>(
        "SELECT id,size_bytes FROM conversation_attachments WHERE conversation_id=? AND tenant_id=? AND user_id=? AND created_at<=?",
        [from, tenantId, userId, before],
      );
      await this.available(
        tenantId,
        userId,
        files.reduce((sum, f) => sum + f.size_bytes, 0),
      );
      for (const file of files)
        await this.db.run(
          "INSERT INTO conversation_attachments (id,conversation_id,tenant_id,user_id,filename,sha256,size_bytes,content,extracted_text,format,created_at) SELECT ?,?,tenant_id,user_id,filename,sha256,size_bytes,content,extracted_text,format,created_at FROM conversation_attachments WHERE id=? AND tenant_id=? AND user_id=?",
          [newId("file"), to, file.id, tenantId, userId],
        );
    });
  }
  async search(
    tenantId: string,
    userId: string,
    conversationId: string,
    query: string,
    limit = 6,
  ): Promise<SearchHit[]> {
    await this.owned(tenantId, userId, conversationId);
    const files = await this.db.all<
      Pick<FileRow, "id" | "filename" | "extracted_text" | "format" | "content">
    >(
      "SELECT id,filename,extracted_text,format,CASE WHEN lower(filename) LIKE '%.csv' OR lower(filename) LIKE '%.tsv' THEN content ELSE NULL END AS content FROM conversation_attachments WHERE conversation_id=? AND tenant_id=? AND user_id=? ORDER BY created_at,id",
      [conversationId, tenantId, userId],
    );
    const terms = [
      ...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []),
    ].slice(0, 24);
    const hits = files
      .flatMap((file) => {
        const chunks = chunkText(file.extracted_text, {
          target: 1000,
          max: 1500,
          overlap: file.format === "table" ? 0 : 100,
          format: file.format,
        });
        const excerpts: SearchHit[] = chunks.map((chunk) => {
          const text = chunk.text.toLowerCase(),
            score = terms.reduce(
              (sum, t) => sum + (text.includes(t) ? 1 : 0),
              0,
            );
          return {
            chunkId: `${file.id}:${chunk.ord}`,
            documentId: file.id,
            kbId: "attachment",
            title: file.filename,
            version: 1,
            heading: `${chunk.heading ? `${chunk.heading} · ` : ""}Excerpt ${chunk.ord + 1} of ${chunks.length}`,
            text: chunk.text,
            score,
            lexicalRank: null,
            semanticRank: null,
          };
        });
        // Re-read stored CSV bytes so files attached before this release also get exact summaries.
        const summary = file.content
          ? delimitedSummary(file.filename, file.content)
          : null;
        if (summary)
          excerpts.unshift({
            chunkId: `${file.id}:summary`,
            documentId: file.id,
            kbId: "attachment",
            title: file.filename,
            version: 1,
            heading: "Whole-file summary",
            text: summary,
            score: Math.max(0, ...excerpts.map((hit) => hit.score)) + 1,
            lexicalRank: null,
            semanticRank: null,
          });
        return excerpts;
      })
      .sort((a, b) => b.score - a.score);
    const chosen: SearchHit[] = [],
      seen = new Set<string>();
    for (const hit of hits)
      if (!seen.has(hit.documentId) && chosen.length < limit) {
        chosen.push(hit);
        seen.add(hit.documentId);
      }
    for (const hit of hits)
      if (chosen.length < limit && !chosen.includes(hit)) chosen.push(hit);
    return chosen;
  }
}
