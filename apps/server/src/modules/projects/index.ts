import type { AppContext } from "../../context";
import { agentConfigSchema, type AgentConfig } from "../agents";
import { fromJson, toJson } from "../db";
import { AppError, newId, nowIso } from "../shared";
import {
  projectPurposeSchema,
  recommendedProject,
  type ProjectPurpose,
} from "./templates";
export * from "./templates";

type ProjectRow = {
  id: string;
  tenant_id: string;
  user_id: string;
  name: string;
  description: string;
  instructions: string;
  agent_id: string | null;
  knowledge_base_id: string | null;
  template_id: string;
  configuration: string;
  created_at: string;
  updated_at: string;
};
type Dependencies = Pick<
  AppContext,
  "db" | "agents" | "knowledge" | "models" | "audit" | "chat"
>;

/** Projects join existing services; they do not duplicate knowledge, training or publication stores. */
export class Projects {
  constructor(private readonly ctx: Dependencies) {}

  async require(tenantId: string, userId: string, id: string) {
    const row = await this.ctx.db.get<ProjectRow>(
      "SELECT * FROM projects WHERE id=? AND tenant_id=? AND user_id=?",
      [id, tenantId, userId],
    );
    if (!row) throw AppError.notFound("Project");
    const agent = row.agent_id
      ? await this.ctx.agents.require(tenantId, row.agent_id)
      : null;
    return {
      ...row,
      configuration: fromJson<Partial<ProjectPurpose>>(row.configuration, {}),
      agent,
      documents: row.knowledge_base_id
        ? await this.ctx.knowledge.documents(tenantId, row.knowledge_base_id)
        : [],
      versions: agent ? await this.ctx.agents.versions(tenantId, agent.id) : [],
    };
  }

  async recommend(input: unknown) {
    const purpose = projectPurposeSchema.parse(input);
    const recommendation = recommendedProject(purpose);
    const model = await this.ctx.models.defaultModel("chat");
    return {
      purpose,
      config: agentConfigSchema.parse({
        instructions: recommendation.instructions,
        modelId: model?.id ?? null,
        tools: [...recommendation.template.skills],
        memory: recommendation.template.memory,
        boundaries: recommendation.boundaries,
        evaluationPrompts: recommendation.evaluationPrompts,
        temperature: recommendation.template.mode === "strict" ? 0 : 0.3,
      }),
      model: model ? { id: model.id, name: model.name } : null,
      advice: [
        model
          ? `${model.name} is the current default. Resource admission is checked before inference; compare models with your project's evaluations before changing it.`
          : "No local chat model is selected. Install or choose one in Administration → Model Manager. Clock, calculations and strict source excerpts can work without inference.",
        "Knowledge retrieval is recommended for changing policies. Documents are indexed immediately; this does not change model weights.",
        "Actual fine-tuning requires reviewed examples, a compatible training model and approval after checking regressions.",
        "External research starts disabled. Configure a provider and review permission before allowing queries to leave the server.",
      ],
    };
  }

