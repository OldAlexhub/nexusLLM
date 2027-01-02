import { Laboratory } from "./lab";
import { createHash } from "node:crypto";
import { z } from "zod";
import { evaluationCaseSchema, scoreAnswer } from "./scoring";
import { verifiedIdentity, type ModelIdentity } from "../models/identity";
export { evaluationCaseSchema, scoreAnswer } from "./scoring";
type Case = z.infer<typeof evaluationCaseSchema>;
import type { AppContext } from "../../context";
import { agentConfigSchema, type AgentConfig } from "../agents";
import { complete } from "../chat";
import { fromJson, toJson } from "../db";
import type { JobContext } from "../jobs";
import { AppError, newId, nowIso } from "../shared";

export const evaluationTargetSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    agentId: z.string().optional(),
    modelId: z.string().optional(),
    adapterId: z.string().optional(),
    effort: z.enum(["low", "medium"]).optional(),
  })
  .refine((v) => !v.effort || (!v.agentId && !v.adapterId),
    "Reasoning overrides require an unadapted base model.")
  .refine(
    (v) => !!v.agentId !== !!v.modelId,
    "Choose either a specialist or a model.",
  )
  .refine(
    (v) => !v.adapterId || !!v.modelId,
    "Adapters require an explicit base model.",
  );
