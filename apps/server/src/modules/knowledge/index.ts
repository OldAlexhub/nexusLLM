import { divisions, documentMatch } from "./references";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, rmSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { basename, extname, join } from "node:path";
import type { Db } from "../db";
import type { Jobs } from "../jobs";
import { AppError, newId, nowIso, type Logger } from "../shared";
import { chunkText } from "./chunk";
import {
  blobToVector,
  dot,
  Embedder,
  ftsQuery,
  rrf,
  vectorToBlob,
} from "./embedder";
import { extractDocument, SUPPORTED_EXTENSIONS } from "./parse";
import type { Settings } from "../tenancy";
import { knowledgeUploadSettings, MAX_KNOWLEDGE_FILE_MB } from "./uploads";

export * from "./parse";
export * from "./chunk";
export * from "./embedder";

export interface KnowledgeBase {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  documentCount: number;
  chunkCount: number;
}

export interface DocumentRecord {
  id: string;
  kbId: string;
  title: string;
  filename: string;
  mime: string;
  size: number;
  sha256: string;
  version: number;
  lineageId: string;
  status: "pending" | "indexed" | "failed" | "superseded";
  error: string | null;
  chunkCount: number;
  embedded: boolean;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SearchHit {
  filename?: string;
  chunkId: string;
  documentId: string;
  kbId: string;
  title: string;
  version: number;
  heading: string;
  text: string;
  score: number;
  lexicalRank: number | null;
  semanticRank: number | null;
}

export interface NamedSource {
  title: string;
  complete: boolean;
  referenceOnly?: boolean;
  correction?: boolean;
  hits: SearchHit[];
}

interface DocRow {
  id: string;
  kb_id: string;
  tenant_id: string;
  title: string;
  filename: string;
  mime: string;
  size: number;
  sha256: string;
  version: number;
  lineage_id: string;
  status: DocumentRecord["status"];
  error: string | null;
  storage_path: string;
  chunk_count: number;
  embedded: number;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

const toDoc = (r: DocRow): DocumentRecord => ({
  id: r.id,
  kbId: r.kb_id,
  title: r.title,
  filename: r.filename,
  mime: r.mime,
  size: r.size,
  sha256: r.sha256,
  version: r.version,
  lineageId: r.lineage_id,
  status: r.status,
  error: r.error,
  chunkCount: r.chunk_count,
  embedded: !!r.embedded,
  expiresAt: r.expires_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/**
 * Nexus Knowledge: company documents become searchable, citable context without retraining. Every query is filtered
 * by tenant in SQL; knowledge bases from another tenant are rejected before any search runs.
 */
export class KnowledgeService {
  private ocrExtractor:
    | ((filename: string, data: Buffer, signal: AbortSignal) => Promise<string>)
    | null = null;
  connectOcr(
    extractor: (
      filename: string,
      data: Buffer,
      signal: AbortSignal,
    ) => Promise<string>,
  ) {
    this.ocrExtractor = extractor;
  }
  private async extract(
    filename: string,
    data: Buffer | string,
    signal = AbortSignal.timeout(200000),
  ) {
    if (this.ocrExtractor && /\.(png|jpe?g|webp)$/i.test(filename))
      return {
        text: await this.ocrExtractor(
          filename,
          typeof data === "string" ? await readFile(data) : data,
          signal,
        ),
        format: "text" as const,
      };
    try {
      return await extractDocument(filename, data, {
        // A later change to the transfer allowance must not invalidate stored sources.
        maxInputBytes: MAX_KNOWLEDGE_FILE_MB * 1024 ** 2,
        timeoutMs: 120000,
        signal,
      });
    } catch (error) {
      if (
        this.ocrExtractor &&
        /\.pdf$/i.test(filename) &&
        /PDF has no extractable text/.test(String((error as Error).message))
      )
        return {
          text: await this.ocrExtractor(
            filename,
            typeof data === "string" ? await readFile(data) : data,
            signal,
          ),
          format: "text" as const,
        };
      throw error;
    }
  }
  /** Per-KB vector cache, invalidated whenever a KB's documents change. */
  private readonly vectors = new Map<
    string,
    {
      version: number;
      modelId: string;
      ids: string[];
      documents: string[];
      vecs: Float32Array[];
    }
  >();
  private readonly versions = new Map<string, number>();

  constructor(
    private readonly db: Db,
    private readonly dataDir: string,
    private readonly embedder: Embedder,
    private readonly jobs: Jobs,
    private readonly log: Logger,
    private readonly settings: Settings,
  ) {
    jobs.register(
      "knowledge.ingest",
      async (ctx) =>
        await this.ingest(
          String(ctx.job.payload.documentId),
          ctx,
          ctx.job.payload.passagesOnly === true,
        ),
      { concurrency: 1, resumable: true },
    );
    jobs.register(
      "knowledge.reembed",
      async (ctx) => await this.reembed(String(ctx.job.payload.kbId), ctx),
      { concurrency: 1, resumable: true },
    );
  }

  uploadSettings() {
    return knowledgeUploadSettings(this.settings);
  }

  /** Match an explicit filename to current, authorized passages saved at ingestion. */
  async readNamedSource(
    tenantId: string,
    kbIds: string[],
    query: string,
    signal: AbortSignal,
  ): Promise<NamedSource | null> {
    const ids = [...new Set(kbIds)];
    if (!ids.length) return null;
    const own = new Set((await this.list(tenantId)).map((kb) => kb.id));
    if (ids.some((id) => !own.has(id)))
      throw AppError.forbidden(
        "A knowledge base in the request belongs to another workspace.",
      );
    const match = documentMatch(query);
    const rows = await this.db.all<
      Pick<
        DocRow,
        | "id"
        | "title"
        | "filename"
        | "kb_id"
        | "status"
        | "expires_at"
        | "version"
        | "sha256"
      >
    >(
      `SELECT id,title,filename,kb_id,status,expires_at,version,sha256 FROM documents WHERE tenant_id=? AND kb_id IN (${ids.map(() => "?").join(",")}) AND status<>'superseded'`,
      [tenantId, ...ids],
    );
    const matches = rows
      .flatMap((doc) => {
        const found = match(doc);
        return found ? [{ doc, ...found }] : [];
      })
      .sort((a, b) => b.score - a.score);
    if (!matches.length) return null;
    const selected = matches[0]!;
    if (matches[1]?.score === selected.score)
      throw AppError.conflict(
        "More than one current document matches that name. Use a unique filename or connect only the intended collection.",
      );
    const doc = selected.doc;
    if (doc.expires_at && doc.expires_at <= nowIso())
      throw AppError.unavailable(
        "That document has expired. Use its current replacement in Knowledge before retrying.",
      );
    if (doc.status !== "indexed")
      throw AppError.unavailable(
        "That document is still indexing or needs attention. Check its status under Knowledge before retrying.",
      );
    signal.throwIfAborted();
    // Fetch at most one extra row to detect partial coverage. Never access the
    // uploaded file or invoke extraction/OCR on the question path.
    const chunks = await this.db.all<{
      ord: number;
      heading: string;
      text: string;
    }>(
      "SELECT p.ord,p.heading,p.body AS text FROM document_passages p JOIN documents d ON d.id=p.document_id AND d.version=p.version AND d.sha256=p.source_sha256 WHERE d.id=? AND d.tenant_id=? AND d.kb_id=? AND d.status='indexed' AND (d.expires_at IS NULL OR d.expires_at>?) ORDER BY p.ord LIMIT 7",
      [doc.id, tenantId, doc.kb_id, nowIso()],
    );
    if (!chunks.length)
      throw AppError.unavailable(
        "The saved document text is not ready. Check the indexing job under Knowledge.",
      );
    const hits: SearchHit[] = [];
    let characters = 0;
    for (const chunk of chunks) {
      if (hits.length >= 6 || characters + chunk.text.length > 24000) break;
      characters += chunk.text.length;
      hits.push({
        chunkId: `${doc.id}:original:${chunk.ord}`,
        documentId: doc.id,
        kbId: doc.kb_id,
        filename: doc.filename,
        title: doc.title,
        version: doc.version,
        heading: chunk.heading,
        text: chunk.text,
        score: 1,
        lexicalRank: hits.length + 1,
        semanticRank: null,
      });
    }
    const current = await this.db.get(
      "SELECT id FROM documents WHERE id=? AND tenant_id=? AND version=? AND sha256=? AND status='indexed' AND (expires_at IS NULL OR expires_at>?)",
      [doc.id, tenantId, doc.version, doc.sha256, nowIso()],
    );
    if (!current)
      throw AppError.conflict(
        "The document changed while it was being read. Retry with its current version.",
      );
    return {
      title: doc.title,
      complete: hits.length === chunks.length,
      referenceOnly: selected.referenceOnly,
      correction: selected.correction,
      hits,
    };
  }

  /** Upgrade legacy chunks (format 0) or add saved source passages to existing indexes (format 1). */
  async repairLegacyIndex() {
    return this.db.transaction(async () => {
      await this.db.get("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
        "knowledge.indexFormat",
      ]);
      const format = await this.settings.get<number>(
        "knowledge.indexFormat",
        0,
      );
      if (format >= 2) return 0;
      const passagesOnly = format === 1;
      const docs = await this.db.all<{
        id: string;
        tenant_id: string;
        title: string;
      }>(
        "SELECT id, tenant_id, title FROM documents d WHERE status='indexed'" +
          (passagesOnly
            ? " AND NOT EXISTS (SELECT 1 FROM document_passages p WHERE p.document_id=d.id AND p.version=d.version AND p.source_sha256=d.sha256)"
            : ""),
      );
      for (const doc of docs) {
        const existing = await this.db.get(
          "SELECT id FROM jobs WHERE type='knowledge.ingest' AND status IN ('queued','running') AND payload::jsonb->>'documentId'=?",
          [doc.id],
        );
        if (!existing)
          await this.jobs.enqueue(
            "knowledge.ingest",
            `Refresh indexing: ${doc.title}`,
            { documentId: doc.id, passagesOnly },
            { tenantId: doc.tenant_id },
          );
        if (passagesOnly) continue; // Prior search indexes stay online during backfill.
        // Do not serve incomplete old passages while the repair waits for processing.
        await this.db.run(
          "UPDATE documents SET status='pending', error=NULL, updated_at=? WHERE id=?",
          [nowIso(), doc.id],
        );
      }
      await this.settings.set("knowledge.indexFormat", 2);
      if (docs.length)
        this.log.info("queued document index repair", {
          documents: docs.length,
        });
      return docs.length;
    });
  }

  private async bump(kbId: string) {
    this.versions.set(kbId, (this.versions.get(kbId) ?? 0) + 1);
    await this.db.run(
      "UPDATE knowledge_bases SET updated_at = ? WHERE id = ?",
      [nowIso(), kbId],
    );
  }

  // ------------------------------------------------------------------ knowledge bases

  async create(
    tenantId: string,
    name: string,
    description = "",
  ): Promise<KnowledgeBase> {
    const n = name.trim();
    if (!n || n.length > 120)
      throw AppError.invalid(
        "Give the knowledge base a name of up to 120 characters.",
      );
    const id = newId("kb");
    await this.db.run(
      "INSERT INTO knowledge_bases (id, tenant_id, name, description, created_at, updated_at) VALUES (?,?,?,?,?,?)",
      [id, tenantId, n, description.trim().slice(0, 2000), nowIso(), nowIso()],
    );
    return await this.require(tenantId, id);
  }

  async list(tenantId: string): Promise<KnowledgeBase[]> {
    return (
      await this.db.all<{
        id: string;
        tenant_id: string;
        name: string;
        description: string;
        created_at: string;
        updated_at: string;
        documents: number;
        chunks: number;
      }>(
        `SELECT k.*, (SELECT COUNT(*) FROM documents d WHERE d.kb_id = k.id AND d.status != 'superseded') AS documents,
                (SELECT COUNT(*) FROM chunks c WHERE c.kb_id = k.id) AS chunks
         FROM knowledge_bases k WHERE k.tenant_id = ? ORDER BY k.name`,
        [tenantId],
      )
    ).map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      name: r.name,
      description: r.description,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      documentCount: r.documents,
      chunkCount: r.chunks,
    }));
  }

