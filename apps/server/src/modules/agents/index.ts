import { z } from "zod";
import type { Db } from "../db";
import { fromJson, toJson } from "../db";
import type { ProfileId } from "../reasoning";
import { AppError, newId, nowIso, SLUG_PATTERN, slugify } from "../shared";
import { template, TEMPLATES } from "./templates";
import { boundariesSchema } from "./boundaries";

export * from "./templates";
export * from "./docs";

export const defaultEscalation =
  "I don't have that information. I can pass your question to a member of our team.";

export const agentConfigSchema = z.object({
  adaptiveModels: z.array(z.string().min(1).max(160)).max(32).optional(),
  modelId: z.string().nullable().default(null),
  adapterId: z.string().nullable().default(null),
  instructions: z.string().min(1).max(20_000),
  knowledgeBaseIds: z.array(z.string()).max(20).default([]),
  memory: z.enum(["customer", "agent", "none"]).default("none"),
  profile: z
    .enum(["fast", "balanced", "deep", "maximum", "experimental"])
    .default("balanced"),
  temperature: z.number().min(0).max(2).default(0.4),
  maxOutputTokens: z.number().int().min(16).max(8192).nullable().default(null),
  greeting: z.string().max(1000).default(""),
  escalationMessage: z.string().max(1000).default(defaultEscalation),
  citeSources: z.boolean().default(true),
  /** Level 0 advisory … Level 4 recurring autonomous (Phase 4 enforces actions; today agents only answer). */
  autonomyLevel: z.number().int().min(0).max(4).default(0),
  tools: z.array(z.string()).default([]),
  boundaries: boundariesSchema.nullable().optional(),
  skillOwnerId: z.string().nullable().optional(),
  integrationIds: z.array(z.string()).max(8).default([]),
  mcpToolIds: z.array(z.string()).max(8).default([]),
  databaseToolIds: z.array(z.string()).max(8).default([]),
  specialistIds: z.array(z.string()).max(8).default([]),
  evaluationPrompts: z.array(z.string().max(2000)).max(100).default([]),
});

export type AgentConfig = z.infer<typeof agentConfigSchema>;

export interface Agent {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  description: string;
  template: string;
  status: "draft" | "published" | "archived";
  draft: AgentConfig;
  publishedVersion: number | null;
  createdAt: string;
  updatedAt: string;
}

interface Row {
  id: string;
  tenant_id: string;
  slug: string;
  name: string;
  description: string;
  template: string;
  status: Agent["status"];
  draft: string;
  published_version: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

const toAgent = (r: Row): Agent => ({
  id: r.id,
  tenantId: r.tenant_id,
  slug: r.slug,
  name: r.name,
  description: r.description,
  template: r.template,
  status: r.status,
  draft: agentConfigSchema.parse(fromJson(r.draft, {})),
  publishedVersion: r.published_version,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** Draft produced by the wizard's "Describe" step. Deterministic and offline; the owner reviews every field. */
export interface SpecialistDraft {
  name: string;
  organization: string;
  template: string;
  templateName: string;
  slug: string;
  description: string;
  config: AgentConfig;
  knowledgeBaseName: string;
  trainingAdvice: string;
  rationale: string[];
}

export function draftFromDescription(description: string): SpecialistDraft {
  const text = description.trim();
  if (text.length < 8)
    throw AppError.invalid("Describe the specialist in a sentence or two.");
  const tpl =
    TEMPLATES.find((t) => t.id !== "custom" && t.keywords.test(text)) ??
    template("custom");
  // "for ABC Company", "at Contoso", "of Old Alex Hub" → organisation name.
  const org =
    text
      .match(
        /\b(?:for|at|of|with)\s+([A-Z][\w&.'-]*(?:\s+(?:[A-Z][\w&.'-]*|&|of|and))*(?:\s+(?:Company|Inc\.?|LLC|Ltd\.?|Corp\.?|Group|GmbH))?)/,
      )?.[1]
      ?.replace(/\s+(that|which|who)$/i, "")
      .trim() ?? "our organisation";
  const name =
    org === "our organisation"
      ? tpl.name
      : `${org} ${tpl.name.replace(/ Representative| Specialist| Assistant/, "")} Assistant`.replace(
          /\s+/g,
          " ",
        );
  const config = agentConfigSchema.parse({
    instructions: tpl.instructions(org),
    profile: tpl.profile,
    temperature: tpl.temperature,
    memory: tpl.memory,
    evaluationPrompts: tpl.evaluationPrompts,
  });
  return {
    name: name.slice(0, 80),
    organization: org,
    template: tpl.id,
    templateName: tpl.name,
    slug: slugify(
      org === "our organisation" ? tpl.id : `${org}-${tpl.id.split("_")[0]}`,
      40,
    ),
    description: text.slice(0, 500),
    config,
    knowledgeBaseName: `${org === "our organisation" ? tpl.name : org} knowledge`,
    trainingAdvice: tpl.trainingAdvice,
    rationale: [
      tpl.id === "custom"
        ? "No template matched the description, so a custom specialist was prepared."
        : `Matched the “${tpl.name}” template from your description.`,
      `Inference profile “${tpl.profile}” suits this kind of work; you can change it.`,
      tpl.memory === "customer"
        ? "Customer memory is on so returning customers don't repeat themselves (per customer, never shared)."
        : tpl.memory === "agent"
          ? "Agent memory is on for approved procedures and facts."
          : "Memory is off; answers rely only on the knowledge base.",
      "Knowledge retrieval is recommended before any fine-tuning: updates take effect immediately.",
    ],
  };
}

/** Agents (specialists). The gateway serves the published version; Studio's playground uses the draft. */
export class Agents {
  constructor(private readonly db: Db) {}

