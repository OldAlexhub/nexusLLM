import { MemoryCenter, type Origin, type Details } from "./center";
import {
  intent,
  temporary,
  normalize,
  terms,
  secret,
  type Extra,
  type Category,
} from "./understand";
import type { Db } from "../db";
import { createHash } from "node:crypto";
import { normalizedMemory, statedFact, statedFacts } from "./facts";
import { cosine, memoryPair, memoryRevision } from "./semantic";
import {
  blobToVector,
  dot,
  ftsQuery,
  vectorToBlob,
  type Embedder,
} from "../knowledge/embedder";
import { AppError, newId, nowIso, type Logger } from "../shared";

export type MemoryScope =
  "user" | "project" | "agent" | "customer" | "organization";
export type MemoryKind = "semantic" | "episodic" | "procedural" | "preference";
export type MemorySource =
  "user_stated" | "owner_entered" | "approved_correction" | "api";

export interface Memory {
  category?: string;
  starts?: string | null;
  details?: Details;
  revision?: number;
  id: string;
  tenantId: string;
  scope: MemoryScope;
  userId: string | null;
  projectId: string | null;
  factKey: string | null;
  factValue: string | null;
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
  category: string;
  slot: string | null;
  starts: string | null;
  details: Details;
  revision: number;
  pinned: boolean;
  id: string;
  tenant_id: string;
  scope: MemoryScope;
  user_id: string | null;
  project_id: string | null;
  fact_key: string | null;
  fact_value: string | null;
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
  category: r.category,
  starts: r.starts,
  details: r.details,
  revision: r.revision,
  id: r.id,
  tenantId: r.tenant_id,
  scope: r.scope,
  userId: r.user_id,
  projectId: r.project_id,
  factKey: r.fact_key,
  factValue: r.fact_value,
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

interface Suggestion {
  id: string;
  tenant_id: string;
  user_id: string;
  project_id: string | null;
  conversation_id: string;
  message_id: string;
  fact_key: string;
  fact_value: string;
  content: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
}

/** Which memories a request may see. Built from the authenticated identity, never from client input alone. */
export interface MemoryAccess {
  tenantId: string;
  userId?: string | null;
  projectId?: string | null;
  agentId?: string | null;
  customerRef?: string | null;
  includeOrganization?: boolean;
  timeZone?: string;
}

function accessWhere(
  a: MemoryAccess,
  historical = false,
): { sql: string; params: string[] } {
  const ors: string[] = [];
  const params: string[] = [a.tenantId, nowIso(), nowIso()];
  if (a.userId && !a.projectId)
    (ors.push("(m.scope = 'user' AND m.user_id = ?)"), params.push(a.userId));
  if (a.userId && a.projectId)
    (ors.push("(m.scope = 'project' AND m.user_id = ? AND m.project_id = ?)"),
      params.push(a.userId, a.projectId));
  if (a.projectId && a.userId) {
    ors.push(
      "(m.user_id=? AND EXISTS(SELECT 1 FROM memory_shares ms WHERE ms.memory_id=m.id AND ms.project_id=?))",
    );
    params.push(a.userId, a.projectId);
  }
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
    sql: `m.tenant_id = ? AND ((m.status = 'active' AND (m.valid_until IS NULL OR m.valid_until > ?)) ${historical ? "OR (m.status='archived' AND m.details->>'state'='superseded')" : ""})
 AND (m.starts IS NULL OR m.starts<=to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      AND (m.status='archived' OR NOT EXISTS (SELECT 1 FROM memories conflict WHERE conflict.tenant_id=m.tenant_id
        AND conflict.scope=m.scope AND conflict.user_id IS NOT DISTINCT FROM m.user_id
        AND conflict.project_id IS NOT DISTINCT FROM m.project_id AND conflict.agent_id IS NOT DISTINCT FROM m.agent_id
        AND conflict.customer_ref IS NOT DISTINCT FROM m.customer_ref AND conflict.status='active'
        AND (conflict.valid_until IS NULL OR conflict.valid_until>?) AND conflict.fact_key=m.fact_key
        AND lower(btrim(conflict.fact_value))<>lower(btrim(m.fact_value))))
      AND (${ors.join(" OR ")})`,
    params,
  };
}

/** Explicit memory requests in a user's own words: "remember that…", "please remember:…", "note that I…". */
export function extractRememberRequest(text: string): string | null {
  if (/\?\s*$/.test(text)) return null;
  const m = text
    .trim()
    .match(
      /^(?:(?:hey\s+)?nexus[,!]?\s+)?(?:please\s+)?(?:remember|note|keep in mind)(?:\s+that)?\s*[:,-]?\s+([\s\S]{3,800})$/i,
    );
  if (!m || /^(?:when|whether|what|how|if|to|that$)\b/i.test(m[1]!))
    return null;
  return m[1]!.trim().replace(/[.!]+$/, "") + ".";
}

/**
 * Nexus Memory: long-term, scoped memory independent of model context windows. Model-generated text is never stored
 * as trusted memory automatically; memories come from users, owners, approved corrections or authorised API calls.
 */
export class MemoryService {
  readonly center: MemoryCenter;
  private reviewing = new Set<string>();
  constructor(
    private readonly db: Db,
    private readonly embedder: Embedder,
    private readonly log: Logger,
  ) {
    this.center = new MemoryCenter(db, this);
  }

