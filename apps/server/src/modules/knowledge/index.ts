import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
import { extractDocument } from "./parse";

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

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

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
    data: Buffer,
    signal = AbortSignal.timeout(200000),
  ) {
    if (this.ocrExtractor && /\.(png|jpe?g|webp)$/i.test(filename))
      return {
        text: await this.ocrExtractor(filename, data, signal),
        format: "text" as const,
      };
    try {
      return await extractDocument(filename, data);
    } catch (error) {
      if (
        this.ocrExtractor &&
        /\.pdf$/i.test(filename) &&
        /PDF has no extractable text/.test(String((error as Error).message))
      )
        return {
          text: await this.ocrExtractor(filename, data, signal),
          format: "text" as const,
        };
      throw error;
    }
  }
  /** Per-KB vector cache, invalidated whenever a KB's documents change. */
  private readonly vectors = new Map<
    string,
    { version: number; modelId: string; ids: string[]; vecs: Float32Array[] }
  >();
  private readonly versions = new Map<string, number>();

  constructor(
    private readonly db: Db,
    private readonly dataDir: string,
    private readonly embedder: Embedder,
    private readonly jobs: Jobs,
    private readonly log: Logger,
  ) {
    jobs.register(
      "knowledge.ingest",
      async (ctx) => await this.ingest(String(ctx.job.payload.documentId), ctx),
      { concurrency: 1, resumable: true },
    );
    jobs.register(
      "knowledge.reembed",
      async (ctx) => await this.reembed(String(ctx.job.payload.kbId), ctx),
      { concurrency: 1, resumable: true },
    );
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

  /** Stores the file and queues indexing. Re-uploading identical content returns the existing document. */
  async addDocument(
    tenantId: string,
    kbId: string,
    file: { filename: string; mime: string; data: Buffer },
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
    if (file.data.length === 0) throw AppError.invalid("The file is empty.");
    if (file.data.length > MAX_UPLOAD_BYTES)
      throw AppError.invalid(
        "Files up to 50 MB can be added. Split larger documents.",
      );
    await this.extract(file.filename, file.data); // validate type and content before storing anything
    const sha256 = createHash("sha256").update(file.data).digest("hex");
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
    const id = newId("doc");
    const safeName =
      basename(file.filename)
        .replace(/[^A-Za-z0-9._ -]/g, "_")
        .slice(-120) || `document${extname(file.filename)}`;
    const rel = join("knowledge", tenantId, id, safeName);
    mkdirSync(join(this.dataDir, "knowledge", tenantId, id), {
      recursive: true,
    });
    writeFileSync(join(this.dataDir, rel), file.data);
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
        file.data.length,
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
  }

  /** Indexing job: parse → chunk → store (FTS via triggers) → embed. Idempotent, so it can safely resume. */
  private async ingest(
    documentId: string,
    ctx: {
      signal: AbortSignal;
      progress: (p: Record<string, unknown>) => void;
    },
  ): Promise<unknown> {
    const d = await this.db.get<DocRow>(
      "SELECT * FROM documents WHERE id = ?",
      [documentId],
    );
    if (!d) return { skipped: "document deleted" };
    try {
      ctx.progress({ phase: "reading" });
      const parsed = await this.extract(
        d.filename,
        readFileSync(join(this.dataDir, d.storage_path)),
        ctx.signal,
      );
      const chunks = chunkText(parsed.text, { format: parsed.format });
      if (!chunks.length)
        throw AppError.invalid("No readable text was found in this document.");
      ctx.progress({ phase: "indexing", chunks: chunks.length });
      const ids = chunks.map(() => newId("chk"));
      await this.db.transaction(async () => {
        await this.db.run("DELETE FROM chunks WHERE document_id = ?", [
          documentId,
        ]);
        await Promise.all(
          chunks.map(
            async (c, i) =>
              await this.db.run(
                "INSERT INTO chunks (id, document_id, kb_id, tenant_id, ord, heading, text) VALUES (?,?,?,?,?,?,?)",
                [
                  ids[i]!,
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
        await this.db.run(
          "UPDATE documents SET chunk_count = ?, updated_at = ? WHERE id = ?",
          [chunks.length, nowIso(), documentId],
        );
      });
      let embedded = false;
      try {
        ctx.progress({ phase: "embedding", chunks: chunks.length });
        const res = await this.embedder.embed(
          chunks.map((c) =>
            c.heading
              ? `${d.title} — ${c.heading}\n${c.text}`
              : `${d.title}\n${c.text}`,
          ),
          "document",
          ctx.signal,
        );
        if (res) {
          await this.db.transaction(
            async () =>
              await Promise.all(
                res.vectors.map(
                  async (v, i) =>
                    await this.db.run(
                      "UPDATE chunks SET embedding = ?, embedding_model_id = ? WHERE id = ?",
                      [vectorToBlob(v), res.modelId, ids[i]!],
                    ),
                ),
              ),
          );
          embedded = true;
        }
      } catch (e) {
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
            "UPDATE documents SET status = 'superseded', updated_at = ? WHERE id = ?",
            [nowIso(), o.id],
          );
        }
      });
      await this.bump(d.kb_id);
      return { chunks: chunks.length, embedded };
    } catch (e) {
      if (ctx.signal.aborted) throw e;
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
    const rows = await this.db.all<{ id: string; embedding: Uint8Array }>(
      `SELECT c.id, c.embedding FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE c.kb_id = ? AND c.embedding_model_id = ? AND c.embedding IS NOT NULL AND d.status = 'indexed'`,
      [kbId, modelId],
    );
    const entry = {
      version,
      modelId,
      ids: rows.map((r) => r.id),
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

    const lexical: string[] = [];
    const fq = ftsQuery(query);
    if (fq) {
      const rows = await this.db.all<{ id: string }>(
        `SELECT c.id FROM chunks c JOIN documents d ON d.id = c.document_id
         WHERE c.search_vector @@ to_tsquery('simple', ?) AND c.tenant_id = ? AND c.kb_id IN (${placeholders}) AND d.status = 'indexed' AND (d.expires_at IS NULL OR d.expires_at > ?)
         ORDER BY ts_rank_cd(c.search_vector, to_tsquery('simple', ?)) DESC LIMIT 30`,
        [fq, tenantId, ...ids, now, fq],
      );
      lexical.push(...rows.map((r) => r.id));
      // Titles often contain the topic while the body uses a synonym or plural.
      // Prefer body/heading matches; fill missing results from current, scoped titles.
      if (lexical.length < k) {
        const titled = await this.db.all<{ id: string }>(
          `SELECT c.id FROM documents d JOIN chunks c ON c.document_id=d.id AND c.tenant_id=d.tenant_id
           WHERE to_tsvector('simple', d.title) @@ to_tsquery('simple', ?) AND d.tenant_id=?
           AND d.kb_id IN (${placeholders}) AND c.kb_id=d.kb_id AND d.status='indexed'
           AND (d.expires_at IS NULL OR d.expires_at>?)
           ORDER BY ts_rank_cd(to_tsvector('simple', d.title), to_tsquery('simple', ?)) DESC, d.id, c.ord LIMIT 30`,
          [fq, tenantId, ...ids, now, fq],
        );
        for (const row of titled)
          if (!lexical.includes(row.id)) lexical.push(row.id);
      }
    }

    const semantic: string[] = [];
    try {
      const q = await this.embedder.embed([query], "query", signal);
      if (q) {
        const scored: { id: string; s: number }[] = [];
        for (const kbId of ids) {
          const v = await this.kbVectors(kbId, q.modelId);
          v.ids.forEach((id, i) =>
            scored.push({ id, s: dot(q.vectors[0]!, v.vecs[i]!) }),
          );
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
      kb_id: string;
      heading: string;
      text: string;
      title: string;
      version: number;
      tenant_id: string;
      expires_at: string | null;
    }>(
      `SELECT c.id, c.document_id, c.kb_id, c.heading, c.text, c.tenant_id, d.title, d.version, d.expires_at FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE c.id IN (${top.map(() => "?").join(",")}) AND c.tenant_id = ?`,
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