  private async uniqueSlug(base: string): Promise<string> {
    let slug = slugify(base, 40);
    for (
      let i = 2;
      await this.db.get("SELECT 1 AS x FROM agents WHERE slug = ?", [slug]);
      i++
    )
      slug = `${slugify(base, 36)}-${i}`;
    return slug;
  }

  async create(
    tenantId: string,
    input: {
      name: string;
      description?: string;
      template?: string;
      slug?: string;
      config: Partial<AgentConfig>;
    },
    by: string | null,
  ): Promise<Agent> {
    const name = input.name.trim();
    if (!name || name.length > 80)
      throw AppError.invalid(
        "Give the specialist a name of up to 80 characters.",
      );
    if (input.slug && !SLUG_PATTERN.test(input.slug))
      throw AppError.invalid(
        "The address name may use lower-case letters, digits and dashes.",
      );
    const tpl = template(input.template ?? "custom");
    const config = agentConfigSchema.parse({
      instructions: tpl.instructions("our organisation"),
      ...input.config,
    });
    if (config.skillOwnerId && config.skillOwnerId !== by)
      throw AppError.forbidden(
        "A specialist can only use its configuring user's private integrations.",
      );
    config.skillOwnerId ??= by;
    await this.checkKnowledgeBases(tenantId, config.knowledgeBaseIds);
    await this.checkAdapter(tenantId, config);
    const id = newId("agt");
    const slug = await this.uniqueSlug(input.slug || name);
    await this.db.run(
      "INSERT INTO agents (id, tenant_id, slug, name, description, template, draft, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [
        id,
        tenantId,
        slug,
        name,
        input.description?.trim().slice(0, 1000) ?? "",
        tpl.id,
        toJson(config),
        by,
        nowIso(),
        nowIso(),
      ],
    );
    return await this.require(tenantId, id);
  }

  private async checkKnowledgeBases(tenantId: string, ids: string[]) {
    for (const kb of ids)
      if (
        !(await this.db.get(
          "SELECT 1 AS x FROM knowledge_bases WHERE id = ? AND tenant_id = ?",
          [kb, tenantId],
        ))
      )
        throw AppError.invalid(
          "A specialist can only use knowledge bases from its own workspace.",
        );
  }
  private async checkAdapter(tenantId: string, config: AgentConfig) {
    if (
      config.adapterId &&
      (!config.modelId ||
        !(await this.db.get(
          "SELECT id FROM training_runs WHERE id=? AND tenant_id=? AND base_model_id=? AND status='approved'",
          [config.adapterId, tenantId, config.modelId],
        )))
    )
      throw AppError.forbidden(
        "Select an approved adapter and its matching base model from this workspace.",
      );
  }

  async list(tenantId: string): Promise<Agent[]> {
    return (
      await this.db.all<Row>(
        "SELECT * FROM agents WHERE tenant_id = ? AND status != 'archived' ORDER BY name",
        [tenantId],
      )
    ).map(toAgent);
  }

  async require(tenantId: string, id: string): Promise<Agent> {
    const r = await this.db.get<Row>(
      "SELECT * FROM agents WHERE id = ? AND tenant_id = ?",
      [id, tenantId],
    );
    if (!r) throw AppError.notFound("Specialist");
    return toAgent(r);
  }

  /** Public lookup by slug for the gateway (published agents only). */
  async bySlug(slug: string): Promise<Agent | undefined> {
    const r = await this.db.get<Row>(
      "SELECT * FROM agents WHERE slug = ? AND status = 'published'",
      [slug.toLowerCase()],
    );
    return r ? toAgent(r) : undefined;
  }

  async update(
    tenantId: string,
    id: string,
    patch: {
      name?: string;
      description?: string;
      config?: Partial<AgentConfig>;
    },
    by?: string,
  ): Promise<Agent> {
    const a = await this.require(tenantId, id);
    const config = agentConfigSchema.parse({
      ...a.draft,
      ...(patch.config ?? {}),
    });
    if (patch.config?.skillOwnerId && patch.config.skillOwnerId !== by)
      throw AppError.forbidden(
        "A specialist can only use its configuring user's private integrations.",
      );
    if (
      by &&
      patch.config &&
      [
        "tools",
        "integrationIds",
        "mcpToolIds",
        "databaseToolIds",
        "specialistIds",
      ].some((key) => Object.hasOwn(patch.config!, key))
    )
      config.skillOwnerId = by;
    await this.checkKnowledgeBases(tenantId, config.knowledgeBaseIds);
    await this.checkAdapter(tenantId, config);
    await this.db.run(
      "UPDATE agents SET name = ?, description = ?, draft = ?, updated_at = ? WHERE id = ? AND tenant_id = ?",
      [
        patch.name?.trim() || a.name,
        patch.description ?? a.description,
        toJson(config),
        nowIso(),
        id,
        tenantId,
      ],
    );
    return await this.require(tenantId, id);
  }

