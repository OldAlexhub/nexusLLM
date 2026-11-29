import type { Db } from "../db";
import {
  blobToVector,
  dot,
  ftsQuery,
  rrf,
  vectorToBlob,
  type Embedder,
} from "../knowledge/embedder";
import { AppError, newId, nowIso, type Logger } from "../shared";

export type MemoryScope = "user" | "agent" | "customer" | "organization";
export type MemoryKind = "semantic" | "episodic" | "procedural" | "preference";
export type MemorySource =
  "user_stated" | "owner_entered" | "approved_correction" | "api";

export interface Memory {
  id: string;
  tenantId: string;
  scope: MemoryScope;
  userId: string | null;
  agentId: string | null;
  customerRef: string | null;
  kind: MemoryKind;
  content: string;
  source: MemorySource;
  confidence: number;
  importance: number;
  status: "active" | "archived";
  validUntil: string | null;
  embedded: boolean;
  createdAt: string;
  updatedAt: string;
}

interface Row {
  id: string;
  tenant_id: string;
  scope: MemoryScope;
  user_id: string | null;
  agent_id: string | null;
  customer_ref: string | null;
  kind: MemoryKind;
  content: string;
  source: MemorySource;
  confidence: number;
  importance: number;
  status: "active" | "archived";
  valid_until: string | null;
  embedding: Uint8Array | null;
  embedding_model_id: string | null;
  created_at: string;
  updated_at: string;
}

