import type { Academy } from "../academy";
import { reload } from "../academy/factory";
import { grade } from "../academy/grade";
import { permitted, subject } from "../academy/plan";
import { limits } from "../automation/resources";
import { eligible } from "../learning/isolation";
import { profiles, type Scope } from "../learning/report";
import type { JobContext } from "../jobs";
import { AppError, newId } from "../shared";
import { trainingBases, type Training } from "./index";
import {
  build,
  variant,
  compatible,
  programSchema,
  type Program,
  type Source,
} from "./plan";
import { assess } from "./assessment";

type Row = {
  id: string;
  tenant_id: string;
  user_id: string;
  enabled: boolean;
  spec: Program;
  job: string;
  trials: number;
  note: string;
  due: number;
};
type Trial = {
  run: string;
  dataset_id: string;
  digest: string;
  trial: number;
  configuration: string;
  metrics: string | null;
  stage: string;
  status: string;
  error: string;
};
const json = JSON.stringify;
const automatic = (p: Program) => !["manual", "guided"].includes(p.mode);
export class Continuous {
  get db() {
    return this.a.db;
  }
  constructor(
    readonly a: Academy,
    readonly training: Training,
  ) {
    a.ctx.jobs.register("training.cycle", (j) => this.execute(j), {
      concurrency: 1,
      resumable: true,
    });
  }
  async auth(t: string, u: string) {
    const p = await this.a.auth([t, u, ""]);
    await this.a.ctx.automation.authorize(t, u, "training.manage");
    if (
      !p.export ||
      !eligible(
        p,
        (await this.a.ctx.memory.center.settings(t, u)).training,
        "",
        true,
      )
    )
      throw AppError.forbidden(
        "Enable personal training consent, synthetic study, corrections, review and export first.",
      );
    return p;
  }
  async studies(t: string, u: string) {
    return this.db.all<{ id: string; lab: string; n: number }>(
      `SELECT s.id,s.data->'plan'->>'lab' lab,count(*)::int n FROM academy_studies s JOIN academy_attempts a ON a.study=s.id WHERE s.tenant_id=? AND s.user_id=? AND s.scope='' AND s.data->'spec'->>'factory'='true' AND decision='approved' GROUP BY s.id ORDER BY s.updated DESC LIMIT 32`,
      [t, u],
    );
  }
  async preview(t: string, u: string, p: Program) {
    const policy = await this.auth(t, u),
      s: Scope = [t, u, ""],
      sources: Source[] = [];
    if (!permitted(policy, p.lab, p.objective))
      throw AppError.forbidden("Learning policy excludes this objective.");
    const gap =
      p.mode === "weakness"
        ? (await profiles(this.db, s, policy, {}, Date.now())).weaknesses.find(
            (x) =>
              x.supported &&
              x.population !== "academy" &&
              subject(x.capability + " " + x.domain) === p.lab,
          )?.id
        : undefined;
    const ids = p.studies.length
      ? p.studies
      : (await this.studies(t, u))
          .filter((x) => x.lab === p.lab || p.replay)
          .map((x) => x.id);
    for (const study of new Set(ids)) {
      const x = await this.a.get(s, study);
      const data = await this.a.export(s, study, 5),
        attempts = await this.a.attempts(x);
      for (const r of reload(data.jsonl, data.manifest.digest)) {
        const ordinal = Number(r.exercise.slice(study.length + 1)),
          attempt = attempts.find(
            (x) => x.ordinal === ordinal && x.decision === "approved",
          );
        if (
          !attempt ||
          attempt.data.exercise.prompt !== r.input ||
          attempt.data.exercise.key !== r.preferred
        )
          throw AppError.invalid("Review changed. Refresh the dataset.");
        const d = attempt.data;
        const teacher =
          p.distill &&
          d.grade.score === 1 &&
          d.sha &&
          (
            await grade(d.exercise, d.answer, {
              runtime: this.a.ctx.studioRuntimes,
              signal: AbortSignal.timeout(30000),
            })
          ).score === 1
            ? d.answer
            : undefined;
        sources.push({
          ...r,
          sourceFingerprint: attempt.fingerprint,
          study,
          ordinal,
          digest: data.manifest.digest,
          teacher,
          gap: x.data.plan.gap,
        });
      }
    }
    const result = build(p, sources, gap);
    return { ...result, hardware: await this.hardware(t, u, p) };
  }
  async hardware(t: string, u: string, p: Program) {
    const sample = this.a.runner.resources.sample(),
      model = await this.a.ctx.models.require(p.model),
      c = p.config;
    const base = trainingBases.find((m) => m.ggufCatalogId === model.catalogId);
    const night = p.mode === "scheduled",
      status = this.training.status();
    let reason = compatible(model.catalogId ?? "", c);
    if (!reason && (!model.licenseVerified || !model.sha256))
      reason = "Verify the model license and identity.";
    if (!reason && (!base || !this.training.baseReady(base.id)))
      reason = "Missing matching training weights";
    if (
      !reason &&
      !(c.device === "cuda" ? status.gpuRuntime : status.runtime).ready
    )
      reason = "Training runtime unavailable";
    const rules = await this.a.runner.settings(t, u);
    for (const r of rules) {
      const cap = limits(
        r,
        {
          data: {
            spec: { overnight: night, quotaMB: p.maxStorageMB },
            modelMs: 0,
          },
          id: "training",
          project_id: null,
          priority: 4,
        },
        Date.now(),
      );
      if (cap.waiting) reason ??= "Outside the authorized night window";
      if (sample.busy || sample.inference)
        reason ??= "Interactive inference has priority";
      if (
        sample.cpu > cap.cpu ||
        sample.freeMB < c.ramBudgetMb + 1536 ||
        sample.reservedMB + c.ramBudgetMb > cap.ramMB
      )
        reason ??= "Resource constrained. Waiting for CPU or RAM";
      if (sample.diskMB < p.maxStorageMB + 256 || cap.diskMB < p.maxStorageMB)
        reason ??= "Review storage quota";
      if (
        c.device === "cuda" &&
        (!sample.gpu ||
          sample.gpu.use > cap.gpu ||
          sample.gpu.free < c.vramBudgetMb + 2048 ||
          c.vramBudgetMb > r.vramMB)
      )
        reason ??= "Waiting for GPU telemetry or available VRAM";
    }
    return {
      reason,
      sample,
      window: rules[0]?.night,
      zone: rules[0]?.zone,
      base: base?.revision,
      sha: model.sha256,
    };
  }
  async enable(t: string, u: string, input: unknown, consent: boolean) {
    const p = programSchema.parse(input);
    if (!consent)
      throw AppError.forbidden("Explicit owner authorization is required.");
    await this.auth(t, u);
    const model = await this.a.ctx.models.require(p.model);
    const issue = compatible(model.catalogId ?? "", p.config);
    if (issue) throw AppError.invalid(issue);
    const id = newId("program"),
      now = Date.now();
    await this.db.run(
      "INSERT INTO training_programs(id,tenant_id,user_id,spec,enabled,due,updated,note) VALUES(?,?,?,?::jsonb,true,?,?,?)",
      [id, t, u, json(p), now, now, "Readiness queued"],
    );
    return { id };
  }
  async stop(t: string, u: string, id: string) {
    await this.db.run(
      "UPDATE training_programs SET enabled=false,note='Stopped by owner',updated=? WHERE id=? AND tenant_id=? AND user_id=?",
      [Date.now(), id, t, u],
    );
    const active = await this.db.get<{ id: string }>(
      "SELECT r.id FROM training_runs r JOIN training_trials x ON x.run=r.id WHERE x.program=? AND r.tenant_id=? AND r.created_by=? AND r.status IN ('running','queued')",
      [id, t, u],
    );
    if (active) await this.training.cancel(t, active.id, u);
  }
  async due(now = Date.now()) {
    await this.db.transaction(async () => {
      const row = await this.db.get<Row>(
        `SELECT * FROM training_programs p WHERE enabled AND lifecycle_permit(p.tenant_id,p.user_id,'training') AND due<=? AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.id=p.job AND j.status IN ('queued','running')) ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [now],
      );
      if (!row) return;
      const job = await this.a.ctx.jobs.enqueue(
        "training.cycle",
        "Review private training experiment",
        { id: row.id },
        { tenantId: row.tenant_id, createdBy: row.user_id },
      );
      await this.db.run("UPDATE training_programs SET job=?,due=? WHERE id=?", [
        job.id,
        now + 60000,
        row.id,
      ]);
    });
  }
  async execute(j: JobContext) {
    const row = await this.db.get<Row>(
      "SELECT * FROM training_programs WHERE id=? AND job=? AND tenant_id=? AND user_id=? AND enabled",
      [String(j.job.payload.id), j.job.id, j.job.tenantId, j.job.createdBy],
    );
    if (!row) return { skipped: true };
    const t = row.tenant_id,
      u = row.user_id,
      p = programSchema.parse(row.spec);
    const update = async (note: string, again = false, delay = 60000) => {
      await this.db.run(
        "UPDATE training_programs SET enabled=?::boolean,note=?,due=?,updated=? WHERE id=? AND job=? AND enabled",
        [
          String(again),
          note.slice(0, 400),
          Date.now() + delay,
          Date.now(),
          row.id,
          row.job,
        ],
      );
      return { note };
    };
    const trials = await this.db.all<Trial>(
      `SELECT x.*,r.metrics,r.status,r.error,r.configuration,r.dataset_id FROM training_trials x JOIN training_runs r ON r.id=x.run WHERE program=? ORDER BY trial DESC`,
      [row.id],
    );
    const last = trials[0];
    try {
      await this.auth(t, u);
      if (last && ["queued", "running"].includes(last.status))
        return update("Training in progress", true, 8000);
      if (
        last?.status === "trained" &&
        ["training", "inference validation pending"].includes(last.stage)
      ) {
        const resources = this.a.runner.resources.sample();
        if (resources.busy || resources.inference || resources.freeMB < 2304)
          return update(
            "Waiting for interactive inference or memory",
            true,
            15000,
          );
        const data = await this.training.inspect(t, u, last.dataset_id);
        await this.db.run(
          "UPDATE training_trials SET stage='inference validation pending' WHERE run=?",
          [last.run],
        );
        const result = await assess(
          this.a,
          this.training,
          t,
          u,
          p,
          last.run,
          JSON.parse(last.metrics!).validationDelta,
          AbortSignal.any([j.signal, AbortSignal.timeout(600000)]),
          data.map((r) => r.prompt),
        );
        await this.auth(t, u);
        await this.training.assertUsable(
          t,
          u,
          last.dataset_id,
          p.config.parentId,
        );
        await this.db.run(
          "UPDATE training_trials SET stage=?,evidence=?::jsonb WHERE run=?",
          [result.stage, json(result), last.run],
        );
        last.stage = result.stage;
      }
      if (last?.status === "failed")
        await this.db.run(
          "UPDATE training_trials SET stage='failed' WHERE run=?",
          [last.run],
        );
      if (last?.status === "cancelled")
        return update("Interrupted. Review the checkpoint before resuming.");
      if (trials.filter((x) => x.status === "failed").length >= p.maxFailures)
        return update(last?.error ?? "Failure budget exhausted");
      const scored = trials
        .filter((x) => x.metrics)
        .map((x) => ({
          value: JSON.parse(x.metrics!).adapterValidationLoss,
          config: JSON.parse(x.configuration),
        }));
      const winner = [...scored].sort((a, b) => a.value - b.value)[0];
      if (
        last &&
        (!automatic(p) ||
          trials.length >= p.maxTrials ||
          (scored.length > p.stagnation &&
            !scored.slice(0, p.stagnation).includes(winner!)))
      )
        return update(
          last.stage + " · experiment budget or stopping condition reached",
        );
      const remaining =
        p.maxSeconds -
        trials.reduce(
          (n, x) =>
            n +
            (x.metrics
              ? Math.ceil(JSON.parse(x.metrics).elapsedSeconds)
              : JSON.parse(x.configuration).timeoutSeconds),
          0,
        );
      if (remaining < 60) return update("Time budget exhausted");
      const hw = await this.hardware(t, u, p);
      if (hw.reason) return update(hw.reason, automatic(p), 15000);
      const preview = await this.preview(t, u, p);
      if (preview.hardware.reason)
        return update(preview.hardware.reason, automatic(p), 15000);
      if (preview.reason) return update(preview.reason, automatic(p));
      const { digest } = preview.manifest;
      if (p.mode !== "optimize" && trials.some((x) => x.digest === digest))
        return update("Waiting for new eligible evidence", true, 600000);
      if (last && p.mode === "optimize" && last.digest !== digest)
        return update(
          "Snapshot changed during optimization. Start a new comparison.",
        );
      const first = Math.ceil((p.maxTrials * 2) / 3);
      const finalists = trials
        .filter((x) => x.trial < first && x.metrics)
        .sort(
          (x, y) =>
            JSON.parse(x.metrics!).adapterValidationLoss -
            JSON.parse(y.metrics!).adapterValidationLoss,
        );
      const next = finalists[trials.length - first];
      const config = variant(
        p,
        trials.length,
        next ? JSON.parse(next.configuration) : winner?.config,
      );
      config.minimumTokens = p.minimumTokens;
      config.timeoutSeconds = Math.min(
        config.timeoutSeconds,
        remaining,
        p.mode === "scheduled"
          ? (hw.window?.modelSeconds ?? remaining)
          : remaining,
      );
      if (config.timeoutSeconds < 60)
        return update("Night training allowance below one minute");
      const peak = trainingBases.findIndex((m) => m.revision === hw.base);
      const reserved = [12, 22, 48][peak]! * config.rank;
      if (
        reserved +
          trials.reduce(
            (v, x) =>
              v +
              (x.metrics
                ? (JSON.parse(x.metrics).adapterBytes * 10) / 1048576
                : reserved),
            0,
          ) >
        p.maxStorageMB
      )
        return update("Trial exceeds storage allowance");
      await this.db.transaction(async () => {
        for (const r of preview.manifest.membership) {
          if (
            !(await this.db.get(
              "SELECT 1 FROM academy_attempts WHERE study=? AND ordinal=? AND fingerprint=? AND decision='approved' FOR SHARE",
              [r.study, r.ordinal, r.sourceFingerprint],
            ))
          )
            throw Error("Approval changed");
        }
        await this.auth(t, u);
        if (
          !(await this.db.get(
            "SELECT id FROM training_programs WHERE id=? AND job=? AND enabled AND trials=? FOR UPDATE",
            [row.id, row.job, trials.length],
          ))
        )
          throw Error("Authorization changed");
        // Recheck the actual remaining allowance while holding the owner's policy lock.
        const policy = await this.db.get<{
          settings: { mode: string; manage: string[]; trainingMinutes: number };
        }>(
          "SELECT settings FROM lifecycle_policy WHERE tenant_id=? AND user_id=? FOR UPDATE",
          [t, u],
        );
        if (
          policy &&
          policy.settings.mode !== "manual" &&
          policy.settings.manage.includes("training")
        ) {
          if (
            !(await this.db.get(
              "SELECT 1 WHERE lifecycle_permit(?,?,'training')",
              [t, u],
            ))
          )
            throw Error("Training authorization changed");
          const spent = await this.db.get<{ seconds: number }>(
            "SELECT coalesce(sum(CASE WHEN status IN ('running','queued') THEN (configuration::jsonb->>'timeoutSeconds')::int ELSE ceil((nullif(metrics,'')::jsonb->>'elapsedSeconds')::float) END),0) seconds FROM training_runs WHERE tenant_id=? AND created_by=? AND updated_at>=?",
            [t, u, new Date(Date.now() - 86400000).toISOString()],
          );
          config.timeoutSeconds = Math.min(
            config.timeoutSeconds,
            policy.settings.trainingMinutes * 60 - spent!.seconds,
          );
          if (config.timeoutSeconds < 60)
            throw Error("Insufficient daily training budget");
        }
        const data = await this.training.addDataset(
          t,
          u,
          p.objective,
          preview.rows.map((r) => json(r)).join("\n"),
          true,
        );
        await this.db.run(
          "INSERT INTO training_snapshots(dataset,manifest) VALUES(?,?::jsonb)",
          [data.id, json(preview.manifest)],
        );
        for (const r of preview.manifest.membership)
          await this.db.run("INSERT INTO training_lineage VALUES(?,?,?,?)", [
            data.id,
            r.study,
            r.ordinal,
            r.fingerprint,
          ]);
        const run = await this.training.create(t, u, {
          name: p.objective,
          datasetId: data.id,
          baseModelId: p.model,
          configuration: config,
        });
        await this.db.run(
          "INSERT INTO training_trials VALUES(?,?,?,?,'training',NULL)",
          [run.id, row.id, digest, trials.length],
        );
        await this.db.run(
          "UPDATE training_programs SET trials=trials+1 WHERE id=?",
          [row.id],
        );
      });
      return update("Snapshot verified. Training queued", true, 5000);
    } catch (e) {
      const msg = (e as Error).message;
      await update(msg, false);
      throw e;
    }
  }
  async board(t: string, u: string) {
    const sample = this.a.runner.resources.sample(),
      rules = (await this.a.runner.settings(t, u))[0];
    const storage = await this.training.storage(t, u);
    const imports = await this.db.all(
      "SELECT id,at,bytes,manifest FROM training_imports WHERE tenant_id=? AND user_id=? ORDER BY at DESC LIMIT 100",
      [t, u],
    );
    return {
      storage,
      imports,
      sample,
      night: rules?.night,
      zone: rules?.zone,
      studies: await this.studies(t, u),
      programs: await this.db.all<Row>(
        "SELECT * FROM training_programs WHERE tenant_id=? AND user_id=? ORDER BY updated DESC LIMIT 50",
        [t, u],
      ),
      trials: await this.db.all(
        "SELECT x.*,s.manifest,s.blocked FROM training_trials x JOIN training_runs r ON r.id=x.run JOIN training_snapshots s ON s.dataset=r.dataset_id WHERE r.tenant_id=? AND r.created_by=? ORDER BY r.created_at DESC LIMIT 100",
        [t, u],
      ),
    };
  }
}