  async require(tenantId: string, kbId: string): Promise<KnowledgeBase> {
    const kb = (await this.list(tenantId)).find((k) => k.id === kbId);
    if (!kb) throw AppError.notFound("Knowledge base");
    return kb;
  }

  async update(
    tenantId: string,
    kbId: string,
    patch: { name?: string; description?: string },
  ): Promise<KnowledgeBase> {
    const kb = await this.require(tenantId, kbId);
    await this.db.run(
      "UPDATE knowledge_bases SET name = ?, description = ?, updated_at = ? WHERE id = ? AND tenant_id = ?",
      [
        patch.name?.trim() || kb.name,
        patch.description ?? kb.description,
        nowIso(),
        kbId,
        tenantId,
      ],
    );
    return await this.require(tenantId, kbId);
  }

  async remove(tenantId: string, kbId: string): Promise<void> {
    await this.require(tenantId, kbId);
    const docs = await this.db.all<{ storage_path: string }>(
      "SELECT storage_path FROM documents WHERE kb_id = ? AND tenant_id = ?",
      [kbId, tenantId],
    );
    await this.db.run(
      "DELETE FROM knowledge_bases WHERE id = ? AND tenant_id = ?",
      [kbId, tenantId],
    );
    for (const d of docs)
      rmSync(join(this.dataDir, d.storage_path, ".."), {
        recursive: true,
        force: true,
      });
    this.vectors.delete(kbId);
  }

