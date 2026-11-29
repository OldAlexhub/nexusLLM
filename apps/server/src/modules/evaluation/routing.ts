import { createHash } from "node:crypto";
import type { Db } from "../db";
import type { Engine } from "../engine";
import type { ModelRegistry } from "../models";
import { verifiedIdentity, type ModelIdentity } from "../models/identity";
import { AppError } from "../shared";
import { evaluationCaseSchema, scoreAnswer } from "./scoring";

type Evidence = {
  id: string;
  name: string;
  cases: string;
  sha256: string;
  targets: string;
  results: string;
  status: string;
  updated_at: string;
};
type Target = {
  label: string;
  agentId: string | null;
  config: { modelId: string | null; adapterId: string | null };
  modelIdentity?: ModelIdentity | null;
};
type Result = {
  target: number;
  case: number;
  answer: string;
  modelId: string;
  adapterId: string | null;
  latencyMs: number;
};
export type RoutingDecision = {
  runId: string;
  suiteName: string;
  suiteHash: string;
  evaluatedAt: string;
  modelId: string;
  modelName: string;
  modelSha256: string;
  passed: number;
  total: number;
  medianLatencyMs: number;
  eligibleCandidates: number;
  candidates: {
    modelId: string;
    label: string;
    passed: number;
    total: number;
    medianLatencyMs: number;
    eligible: boolean;
    reason: string | null;
  }[];
};
const query = `SELECT r.id,r.targets,r.results,r.status,r.updated_at,s.name,s.cases,s.sha256 FROM evaluation_runs r
 JOIN evaluation_suites s ON s.id=r.suite_id AND s.tenant_id=r.tenant_id AND s.created_by=r.created_by
 WHERE r.tenant_id=? AND r.created_by=?`;
function evidence(row: Evidence) {
  if (row.status !== "succeeded")
    throw AppError.invalid("Routing requires a completed evaluation.");
  if (createHash("sha256").update(row.cases).digest("hex") !== row.sha256)
    throw AppError.conflict(
      "The evaluation suite changed. Run a new evaluation.",
    );
  const cases = evaluationCaseSchema
    .array()
    .min(4)
    .max(20)
    .parse(JSON.parse(row.cases));
  const targets = JSON.parse(row.targets) as Target[];
  const results = JSON.parse(row.results) as Result[];
  const baseIds = targets.filter(base).map((t) => t.config.modelId);
  if (new Set(baseIds).size !== baseIds.length)
    throw AppError.invalid(
      "Compare each base model only once when using evaluation routing.",
    );
  if (
    !targets.length ||
    targets.length > 2 ||
    results.length !== targets.length * cases.length
  )
    throw AppError.invalid(
      "Routing requires a complete result for every candidate and case.",
    );
  for (let target = 0; target < targets.length; target++)
    for (let index = 0; index < cases.length; index++) {
      const records = results.filter(
        (r) => r.target === target && r.case === index,
      );
      if (
        records.length !== 1 ||
        typeof records[0]!.answer !== "string" ||
        !Number.isFinite(records[0]!.latencyMs) ||
        records[0]!.latencyMs < 0
      )
        throw AppError.invalid(
          "The evaluation results are incomplete or ambiguous.",
        );
    }
  return { cases, targets, results };
}
function base(target: Target) {
  return (
    !target.agentId &&
    !target.config.adapterId &&
    !!target.config.modelId &&
    /^[a-f0-9]{64}$/.test(target.modelIdentity?.sha256 ?? "")
  );
}
export async function routingOptions(db: Db, tenantId: string, userId: string) {
  const rows = await db.all<Evidence>(
    query + " AND r.status='succeeded' ORDER BY r.updated_at DESC LIMIT 100",
    [tenantId, userId],
  );
  return rows.flatMap((row) => {
    try {
      const data = evidence(row);
      return data.targets.some(base)
        ? [
            {
              id: row.id,
              name: row.name,
              evaluatedAt: row.updated_at,
              cases: data.cases.length,
            },
          ]
        : [];
    } catch {
      return [];
    }
  });
}
/** Explicitly selected task evidence; never infers that a benchmark represents an arbitrary request. */
export async function selectMeasuredModel(
  db: Db,
  models: ModelRegistry,
  engine: Engine,
  tenantId: string,
  userId: string,
  runId: string,
  signal: AbortSignal,
): Promise<RoutingDecision> {
  signal = AbortSignal.any([signal, AbortSignal.timeout(60000)]);
  signal.throwIfAborted();
  const row = await db.get<Evidence>(query + " AND r.id=?", [
    tenantId,
    userId,
    runId,
  ]);
  if (!row) throw AppError.notFound("Evaluation");
  const data = evidence(row);
  const candidates: RoutingDecision["candidates"] = [];
  const eligible = [];
  for (const [index, target] of data.targets.entries()) {
    if (!base(target)) continue;
    const records = data.results.filter((r) => r.target === index);
    if (records.some((r) => r.modelId !== target.config.modelId || r.adapterId))
      throw AppError.conflict(
        "The recorded answers do not match the evaluated base model.",
      );
    const passed = records.filter(
      (r) => scoreAnswer(data.cases[r.case]!, r.answer).passed,
    ).length;
    const times = records.map((r) => r.latencyMs).sort((a, b) => a - b);
    const middle = Math.floor(times.length / 2);
    const medianLatencyMs =
      times.length % 2
        ? times[middle]!
        : (times[middle - 1]! + times[middle]!) / 2;
    const candidate = {
      modelId: target.config.modelId!,
      label: target.label,
      passed,
      total: data.cases.length,
      medianLatencyMs,
      eligible: false,
      reason: null as string | null,
    };
    candidates.push(candidate);
    const model = await models.get(candidate.modelId);
    if (!model || !model.enabled || model.kind !== "chat") {
      candidate.reason = "Model is missing or disabled";
      continue;
    }
    if (!passed) {
      candidate.reason = "No recorded checks passed";
      continue;
    }
    if (
      model.sha256 !== target.modelIdentity!.sha256 ||
      model.fileSize !== target.modelIdentity!.fileSize
    ) {
      candidate.reason = "Registered model identity changed";
      continue;
    }
    const preview = await engine.pool.preview(models.workerModel(model));
    if (!preview.fits) {
      candidate.reason = "Current memory limits do not allow this model";
      continue;
    }
    try {
      await verifiedIdentity(model, signal);
    } catch {
      signal.throwIfAborted();
      candidate.reason = "Model identity could not be verified";
      continue;
    }
    candidate.eligible = true;
    eligible.push({ candidate, model });
  }
  signal.throwIfAborted();
  eligible.sort(
    (a, b) =>
      b.candidate.passed - a.candidate.passed ||
      a.candidate.medianLatencyMs - b.candidate.medianLatencyMs ||
      a.model.id.localeCompare(b.model.id),
  );
  const winner = eligible[0];
  if (!winner)
    throw AppError.unavailable(
      "No evaluated base model is eligible under the current file, accuracy and memory checks. Review the evaluation or select a model manually.",
    );
  return {
    runId: row.id,
    suiteName: row.name,
    suiteHash: row.sha256,
    evaluatedAt: row.updated_at,
    modelId: winner.model.id,
    modelName: winner.model.name,
    modelSha256: winner.model.sha256!,
    passed: winner.candidate.passed,
    total: data.cases.length,
    medianLatencyMs: winner.candidate.medianLatencyMs,
    eligibleCandidates: eligible.length,
    candidates,
  };
}