  async create(
    tenantId: string,
    userId: string,
    input: unknown,
    configInput?: Partial<AgentConfig>,
  ) {
    const suggestion = await this.recommend(input);
    const { purpose } = suggestion;
    const spec = recommendedProject(purpose);
    // Never accept a client-selected execution identity or borrowed private connector owner.
    const config = agentConfigSchema.parse({
      ...suggestion.config,
      ...configInput,
      skillOwnerId: userId,
    });
    return this.ctx.db.transaction(async () => {
      const kb = await this.ctx.knowledge.create(
        tenantId,
        `${purpose.name} sources`.slice(0, 120),
        purpose.description,
      );
      const agent = await this.ctx.agents.create(
        tenantId,
        {
          name: purpose.name,
          description: purpose.description,
          template: spec.template.agentTemplate,
          config: { ...config, knowledgeBaseIds: [kb.id] },
        },
        userId,
      );
      const id = newId("prj"),
        at = nowIso();
      await this.ctx.db.run(
        "INSERT INTO projects(id,tenant_id,user_id,name,description,instructions,agent_id,knowledge_base_id,template_id,configuration,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        [
          id,
          tenantId,
          userId,
          purpose.name,
          purpose.description,
          "",
          agent.id,
          kb.id,
          purpose.templateId,
          toJson(purpose),
          at,
          at,
        ],
      );
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "user", id: userId },
        action: "project.build",
        target: { type: "project", id },
        details: {
          template: purpose.templateId,
          agentId: agent.id,
          knowledgeBaseId: kb.id,
        },
      });
      return this.require(tenantId, userId, id);
    });
  }

  async update(
    tenantId: string,
    userId: string,
    id: string,
    input: unknown,
    config: Partial<AgentConfig>,
  ) {
    const current = await this.require(tenantId, userId, id);
    if (!current.agent_id)
      throw AppError.invalid(
        "Convert this existing project to a managed AI project before editing its specialist.",
      );
    const purpose = projectPurposeSchema.parse(input);
    return this.ctx.db.transaction(async () => {
      await this.ctx.agents.update(
        tenantId,
        current.agent_id!,
        {
          name: purpose.name,
          description: purpose.description,
          config: {
            ...config,
            skillOwnerId: userId,
            knowledgeBaseIds: current.knowledge_base_id
              ? [
                  ...new Set([
                    current.knowledge_base_id,
                    ...(config.knowledgeBaseIds ??
                      current.agent!.draft.knowledgeBaseIds),
                  ]),
                ]
              : (config.knowledgeBaseIds ?? []),
          },
        },
        userId,
      );
      await this.ctx.db.run(
        "UPDATE projects SET name=?,description=?,configuration=?,updated_at=? WHERE id=? AND tenant_id=? AND user_id=?",
        [
          purpose.name,
          purpose.description,
          toJson(purpose),
          nowIso(),
          id,
          tenantId,
          userId,
        ],
      );
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "user", id: userId },
        action: "project.update",
        target: { type: "project", id },
      });
      return this.require(tenantId, userId, id);
    });
  }

  async conversation(tenantId: string, userId: string, id: string) {
    const p = await this.require(tenantId, userId, id);
    const conversation = await this.ctx.chat.createConversation(
      tenantId,
      userId,
      { title: `${p.name} playground`, agentId: p.agent_id },
    );
    await this.ctx.db.run("UPDATE conversations SET project_id=? WHERE id=?", [
      id,
      conversation.id,
    ]);
    return { ...conversation, projectId: id };
  }

  async convert(tenantId: string, userId: string, id: string) {
    const old = await this.require(tenantId, userId, id);
    if (old.agent_id) return old;
    return this.ctx.db.transaction(async () => {
      const created = await this.create(
        tenantId,
        userId,
        {
          name: old.name.slice(0, 80),
          description: old.description || `Assistant for ${old.name}`,
          templateId: "custom",
        },
        old.instructions ? { instructions: old.instructions } : undefined,
      );
      await this.ctx.db.run(
        "UPDATE projects SET agent_id=?,knowledge_base_id=?,configuration=?,template_id=? WHERE id=? AND tenant_id=? AND user_id=?",
        [
          created.agent_id,
          created.knowledge_base_id,
          toJson(created.configuration),
          created.template_id,
          id,
          tenantId,
          userId,
        ],
      );
      await this.ctx.db.run(
        "DELETE FROM projects WHERE id=? AND tenant_id=? AND user_id=?",
        [created.id, tenantId, userId],
      );
      await this.ctx.db.run(
        "UPDATE conversations SET agent_id=? WHERE project_id=? AND tenant_id=? AND user_id=? AND agent_id IS NULL",
        [created.agent_id, id, tenantId, userId],
      );
      return this.require(tenantId, userId, id);
    });
  }

  async duplicate(tenantId: string, userId: string, id: string, name: string) {
    const p = await this.require(tenantId, userId, id);
    const purpose = projectPurposeSchema.parse({
      description: p.description || `Copy of ${p.name}`,
      ...p.configuration,
      name,
    });
    const draft = p.agent?.draft;
    // Independent sources and credentials: duplication never silently grants external access.
    return this.create(
      tenantId,
      userId,
      purpose,
      draft
        ? {
            ...draft,
            knowledgeBaseIds: [],
            integrationIds: [],
            mcpToolIds: [],
            databaseToolIds: [],
            specialistIds: [],
            boundaries: draft.boundaries
              ? { ...draft.boundaries, allowExternalResearch: false }
              : undefined,
          }
        : undefined,
    );
  }

  async saveTemplate(
    tenantId: string,
    userId: string,
    id: string,
    name: string,
  ) {
    const p = await this.require(tenantId, userId, id);
    const templateId = newId("tpl");
    const config = p.agent?.draft;
    await this.ctx.db.run(
      "INSERT INTO project_templates(id,tenant_id,user_id,name,configuration,created_at) VALUES(?,?,?,?,?,?)",
      [
        templateId,
        tenantId,
        userId,
        name.slice(0, 100),
        toJson({
          purpose: p.configuration,
          config: config
            ? {
                ...config,
                knowledgeBaseIds: [],
                integrationIds: [],
                mcpToolIds: [],
                databaseToolIds: [],
                specialistIds: [],
                adapterId: null,
                skillOwnerId: null,
                boundaries: config.boundaries
                  ? { ...config.boundaries, allowExternalResearch: false }
                  : null,
              }
            : null,
        }),
        nowIso(),
      ],
    );
    return { id: templateId, name };
  }
}