  // ------------------------------------------------------------------ documents

  async documents(
    tenantId: string,
    kbId: string,
    includeHistory = false,
  ): Promise<DocumentRecord[]> {
    await this.require(tenantId, kbId);
    return (
      await this.db.all<DocRow>(
        `SELECT * FROM documents WHERE kb_id = ? AND tenant_id = ? ${includeHistory ? "" : "AND status != 'superseded'"} ORDER BY title, version DESC`,
        [kbId, tenantId],
      )
    ).map(toDoc);
  }

  async document(tenantId: string, docId: string): Promise<DocumentRecord> {
    const r = await this.db.get<DocRow>(
      "SELECT * FROM documents WHERE id = ? AND tenant_id = ?",
      [docId, tenantId],
    );
    if (!r) throw AppError.notFound("Document");
    return toDoc(r);
  }

  /** Stream uploads to disk; parsing/indexing is durable background work, not part of the HTTP request. */
  async addDocument(
    tenantId: string,
    kbId: string,
    file: { filename: string; mime: string } & (
      { data: Buffer } | { stream: Readable; truncated: () => boolean }
    ),
    opts: {
      title?: string;
      replaces?: string;
      expiresAt?: string | null;
      createdBy?: string | null;
    } = {},
  ): Promise<{
    document: DocumentRecord;
    duplicate: boolean;
    jobId: string | null;
  }> {
    await this.require(tenantId, kbId);
    const { maxFileMb } = await this.uploadSettings();
    const maxBytes = maxFileMb * 1024 ** 2;
    const tooLarge = () =>
      AppError.invalid(
        `This file exceeds the configured ${maxFileMb} MB per-file upload limit.`,
        "The administrator can increase it under Upload settings. Other files can continue uploading.",
      );
    const extension = extname(file.filename).toLowerCase();
    if (
      !SUPPORTED_EXTENSIONS.includes(extension) &&
      !(this.ocrExtractor && /\.(png|jpe?g|webp)$/i.test(file.filename))
    )
      throw AppError.invalid(
        `Files of type ${extension || "(none)"} aren't supported.`,
        `Supported: ${SUPPORTED_EXTENSIONS.join(", ")}`,
      );
    // Internal callers retain immediate validation; browser transfers are parsed once by the job.
    if ("data" in file) {
      if (!file.data.length) throw AppError.invalid("The file is empty.");
      if (file.data.length > maxBytes) throw tooLarge();
      await this.extract(file.filename, file.data);
    }
    if (
      opts.replaces &&
      (await this.document(tenantId, opts.replaces)).kbId !== kbId
    )
      throw AppError.invalid(
        "A document can only be replaced within its own knowledge base.",
      );

    const id = newId("doc");
    const safeName =
      basename(file.filename)
        .replace(/[^A-Za-z0-9._ -]/g, "_")
        .slice(-120) || `document${extension}`;
    const rel = join("knowledge", tenantId, id, safeName);
    const folder = join(this.dataDir, "knowledge", tenantId, id);
    let retained = false;
    try {
      await mkdir(folder, { recursive: true });
      let size = 0;
      const hash = createHash("sha256");
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          size += chunk.length;
          if (size > maxBytes) return callback(tooLarge());
          hash.update(chunk);
          callback(null, chunk);
        },
      });
      await pipeline(
        "data" in file ? Readable.from([file.data]) : file.stream,
        meter,
        createWriteStream(join(this.dataDir, rel), { flags: "wx" }),
      );
      if ("stream" in file && file.truncated()) throw tooLarge();
      if (!size) throw AppError.invalid("The file is empty.");
      const sha256 = hash.digest("hex");
      const result = await this.db.transaction(async () => {
        // Serialize duplicate/version decisions, including simultaneous retries from different tabs.
        await this.db.get(
          "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
          [`knowledge.upload:${kbId}`],
        );
        await this.require(tenantId, kbId);
        const dup = await this.db.get<DocRow>(
          "SELECT * FROM documents WHERE kb_id = ? AND tenant_id = ? AND sha256 = ? AND status IN ('pending','indexed')",
          [kbId, tenantId, sha256],
        );
        if (dup) return { document: toDoc(dup), duplicate: true, jobId: null };
        let lineageId = newId("lin");
        let version = 1;
        if (opts.replaces) {
          const prev = await this.document(tenantId, opts.replaces);
          if (prev.kbId !== kbId)
            throw AppError.invalid(
              "A document can only be replaced within its own knowledge base.",
            );
          lineageId = prev.lineageId;
          version =
            ((
              await this.db.get<{ v: number }>(
                "SELECT MAX(version) AS v FROM documents WHERE lineage_id = ?",
                [lineageId],
              )
            )?.v ?? prev.version) + 1;
        }
        const title =
          opts.title?.trim() ||
          basename(safeName, extname(safeName)).replace(/[-_]+/g, " ");
        await this.db.run(
          `INSERT INTO documents (id, kb_id, tenant_id, title, filename, mime, size, sha256, version, lineage_id, status, storage_path, expires_at, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,'pending',?,?,?,?)`,
          [
            id,
            kbId,
            tenantId,
            title.slice(0, 200),
            safeName,
            file.mime || "application/octet-stream",
            size,
            sha256,
            version,
            lineageId,
            rel,
            opts.expiresAt ?? null,
            nowIso(),
            nowIso(),
          ],
        );
        const job = await this.jobs.enqueue(
          "knowledge.ingest",
          `Index ${title}`,
          { documentId: id },
          { tenantId, createdBy: opts.createdBy ?? null },
        );
        return {
          document: await this.document(tenantId, id),
          duplicate: false,
          jobId: job.id,
        };
      });
      retained = !result.duplicate;
      return result;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOSPC")
        throw new AppError(
          "insufficient_resources",
          "The server's document storage is full. Free space or expand storage, then retry the failed files.",
        );
      throw error;
    } finally {
      // folder is generated here from a server-issued ID, never supplied by the upload.
      if (!retained) await rm(folder, { recursive: true, force: true });
    }
  }

  /** Indexing job: parse → chunk → store (FTS via triggers) → embed. Idempotent, so it can safely resume. */
  private async ingest(
    documentId: string,
    ctx: {
      signal: AbortSignal;
      progress: (p: Record<string, unknown>) => void;
    },
    passagesOnly = false,
  ): Promise<unknown> {
    const d = await this.db.get<DocRow>(
      "SELECT * FROM documents WHERE id = ?",
      [documentId],
    );
    if (!d) return { skipped: "document deleted" };
    // A replacement may finish before an older queued repair is picked up.
    if (d.status === "superseded") return { skipped: "document superseded" };
    try {
      ctx.progress({ phase: "reading" });
      // Verify the original once during indexing, including upgrades from format 1.
      const hash = createHash("sha256");
      for await (const bytes of createReadStream(
        join(this.dataDir, d.storage_path),
        { signal: ctx.signal },
      ))
        hash.update(bytes);
      if (hash.digest("hex") !== d.sha256)
        throw AppError.conflict(
          "The stored document differs from the uploaded version.",
        );
      const parsed = await this.extract(
        d.filename,
        join(this.dataDir, d.storage_path),
        ctx.signal,
      );
      const pages = chunkText(parsed.text, {
        target: 4200,
        max: 5000,
        overlap: 0,
        format: parsed.format,
      });
      const chunks = passagesOnly
        ? []
        : chunkText(parsed.text, { format: parsed.format });
      if (!pages.length || (!passagesOnly && !chunks.length))
        throw AppError.invalid("No readable text was found in this document.");
      ctx.progress({ phase: "indexing", chunks: chunks.length });
      const ids = chunks.map(() => newId("chk"));
      const stored = await this.db.transaction(async () => {
        const current = await this.db.get<{ status: string }>(
          "SELECT status FROM documents WHERE id=? AND tenant_id=? AND version=? AND sha256=? FOR UPDATE",
          [d.id, d.tenant_id, d.version, d.sha256],
        );
        if (
          !current ||
          current.status === "superseded" ||
          (passagesOnly && current.status !== "indexed")
        )
          return false;
        await this.db.run("DELETE FROM document_passages WHERE document_id=?", [
          documentId,
        ]);
        for (let offset = 0; offset < pages.length; offset += 64) {
          ctx.signal.throwIfAborted();
          await this.db.run(
            "INSERT INTO document_passages(document_id,version,source_sha256,ord,heading,body) SELECT ?,?::integer,?,ord,heading,text FROM jsonb_to_recordset(?::jsonb) AS parts(ord integer,heading text,text text)",
            [
              d.id,
              d.version,
              d.sha256,
              JSON.stringify(pages.slice(offset, offset + 64)),
            ],
          );
        }
        if (passagesOnly) return true;
        await this.db.run("DELETE FROM chunks WHERE document_id = ?", [
          documentId,
        ]);
        for (let offset = 0; offset < chunks.length; offset += 64) {
          ctx.signal.throwIfAborted();
          await Promise.all(
            chunks
              .slice(offset, offset + 64)
              .map((c, index) =>
                this.db.run(
                  "INSERT INTO chunks (id, document_id, kb_id, tenant_id, ord, heading, text) VALUES (?,?,?,?,?,?,?)",
                  [
                    ids[offset + index]!,
                    documentId,
                    d.kb_id,
                    d.tenant_id,
                    c.ord,
                    c.heading,
                    c.text,
                  ],
                ),
              ),
          );
        }
        await this.db.run(
          "UPDATE documents SET chunk_count = ?, updated_at = ? WHERE id = ?",
          [chunks.length, nowIso(), documentId],
        );
        return true;
      });
      if (!stored) return { skipped: "source changed" };
      if (passagesOnly) return { passages: pages.length };
      let embedded = false;
      try {
        ctx.progress({ phase: "embedding", chunks: chunks.length });
        for (let offset = 0; offset < chunks.length; offset += 64) {
          ctx.signal.throwIfAborted();
          const res = await this.embedder.embed(
            chunks
              .slice(offset, offset + 64)
              .map(
                (c) =>
                  `${d.title}${c.heading ? ` — ${c.heading}` : ""}\n${c.text}`,
              ),
            "document",
            ctx.signal,
          );
          if (!res) {
            embedded = false;
            break;
          }
          await this.db.transaction(async () => {
            await Promise.all(
              res.vectors.map((vector, index) =>
                this.db.run(
                  "UPDATE chunks SET embedding = ?, embedding_model_id = ? WHERE id = ?",
                  [vectorToBlob(vector), res.modelId, ids[offset + index]!],
                ),
              ),
            );
          });
          embedded = true;
          ctx.progress({
            phase: "embedding",
            chunks: chunks.length,
            completed: Math.min(offset + 64, chunks.length),
          });
        }
      } catch (e) {
        embedded = false;
        if (ctx.signal.aborted) throw e;
        this.log.warn(
          "embedding failed; document is searchable by keywords only",
          { document: documentId, err: e as Error },
        );
      }
      await this.db.transaction(async () => {
        await this.db.run(
          "UPDATE documents SET status = 'indexed', error = NULL, embedded = ?, updated_at = ? WHERE id = ?",
          [embedded ? 1 : 0, nowIso(), documentId],
        );
        // A new version supersedes older ones only once it is searchable, so answers never have a gap.
        const older = await this.db.all<{ id: string }>(
          "SELECT id FROM documents WHERE lineage_id = ? AND id != ? AND version < ? AND status != 'superseded'",
          [d.lineage_id, documentId, d.version],
        );
        for (const o of older) {
          await this.db.run("DELETE FROM chunks WHERE document_id = ?", [o.id]);
          await this.db.run(
            "DELETE FROM document_passages WHERE document_id = ?",
            [o.id],
          );
          await this.db.run(
            "UPDATE documents SET status = 'superseded', updated_at = ? WHERE id = ?",
            [nowIso(), o.id],
          );
        }
      });
      await this.bump(d.kb_id);
      return { chunks: chunks.length, embedded };
    } catch (e) {
      if (ctx.signal.aborted || passagesOnly) throw e;
      await this.db.run(
        "UPDATE documents SET status = 'failed', error = ?, updated_at = ? WHERE id = ?",
        [(e as Error).message.slice(0, 500), nowIso(), documentId],
      );
      throw e;
    }
  }

  private async reembed(
    kbId: string,
    ctx: {
      signal: AbortSignal;
      progress: (p: Record<string, unknown>) => void;
    },
  ) {
    const model = await this.embedder.model();
    if (!model) throw AppError.unavailable("Install an embedding model first.");
    const rows = await this.db.all<{
      id: string;
      heading: string;
      text: string;
      title: string;
    }>(
      "SELECT c.id, c.heading, c.text, d.title FROM chunks c JOIN documents d ON d.id = c.document_id WHERE c.kb_id = ? AND (c.embedding_model_id IS NULL OR c.embedding_model_id != ?)",
      [kbId, model.id],
    );
    for (let i = 0; i < rows.length; i += 64) {
      const batch = rows.slice(i, i + 64);
      const res = await this.embedder.embed(
        batch.map(
          (r) => `${r.title}${r.heading ? ` — ${r.heading}` : ""}\n${r.text}`,
        ),
        "document",
        ctx.signal,
      );
      if (!res) break;
      await this.db.transaction(
        async () =>
          await Promise.all(
            res.vectors.map(
              async (v, j) =>
                await this.db.run(
                  "UPDATE chunks SET embedding = ?, embedding_model_id = ? WHERE id = ?",
                  [vectorToBlob(v), res.modelId, batch[j]!.id],
                ),
            ),
          ),
      );
      ctx.progress({
        embedded: Math.min(rows.length, i + 64),
        total: rows.length,
      });
    }
    await this.db.run(
      "UPDATE documents SET embedded = 1 WHERE kb_id = ? AND status = 'indexed'",
      [kbId],
    );
    await this.bump(kbId);
    return { reembedded: rows.length };
  }

  async reembedAll(
    tenantId: string,
    kbId: string,
    by: string | null,
  ): Promise<string> {
    await this.require(tenantId, kbId);
    return (
      await this.jobs.enqueue(
        "knowledge.reembed",
        "Rebuild meaning-based search",
        { kbId },
        { tenantId, createdBy: by },
      )
    ).id;
  }

  /** Deletes a document everywhere: file, chunks, full-text and vector entries (rows cascade; caches invalidated). */
  async deleteDocument(
    tenantId: string,
    docId: string,
    allVersions = true,
  ): Promise<void> {
    const d = await this.document(tenantId, docId);
    const targets = allVersions
      ? await this.db.all<DocRow>(
          "SELECT * FROM documents WHERE lineage_id = ? AND tenant_id = ?",
          [d.lineageId, tenantId],
        )
      : [
          (await this.db.get<DocRow>("SELECT * FROM documents WHERE id = ?", [
            docId,
          ]))!,
        ];
    await this.db.transaction(async () => {
      for (const t of targets)
        await this.db.run(
          "DELETE FROM documents WHERE id = ? AND tenant_id = ?",
          [t.id, tenantId],
        );
    });
    for (const t of targets)
      rmSync(join(this.dataDir, "knowledge", tenantId, t.id), {
        recursive: true,
        force: true,
      });
    await this.bump(d.kbId);
  }

  // ------------------------------------------------------------------ retrieval

  private async kbVectors(kbId: string, modelId: string) {
    const version = this.versions.get(kbId) ?? 0;
    const cached = this.vectors.get(kbId);
    if (cached && cached.version === version && cached.modelId === modelId)
      return cached;
    const rows = await this.db.all<{
      id: string;
      document_id: string;
      embedding: Uint8Array;
    }>(
      `SELECT c.id,c.document_id, c.embedding FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE c.kb_id = ? AND c.embedding_model_id = ? AND c.embedding IS NOT NULL AND d.status = 'indexed'`,
      [kbId, modelId],
    );
    const entry = {
      version,
      modelId,
      ids: rows.map((r) => r.id),
      documents: rows.map((r) => r.document_id),
      vecs: rows.map((r) => blobToVector(r.embedding)),
    };
    this.vectors.set(kbId, entry);
    return entry;
  }

  /** Hybrid retrieval: PostgreSQL full-text ranking + cosine similarity, fused with reciprocal-rank fusion. */
  async search(
    tenantId: string,
    kbIds: string[],
    query: string,
    k = 6,
    signal?: AbortSignal,
  ): Promise<SearchHit[]> {
    const own = new Set((await this.list(tenantId)).map((kb) => kb.id));
    const ids = [...new Set(kbIds)];
    if (ids.some((id) => !own.has(id)))
      throw AppError.forbidden(
        "A knowledge base in the request belongs to another workspace.",
      );
    if (!ids.length || !query.trim()) return [];
    const now = nowIso();
    const placeholders = ids.map(() => "?").join(",");

    // Apply explicit division constraints before either top-30 cutoff. Otherwise
    // generic body matches and highly similar neighbouring schedules crowd out the target.
    const requested = divisions(query);
    let eligible: Set<string> | undefined;
    let includeMetadata = false;
    if (requested.length) {
      const docs = await this.db.all<{
        id: string;
        title: string;
        filename: string;
      }>(
        "SELECT id,title,filename FROM documents WHERE tenant_id=? AND kb_id IN (" +
          placeholders +
          ") AND status='indexed' AND (expires_at IS NULL OR expires_at>?)",
        [tenantId, ...ids, now],
      );
      const match = documentMatch(query);
      const years: string[] = query.match(/\b(?:19|20)\d{2}\b/g) ?? [];
      const labelled = docs.map((doc) => ({
        doc,
        numbers: divisions(doc.title + " " + doc.filename),
        score: match(doc)?.score ?? 0,
      }));
      const exact = labelled.filter(
        (x) => x.score && x.numbers.some((n) => requested.includes(n)),
      );
      const best = exact.reduce((n, x) => Math.max(n, x.score), 0);
      const related =
        best && requested.length === 1
          ? exact.filter((x) => x.score === best)
          : labelled.filter((x) =>
              x.numbers.some((n) => requested.includes(n)),
            );
      const candidates = related.length
        ? related
        : labelled.filter((x) => !x.numbers.length);
      eligible = new Set(
        candidates
          .filter(({ doc }) => {
            const dated = (doc.title + " " + doc.filename).match(
              /\b(?:19|20)\d{2}\b/g,
            );
            return (
              !years.length || !dated || dated.some((y) => years.includes(y))
            );
          })
          .map((x) => x.doc.id),
      );
      if (!eligible.size) return [];
      includeMetadata = related.length > 0;
    }
    const documentFilter = eligible
      ? " AND d.id IN (SELECT jsonb_array_elements_text(?::jsonb))"
      : "";
    const lexical: string[] = [];
    const fq = ftsQuery([...requested.map((n) => "div" + n), query].join(" "));
    if (fq) {
      // Filenames often carry the acronym/division absent from the extracted PDF text.
      // Rank metadata alongside body matches, even when generic body terms already fill the result set.
      const metadata = `to_tsvector('simple', d.title || ' ' || d.filename || ' ' || regexp_replace(regexp_replace(d.title || ' ' || d.filename,
        '([[:lower:]])([[:upper:]])', '\\1 \\2', 'g'), '([[:alpha:]])([[:digit:]])', '\\1 \\2', 'g'))`;
      // A filename acronym can be absent from the body. Prefer passages with matching
      // word initials (e.g. TUI -> Top Up Incentive) as retrieval candidates only.
      // This is not evidence that the source explicitly defines the abbreviation.
      const acronyms = [...fq.matchAll(/'([a-z]{3,6})'/g)]
        .slice(0, 6)
        .map((match) => match[1]!);
      const acronymRank = acronyms.length
        ? `CASE WHEN ${acronyms.map(() => `(${metadata} @@ to_tsquery('simple', ?) AND c.search_vector @@ to_tsquery('simple', ?))`).join(" OR ")} THEN 1 ELSE 0 END`
        : "0";
      // An explicit metadata match already selected the documents. Rank their
      // passages by body and metadata even if the identifier is absent from the text.
      const keywordFilter = includeMetadata
        ? ""
        : `(c.search_vector @@ to_tsquery('simple', ?) OR ${metadata} @@ to_tsquery('simple', ?)) AND `;
      const rows = await this.db.all<{ id: string }>(
        `WITH ranked AS (
         SELECT c.id, d.id AS document_id, c.ord,
           ts_rank_cd(${metadata}, to_tsquery('simple', ?), 32) AS metadata_rank,
           ts_rank_cd(c.search_vector, to_tsquery('simple', ?), 32) AS body_rank,
           ${acronymRank} AS acronym_rank
         FROM chunks c JOIN documents d ON d.id = c.document_id AND d.tenant_id=c.tenant_id AND d.kb_id=c.kb_id
         WHERE ${keywordFilter}c.tenant_id = ? AND c.kb_id IN (${placeholders}) AND d.status = 'indexed' AND (d.expires_at IS NULL OR d.expires_at > ?)${documentFilter})
         SELECT id FROM ranked ORDER BY
           (4 * metadata_rank + body_rank + CASE WHEN metadata_rank=MAX(metadata_rank) OVER () THEN acronym_rank ELSE 0 END) DESC,
           document_id, ord LIMIT 30`,
        [
          fq,
          fq,
          ...acronyms.flatMap((term) => [
            term,
            [...term].map((letter) => `${letter}:*`).join(" <-> "),
          ]),
          ...(includeMetadata ? [] : [fq, fq]),
          tenantId,
          ...ids,
          now,
          ...(eligible ? [JSON.stringify([...eligible])] : []),
        ],
      );
      lexical.push(...rows.map((r) => r.id));
    }

    const semantic: string[] = [];
    try {
      const q = await this.embedder.embed([query], "query", signal);
      if (q) {
        const scored: { id: string; s: number }[] = [];
        for (const kbId of ids) {
          const v = await this.kbVectors(kbId, q.modelId);
          v.ids.forEach((id, i) => {
            if (!eligible || eligible.has(v.documents[i]!))
              scored.push({ id, s: dot(q.vectors[0]!, v.vecs[i]!) });
          });
        }
        scored.sort((a, b) => b.s - a.s);
        semantic.push(
          ...scored
            .filter((x) => x.s > 0.25)
            .slice(0, 30)
            .map((x) => x.id),
        );
      }
    } catch (e) {
      this.log.warn("semantic search unavailable; using keyword search", {
        err: e as Error,
      });
    }

    const fused = rrf([lexical, semantic]);
    const top = [...fused.entries()].sort((a, b) => b[1] - a[1]).slice(0, k);
    if (!top.length) return [];
    const rows = await this.db.all<{
      id: string;
      document_id: string;
      filename: string;
      kb_id: string;
      heading: string;
      text: string;
      title: string;
      version: number;
      tenant_id: string;
      expires_at: string | null;
    }>(
      `SELECT c.id, c.document_id, c.kb_id, c.heading, c.text, c.tenant_id, d.title, d.filename, d.version, d.expires_at FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE c.id IN (${top.map(() => "?").join(",")}) AND c.tenant_id = ? AND d.tenant_id=c.tenant_id AND d.kb_id=c.kb_id AND d.status='indexed'`,
      [...top.map(([id]) => id), tenantId],
    );
    const byId = new Map(
      rows
        .filter((r) => !r.expires_at || r.expires_at > now)
        .map((r) => [r.id, r]),
    );
    return top
      .filter(([id]) => byId.has(id))
      .map(([id, score]) => {
        const r = byId.get(id)!;
        return {
          chunkId: id,
          documentId: r.document_id,
          filename: r.filename,
          kbId: r.kb_id,
          title: r.title,
          version: r.version,
          heading: r.heading,
          text: r.text,
          score,
          lexicalRank:
            lexical.indexOf(id) >= 0 ? lexical.indexOf(id) + 1 : null,
          semanticRank:
            semantic.indexOf(id) >= 0 ? semantic.indexOf(id) + 1 : null,
        };
      });
  }
}