  private async lockScope(
    tenant: string,
    scope: MemoryScope,
    user?: string | null,
    project?: string | null,
    agent?: string | null,
    customer?: string | null,
  ) {
    await this.db.get("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
      `memory:${JSON.stringify([tenant, scope, user ?? "", project ?? "", agent ?? "", customer ?? ""])}`,
    ]);
  }

  async add(input: {
    origin?: Origin;
    extra?: Extra;
    category?: Category;
    tenantId: string;
    scope: MemoryScope;
    content: string;
    source: MemorySource;
    userId?: string | null;
    projectId?: string | null;
    agentId?: string | null;
    customerRef?: string | null;
    kind?: MemoryKind;
    confidence?: number;
    importance?: number;
    validUntil?: string | null;
  }): Promise<Memory> {
    if (input.scope !== "project" && input.projectId)
      throw AppError.invalid("Only project memory can have a project.");
    input = {
      ...input,
      userId: ["user", "project"].includes(input.scope) ? input.userId : null,
      agentId: ["agent", "customer"].includes(input.scope)
        ? input.agentId
        : null,
      customerRef: input.scope === "customer" ? input.customerRef : null,
    };
    const content = input.content.trim();
    if (secret(content) || secret(JSON.stringify(input.extra ?? {})))
      throw AppError.invalid("Remove credentials before saving a memory.");
    if (!content || content.length > 4000)
      throw AppError.invalid("A memory must be between 1 and 4000 characters.");
    if ((input.scope === "user" || input.scope === "project") && !input.userId)
      throw AppError.invalid("A personal memory needs a user.");
    if (
      input.scope === "project" &&
      (!input.projectId ||
        !(await this.db.get(
          "SELECT id FROM projects WHERE id=? AND tenant_id=? AND user_id=?",
          [input.projectId, input.tenantId, input.userId!],
        )))
    )
      throw AppError.notFound("Project");
    if (input.scope !== "project" && input.projectId)
      throw AppError.invalid("Only project memory can have a project.");
    if (
      (input.scope === "agent" || input.scope === "customer") &&
      !input.agentId
    )
      throw AppError.invalid("An agent memory needs an agent.");
    if (input.scope === "customer" && !input.customerRef)
      throw AppError.invalid("A customer memory needs a customer reference.");
    if (
      input.agentId &&
      !(await this.db.get("SELECT id FROM agents WHERE id=? AND tenant_id=?", [
        input.agentId,
        input.tenantId,
      ]))
    )
      throw AppError.notFound("Specialist");
    if (input.validUntil && !Number.isFinite(Date.parse(input.validUntil)))
      throw AppError.invalid("Memory expiry must be a valid date.");
    return this.db.transaction(async () => {
      await this.lockScope(
        input.tenantId,
        input.scope,
        input.userId,
        input.projectId,
        input.agentId,
        input.customerRef,
      );
      // Exact duplicates in the same scope are merged instead of piling up.
      const dup = await this.db.get<Row>(
        "SELECT * FROM memories WHERE tenant_id = ? AND scope = ? AND COALESCE(user_id,'') = ? AND COALESCE(project_id,'') = ? AND COALESCE(agent_id,'') = ? AND COALESCE(customer_ref,'') = ? AND lower(regexp_replace(btrim(content),'\\s+',' ','g')) = lower(regexp_replace(btrim(?),'\\s+',' ','g')) AND status = 'active' AND (valid_until IS NULL OR valid_until>?)",
        [
          input.tenantId,
          input.scope,
          input.userId ?? "",
          input.projectId ?? "",
          input.agentId ?? "",
          input.customerRef ?? "",
          content,
          nowIso(),
        ],
      );
      if (dup && input.extra && Object.keys(input.extra).length > 0)
        throw AppError.conflict(
          "A matching summary exists. Edit that record to change its structured fields.",
        );
      if (dup) {
        await this.db.run(
          "UPDATE memories SET updated_at = ?, importance = LEAST(1, importance + 0.1) WHERE id = ?",
          [nowIso(), dup.id],
        );
        await this.center.link(dup.id, input.origin);
        return await this.require(input.tenantId, dup.id);
      }
      const id = newId("mem");
      const fact = statedFact(content);
      await this.db.run(
        `INSERT INTO memories (id, tenant_id, scope, user_id, agent_id, customer_ref, kind, content, source, confidence, importance, valid_until, created_at, updated_at,project_id,fact_key,fact_value)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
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
          input.projectId ?? null,
          fact?.key ?? null,
          fact?.value ?? null,
        ],
      );
      await this.center.describe(
        id,
        content,
        input.origin,
        input.extra,
        input.category,
      );
      await this.embedOne(id, content);
      return await this.require(input.tenantId, id);
    });
  }

  async learningPreference(tenantId: string, userId: string) {
    const row = await this.db.get<{ auto_suggest: boolean }>(
      "SELECT auto_suggest FROM memory_preferences WHERE tenant_id=? AND user_id=?",
      [tenantId, userId],
    );
    return { autoSuggest: row?.auto_suggest ?? false };
  }

  async setLearningPreference(
    tenantId: string,
    userId: string,
    enabled: boolean,
  ) {
    await this.db.run(
      "INSERT INTO memory_preferences (tenant_id,user_id,auto_suggest) VALUES (?,?,?::boolean) ON CONFLICT(tenant_id,user_id) DO UPDATE SET auto_suggest=excluded.auto_suggest, settings=memory_preferences.settings-'mode'",
      [tenantId, userId, enabled ? "true" : "false"],
    );
    return { autoSuggest: enabled };
  }

  /** Only direct user statements are suggested; assistant output and specialist conversations are excluded. */
  async suggestFromMessage(
    tenantId: string,
    userId: string,
    conversationId: string,
    messageId: string,
  ) {
    if (!(await this.learningPreference(tenantId, userId)).autoSuggest)
      return 0;
    const source = await this.db.get<{
      content: string;
      project_id: string | null;
    }>(
      "SELECT m.content,c.project_id FROM messages m JOIN conversations c ON c.id=m.conversation_id AND c.tenant_id=m.tenant_id WHERE m.id=? AND c.id=? AND c.tenant_id=? AND c.user_id=? AND c.agent_id IS NULL AND m.role='user' AND m.status='complete'",
      [messageId, conversationId, tenantId, userId],
    );
    if (!source) throw AppError.notFound("Conversation message");
    if (
      secret(source.content) ||
      (await this.db.get(
        "SELECT 1 FROM memory_erased WHERE message_id=? UNION SELECT 1 FROM conversations WHERE id=? AND temporary",
        [messageId, conversationId],
      ))
    )
      return 0;
    const facts = statedFacts(source.content);
    if (!facts.length) return 0;
    return this.db.transaction(async () => {
      await this.db.get("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
        `memory-suggestions:${tenantId}:${userId}`,
      ]);
      const count = await this.db.get<{ n: string }>(
        "SELECT COUNT(*) AS n FROM memory_suggestions WHERE tenant_id=? AND user_id=? AND status='pending'",
        [tenantId, userId],
      );
      let added = 0;
      for (const fact of facts.slice(0, Math.max(0, 100 - Number(count?.n)))) {
        const existing = await this.db.get(
          "SELECT id FROM memories WHERE tenant_id=? AND user_id=? AND scope=? AND COALESCE(project_id,'')=? AND fact_key=? AND lower(fact_value)=lower(?) AND status='active' AND (valid_until IS NULL OR valid_until>?)",
          [
            tenantId,
            userId,
            source.project_id ? "project" : "user",
            source.project_id ?? "",
            fact.key,
            fact.value,
            nowIso(),
          ],
        );
        if (existing) continue;
        const result = await this.db.run(
          "INSERT INTO memory_suggestions (id,tenant_id,user_id,project_id,conversation_id,message_id,fact_key,fact_value,content,created_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(message_id,fact_key) DO NOTHING",
          [
            newId("suggestion"),
            tenantId,
            userId,
            source.project_id,
            conversationId,
            messageId,
            fact.key,
            fact.value,
            fact.content,
            nowIso(),
          ],
        );
        added += result.changes;
      }
      return added;
    });
  }

  private async compareSuggestion(row: Suggestion) {
    const rows = await this.db.all<Row>(
      "SELECT * FROM memories WHERE tenant_id=? AND user_id=? AND scope=? AND COALESCE(project_id,'')=? AND status='active' AND (fact_key=? OR fact_key IS NULL) LIMIT 1001",
      [
        row.tenant_id,
        row.user_id,
        row.project_id ? "project" : "user",
        row.project_id ?? "",
        row.fact_key,
      ],
    );
    if (rows.length > 1000)
      throw AppError.conflict(
        "Too many related memories for one review. Archive obsolete memories first.",
      );
    const memories = rows.map(toMemory);
    const related = memories.filter(
      (memory) =>
        (!memory.validUntil || Date.parse(memory.validUntil) > Date.now()) &&
        (memory.factKey ?? statedFact(memory.content)?.key) === row.fact_key,
    );
    const conflicts = related.filter(
      (memory) =>
        normalizedMemory(
          memory.factValue ?? statedFact(memory.content)?.value ?? "",
        ) !== normalizedMemory(row.fact_value),
    );
    const same = related.find((memory) => !conflicts.includes(memory));
    const revision = createHash("sha256")
      .update(
        JSON.stringify(
          conflicts.map((m) => [m.id, m.updatedAt, m.content]).sort(),
        ),
      )
      .digest("hex");
    return { conflicts, same, revision };
  }

  async suggestions(tenantId: string, userId: string) {
    const rows = await this.db.all<Suggestion>(
      "SELECT * FROM memory_suggestions WHERE tenant_id=? AND user_id=? AND status='pending' ORDER BY created_at DESC LIMIT 100",
      [tenantId, userId],
    );
    return Promise.all(
      rows.map(async (row) => ({
        ...row,
        ...(await this.compareSuggestion(row)),
      })),
    );
  }

  async decideSuggestion(
    tenantId: string,
    userId: string,
    id: string,
    decision: "accept" | "replace" | "reject",
    revision?: string,
  ) {
    return this.db.transaction(async () => {
      const initial = await this.db.get<Suggestion>(
        "SELECT * FROM memory_suggestions WHERE id=? AND tenant_id=? AND user_id=?",
        [id, tenantId, userId],
      );
      if (!initial) throw AppError.notFound("Memory suggestion");
      await this.lockScope(
        tenantId,
        initial.project_id ? "project" : "user",
        userId,
        initial.project_id,
      );
      const row = await this.db.get<Suggestion>(
        "SELECT * FROM memory_suggestions WHERE id=? AND tenant_id=? AND user_id=? FOR UPDATE",
        [id, tenantId, userId],
      );
      if (!row || row.status !== "pending")
        throw AppError.conflict("This suggestion has already been reviewed.");
      if (decision === "reject") {
        await this.db.run(
          "UPDATE memory_suggestions SET status='rejected',decided_at=? WHERE id=?",
          [nowIso(), id],
        );
        return { status: "rejected", memoryId: null };
      }
      const preference = await this.center.settings(tenantId, userId);
      if (
        preference.mode === "disabled" ||
        (await this.db.get("SELECT 1 FROM memory_erased WHERE message_id=?", [
          row.message_id,
        ]))
      )
        throw AppError.conflict("This source is disabled or forgotten.");
      const related = await this.compareSuggestion(row);
      if (related.conflicts.length && decision !== "replace")
        throw AppError.conflict(
          "This may contradict saved memory. Review the differences and explicitly replace or reject it.",
        );
      if (decision === "replace" && revision !== related.revision)
        throw AppError.conflict(
          "Saved memories changed since this review opened. Refresh and review the current differences.",
        );
      for (const memory of related.conflicts)
        await this.db.run(
          "UPDATE memories SET status='archived',updated_at=?,details=details||jsonb_build_object('state','replaced') WHERE id=? AND tenant_id=? AND user_id=?",
          [nowIso(), memory.id, tenantId, userId],
        );
      const memory =
        related.same ??
        (await this.add({
          tenantId,
          userId,
          projectId: row.project_id,
          scope: row.project_id ? "project" : "user",
          content: row.content,
          origin: {
            method:
              row.fact_key === "recommendation"
                ? "model suggestion"
                : "approved",
            retention: preference.retention,
          },
          ...(row.fact_key.startsWith("behavior ")
            ? {
                category: "behavioral" as const,
                origin: { method: "inferred" },
              }
            : {}),
          source: "approved_correction",
        }));
      await this.db.run(
        "INSERT INTO memory_origins VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
        [memory.id, row.conversation_id, row.message_id, row.created_at],
      );
      await this.db.run(
        "UPDATE memory_suggestions SET status='approved',memory_id=?,decided_at=? WHERE id=?",
        [memory.id, nowIso(), id],
      );
      return { status: "approved", memoryId: memory.id };
    });
  }

  /** Consolidates exact normalized duplicates only. Semantic rewrites require a separate human review. */
  async consolidate(
    tenantId: string,
    userId: string,
    projectId: string | null = null,
  ) {
    return this.db.transaction(async () => {
      const scope = projectId ? "project" : "user";
      await this.lockScope(tenantId, scope, userId, projectId);
      const rows = await this.db.all<Row>(
        "SELECT id,content,valid_until,importance,details,starts FROM memories WHERE tenant_id=? AND user_id=? AND scope=? AND COALESCE(project_id,'')=? AND status='active' ORDER BY created_at,id LIMIT 5000 FOR UPDATE",
        [tenantId, userId, scope, projectId ?? ""],
      );
      const seen = new Map<string, Row>();
      let archived = 0;
      for (const row of rows) {
        const key =
          normalizedMemory(row.content) +
          "\0" +
          (row.valid_until ?? "") +
          JSON.stringify([
            row.starts,
            Object.entries(row.details).filter(
              ([k]) =>
                ![
                  "method",
                  "language",
                  "sensitive",
                  "retention",
                  "subject",
                  "object",
                ].includes(k) ||
                (k === "subject" && row.details.subject !== "self") ||
                (k === "object" && row.details.relation),
            ),
          ]);
        const first = seen.get(key);
        if (!first) {
          seen.set(key, row);
          continue;
        }
        await this.db.run(
          "UPDATE memories SET status='archived',updated_at=? WHERE id=?",
          [nowIso(), row.id],
        );
        await this.db.run(
          "UPDATE memories SET importance=GREATEST(importance,?),updated_at=? WHERE id=?",
          [row.importance, nowIso(), first.id],
        );
        archived++;
      }
      return {
        archived,
        examined: rows.length,
        retained: rows.length - archived,
      };
    });
  }

  async embeddingModel() {
    return this.embedder.model();
  }
  async revalidate(access: MemoryAccess, query: string, records: Memory[]) {
    if (!records.length) return [];
    const w = accessWhere(access, intent(query, access.timeZone).history);
    const settings = access.userId
      ? await this.center.settings(access.tenantId, access.userId)
      : undefined;
    if (settings?.mode === "disabled") return [];
    const rows = await this.db.all<Row>(
      "SELECT m.* FROM memories m WHERE m.id IN (" +
        records.map(() => "?").join() +
        ") AND " +
        w.sql,
      [...records.map((m) => m.id), ...w.params],
    );
    return records.filter((m) =>
      rows.some(
        (r) =>
          r.id === m.id &&
          r.revision === m.revision &&
          settings?.categories?.[r.category as Category] !== "disabled",
      ),
    );
  }
  async embedOne(id: string, content: string) {
    try {
      const r = await this.embedder.embed([content], "document");
      if (r)
        await this.db.run(
          "UPDATE memories SET embedding = ?, embedding_model_id = ? WHERE id = ? AND content=?",
          [vectorToBlob(r.vectors[0]!), r.modelId, id, content],
        );
    } catch (e) {
      this.log.warn("memory embedding failed; keyword retrieval still works", {
        err: e as Error,
      });
    }
  }

  private async reviewScope(
    tenantId: string,
    userId: string,
    projectId: string | null,
  ) {
    if (
      projectId &&
      !(await this.db.get(
        "SELECT id FROM projects WHERE id=? AND tenant_id=? AND user_id=?",
        [projectId, tenantId, userId],
      ))
    )
      throw AppError.notFound("Project");
    return {
      scope: projectId ? "project" : "user",
      params: [
        tenantId,
        userId,
        projectId ? "project" : "user",
        projectId ?? "",
      ],
    };
  }
  async semanticReview(
    tenantId: string,
    userId: string,
    projectId: string | null,
    signal: AbortSignal,
  ) {
    const scope = await this.reviewScope(tenantId, userId, projectId);
    if (this.reviewing.has(userId) || this.reviewing.size >= 2)
      throw AppError.conflict(
        "A semantic memory review is already running. Wait for it to finish.",
      );
    this.reviewing.add(userId);
    try {
      signal = AbortSignal.any([signal, AbortSignal.timeout(60000)]);
      const where =
        "tenant_id=? AND user_id=? AND scope=? AND COALESCE(project_id,'')=? AND status='active' AND (valid_until IS NULL OR valid_until>?)";
      const params = [...scope.params, nowIso()];
      const count = await this.db.get<{ n: string }>(
        `SELECT COUNT(*) AS n FROM memories WHERE ${where}`,
        params,
      );
      const rows = await this.db.all<Row>(
        `SELECT * FROM memories WHERE ${where} ORDER BY updated_at DESC,id LIMIT 100`,
        params,
      );
      const selected: Memory[] = [];
      let characters = 0;
      for (const row of rows)
        if (characters + row.content.length <= 64000) {
          selected.push(toMemory(row));
          characters += row.content.length;
        }
      if (selected.length < 2)
        return {
          modelId: null,
          examined: selected.length,
          omitted: Number(count?.n ?? 0) - selected.length,
          pairs: [],
        };
      const result = await this.embedder.embed(
        selected.map((m) => m.content),
        "document",
        signal,
        { rejectTruncation: true },
      );
      if (!result || result.vectors.length !== selected.length)
        throw AppError.invalid(
          "Install and select a local embedding model before reviewing related memories.",
        );
      const pairs = [];
      for (let i = 0; i < selected.length; i++)
        for (let j = i + 1; j < selected.length; j++) {
          const similarity = cosine(result.vectors[i]!, result.vectors[j]!);
          if (similarity === null)
            throw AppError.invalid(
              "The embedding model returned incompatible memory vectors.",
            );
          const pair = memoryPair(selected[i]!, selected[j]!, similarity);
          if (pair) pairs.push(pair);
        }
      signal.throwIfAborted();
      await this.reviewScope(tenantId, userId, projectId);
      const fresh = await this.db.all<Row>(
        `SELECT * FROM memories WHERE ${where} ORDER BY updated_at DESC,id LIMIT 100`,
        [...scope.params, nowIso()],
      );
      const byId = new Map(fresh.map((row) => [row.id, toMemory(row)]));
      if (
        selected.some(
          (memory) =>
            !byId.has(memory.id) ||
            memoryRevision([memory]) !== memoryRevision([byId.get(memory.id)!]),
        )
      )
        throw AppError.conflict(
          "Memory changed while semantic review was running. Retry against the current facts.",
        );
      // Approval rechecks the exact source versions. This scan never changes a fact.
      pairs.sort(
        (a, b) =>
          Number(b.possibleConflict) - Number(a.possibleConflict) ||
          b.similarity - a.similarity ||
          a.revision.localeCompare(b.revision),
      );
      return {
        modelId: result.modelId,
        examined: selected.length,
        omitted: Number(count?.n ?? 0) - selected.length,
        totalPairs: pairs.length,
        pairs: pairs.slice(0, 20),
      };
    } finally {
      this.reviewing.delete(userId);
    }
  }
  /** Exact, current private sources for an advisory comparison. No fact is changed. */
  async pairSources(
    tenantId: string,
    userId: string,
    projectId: string | null,
    ids: string[],
    revision: string,
  ) {
    if (ids.length !== 2 || new Set(ids).size !== 2)
      throw AppError.invalid("Compare exactly two distinct source memories.");
    const scope = await this.reviewScope(tenantId, userId, projectId);
    const sources: Memory[] = [];
    for (const id of ids) {
      const row = await this.db.get<Row>(
        "SELECT * FROM memories WHERE id=? AND tenant_id=? AND user_id=? AND scope=? AND COALESCE(project_id,'')=?",
        [id, ...scope.params],
      );
      if (!row) throw AppError.notFound("Source memory");
      if (
        row.status !== "active" ||
        (row.valid_until && Date.parse(row.valid_until) <= Date.now())
      )
        throw AppError.conflict(
          "A source memory is no longer active. Refresh the review.",
        );
      sources.push(toMemory(row));
    }
    if (memoryRevision(sources) !== revision)
      throw AppError.conflict("A source memory changed. Refresh the review.");
    return sources;
  }
  async reconcile(
    tenantId: string,
    userId: string,
    projectId: string | null,
    ids: string[],
    revision: string,
    content: string,
  ) {
    if (ids.length !== 2 || new Set(ids).size !== 2)
      throw AppError.invalid("Review exactly two distinct source memories.");
    const scope = await this.reviewScope(tenantId, userId, projectId);
    content = content.trim();
    if (!content || content.length > 4000)
      throw AppError.invalid(
        "The approved memory must be between 1 and 4,000 characters.",
      );
    return this.db.transaction(async () => {
      await this.lockScope(
        tenantId,
        scope.scope as MemoryScope,
        userId,
        projectId,
      );
      const sources: Memory[] = [];
      for (const id of [...ids].sort()) {
        const row = await this.db.get<Row>(
          "SELECT * FROM memories WHERE id=? AND tenant_id=? AND user_id=? AND scope=? AND COALESCE(project_id,'')=? FOR UPDATE",
          [id, ...scope.params],
        );
        if (!row) throw AppError.notFound("Source memory");
        if (
          row.status !== "active" ||
          (row.valid_until && Date.parse(row.valid_until) <= Date.now())
        )
          throw AppError.conflict(
            "A reviewed memory is no longer active. Find related memories again.",
          );
        sources.push(toMemory(row));
      }
      if (memoryRevision(sources) !== revision)
        throw AppError.conflict(
          "A reviewed memory changed. Find related memories again before consolidating.",
        );
      const validUntil =
        sources
          .map((s) => s.validUntil)
          .filter((s): s is string => !!s)
          .sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
      for (const source of sources)
        await this.db.run(
          "UPDATE memories SET status='archived',updated_at=? WHERE id=?",
          [nowIso(), source.id],
        );
      const duplicate = await this.db.get(
        "SELECT id FROM memories WHERE tenant_id=? AND user_id=? AND scope=? AND COALESCE(project_id,'')=? AND status='active' AND lower(regexp_replace(btrim(content),'\\s+',' ','g'))=lower(regexp_replace(btrim(?),'\\s+',' ','g')) AND (valid_until IS NULL OR valid_until>?)",
        [...scope.params, content, nowIso()],
      );
      if (duplicate)
        throw AppError.conflict(
          "That approved fact already exists as another active memory. Review the existing record instead.",
        );
      const memory = await this.add({
        tenantId,
        userId,
        projectId,
        scope: scope.scope as MemoryScope,
        content,
        source: "approved_correction",
        validUntil,
        importance: Math.max(...sources.map((s) => s.importance)),
        kind: sources.every((s) => s.kind === sources[0]!.kind)
          ? sources[0]!.kind
          : "semantic",
      });
      const id = newId("memrev");
      // Store IDs and hashes only. Deleting source memory does not leave a hidden copy of its text.
      await this.db.run(
        "INSERT INTO memory_reconciliations(id,tenant_id,user_id,project_id,memory_id,sources,created_at) VALUES(?,?,?,?,?,?,?)",
        [
          id,
          tenantId,
          userId,
          projectId,
          memory.id,
          JSON.stringify(
            sources.map((s) => ({
              id: s.id,
              sha256: createHash("sha256").update(s.content).digest("hex"),
            })),
          ),
          nowIso(),
        ],
      );
      return { id, memory, archived: ids };
    });
  }
  async reconciliations(
    tenantId: string,
    userId: string,
    projectId: string | null,
  ) {
    await this.reviewScope(tenantId, userId, projectId);
    const rows = await this.db.all<{
      id: string;
      memory_id: string;
      sources: string;
      created_at: string;
    }>(
      "SELECT id,memory_id,sources,created_at FROM memory_reconciliations WHERE tenant_id=? AND user_id=? AND COALESCE(project_id,'')=? ORDER BY created_at DESC LIMIT 50",
      [tenantId, userId, projectId ?? ""],
    );
    return Promise.all(
      rows.map(async (row) => {
        const sources = JSON.parse(row.sources) as {
          id: string;
          sha256: string;
        }[];
        return {
          ...row,
          sources: await Promise.all(
            sources.map(async (source) => {
              const memory = await this.db.get<Row>(
                "SELECT * FROM memories WHERE id=? AND tenant_id=? AND user_id=? AND COALESCE(project_id,'')=?",
                [source.id, tenantId, userId, projectId ?? ""],
              );
              return {
                id: source.id,
                content: memory?.content ?? null,
                status: memory?.status ?? "deleted",
                changedSinceReview: memory
                  ? createHash("sha256")
                      .update(memory.content)
                      .digest("hex") !== source.sha256
                  : false,
              };
            }),
          ),
          memory: row.memory_id
            ? await this.require(tenantId, row.memory_id)
            : null,
        };
      }),
    );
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
      projectId?: string;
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
    if (f.projectId) (where.push("m.project_id = ?"), params.push(f.projectId));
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

  /** Streams all authorized memories in bounded pages; never silently truncates an export to the UI limit. */
  async *exportForUser(
    tenantId: string,
    userId: string,
    includeShared: boolean,
  ) {
    let cursor = "";
    while (true) {
      const rows = await this.db.all<Row>(
        "SELECT * FROM memories WHERE tenant_id=? AND ((scope IN ('user','project') AND user_id=?) OR (scope NOT IN ('user','project') AND ?=1)) AND id>? ORDER BY id LIMIT 500",
        [tenantId, userId, includeShared ? 1 : 0, cursor],
      );
      for (const row of rows) {
        const { embedded: _embedded, ...memory } = toMemory(row);
        yield memory;
      }
      if (rows.length < 500) return;
      cursor = rows[rows.length - 1]!.id;
    }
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
    if (patch.validUntil && !Number.isFinite(Date.parse(patch.validUntil)))
      throw AppError.invalid("Memory expiry must be a valid date.");
    return this.db.transaction(async () => {
      const before = await this.require(tenantId, id);
      await this.lockScope(
        tenantId,
        before.scope,
        before.userId,
        before.projectId,
        before.agentId,
        before.customerRef,
      );
      const m = await this.require(tenantId, id);
      const content = patch.content?.trim() ?? m.content;
      if (content !== m.content && secret(content))
        throw AppError.invalid("Remove credentials before saving a memory.");
      if (!content || content.length > 4000)
        throw AppError.invalid(
          "A memory must be between 1 and 4000 characters.",
        );
      await this.db.run(
        "UPDATE memories SET content = ?, importance = ?, status = ?, valid_until = ?, kind = ?, updated_at = ?,fact_key=?,fact_value=? WHERE id = ? AND tenant_id = ?",
        [
          content,
          Math.max(0, Math.min(1, patch.importance ?? m.importance)),
          patch.status ?? m.status,
          patch.validUntil === undefined ? m.validUntil : patch.validUntil,
          patch.kind ?? m.kind,
          nowIso(),
          content === m.content
            ? m.factKey
            : (statedFact(content)?.key ?? null),
          content === m.content
            ? m.factValue
            : (statedFact(content)?.value ?? null),
          id,
          tenantId,
        ],
      );
      if (content !== m.content) {
        await this.db.run(
          "UPDATE memories SET embedding = NULL, embedding_model_id = NULL WHERE id = ?",
          [id],
        );
        await this.center.describe(id, content, { method: "edited" });
        await this.embedOne(id, content);
      }
      return await this.require(tenantId, id);
    });
  }

  /** Permanent deletion: the row, its FTS entry (trigger) and its vector are removed together. */
  async delete(tenantId: string, id: string): Promise<void> {
    await this.db.transaction(async () => {
      const memory = await this.require(tenantId, id);
      await this.lockScope(
        tenantId,
        memory.scope,
        memory.userId,
        memory.projectId,
        memory.agentId,
        memory.customerRef,
      );
      await this.db.run("DELETE FROM memories WHERE id = ? AND tenant_id = ?", [
        id,
        tenantId,
      ]);
    });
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

  /** Supplement topic retrieval in private Studio chat with a bounded set
   * of personal preferences. Use the same expiry and conflict exclusions. */
  async personalContext(tenantId: string, userId: string, limit: number) {
    const w = accessWhere({ tenantId, userId });
    if ((await this.center.settings(tenantId, userId)).mode === "disabled")
      return [];
    const rows = await this.db.all<Row>(
      `SELECT m.* FROM memories m WHERE ${w.sql}
       AND length(m.content) <= 300
       AND (m.kind = 'preference' OR m.fact_key IN ('name','preferred name','goal','main goal')
         OR lower(m.content) LIKE 'i prefer %' OR lower(m.content) LIKE 'i want to %')
       ORDER BY m.importance DESC, m.updated_at DESC, m.id DESC LIMIT ?`,
      [...w.params, limit],
    );
    return rows.map(toMemory);
  }

  async retrieve(
    access: MemoryAccess,
    query: string,
    k: number,
    signal?: AbortSignal,
  ): Promise<Memory[]> {
    if (k <= 0) return [];
    const start = performance.now();
    const settings = access.userId
      ? await this.center.settings(access.tenantId, access.userId)
      : undefined;
    if (settings?.mode === "disabled") return [];
    const i = intent(query, access.timeZone),
      w = accessWhere(access, i.history);
    if (
      !i.history &&
      !i.resume &&
      !temporary(i.q) &&
      /\b(?:draft|write|explain|summari[sz]e|describe|outline)\b|اكتب|اشرح/.test(
        i.q,
      ) &&
      !i.keys.includes("style")
    )
      i.keys.push("style");
    const keys = terms(i.q),
      matches = new Map<string, number>();
    if (i.when?.start) {
      w.sql +=
        " AND coalesce(m.starts,m.created_at) < ? AND (m.valid_until is null OR m.valid_until>?)";
      w.params.push(
        /\bsince\b/.test(i.q) ? nowIso() : i.when.end!,
        i.when.start,
      );
      if (/\bsince\b/.test(i.q)) {
        w.sql += " AND coalesce(m.starts,m.created_at)>=?";
        w.params.push(i.when.start);
      }
    }
    const choices: string[] = [],
      values: string[] = [];
    if (keys.length) {
      choices.push("m.search_vector @@ to_tsquery('simple',?)");
      values.push(keys.map((t) => "'" + t + "'").join(" | "));
    }
    for (const [column, set] of [
      ["slot", i.keys],
      ["category", i.categories],
    ] as const)
      if (set.length) {
        choices.push("m." + column + " IN (" + set.map(() => "?").join() + ")");
        values.push(...set);
      }
    const fields =
      "m.id,m.content,m.category,m.slot,m.details,m.importance,m.confidence,m.status,m.updated_at,m.created_at,m.starts,m.revision,m.pinned,m.project_id";
    const candidates = new Map<string, Row>();
    if (choices.length) {
      const rank = keys.length
        ? "ts_rank_cd(m.search_vector,to_tsquery('simple',?)) DESC,"
        : "";
      const rows = await this.db.all<Row>(
        "SELECT " +
          fields +
          " FROM memories m WHERE (" +
          choices.join(" OR ") +
          ") AND " +
          w.sql +
          " ORDER BY " +
          rank +
          "m.pinned DESC,coalesce(m.starts,m.created_at) " +
          (i.original ? "ASC" : "DESC") +
          " LIMIT 80",
        [...values, ...w.params, ...values.slice(0, keys.length ? 1 : 0)],
      );
      for (const r of rows) candidates.set(r.id, r);
    }
    try {
      const q = await this.embedder.embed([query], "query", signal);
      if (q) {
        const rows = await this.db.all<{ id: string; embedding: Uint8Array }>(
          "SELECT m.id,m.embedding FROM memories m WHERE " +
            w.sql +
            " AND m.embedding IS NOT NULL AND m.embedding_model_id=? ORDER BY m.updated_at DESC LIMIT 1024",
          [...w.params, q.modelId],
        );
        for (const row of rows) {
          const similarity = dot(q.vectors[0]!, blobToVector(row.embedding));
          if (similarity > 0.3) matches.set(row.id, similarity);
        }
        const ids = [...matches.keys()]
          .sort((a, b) => matches.get(b)! - matches.get(a)!)
          .slice(0, 20)
          .filter((id) => !candidates.has(id));
        if (ids.length)
          for (const r of await this.db.all<Row>(
            "SELECT " +
              fields +
              " FROM memories m WHERE m.id IN (" +
              ids.map(() => "?").join() +
              ") AND " +
              w.sql,
            [...ids, ...w.params],
          ))
            candidates.set(r.id, r);
      }
    } catch {
      signal?.throwIfAborted();
    }

    // Expand named relationships by one authorized hop only on connection questions.
    const linked = new Set<string>();
    if (
      /connected|relationship|dependenc|related|chain|ارتباط|علاق/.test(i.q)
    ) {
      const next = new Set<string>();
      for (const r of candidates.values()) {
        const { subject, object, relation } = r.details;
        if (
          !subject ||
          subject === "self" ||
          !object ||
          !relation ||
          settings?.categories?.[r.category as Category] === "disabled"
        )
          continue;
        const q = " " + i.q.replace(/[?؟]/g, "") + " ";
        if (q.includes(" " + normalize(subject) + " "))
          next.add(normalize(object));
        if (q.includes(" " + normalize(object) + " "))
          next.add(normalize(subject));
      }
      const labels = [...next].slice(0, 8);
      if (labels.length) {
        const marks = labels.map(() => "?").join();
        const neighbors = await this.db.all<Row>(
          "SELECT " +
            fields +
            " FROM memories m WHERE ((m.details->>'subject') IN (" +
            marks +
            ") OR (m.details->>'object') IN (" +
            marks +
            ")) AND m.details->>'relation' IS NOT NULL AND " +
            w.sql +
            " LIMIT 16",
          [...labels, ...labels, ...w.params],
        );
        for (const r of neighbors)
          if (r.details.subject !== "self") {
            linked.add(r.id);
            candidates.set(r.id, r);
          }
      }
    }
    const score = (r: Row) => {
      if (settings?.categories?.[r.category as Category] === "disabled")
        return 0;
      const info = r.details,
        n = normalize(r.content),
        words = new Set(terms(n));
      const overlap = keys.filter((key) => words.has(key)).length;
      const slot = r.slot && i.keys.includes(r.slot);
      const group = i.categories.includes(r.category) || linked.has(r.id);
      const sim = matches.get(r.id) ?? 0;
      if (
        r.category === "identity" &&
        /\b(?:where does|who does|where did (?!i\b)|who manages|who created)\b/.test(
          i.q,
        )
      )
        return 0;
      if (
        r.category === "preference" &&
        r.slot &&
        [
          "statistics",
          "tutorial",
          "plot",
          "email",
          "report",
          "weather",
          "beverage",
        ].includes(r.slot) &&
        !slot &&
        !group
      )
        return 0;
      if (
        (temporary(i.q) ||
          /\b(?:use|using|in) (?:r|python|julia|sas)\b/.test(i.q)) &&
        ["preference", "behavioral"].includes(r.category)
      )
        return 0;
      if (
        r.category === "goal" &&
        info.stage &&
        info.stage !== "active" &&
        !i.history &&
        !/paused|completed|abandoned/.test(i.q)
      )
        return 0;
      if (
        i.previous &&
        !i.reconsider &&
        r.status === "active" &&
        r.slot === "employer" &&
        !i.when?.start
      )
        return 0;
      if (info.relation && info.subject && info.subject !== "self") {
        const entity = [info.subject, info.object].some(
          (v) =>
            v &&
            (" " + i.q.replace(/[?؟]/g, "") + " ").includes(
              " " + normalize(v) + " ",
            ),
        );
        if (!entity && !group) return 0;
      }
      if (
        !slot &&
        !group &&
        !overlap &&
        (sim < (settings?.policy === "strict" ? 0.82 : 0.72) ||
          info.sensitive ||
          r.category === "identity")
      )
        return 0;
      const days = Math.max(
        0,
        (Date.now() - Date.parse(r.updated_at)) / 86400000,
      );
      return (
        (Number(!!slot) * 5 +
          Number(group) * 2 +
          overlap * 2 +
          sim +
          (r.pinned ? 1 : 0) +
          Number(!!r.project_id) * 0.5 +
          (info.verified ? 1 : 0) +
          r.importance +
          Math.exp(-days / 120) * 0.4) *
        r.confidence
      );
    };
    const ranked = [...candidates.values()]
      .map((r) => ({ r, s: score(r) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => {
        const date = (r: Row) => r.starts ?? r.created_at;
        if (i.original) return date(a.r).localeCompare(date(b.r));
        if (i.previous && a.r.status !== b.r.status)
          return a.r.status === "archived" ? -1 : 1;
        return b.s - a.s || date(b.r).localeCompare(date(a.r));
      })
      .slice(0, Math.min(32, k));
    const result: Memory[] = [];
    if (ranked.length) {
      const found = await this.db.all<Row>(
        "SELECT m.* FROM memories m WHERE m.id IN (" +
          ranked.map(() => "?").join() +
          ") AND " +
          w.sql,
        [...ranked.map((x) => x.r.id), ...w.params],
      );
      for (const { r, s } of ranked) {
        const row = found.find(
          (f) => f.id === r.id && f.revision === r.revision,
        );
        if (
          row &&
          !result.some(
            (m) =>
              normalizedMemory(m.content) === normalizedMemory(row.content),
          )
        ) {
          result.push(toMemory(row));
          await this.db.run(
            "UPDATE memories SET last_used=?,relevance=? WHERE id=? AND revision=?",
            [nowIso(), s, row.id, row.revision],
          );
        }
      }
    }
    if (access.userId)
      await this.center.track(access.tenantId, access.userId, "lookup", {
        count: result.length,
        ms: Math.round(performance.now() - start),
        language: /[\u0600-\u06ff]/.test(query) ? "ar" : "en",
        cross: result.some(
          (m) =>
            /[\u0600-\u06ff]/.test(m.content) !== /[\u0600-\u06ff]/.test(query),
        ),
        policy: settings?.policy,
      });
    return result;
  }
}