  /** Snapshots the draft as a new immutable version and makes it live. No infrastructure change is involved. */
  async publish(
    tenantId: string,
    id: string,
    note: string,
    by: string | null,
  ): Promise<{ agent: Agent; version: number }> {
    return await this.db.transaction(async () => {
      await this.db.get(
        "SELECT id FROM agents WHERE id = ? AND tenant_id = ? FOR UPDATE",
        [id, tenantId],
      );
      const a = await this.require(tenantId, id);
      if (a.status === "archived")
        throw AppError.conflict("Restore the specialist before publishing it.");
      await this.checkKnowledgeBases(tenantId, a.draft.knowledgeBaseIds);
      await this.checkAdapter(tenantId, a.draft);
      const version =
        ((
          await this.db.get<{ v: number | null }>(
            "SELECT MAX(version) AS v FROM agent_versions WHERE agent_id = ?",
            [id],
          )
        )?.v ?? 0) + 1;
      await this.db.run(
        "INSERT INTO agent_versions (agent_id, version, config, note, created_by, created_at) VALUES (?,?,?,?,?,?)",
        [id, version, toJson(a.draft), note.slice(0, 500), by, nowIso()],
      );
      await this.db.run(
        "UPDATE agents SET status = 'published', published_version = ?, updated_at = ? WHERE id = ?",
        [version, nowIso(), id],
      );
      return { agent: await this.require(tenantId, id), version };
    });
  }

  /** Makes an earlier version live again (the draft is left untouched). */
  async rollback(
    tenantId: string,
    id: string,
    version: number,
  ): Promise<Agent> {
    await this.require(tenantId, id);
    if (
      !(await this.db.get(
        "SELECT 1 AS x FROM agent_versions WHERE agent_id = ? AND version = ?",
        [id, version],
      ))
    )
      throw AppError.notFound("Version");
    const previous = await this.db.get<{ config: string }>(
      "SELECT config FROM agent_versions WHERE agent_id=? AND version=?",
      [id, version],
    );
    await this.checkAdapter(
      tenantId,
      agentConfigSchema.parse(fromJson(previous!.config, {})),
    );
    await this.db.run(
      "UPDATE agents SET status = 'published', published_version = ?, updated_at = ? WHERE id = ?",
      [version, nowIso(), id],
    );
    return await this.require(tenantId, id);
  }

  async unpublish(tenantId: string, id: string): Promise<Agent> {
    await this.require(tenantId, id);
    await this.db.run(
      "UPDATE agents SET status = 'draft', updated_at = ? WHERE id = ?",
      [nowIso(), id],
    );
    return await this.require(tenantId, id);
  }

  async archive(tenantId: string, id: string): Promise<void> {
    await this.require(tenantId, id);
    await this.db.run(
      "UPDATE agents SET status = 'archived', updated_at = ? WHERE id = ?",
      [nowIso(), id],
    );
  }

  async versions(tenantId: string, id: string) {
    await this.require(tenantId, id);
    return (
      await this.db.all<{
        version: number;
        config: string;
        note: string;
        created_by: string | null;
        created_at: string;
      }>(
        "SELECT * FROM agent_versions WHERE agent_id = ? ORDER BY version DESC",
        [id],
      )
    ).map((v) => ({
      version: v.version,
      note: v.note,
      createdBy: v.created_by,
      createdAt: v.created_at,
      config: agentConfigSchema.parse(fromJson(v.config, {})),
    }));
  }

  async publishedConfig(agent: Agent): Promise<AgentConfig | null> {
    if (agent.status !== "published" || !agent.publishedVersion) return null;
    const v = await this.db.get<{ config: string }>(
      "SELECT config FROM agent_versions WHERE agent_id = ? AND version = ?",
      [agent.id, agent.publishedVersion],
    );
    return v ? agentConfigSchema.parse(fromJson(v.config, {})) : null;
  }

  /** Portable export of one specialist (configuration and versions; knowledge exported separately). */
  async export(tenantId: string, id: string) {
    const a = await this.require(tenantId, id);
    return {
      format: "nexus-llm.agent/v1",
      exportedAt: nowIso(),
      agent: {
        name: a.name,
        slug: a.slug,
        description: a.description,
        template: a.template,
        draft: a.draft,
      },
      versions: await this.versions(tenantId, id),
    };
  }
}

export const DEFAULT_PROFILE: ProfileId = "balanced";