const toMemory = (r: Row): Memory => ({
  id: r.id,
  tenantId: r.tenant_id,
  scope: r.scope,
  userId: r.user_id,
  agentId: r.agent_id,
  customerRef: r.customer_ref,
  kind: r.kind,
  content: r.content,
  source: r.source,
  confidence: r.confidence,
  importance: r.importance,
  status: r.status,
  validUntil: r.valid_until,
  embedded: !!r.embedding,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** Which memories a request may see. Built from the authenticated identity, never from client input alone. */
export interface MemoryAccess {
  tenantId: string;
  userId?: string | null;
  agentId?: string | null;
  customerRef?: string | null;
  includeOrganization?: boolean;
}

function accessWhere(a: MemoryAccess): { sql: string; params: string[] } {
  const ors: string[] = [];
  const params: string[] = [a.tenantId, nowIso()];
  if (a.userId)
    (ors.push("(m.scope = 'user' AND m.user_id = ?)"), params.push(a.userId));
  if (a.agentId)
    (ors.push("(m.scope = 'agent' AND m.agent_id = ?)"),
      params.push(a.agentId));
  if (a.agentId && a.customerRef)
    (ors.push(
      "(m.scope = 'customer' AND m.agent_id = ? AND m.customer_ref = ?)",
    ),
      params.push(a.agentId, a.customerRef));
  if (a.includeOrganization) ors.push("(m.scope = 'organization')");
  if (!ors.length) ors.push("FALSE");
  return {
    sql: `m.tenant_id = ? AND m.status = 'active' AND (m.valid_until IS NULL OR m.valid_until > ?) AND (${ors.join(" OR ")})`,
    params,
  };
}

/** Explicit memory requests in a user's own words: "remember that…", "please remember:…", "note that I…". */
export function extractRememberRequest(text: string): string | null {
  const m = text
    .trim()
    .match(
      /^(?:please\s+)?(?:remember|note|keep in mind)(?:\s+that)?\s*[:,-]?\s+([\s\S]{3,800})$/i,
    );
  if (!m) return null;
  return m[1]!.trim().replace(/[.!]+$/, "") + ".";
}

/**
 * Nexus Memory: long-term, scoped memory independent of model context windows. Model-generated text is never stored
 * as trusted memory automatically; memories come from users, owners, approved corrections or authorised API calls.
 */
export class MemoryService {
  constructor(
    private readonly db: Db,
    private readonly embedder: Embedder,
    private readonly log: Logger,
  ) {}

  async add(input: {
    tenantId: string;
    scope: MemoryScope;
    content: string;
    source: MemorySource;
    userId?: string | null;
    agentId?: string | null;
    customerRef?: string | null;
    kind?: MemoryKind;
    confidence?: number;
    importance?: number;
    validUntil?: string | null;
  }): Promise<Memory> {
    const content = input.content.trim();
    if (!content || content.length > 4000)
      throw AppError.invalid("A memory must be between 1 and 4000 characters.");
    if (input.scope === "user" && !input.userId)
      throw AppError.invalid("A personal memory needs a user.");
    if (
      (input.scope === "agent" || input.scope === "customer") &&
      !input.agentId
    )
      throw AppError.invalid("An agent memory needs an agent.");
    if (input.scope === "customer" && !input.customerRef)
      throw AppError.invalid("A customer memory needs a customer reference.");
    // Exact duplicates in the same scope are merged instead of piling up.
    const dup = await this.db.get<Row>(
      "SELECT * FROM memories WHERE tenant_id = ? AND scope = ? AND COALESCE(user_id,'') = ? AND COALESCE(agent_id,'') = ? AND COALESCE(customer_ref,'') = ? AND lower(content) = lower(?) AND status = 'active'",
      [
        input.tenantId,
        input.scope,
        input.userId ?? "",
        input.agentId ?? "",
        input.customerRef ?? "",
        content,
      ],
    );
    if (dup) {
      await this.db.run(
        "UPDATE memories SET updated_at = ?, importance = LEAST(1, importance + 0.1) WHERE id = ?",
        [nowIso(), dup.id],
      );
      return await this.require(input.tenantId, dup.id);
    }
    const id = newId("mem");
    await this.db.run(
      `INSERT INTO memories (id, tenant_id, scope, user_id, agent_id, customer_ref, kind, content, source, confidence, importance, valid_until, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id,
        input.tenantId,
        input.scope,
        input.userId ?? null,
        input.agentId ?? null,
        input.customerRef ?? null,
        input.kind ?? "semantic",
        content,
        input.source,
        input.confidence ?? 1,
        input.importance ?? 0.5,
        input.validUntil ?? null,
        nowIso(),
        nowIso(),
      ],
    );
    await this.embedOne(id, content);
    return await this.require(input.tenantId, id);
  }

  private async embedOne(id: string, content: string) {
    try {
      const r = await this.embedder.embed([content], "document");
      if (r)
        await this.db.run(
          "UPDATE memories SET embedding = ?, embedding_model_id = ? WHERE id = ?",
          [vectorToBlob(r.vectors[0]!), r.modelId, id],
        );
    } catch (e) {
      this.log.warn("memory embedding failed; keyword retrieval still works", {
        err: e as Error,
      });
    }
  }

  async require(tenantId: string, id: string): Promise<Memory> {
    const r = await this.db.get<Row>(
      "SELECT * FROM memories WHERE id = ? AND tenant_id = ?",
      [id, tenantId],
    );
    if (!r) throw AppError.notFound("Memory");
    return toMemory(r);
  }

  async list(
    tenantId: string,
    f: {
      scope?: MemoryScope;
      userId?: string;
      agentId?: string;
      customerRef?: string;
      q?: string;
      status?: string;
      limit?: number;
    } = {},
  ): Promise<Memory[]> {
    const where = ["m.tenant_id = ?"];
    const params: string[] = [tenantId];
    if (f.scope) (where.push("m.scope = ?"), params.push(f.scope));
    if (f.userId) (where.push("m.user_id = ?"), params.push(f.userId));
    if (f.agentId) (where.push("m.agent_id = ?"), params.push(f.agentId));
    if (f.customerRef)
      (where.push("m.customer_ref = ?"), params.push(f.customerRef));
    if (f.status) (where.push("m.status = ?"), params.push(f.status));
    const fq = f.q ? ftsQuery(f.q) : null;
    const sql = fq
      ? `SELECT m.* FROM memories m WHERE m.search_vector @@ to_tsquery('simple', ?) AND ${where.join(" AND ")} ORDER BY ts_rank_cd(m.search_vector, to_tsquery('simple', ?)) DESC LIMIT ${Math.min(500, f.limit ?? 200)}`
      : `SELECT m.* FROM memories m WHERE ${where.join(" AND ")} ORDER BY m.updated_at DESC LIMIT ${Math.min(500, f.limit ?? 200)}`;
    return (await this.db.all<Row>(sql, fq ? [fq, ...params, fq] : params)).map(
      toMemory,
    );
  }

  async update(
    tenantId: string,
    id: string,
    patch: {
      content?: string;
      importance?: number;
      status?: "active" | "archived";
      validUntil?: string | null;
      kind?: MemoryKind;
    },
  ): Promise<Memory> {
    const m = await this.require(tenantId, id);
    const content = patch.content?.trim() ?? m.content;
    if (!content || content.length > 4000)
      throw AppError.invalid("A memory must be between 1 and 4000 characters.");
    await this.db.run(
      "UPDATE memories SET content = ?, importance = ?, status = ?, valid_until = ?, kind = ?, updated_at = ? WHERE id = ? AND tenant_id = ?",
      [
        content,
        Math.max(0, Math.min(1, patch.importance ?? m.importance)),
        patch.status ?? m.status,
        patch.validUntil === undefined ? m.validUntil : patch.validUntil,
        patch.kind ?? m.kind,
        nowIso(),
        id,
        tenantId,
      ],
    );
    if (content !== m.content) {
      await this.db.run(
        "UPDATE memories SET embedding = NULL, embedding_model_id = NULL WHERE id = ?",
        [id],
      );
      await this.embedOne(id, content);
    }
    return await this.require(tenantId, id);
  }

  /** Permanent deletion: the row, its FTS entry (trigger) and its vector are removed together. */
  async delete(tenantId: string, id: string): Promise<void> {
    await this.require(tenantId, id);
    await this.db.run("DELETE FROM memories WHERE id = ? AND tenant_id = ?", [
      id,
      tenantId,
    ]);
  }

  async deleteAll(
    tenantId: string,
    f: {
      scope?: MemoryScope;
      userId?: string;
      agentId?: string;
      customerRef?: string;
    },
  ): Promise<number> {
    const where = ["tenant_id = ?"];
    const params: string[] = [tenantId];
    if (f.scope) (where.push("scope = ?"), params.push(f.scope));
    if (f.userId) (where.push("user_id = ?"), params.push(f.userId));
    if (f.agentId) (where.push("agent_id = ?"), params.push(f.agentId));
    if (f.customerRef)
      (where.push("customer_ref = ?"), params.push(f.customerRef));
    return (
      await this.db.run(
        `DELETE FROM memories WHERE ${where.join(" AND ")}`,
        params,
      )
    ).changes;
  }

  /** Ranks memories by relevance (BM25 + cosine via RRF), then importance and recency; respects access rules. */
  async retrieve(
    access: MemoryAccess,
    query: string,
    k: number,
    signal?: AbortSignal,
  ): Promise<Memory[]> {
    if (k <= 0) return [];
    const w = accessWhere(access);
    const lexical: string[] = [];
    const fq = ftsQuery(query);
    if (fq) {
      lexical.push(
        ...(
          await this.db.all<{ id: string }>(
            `SELECT m.id FROM memories m WHERE m.search_vector @@ to_tsquery('simple', ?) AND ${w.sql} ORDER BY ts_rank_cd(m.search_vector, to_tsquery('simple', ?)) DESC LIMIT 30`,
            [fq, ...w.params, fq],
          )
        ).map((r) => r.id),
      );
    }
    const semantic: string[] = [];
    try {
      const q = await this.embedder.embed([query], "query", signal);
      if (q) {
        const rows = await this.db.all<{ id: string; embedding: Uint8Array }>(
          `SELECT m.id, m.embedding FROM memories m WHERE ${w.sql} AND m.embedding IS NOT NULL AND m.embedding_model_id = ? LIMIT 5000`,
          [...w.params, q.modelId],
        );
        semantic.push(
          ...rows
            .map((r) => ({
              id: r.id,
              s: dot(q.vectors[0]!, blobToVector(r.embedding)),
            }))
            .filter((x) => x.s > 0.3)
            .sort((a, b) => b.s - a.s)
            .slice(0, 30)
            .map((x) => x.id),
        );
      }
    } catch {
      /* keyword only */
    }
    const fused = rrf([lexical, semantic]);
    if (!fused.size) return [];
    const rows = await this.db.all<Row>(
      `SELECT m.* FROM memories m WHERE m.id IN (${[...fused.keys()].map(() => "?").join(",")}) AND ${w.sql}`,
      [...fused.keys(), ...w.params],
    );
    const now = Date.now();
    return rows
      .map((r) => {
        const ageDays = (now - Date.parse(r.updated_at)) / 86_400_000;
        return {
          r,
          s:
            (fused.get(r.id) ?? 0) *
            (1 + 0.3 * r.importance) *
            (1 + 0.15 * Math.exp(-ageDays / 90)) *
            r.confidence,
        };
      })
      .sort((a, b) => b.s - a.s)
      .slice(0, k)
      .map((x) => toMemory(x.r));
  }
}
