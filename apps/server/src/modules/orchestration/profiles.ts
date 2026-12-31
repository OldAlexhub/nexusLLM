import { stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import type { AppContext } from "../../context";
import type { Engine } from "../engine";
import { verifiedIdentity } from "../models/identity";
import { summarize } from "../evaluation/statistics";
import type { Target, Measurement } from "../evaluation/protocol";
import type { Item } from "../evaluation/definition";
import type { Task } from "./classify";
import type { Candidate } from "./policy";
export type Services = Pick<
  AppContext,
  | "db"
  | "engine"
  | "models"
  | "training"
  | "skills"
  | "embedder"
  | "attachments"
  | "databaseTools"
  | "integrations"
  | "mcp"
>;
export async function runtimeStamp(engine: Engine) {
  const { accelerator } = await engine.resourceSettings(),
    path = engine.runtime.serverPath(accelerator);
  const file = path && (await stat(path).catch(() => null));
  return file
    ? createHash("sha256")
        .update(
          JSON.stringify([
            engine.runtime.describe().build,
            accelerator,
            path,
            file.size,
            file.mtimeMs,
          ]),
        )
        .digest("hex")
    : null;
}
const domain = (t: Task) =>
  t.labels.includes("arabic")
    ? "Arabic and English"
    : t.labels.some((i) =>
          ["coding", "debugging", "review", "database"].includes(i),
        )
      ? "Programming"
      : t.labels.includes("math")
        ? "Mathematical reasoning"
        : t.labels.includes("document")
          ? "Document comprehension"
          : t.labels.includes("memory")
            ? "Memory and contextual recall"
            : t.labels.includes("research")
              ? "Research and factual grounding"
              : t.labels.includes("logic")
                ? "Logical reasoning"
                : t.labels.includes("planning")
                  ? "Multi-step problem solving"
                  : t.labels.includes("verification")
                    ? "Accuracy and uncertainty"
                    : null;
type Snapshot = Pick<
  Target,
  | "identity"
  | "modelId"
  | "adapterSha256"
  | "adapterId"
  | "temperature"
  | "maxTokens"
  | "topP"
>;
type Evidence = {
  target: Snapshot;
  run: string;
  category: string;
  stamp: string;
  context: number;
  threads: number;
  slots: number;
  stats: ReturnType<typeof summarize>;
};
// Cache only aggregated first-attempt statistics. A rerun replaces the completion timestamp.
const cache = new WeakMap<Services["db"], Map<string, Evidence[]>>();
async function evidence(ctx: Services, t: string, u: string) {
  const memo = cache.get(ctx.db) ?? new Map<string, Evidence[]>();
  cache.set(ctx.db, memo);
  const runs = await ctx.db.all<{
    id: string;
    updated_at: string;
    targets: string;
  }>(
    "SELECT id,updated_at,targets FROM evaluation_runs WHERE tenant_id=? AND created_by=? AND status='succeeded' AND lab_config IS NOT NULL ORDER BY updated_at DESC LIMIT 12",
    [t, u],
  );
  const result: Evidence[] = [];
  for (const r of runs) {
    const key = JSON.stringify([t, u, r.id, r.updated_at]);
    const found = memo.get(key);
    if (found) {
      result.push(...found);
      continue;
    }
    const offset = result.length;
    const targets = JSON.parse(r.targets) as Target[];
    if (!targets.some((x) => x.mode === "raw")) continue;
    // Project the minimum fields needed by the existing family-aware scorer. Never return test material.
    const data = await ctx.db.get<{ cases: string; results: string }>(
      "SELECT (SELECT json_agg(json_build_object('category',c->>'category','subcategory',c->>'subcategory','method',c->>'method') ORDER BY n)::text FROM json_array_elements(s.cases::json) WITH ORDINALITY a(c,n)) AS cases,(SELECT jsonb_agg(payload::jsonb - 'answer')::text FROM evaluation_observations WHERE run_id=r.id AND attempt=1) AS results FROM evaluation_runs r JOIN evaluation_suites s ON s.id=r.suite_id WHERE r.id=? AND r.tenant_id=? AND r.created_by=? AND s.tenant_id=r.tenant_id AND s.created_by=r.created_by",
      [r.id, t, u],
    );
    if (!data?.results || !data.cases) continue;
    const cases = JSON.parse(data.cases) as Item[],
      rows = JSON.parse(data.results) as Measurement[];
    for (const [i, x] of targets.entries()) {
      if (
        x.mode !== "raw" ||
        !x.identity ||
        x.tools?.length ||
        x.support ||
        x.agentId ||
        x.judgeId
      )
        continue;
      for (const category of new Set(cases.map((c) => c.category))) {
        const ms = rows.filter(
          (m) => m.target === i && cases[m.index]?.category === category,
        );
        const a = ms[0]?.trace;
        if (
          !a ||
          !ms.every(
            (m) =>
              m.trace.contextLength === a.contextLength &&
              m.trace.runtime === a.runtime &&
              m.trace.threads === a.threads &&
              m.trace.slots === a.slots &&
              m.trace.temperature === x.temperature &&
              m.trace.maxTokens === x.maxTokens &&
              !m.trace.skill,
          )
        )
          continue;
        result.push({
          run: r.id,
          target: {
            identity: x.identity,
            modelId: x.modelId,
            adapterSha256: x.adapterSha256,
            adapterId: x.adapterId,
            temperature: x.temperature,
            maxTokens: x.maxTokens,
            topP: x.topP,
          },
          category,
          stamp: String(a.runtime ?? ""),
          context: Number(a.contextLength),
          slots: Number(a.slots),
          threads: Number(a.threads),
          stats: summarize(cases, ms),
        });
      }
    }
    if (memo.size >= 24) memo.delete(memo.keys().next().value!);
    memo.set(key, result.slice(offset));
  }
  return result;
}
export type Constraints = {
  allowed?: string[];
  adapter?: string | null;
  minimum: number;
  temperature: number;
  topP: number;
  maxTokens: number;
  thinking: boolean;
  structured: boolean;
  tokens?: number;
};
export async function profiles(
  ctx: Services,
  t: string,
  u: string,
  signal: AbortSignal,
  request?: { task: Task; limits: Constraints },
) {
  const models = await ctx.models.list(),
    workers = ctx.engine.pool.status(true),
    budget = await ctx.engine.budget();
  const adapters = await ctx.db.all<{
    id: string;
    base_model_id: string;
    adapter_sha256: string;
  }>(
    "SELECT id,base_model_id,adapter_sha256 FROM training_runs WHERE tenant_id=? AND status='approved'",
    [t],
  );
  const stamp = await runtimeStamp(ctx.engine),
    limits = request?.limits;
  const rows =
    !request || domain(request.task) ? await evidence(ctx, t, u) : [];
  const outcomes = request
    ? []
    : await ctx.db.all<{
        model: string;
        sha: string | null;
        adapter: string | null;
        category: string;
        attempts: number;
        failures: number;
        verified: number;
        mean_ms: number;
      }>(
        "SELECT decision::json->>'selectedId' AS model, category, decision::json->>'sha' AS sha, decision::json->>'adapterId' AS adapter, count(*)::int AS attempts,count(*) FILTER(WHERE outcome='failed')::int AS failures,count(*) FILTER(WHERE verified)::int AS verified,avg((decision::json->>'elapsedMs')::int)::float AS mean_ms FROM routing_decisions WHERE tenant_id=? AND user_id=? AND decision::json->>'selectedId' IS NOT NULL GROUP BY 1,2,3,4",
        [t, u],
      );
  const result = [];
  for (const model of models) {
    if (
      limits &&
      (model.kind !== "chat" ||
        !model.enabled ||
        (limits.allowed && !limits.allowed.includes(model.id)))
    )
      continue;
    const file = await stat(model.filePath).catch(() => null),
      facts = model.facts;
    for (const adapter of [
      null,
      ...adapters.filter((a) => a.base_model_id === model.id),
    ]) {
      if (limits && (limits.adapter ?? null) !== (adapter?.id ?? null))
        continue;
      signal.throwIfAborted();
      const worker = adapter
        ? await ctx.training
            .workerModel(t, adapter.id, model.id)
            .catch(() => null)
        : ctx.models.workerModel(model);
      const preview = worker && (await ctx.engine.pool.preview(worker));
      const warm = workers.find(
        (w) => w.workerModelId === worker?.id && w.state === "ready",
      );
      const plan = warm ?? preview?.plan,
        context = plan?.ctxPerSlot ?? 0,
        bytes = plan?.estimateBytes ?? 0;
      const active = facts?.activeBytesPerToken || model.fileSize;
      const reserved = workers
        .filter(
          (w) =>
            w.workerModelId !== worker?.id &&
            (w.inflight || w.queued || w.state === "starting"),
        )
        .reduce((sum, w) => sum + w.estimateBytes, 0);
      let reason = !model.enabled
        ? "disabled"
        : !stamp || !worker || !file?.isFile() || file.size !== model.fileSize
          ? "unavailable"
          : !preview?.fits || bytes + reserved > budget.ramBytes
            ? "memory"
            : limits && context < limits.minimum
              ? "context"
              : model.kind !== "chat"
                ? "embedding"
                : facts?.kind === "completion" && !facts.hasChatTemplate
                  ? "completion only"
                  : null;
      const matched = rows.filter(
        (r) =>
          r.target.identity.sha256 === model.sha256 &&
          r.target.identity.fileSize === model.fileSize &&
          r.target.modelId === model.id &&
          (r.target.adapterSha256 ?? null) ===
            (adapter?.adapter_sha256 ?? null) &&
          (r.target.adapterId ?? null) === (adapter?.id ?? null),
      );
      if (
        matched.length &&
        !reason &&
        !(await verifiedIdentity(model, signal).catch(() => null))
      )
        reason = "identity";
      const measurements = reason
        ? []
        : matched.map((r) => {
            const compatible =
              r.stamp === stamp &&
              r.context === context &&
              r.threads === plan?.threads &&
              r.slots === plan?.slots;
            return {
              category: r.category,
              run: r.run,
              runtimeCompatible: compatible,
              context: r.context,
              temperature: r.target.temperature,
              topP: r.target.topP,
              maxTokens: r.target.maxTokens,
              stats: r.stats,
            };
          });
      const ev =
        request &&
        limits &&
        !(
          limits.thinking &&
          (model.capabilities.includes("thinking") ||
            facts?.chatTemplate?.includes("enable_thinking"))
        ) &&
        !limits.structured
          ? measurements.find(
              (e) =>
                e.runtimeCompatible &&
                e.category === domain(request.task) &&
                e.temperature === limits.temperature &&
                e.topP === limits.topP &&
                e.maxTokens ===
                  Math.min(limits.maxTokens, Math.floor(context / 2)) &&
                e.stats.ci,
            )
          : null;
      const candidate: Candidate = {
        id: model.id,
        name: model.name,
        sha: model.sha256,
        context,
        bytes,
        active,
        warm: !!warm,
        busy: warm ? (warm.inflight + warm.queued) / warm.slots : 0,
        loadMs: warm?.loadMs ?? ev?.stats.load ?? null,
        metric: ev
          ? {
              run: ev.run,
              n: ev.stats.n,
              families: ev.stats.families,
              lower: ev.stats.ci![0],
              latency: ev.stats.median,
              completion: ev.stats.completion ?? 0,
              adherence: ev.stats.adherence,
              citations: ev.stats.citations,
            }
          : null,
      };
      result.push({
        candidate,
        history: outcomes
          .filter(
            (o) =>
              o.model === model.id &&
              o.sha === model.sha256 &&
              o.adapter === (adapter?.id ?? null),
          )
          .map((o) => ({ ...o, failureRate: o.failures / o.attempts })),
        adapter: adapter?.id ?? null,
        adapterSha: adapter?.adapter_sha256 ?? null,
        reason,
        kind: model.kind,
        declared: model.capabilities,
        architecture: facts?.architecture,
        quantization: facts?.quantization,
        parameters: facts?.parameters,
        nativeContext: facts?.contextLength,
        estimatedActiveParameters: facts?.parameters
          ? Math.round(
              facts.parameters *
                Math.min(1, active / (facts.weightBytes || model.fileSize)),
            )
          : null,
        measurements,
        unknown: [
          "unmeasured languages",
          "structured output reliability",
          "tool calling unless declared",
          "dedicated VRAM requirement",
        ],
      });
    }
  }
  signal.throwIfAborted();
  return result;
}
