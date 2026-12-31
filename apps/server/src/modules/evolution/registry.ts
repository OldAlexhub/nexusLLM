import os from "node:os";
import type { AppContext } from "../../context";
import { AppError, newId } from "../shared";
import { freeze, measure } from "../evaluation/measure";
import {
  protocol,
  type Services,
  type Target,
  type Protocol,
  type Measurement,
} from "../evaluation/protocol";
import { runtimeStamp } from "../orchestration/profiles";
import { policy } from "../orchestration";
import { trainingBases } from "../training";
import { guard } from "../learning/isolation";
import {
  rules,
  fingerprint as hash,
  panelSchema,
  development,
  exposure,
  type Case,
  type Report,
  type Rules,
  type Spec,
  type Ref,
} from "./policy";
export type Context = Services &
  import("../orchestration/profiles").Services &
  Pick<AppContext, "assignments" | "continuous" | "learning">;
export type Snapshot = {
  ref: Ref;
  target: Target;
  id: string;
  artifact: string;
  lineage: Record<string, unknown>[];
};
export type Plan = {
  spec: Spec;
  rules: Rules;
  environment: Awaited<ReturnType<Registry["environment"]>>;
  arms: Snapshot[];
  first: number;
  panelHash: string;
  count: number;
  protocol: Protocol;
  objective: string;
};
export type Run = {
  id: string;
  tenant_id: string;
  user_id: string;
  slot: string;
  revision: number;
  version: number;
  hash: string;
  state: string;
  job: string;
  plan: Plan;
  report: Report | null;
  at: number;
  updated: number;
  error: string | null;
};
export type Slot = {
  slot: string;
  tenant_id: string;
  user_id: string;
  scope: string;
  category: string;
  version: number;
  generation: string | null;
  stage: number;
  state: string;
  since: number;
  rollback_at: number | null;
  cooldown: number;
};
export type Generation = {
  id: string;
  slot: string;
  run: string;
  arm: number;
  parent: string | null;
  artifact: string;
  at: number;
  method: string;
};
export const json = JSON.stringify;
export function slotKey(t: string, u: string, scope: string, category: string) {
  return hash([
    scope === "installation" ? "*" : t,
    scope === "personal" || scope.startsWith("project:") ? u : "*",
    scope,
    category,
  ]);
}
export function compatible(
  m: Record<string, unknown>,
  revision: string,
  deployment: string,
  dataset: string,
) {
  return (
    m.frozenUnchanged === true &&
    Number(m.deltaNorm) > 0 &&
    Number.isFinite(m.deltaNorm) &&
    !!m.initialFingerprint &&
    !!m.finalFingerprint &&
    m.initialFingerprint !== m.finalFingerprint &&
    Number.isInteger(m.validationExamples) &&
    Number(m.validationExamples) >= 2 &&
    Number.isFinite(m.adapterValidationLoss) &&
    Number(m.adapterValidationLoss) >= 0 &&
    m.baseRevision === revision &&
    m.deploymentSha256 === deployment &&
    m.datasetSha256 === dataset
  );
}
export class Registry {
  constructor(readonly ctx: Context) {}
  get db() {
    return this.ctx.db;
  }
  async owner(t: string, u: string, lock = false) {
    if (
      !(await this.db.get(
        "SELECT 1 FROM users u JOIN tenants t ON t.id=? WHERE u.id=? AND u.status='active' AND t.status='active' AND u.platform_role='owner'" +
          (lock ? " FOR SHARE OF u,t" : ""),
        [t, u],
      ))
    )
      throw AppError.forbidden(
        "Active platform owner permission required for model evolution.",
      );
  }
  async authorize(t: string, u: string, p: Rules) {
    await this.owner(t, u);
    if (
      p.scope.startsWith("project:") &&
      !(await this.db.get(
        "SELECT id FROM projects WHERE tenant_id=? AND user_id=? AND id=?",
        [t, u, p.scope.slice(8)],
      ))
    )
      throw AppError.forbidden("Project unavailable");
  }
  async audit(
    t: string,
    u: string,
    kind: string,
    details: unknown,
    run?: string,
    generation?: string,
  ) {
    await this.db.run(
      "INSERT INTO evolution_events(tenant_id,user_id,at,kind,run,generation,details) VALUES(?,?,?,?,?,?,?::jsonb)",
      [t, u, Date.now(), kind, run ?? null, generation ?? null, json(details)],
    );
  }
  async current(t: string, u: string) {
    return (
      (await this.db.get<{ revision: number; settings: Rules }>(
        "SELECT revision,settings FROM evolution_policy WHERE tenant_id=? AND user_id=? ORDER BY revision DESC LIMIT 1",
        [t, u],
      )) ?? { revision: 0, settings: rules.parse({}) }
    );
  }
  async lock(id: string) {
    await this.db.get("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
      "evolution:" + id,
    ]);
  }
  async configure(
    t: string,
    u: string,
    input: unknown,
    version: number,
    reason: string,
    consent = false,
  ) {
    const p = rules.parse(input);
    await this.authorize(t, u, p);
    if (
      ["automatic", "specialists"].includes(p.mode) &&
      (!consent || !p.automaticCategories.length)
    )
      throw AppError.forbidden(
        "Authorize automatic promotion explicitly and name its categories.",
      );
    return this.db.transaction(async () => {
      await this.lock(t + ":" + u);
      await this.owner(t, u, true);
      const old = await this.current(t, u);
      if (old.revision !== version)
        throw AppError.conflict("Policy changed. Refresh before editing.");
      await this.db.run(
        "INSERT INTO evolution_policy VALUES(?,?,?,?::jsonb,?,?)",
        [t, u, version + 1, json(p), reason, Date.now()],
      );
      await this.audit(t, u, "policy", {
        previous: old.revision,
        revision: version + 1,
        scope: p.scope,
        reason,
      });
      return { revision: version + 1 };
    });
  }
  async seal(
    t: string,
    u: string,
    label: string,
    category: string,
    input: unknown,
  ) {
    await this.owner(t, u);
    const items = panelSchema.parse(input);
    const { library } = await import("../evaluation/library");
    const known = new Set(library.map(exposure));
    if (items.some((c) => known.has(exposure(c.item))))
      throw AppError.invalid(
        "Supply fresh cases independent of the Laboratory library.",
      );
    for (const role of ["primary", "retention", "shadow"])
      if (!items.some((c) => c.role === role))
        throw AppError.invalid(
          "Supply separate primary, retention and shadow strata.",
        );
    const id = newId("panel"),
      digest = hash(items);
    await this.db.transaction(async () => {
      await this.db.run(
        "INSERT INTO evolution_panels VALUES(?,?,?,?,?,?,?::jsonb,?)",
        [id, t, u, label, category, digest, json(items), Date.now()],
      );
      await this.audit(t, u, "sealed", {
        id,
        category,
        digest,
        count: items.length,
      });
    });
    return { id };
  }
  async cases(t: string, u: string, s: Spec) {
    if (!s.panel) return development(s);
    const panel = await this.db.get<{ items: Case[]; hash: string }>(
      "SELECT items,hash FROM evolution_panels WHERE id=? AND tenant_id=? AND user_id=? AND category=?",
      [s.panel, t, u, s.category],
    );
    if (!panel || hash(panel.items) !== panel.hash)
      throw AppError.invalid("Missing or incompatible sealed panel.");
    return panel.items;
  }
  async environment(t: string, u: string) {
    const runtime = await runtimeStamp(this.ctx.engine);
    if (!runtime)
      throw AppError.unavailable("Install a local inference runtime first.");
    return {
      runtime,
      resources: await this.ctx.engine.resourceSettings(),
      cpu: os.cpus()[0]?.model,
      ram: os.totalmem(),
      node: process.version,
      platform: os.platform(),
      routing: await policy(this.ctx, t, u),
      protocol: "evolution-1",
      scorer: "lab-1",
      memory: false,
      research: false,
    };
  }
  async snapshot(
    t: string,
    u: string,
    s: Spec,
    p: Rules,
    ref: Ref,
    cases: Case[],
    label: string,
  ): Promise<Snapshot> {
    const target = await freeze(
      this.ctx,
      t,
      u,
      protocol.parse({
        profile: "custom",
        targets: [
          {
            label,
            mode: ref.agentId ? "system" : "raw",
            modelId: ref.agentId ? undefined : ref.modelId,
            agentId: ref.agentId,
            adapterId: ref.adapterId,
            maxTokens: s.maxTokens,
            contextLength: s.context,
            temperature: s.temperature,
          },
        ],
      }).targets[0]!,
    );
    const model = await this.ctx.models.require(target.modelId);
    if (model.id !== ref.modelId || !model.licenseVerified)
      throw AppError.invalid(
        "Review the selected model license or system binding.",
      );
    if (
      target.agentHash &&
      (target.config.memory === "agent" ||
        target.config.tools.some((x) => !["calculate", "time"].includes(x)))
    )
      throw AppError.invalid("Unsafe system workflow.");
    const lineage: Record<string, unknown>[] = [],
      seen = new Set<string>();
    let id = target.adapterId;
    if (id && p.scope !== "personal")
      throw AppError.forbidden(
        "Private adapters are restricted to personal competition.",
      );
    const gate = guard(
      cases.map((c) => ({ ...c.item, partition: "protected" as const })),
      hash(cases),
    );
    while (id) {
      if (seen.has(id) || seen.size >= 32)
        throw AppError.invalid("Invalid ancestry");
      seen.add(id);
      const r = await this.db.get<{
        id: string;
        configuration: string;
        metrics: string;
        adapter_sha256: string;
        dataset_id: string;
        sha256: string;
        manifest: { membership: { family: string }[] } | null;
      }>(
        `SELECT r.id,r.configuration,r.metrics,r.adapter_sha256,r.dataset_id,d.sha256,s.manifest FROM training_runs r JOIN training_datasets d ON r.dataset_id=d.id LEFT JOIN training_snapshots s ON s.dataset=d.id WHERE r.id=? AND r.tenant_id=? AND r.created_by=? AND r.base_model_id=? AND r.status IN ('trained','approved') AND NOT r.research_archived`,
        [id, t, u, model.id],
      );
      if (!r)
        throw AppError.forbidden("Missing or unauthorized training lineage.");
      const m = JSON.parse(r.metrics || "{}"),
        c = JSON.parse(r.configuration);
      const base = trainingBases.find(
        (b) => b.ggufCatalogId === model.catalogId,
      );
      if (
        !base ||
        !model.sha256 ||
        !compatible(m, base.revision, model.sha256, r.sha256)
      )
        throw AppError.invalid("Incomplete or incompatible training proof.");
      await this.ctx.training.evaluationModel(
        t,
        id,
        model.id,
        u,
        r.adapter_sha256,
      );
      const rows = await this.ctx.training.inspect(t, u, r.dataset_id);
      if (
        rows.some((x) =>
          [
            x.prompt,
            x.response,
            x.rejected ?? "",
            ...(x.history?.map((m) => m.content) ?? []),
          ].some((v) => gate.check(v)),
        ) ||
        r.manifest?.membership.some((x) =>
          cases.some(
            (c) => x.family === c.family || x.family === c.item.provenance,
          ),
        )
      )
        throw AppError.invalid(
          "Suspected assessment contamination. Quarantine and review lineage.",
        );
      lineage.push({
        id,
        config: c,
        dataset: r.dataset_id,
        digest: r.sha256,
        training: hash(m),
        method: m.method,
        revision: m.baseRevision,
        tokenizer: base.files.find((x) => x.name === "tokenizer.json")?.sha256,
        scale: (c.alpha ?? c.rank * 2) / c.rank,
        artifact: r.adapter_sha256,
      });
      id = c.parentId;
    }
    return {
      ref,
      target,
      lineage,
      artifact: hash([target.identity.sha256, target.adapterSha256 ?? null]),
      id: hash({ target: { ...target, label: "" }, lineage }),
    };
  }
  async get(t: string, u: string, id: string, lock = false) {
    const r = await this.db.get<Run>(
      "SELECT * FROM evolution_runs WHERE id=? AND tenant_id=? AND user_id=?" +
        (lock ? " FOR UPDATE" : ""),
      [id, t, u],
    );
    if (!r || hash(r.plan) !== r.hash)
      throw AppError.invalid(
        "Competition unavailable or fingerprint mismatch.",
      );
    return r;
  }
  async slot(key: string, lock = false) {
    return this.db.get<Slot>(
      "SELECT * FROM evolution_slots WHERE slot=?" +
        (lock ? " FOR UPDATE" : ""),
      [key],
    );
  }
  async generation(id: string) {
    const g = await this.db.get<Generation>(
      "SELECT * FROM evolution_generations WHERE id=?",
      [id],
    );
    if (!g) throw AppError.notFound("Generation");
    const r = await this.db.get<Run>(
      "SELECT * FROM evolution_runs WHERE id=?",
      [g.run],
    );
    if (
      !r ||
      hash(r.plan) !== r.hash ||
      g.slot !== r.slot ||
      g.artifact !== r.plan.arms[g.arm]?.artifact
    )
      throw AppError.invalid("Generation integrity failed");
    return { g, r, arm: r.plan.arms[g.arm]! };
  }
  async recheck(r: Run, index: number, cases: Case[] = []) {
    const { tenant_id: t, user_id: u, plan } = r,
      arm = plan.arms[index]!;
    await this.authorize(t, u, plan.rules);
    if (hash(await this.environment(t, u)) !== hash(plan.environment))
      throw AppError.conflict(
        "Hardware, runtime or routing policy changed. Reassess.",
      );
    const now = await this.snapshot(
      t,
      u,
      plan.spec,
      plan.rules,
      arm.ref,
      cases,
      arm.target.label,
    );
    if (arm.id !== now.id)
      throw AppError.conflict("Candidate identity changed.");
    return arm;
  }
  async observe(
    r: Run,
    arm: number,
    c: Case,
    index: number,
    trial: number,
    signal: AbortSignal,
  ): Promise<Measurement> {
    return measure(
      this.ctx,
      r.tenant_id,
      r.user_id,
      r.plan.protocol,
      r.plan.arms[arm]!.target,
      c.item,
      { target: arm, index, trial, attempt: 1 },
      signal,
    );
  }
  async probe(r: Run, arm: number) {
    const c = development({
      ...r.plan.spec,
      category: "general",
      cases: 4,
    })[0]!;
    const m = await this.observe(
      r,
      arm,
      {
        ...c,
        item: {
          ...c.item,
          prompt: "Return only the number 7.",
          method: "number",
          expected: "7",
          context: "",
          confidence: false,
        },
      },
      -1,
      0,
      AbortSignal.timeout(90000),
    );
    if (!m.answer.trim() || m.score === null || m.trace.finish === "length")
      throw AppError.unavailable("Inference health check failed: " + m.outcome);
    return {
      latency: m.latencyMs,
      hash: hash(m.answer),
      correct: m.score === 1,
    };
  }
}
