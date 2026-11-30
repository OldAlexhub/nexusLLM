import { createHash } from "node:crypto";
import { z } from "zod";
import type { AppContext } from "../../context";
import { agentConfigSchema, type AgentConfig } from "../agents";
import { complete } from "../chat";
import { fromJson, toJson } from "../db";
import type { JobContext, JobRecord } from "../jobs";
import { keyAllowsAgent, type KeyPrincipal } from "../security";
import { AppError } from "../shared";

export const specialistTaskSchema = z
  .object({
    input: z.string().trim().min(1).max(16000),
    user: z.string().trim().min(1).max(128).optional(),
    max_tokens: z.number().int().min(1).max(2048).default(512),
    temperature: z.number().min(0).max(2).optional(),
    timeout_seconds: z.number().int().min(30).max(600).default(300),
  })
  .strict();
export const idempotencySchema = z
  .string()
  .regex(/^[A-Za-z0-9_.:-]{1,128}$/)
  .optional();
type Input = z.infer<typeof specialistTaskSchema>;
type TaskRow = {
  job_id: string;
  tenant_id: string;
  api_key_id: string;
  agent_id: string;
  agent_version: number;
  slug: string;
  request: string;
  config: string;
  request_sha256: string;
  checkpoint: string | null;
  created_at: string;
};

/** Durable, key-private specialist completions. No external tools or automatic memory writes. */
export class SpecialistTasks {
  constructor(
    private readonly ctx: Pick<
      AppContext,
      "db" | "jobs" | "agents" | "apiKeys" | "chat" | "audit" | "log"
    >,
  ) {
    ctx.jobs.register("specialist.task", (context) => this.execute(context), {
      concurrency: 1,
      resumable: true,
    });
  }

  private async authorize(tenantId: string, keyId: string, agentId: string) {
    const record = await this.ctx.apiKeys.require(tenantId, keyId);
    if (
      record.revokedAt ||
      (record.expiresAt && Date.parse(record.expiresAt) <= Date.now()) ||
      !(await this.ctx.db.get(
        "SELECT id FROM tenants WHERE id=? AND status='active'",
        [tenantId],
      ))
    )
      throw AppError.unauthorized(
        "This task's API key is revoked, expired or inactive.",
      );
    const principal: KeyPrincipal = {
      ...record,
      kind: "api_key",
      keyId: record.id,
    };
    if (!principal.scopes.includes("tasks"))
      throw AppError.forbidden("This API key needs the tasks permission.");
    const agent = await this.ctx.agents.require(tenantId, agentId);
    if (!keyAllowsAgent(principal, agent))
      throw AppError.forbidden("This API key cannot use this specialist.");
    if (agent.status !== "published")
      throw AppError.notFound("Published specialist");
    return agent;
  }

  private view(row: TaskRow, job: JobRecord) {
    return {
      id: job.id,
      object: "nexus.task",
      status: job.status,
      agent: row.slug,
      version: row.agent_version,
      created_at: job.createdAt,
      started_at: job.startedAt,
      finished_at: job.finishedAt,
      error: job.error,
      result: job.status === "succeeded" ? job.result : null,
    };
  }

  private async owned(key: KeyPrincipal, agentId: string, id: string) {
    const row = await this.ctx.db.get<TaskRow>(
      "SELECT * FROM specialist_tasks WHERE job_id=? AND tenant_id=? AND api_key_id=? AND agent_id=?",
      [id, key.tenantId, key.keyId, agentId],
    );
    if (!row) throw AppError.notFound("Task");
    return row;
  }

  async get(key: KeyPrincipal, agentId: string, id: string) {
    await this.authorize(key.tenantId, key.keyId, agentId);
    const row = await this.owned(key, agentId, id);
    return this.view(row, await this.ctx.jobs.require(id, key.tenantId));
  }

  async list(key: KeyPrincipal, agentId: string) {
    await this.authorize(key.tenantId, key.keyId, agentId);
    const rows = await this.ctx.db.all<TaskRow>(
      "SELECT * FROM specialist_tasks WHERE tenant_id=? AND api_key_id=? AND agent_id=? ORDER BY created_at DESC LIMIT 50",
      [key.tenantId, key.keyId, agentId],
    );
    return {
      object: "list",
      data: await Promise.all(
        rows.map(async (row) =>
          this.view(row, await this.ctx.jobs.require(row.job_id, key.tenantId)),
        ),
      ),
    };
  }

