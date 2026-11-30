import { embed } from "../chat/inference";
import type { Engine } from "../engine";
import type { InstalledModel, ModelRegistry } from "../models";
import { AppError } from "../shared";

/**
 * Local embeddings through an embedding worker. Some models need task prefixes to work as intended
 * (nomic-embed: "search_query:" / "search_document:"; Qwen3-Embedding: an instruction for queries).
 */
export class Embedder {
  constructor(
    private readonly models: ModelRegistry,
    private readonly engine: Engine,
  ) {}

  async model(): Promise<InstalledModel | null> {
    return await this.models.defaultModel("embedding");
  }

  private prefix(m: InstalledModel, mode: "query" | "document"): string {
    const arch = m.facts?.architecture ?? "";
    const name = `${m.name} ${m.catalogId ?? ""}`.toLowerCase();
    if (arch.includes("nomic") || name.includes("nomic"))
      return mode === "query" ? "search_query: " : "search_document: ";
    if (name.includes("qwen3-embedding") || name.includes("qwen3 embedding"))
      return mode === "query"
        ? "Instruct: Given a question, retrieve passages that answer it\nQuery: "
        : "";
    return "";
  }

  /** Embeds texts in batches. Returns null when no embedding model is installed (lexical search still works). */
  async embed(
    texts: string[],
    mode: "query" | "document",
    signal?: AbortSignal,
    options: { rejectTruncation?: boolean } = {},
  ): Promise<{ modelId: string; vectors: Float32Array[] } | null> {
    const m = await this.model();
    if (!m || !texts.length) return null;
    const lease = await this.engine.pool.acquire(
      this.models.workerModel(m),
      signal ? { signal } : {},
    );
    try {
      // Stay under the worker's per-slot token window; ~3 chars/token is conservative for prose.
      const maxChars = Math.max(512, Math.floor(lease.ctxPerSlot * 2.8));
      const p = this.prefix(m, mode);
      if (
        options.rejectTruncation &&
        texts.some((text) => p.length + text.length > maxChars)
      )
        throw AppError.invalid(
          "A memory exceeds the embedding model's context. Shorten the memory or configure a larger supported context before semantic review.",
        );
      const vectors: Float32Array[] = [];
      for (let i = 0; i < texts.length; i += 16) {
        const batch = texts
          .slice(i, i + 16)
          .map((t) => (p + t).slice(0, maxChars));
        vectors.push(...(await embed(lease, batch, signal)));
      }
      return { modelId: m.id, vectors };
    } finally {
      lease.release();
    }
  }
}

export const vectorToBlob = (v: Float32Array) =>
  new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
export const blobToVector = (b: Uint8Array) =>
  new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

export function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += a[i]! * b[i]!;
  return s;
}

/** Reciprocal-rank fusion of several ranked id lists. */
export function rrf(lists: string[][], k = 60): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of lists)
    list.forEach((id, rank) =>
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1)),
    );
  return scores;
}

/** Turns free text into safe PostgreSQL tsquery terms (no operators from user input). */
export function ftsQuery(text: string): string | null {
  // Match filenames such as Division10/DayService against natural-language questions.
  text +=
    " " +
    text
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/(\p{L})(\p{N})/gu, "$1 $2");
  const terms = [
    ...new Set(
      (text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter(
        (t) => !STOP.has(t),
      ),
    ),
  ].slice(0, 24);
  return terms.length ? terms.map((t) => `'${t}'`).join(" | ") : null;
}

const STOP = new Set([
  "the",
  "and",
  "for",
  "are",
  "but",
  "not",
  "you",
  "your",
  "with",
  "this",
  "that",
  "what",
  "how",
  "can",
  "does",
  "was",
  "were",
  "is",
  "of",
  "to",
  "in",
  "on",
  "a",
  "an",
  "it",
  "be",
  "or",
  "do",
  "i",
  "me",
  "my",
  "we",
  "our",
  "us",
  "at",
  "by",
  "as",
  "if",
  "so",
  "from",
  "about",
  "which",
  "who",
  "when",
  "where",
  "why",
  "will",
  "would",
  "should",
  "could",
  "there",
  "their",
  "they",
  "them",
  "have",
  "has",
  "had",
  "please",
]);