type Target = {
  label: string;
  effort?: "low" | "medium";
  config: AgentConfig;
  agentId: string | null;
  version: number | null;
  modelIdentity?: ModelIdentity | null;
  adapterSha256?: string;
};
type Run = {
  id: string;
  tenant_id: string;
  created_by: string;
  suite_id: string;
  targets: string;
  status: string;
  job_id: string;
  results: string;
  error: string | null;
};
type Result = {
  target: number;
  case: number;
  answer: string;
  passed: boolean;
  reason: string;
  latencyMs: number;
  tokens: number;
  modelId: string;
  adapterId: string | null;
};
export class Evaluation {
  readonly lab: Laboratory;
  constructor(
    private readonly ctx: Pick<
      AppContext,
      | "db"
      | "config"
      | "jobs"
      | "chat"
      | "agents"
      | "training"
      | "automation"
      | "engine"
      | "models"
      | "audit"
    >,
  ) {
    this.lab = new Laboratory(ctx);
    ctx.jobs.register("evaluation.run", (context) => this.execute(context), {
      concurrency: 1,
      resumable: true,
    });
  }
  async addSuite(tenantId: string, by: string, name: string, input: unknown) {
    await this.ctx.automation.authorize(tenantId, by);
    const cases = z.array(evaluationCaseSchema).min(1).max(20).parse(input);
    for (const test of cases) {
      if (test.rule === "number" && !Number.isFinite(Number(test.expected)))
        throw AppError.invalid("Numeric checks need a finite expected number.");
      if (test.rule === "json")
        try {
          JSON.parse(test.expected);
        } catch {
          throw AppError.invalid(
            "JSON checks need a valid expected JSON value.",
          );
        }
    }
    const id = newId("evalset"),
      text = toJson(cases),
      sha256 = createHash("sha256").update(text).digest("hex");
    await this.ctx.db.run(
      "INSERT INTO evaluation_suites (id,tenant_id,created_by,name,cases,sha256,created_at) VALUES (?,?,?,?,?,?,?)",
      [id, tenantId, by, name, text, sha256, nowIso()],
    );
    return { id };
  }
  async suites(tenantId: string, by: string) {
    return (
      await this.ctx.db.all<{ cases: string }>(
        "SELECT * FROM evaluation_suites WHERE lab_pack IS NULL AND tenant_id=? AND created_by=? ORDER BY created_at DESC",
        [tenantId, by],
      )
    ).map((row) => ({ ...row, cases: fromJson(row.cases, []) }));
  }
  async list(tenantId: string, by: string) {
    return (
      await this.ctx.db.all<Run>(
        "SELECT * FROM evaluation_runs WHERE lab_config IS NULL AND tenant_id=? AND created_by=? ORDER BY created_at DESC LIMIT 100",
        [tenantId, by],
      )
    ).map((row) => ({
      ...row,
      targets: fromJson<Target[]>(row.targets, []),
      results: fromJson<Result[]>(row.results, []),
    }));
  }
  async create(tenantId: string, by: string, suiteId: string, input: unknown) {
    await this.ctx.automation.authorize(tenantId, by);
    if (
      !(await this.ctx.db.get(
        "SELECT id FROM evaluation_suites WHERE lab_pack IS NULL AND id=? AND tenant_id=? AND created_by=?",
        [suiteId, tenantId, by],
      ))
    )
      throw AppError.notFound("Evaluation suite");
    const requested = z
        .array(evaluationTargetSchema)
        .min(1)
        .max(2)
        .parse(input),
      targets: Target[] = [];
    for (const target of requested) {
      if (target.agentId) {
        const agent = await this.ctx.agents.require(tenantId, target.agentId);
        const model = await this.ctx.chat.chooseModel(agent.draft.modelId);
        targets.push({
          label: target.label,
          agentId: agent.id,
          version: null,
          modelIdentity: await verifiedIdentity(
            model,
            AbortSignal.timeout(60000),
          ),
          config: { ...agent.draft, modelId: model.id },
        });
      } else {
        const model = await this.ctx.models.require(target.modelId!);
        if (model.kind !== "chat" || !model.enabled)
          throw AppError.invalid("Choose an enabled chat model.");
        const adapter = target.adapterId
          ? await this.ctx.training.evaluationModel(
              tenantId,
              target.adapterId,
              model.id,
              by,
            )
          : null;
        targets.push({
          label: target.label,
          agentId: null,
          ...(target.effort ? { effort: target.effort } : {}),
          version: null,
          adapterSha256: adapter?.sha256,
          modelIdentity: await verifiedIdentity(
            model,
            AbortSignal.timeout(60000),
          ),
          config: agentConfigSchema.parse({
            modelId: model.id,
            adapterId: target.adapterId ?? null,
            instructions:
              "Answer accurately and briefly. Follow the requested output format.",
          }),
        });
      }
    }
    return this.ctx.db.transaction(async () => {
      await this.ctx.db.get(
        "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
        [`evaluation:${tenantId}:${by}`],
      );
      if (
        await this.ctx.db.get(
          "SELECT id FROM evaluation_runs WHERE tenant_id=? AND created_by=? AND status IN ('queued','running')",
          [tenantId, by],
        )
      )
        throw AppError.conflict("An evaluation is already queued or running.");
      const id = newId("eval"),
        now = nowIso();
      await this.ctx.db.run(
        "INSERT INTO evaluation_runs (id,tenant_id,created_by,suite_id,targets,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
        [id, tenantId, by, suiteId, toJson(targets), now, now],
      );
      const job = await this.ctx.jobs.enqueue(
        "evaluation.run",
        "Evaluate model answers",
        { runId: id },
        { tenantId, createdBy: by },
      );
      await this.ctx.db.run("UPDATE evaluation_runs SET job_id=? WHERE id=?", [
        job.id,
        id,
      ]);
      return { id };
    });
  }
  async cancel(tenantId: string, id: string, by: string) {
    await this.ctx.automation.authorize(tenantId, by);
    const run = await this.ctx.db.get<Run>(
      "SELECT * FROM evaluation_runs WHERE lab_config IS NULL AND id=? AND tenant_id=? AND created_by=?",
      [id, tenantId, by],
    );
    if (!run) throw AppError.notFound("Evaluation");
    const cancelled = await this.ctx.db.run(
      "UPDATE evaluation_runs SET status='cancelled',updated_at=? WHERE id=? AND status IN ('queued','running')",
      [nowIso(), id],
    );
    if (cancelled.changes) await this.ctx.jobs.cancel(run.job_id, tenantId);
  }
  private async answer(
    tenantId: string,
    target: Target,
    test: Case,
    signal: AbortSignal,
    by: string,
  ) {
    const checkIdentity = async () => {
      if (target.adapterSha256 && target.config.adapterId)
        await this.ctx.training.evaluationModel(
          tenantId,
          target.config.adapterId,
          target.config.modelId!,
          by,
          target.adapterSha256,
        );
      if (target.modelIdentity) {
        const current = await verifiedIdentity(
          await this.ctx.models.require(target.config.modelId!),
          signal,
        );
        if (
          !current ||
          current.sha256 !== target.modelIdentity.sha256 ||
          current.fileSize !== target.modelIdentity.fileSize
        )
          throw AppError.conflict(
            "The evaluated model changed. Create a new evaluation.",
          );
      }
    };
    await checkIdentity();
    if (target.agentId) {
      const direct = await this.ctx.chat.directReply(
        {
          tenantId,
          userId: by,
          agentId: target.agentId,
          config: target.config,
          memoryAccess: null,
          signal,
        },
        test.prompt,
      );
      if (direct)
        return {
          answer: direct.text,
          tokens: direct.usage?.completion_tokens ?? 0,
          modelId: direct.model ?? `Nexus skill: ${direct.skill ?? "project"}`,
          adapterId: direct.adapterId ?? null,
        };
    }
    const prepared = await this.ctx.chat.prepare({
      tenantId,
      config: target.config,
      history: [{ role: "user", content: test.prompt }],
      query: test.prompt,
      memoryAccess: null,
      maxTokens: 512,
      temperature: 0,
      ...(target.effort ? { effort: target.effort } : {}),
      signal,
      adapterEvaluation: target.adapterSha256
        ? { userId: by, sha256: target.adapterSha256 }
        : undefined,
    });
    try {
      const result = await complete(
        prepared.lease,
        { ...prepared.params, seed: 42 },
        signal,
      );
      await checkIdentity();
      return {
        answer: result.content,
        tokens: result.usage?.completion_tokens ?? 0,
        modelId: prepared.model.id,
        adapterId: prepared.adapterId,
      };
    } finally {
      prepared.lease.release();
    }
  }
  private async execute(context: JobContext) {
    const tenantId = context.job.tenantId,
      by = context.job.createdBy;
    if (!tenantId || !by)
      throw AppError.forbidden("Evaluation needs an owner.");
    const run = await this.ctx.db.get<Run>(
      "SELECT * FROM evaluation_runs WHERE lab_config IS NULL AND id=? AND tenant_id=? AND created_by=? AND job_id=?",
      [String(context.job.payload.runId), tenantId, by, context.job.id],
    );
    if (!run || !["queued", "running"].includes(run.status))
      return { skipped: true };
    const targets = fromJson<Target[]>(run.targets, []),
      suite = await this.ctx.db.get<{ cases: string }>(
        "SELECT cases FROM evaluation_suites WHERE lab_pack IS NULL AND id=? AND tenant_id=? AND created_by=?",
        [run.suite_id, tenantId, by],
      );
    if (!suite) throw AppError.notFound("Evaluation suite");
    const cases = z
        .array(evaluationCaseSchema)
        .parse(fromJson(suite.cases, [])),
      results = fromJson<Result[]>(run.results, []),
      signal = AbortSignal.any([context.signal, AbortSignal.timeout(600000)]);
    const save = async (status: string, error: string | null = null) =>
      this.ctx.db.transaction(async () => {
        await this.ctx.db.get(
          "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
          [`evaluation:${tenantId}:${by}`],
        );
        const changed = await this.ctx.db.run(
          "UPDATE evaluation_runs SET status=?,results=?,error=?,updated_at=? WHERE id=? AND status IN ('queued','running') AND job_id=? AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND run_owner=? AND status='running')",
          [
            status,
            toJson(results),
            error,
            nowIso(),
            run.id,
            context.job.id,
            context.job.id,
            this.ctx.jobs.instanceId,
          ],
        );
        if (!changed.changes)
          throw AppError.conflict(
            "The evaluation lease or cancellation state changed.",
          );
      });
    try {
      await save("running");
      for (let target = 0; target < targets.length; target++)
        for (let index = 0; index < cases.length; index++) {
          signal.throwIfAborted();
          await this.ctx.automation.authorize(tenantId, by);
          if (results.some((r) => r.target === target && r.case === index))
            continue;
          if (targets[target]!.agentId)
            await this.ctx.agents.require(tenantId, targets[target]!.agentId!);
          const started = Date.now(),
            answer = await this.answer(
              tenantId,
              targets[target]!,
              cases[index]!,
              signal,
              by,
            );
          results.push({
            target,
            case: index,
            ...answer,
            ...scoreAnswer(cases[index]!, answer.answer),
            latencyMs: Date.now() - started,
          });
          await save("running");
          context.progress({
            completed: results.length,
            total: targets.length * cases.length,
            phase: "evaluating",
          });
        }
      await save("succeeded");
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "system" },
        action: "evaluation.completed",
        target: { type: "evaluation", id: run.id },
        details: { cases: cases.length, targets: targets.length },
      });
      return {
        completed: results.length,
        passed: results.filter((r) => r.passed).length,
      };
    } catch (error) {
      if (!context.signal.aborted)
        await save("failed", (error as Error).message).catch(() => {});
      throw error;
    }
  }
}