  async create(
    key: KeyPrincipal,
    agentId: string,
    value: unknown,
    requestId?: string,
  ) {
    const input = specialistTaskSchema.parse(value);
    const clientId = idempotencySchema.parse(requestId) ?? null;
    const digest = createHash("sha256")
      .update(toJson({ agentId, input }))
      .digest("hex");
    await this.authorize(key.tenantId, key.keyId, agentId);
    return this.ctx.db.transaction(async () => {
      await this.ctx.db.get(
        "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
        [`api-task:${key.tenantId}`],
      );
      if (clientId) {
        const existing = await this.ctx.db.get<TaskRow>(
          "SELECT * FROM specialist_tasks WHERE tenant_id=? AND api_key_id=? AND client_request_id=?",
          [key.tenantId, key.keyId, clientId],
        );
        if (existing) {
          if (existing.request_sha256 !== digest)
            throw AppError.conflict(
              "Idempotency-Key was already used for a different request.",
            );
          return this.view(
            existing,
            await this.ctx.jobs.require(existing.job_id, key.tenantId),
          );
        }
      }
      const active = await this.ctx.db.all<{ api_key_id: string }>(
        "SELECT t.api_key_id FROM specialist_tasks t JOIN jobs j ON j.id=t.job_id WHERE t.tenant_id=? AND j.status IN ('queued','running')",
        [key.tenantId],
      );
      if (
        active.length >= 20 ||
        active.filter((row) => row.api_key_id === key.keyId).length >= 4
      )
        throw new AppError(
          "rate_limited",
          "Too many queued or running specialist tasks. Wait for completion or cancel a task.",
          { retryAfterSeconds: 5 },
        );
      const count = await this.ctx.db.get<{ n: string }>(
        "SELECT COUNT(*) AS n FROM specialist_tasks WHERE tenant_id=? AND api_key_id=?",
        [key.tenantId, key.keyId],
      );
      if (Number(count?.n) >= 1000)
        throw AppError.conflict(
          "This key has 1000 saved tasks. Delete completed tasks before creating more.",
        );
      const agent = await this.authorize(key.tenantId, key.keyId, agentId);
      const config = await this.ctx.agents.publishedConfig(agent);
      if (!config) throw AppError.notFound("Published specialist version");
      const model = await this.ctx.chat.chooseModel(config.modelId);
      const job = await this.ctx.jobs.enqueue(
        "specialist.task",
        "Specialist API task",
        {},
        { tenantId: key.tenantId },
      );
      await this.ctx.db.run(
        "INSERT INTO specialist_tasks (job_id,tenant_id,api_key_id,agent_id,agent_version,slug,request,config,request_sha256,client_request_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        [
          job.id,
          key.tenantId,
          key.keyId,
          agentId,
          agent.publishedVersion!,
          agent.slug,
          toJson(input),
          toJson({ ...config, modelId: model.id }),
          digest,
          clientId,
          job.createdAt,
        ],
      );
      await this.ctx.audit.record({
        tenantId: key.tenantId,
        actor: { type: "api_key", id: key.keyId },
        action: "specialist.task.create",
        target: { type: "task", id: job.id },
        details: { agentId, version: agent.publishedVersion },
      });
      return this.view(await this.owned(key, agentId, job.id), job);
    });
  }

  async cancel(key: KeyPrincipal, agentId: string, id: string) {
    await this.authorize(key.tenantId, key.keyId, agentId);
    const row = await this.owned(key, agentId, id);
    const job = await this.ctx.jobs.cancel(id, key.tenantId);
    await this.ctx.audit.record({
      tenantId: key.tenantId,
      actor: { type: "api_key", id: key.keyId },
      action: "specialist.task.cancel",
      target: { type: "task", id },
    });
    return this.view(row, job);
  }

  async remove(key: KeyPrincipal, agentId: string, id: string) {
    await this.authorize(key.tenantId, key.keyId, agentId);
    await this.ctx.db.transaction(async () => {
      await this.owned(key, agentId, id);
      const removed = await this.ctx.db.run(
        "DELETE FROM jobs WHERE id=? AND tenant_id=? AND type='specialist.task' AND status IN ('succeeded','failed','cancelled')",
        [id, key.tenantId],
      );
      if (!removed.changes)
        throw AppError.conflict(
          "Cancel the task and wait for it to stop before deleting it.",
        );
      await this.ctx.audit.record({
        tenantId: key.tenantId,
        actor: { type: "api_key", id: key.keyId },
        action: "specialist.task.delete",
        target: { type: "task", id },
      });
    });
    return { deleted: true, id };
  }

  private async answer(
    row: TaskRow,
    input: Input,
    config: AgentConfig,
    signal: AbortSignal,
  ) {
    const memoryAccess =
      config.memory === "customer" && input.user
        ? {
            tenantId: row.tenant_id,
            agentId: row.agent_id,
            customerRef: input.user,
          }
        : config.memory === "agent"
          ? { tenantId: row.tenant_id, agentId: row.agent_id }
          : null;
    const direct = await this.ctx.chat.directReply(
      {
        tenantId: row.tenant_id,
        userId: config.skillOwnerId,
        apiKeyId: row.api_key_id,
        agentId: row.agent_id,
        config,
        memoryAccess,
        allowResearch: config.boundaries?.allowExternalResearch === true,
        signal,
      },
      input.input,
    );
    if (direct)
      return {
        output: direct.text,
        citations: direct.citations ?? [],
        usage: direct.usage ?? {
          prompt_tokens: 0,
          completion_tokens: 0,
          total_tokens: 0,
        },
        model: direct.model ?? `Nexus skill: ${direct.skill ?? "project"}`,
        adapter_id: direct.adapterId ?? null,
        finish_reason: "stop",
      };
    const prepared = await this.ctx.chat.prepare({
      tenantId: row.tenant_id,
      config,
      history: [{ role: "user", content: input.input }],
      query: input.input,
      memoryAccess,
      maxTokens: input.max_tokens,
      temperature: input.temperature ?? null,
      signal,
    });
    try {
      const response = await complete(prepared.lease, prepared.params, signal);
      if (!response.content.trim())
        throw AppError.unavailable("The specialist returned an empty answer.");
      return {
        output: response.content,
        citations: prepared.citations,
        usage: response.usage,
        model: prepared.model.id,
        adapter_id: prepared.adapterId,
        finish_reason: response.finishReason,
      };
    } finally {
      prepared.lease.release();
    }
  }

  private async execute(context: JobContext) {
    const row = await this.ctx.db.get<TaskRow>(
      "SELECT * FROM specialist_tasks WHERE job_id=? AND tenant_id=?",
      [context.job.id, context.job.tenantId!],
    );
    if (!row) throw AppError.notFound("Specialist task");
    await this.authorize(row.tenant_id, row.api_key_id, row.agent_id);
    if (row.checkpoint) return fromJson(row.checkpoint, null);
    const input = specialistTaskSchema.parse(fromJson(row.request, {}));
    const remaining =
      Date.parse(row.created_at) + input.timeout_seconds * 1000 - Date.now();
    if (remaining <= 0)
      throw AppError.unavailable(
        "The specialist task exceeded its deadline, including queue time.",
      );
    const guard = new AbortController();
    const signal = AbortSignal.any([context.signal, guard.signal]);
    const timeout = setTimeout(
      () =>
        guard.abort(
          AppError.unavailable("The specialist task exceeded its deadline."),
        ),
      remaining,
    );
    timeout.unref();
    let checking = false;
    const watcher = setInterval(() => {
      if (checking || signal.aborted) return;
      checking = true;
      void this.authorize(row.tenant_id, row.api_key_id, row.agent_id)
        .catch((error) => guard.abort(error))
        .finally(() => {
          checking = false;
        });
    }, 1000);
    watcher.unref();
    const started = Date.now();
    try {
      signal.throwIfAborted();
      context.progress({ phase: "answering" });
      const result = await this.answer(
        row,
        input,
        agentConfigSchema.parse(fromJson(row.config, {})),
        signal,
      );
      signal.throwIfAborted();
      await this.authorize(row.tenant_id, row.api_key_id, row.agent_id);
      await this.ctx.db.transaction(async () => {
        const saved = await this.ctx.db.run(
          "UPDATE specialist_tasks SET checkpoint=? WHERE job_id=? AND checkpoint IS NULL AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND run_owner=? AND status='running' AND cancel_requested=0)",
          [toJson(result), row.job_id, row.job_id, this.ctx.jobs.instanceId],
        );
        if (!saved.changes)
          throw AppError.conflict(
            "The task lease or cancellation state changed.",
          );
        await this.ctx.chat.recordUsage({
          tenantId: row.tenant_id,
          apiKeyId: row.api_key_id,
          agentId: row.agent_id,
          model: result.model,
          endpoint: "specialist.tasks",
          status: 200,
          usage: result.usage,
          latencyMs: Date.now() - started,
        });
        await this.ctx.audit.record({
          tenantId: row.tenant_id,
          actor: { type: "system" },
          action: "specialist.task.completed",
          target: { type: "task", id: row.job_id },
        });
      });
      return result;
    } catch (error) {
      if (guard.signal.aborted) throw guard.signal.reason;
      if (context.signal.aborted || error instanceof AppError) throw error;
      this.ctx.log.warn("specialist task failed", {
        err: error,
        task: row.job_id,
      });
      throw AppError.unavailable(
        "The specialist task failed. Check the server's activity log.",
      );
    } finally {
      clearTimeout(timeout);
      clearInterval(watcher);
    }
  }
}
