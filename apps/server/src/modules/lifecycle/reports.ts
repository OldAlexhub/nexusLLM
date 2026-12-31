import { statfs, stat, readdir, lstat, unlink } from "node:fs/promises";
import { join } from "node:path";
import os from "node:os";
import { State, json, type Owner } from "./state";
import { remedy, local } from "./plan";
import { AppError } from "../shared";
import { trainingBases } from "../training";
export const day = 86400000;
export type Period = "daily" | "weekly" | "monthly" | "quarterly" | "annual";
export function periodLabel(period: Period, now: number, zone: string) {
  const d = local(now, zone),
    date = new Date(d.day);
  if (period === "annual") return d.day.slice(0, 4);
  if (period === "quarterly")
    return d.day.slice(0, 4) + "-Q" + (1 + Math.floor(date.getUTCMonth() / 3));
  if (period === "monthly") return d.day.slice(0, 7);
  if (period === "weekly")
    return new Date(+date - ((d.weekday + 6) % 7) * day)
      .toISOString()
      .slice(0, 10);
  return d.day;
}
export async function disk(path: string) {
  const d = await statfs(path);
  return Math.floor((d.bavail * d.bsize) / 1048576);
}
export async function usage(
  path: string,
  depth = 0,
  budget = { left: 10000, partial: false },
) {
  const groups: Record<string, number> = Object.create(null);
  async function scan(path: string, group: string, n: number) {
    if (n > 16) {
      budget.partial = true;
      return;
    }
    try {
      for (const x of await readdir(path, { withFileTypes: true })) {
        if (--budget.left < 0) {
          budget.partial = true;
          return;
        }
        if (x.isSymbolicLink()) continue;
        const file = join(path, x.name),
          k = n ? group : x.isDirectory() ? x.name : "other";
        if (x.isDirectory()) await scan(file, k, n + 1);
        else if (x.isFile()) {
          const type = /checkpoint/i.test(x.name)
            ? "checkpoints"
            : /adapter/i.test(x.name)
              ? "adapters"
              : k;
          groups[type] = (groups[type] ?? 0) + (await stat(file)).size;
        }
      }
    } catch {
      budget.partial = true;
    }
  }
  await scan(path, "other", depth);
  return {
    groups,
    partial: budget.partial,
    total: Object.values(groups).reduce((a, b) => a + b, 0),
  };
}
export class Reports extends State {
  async briefing(t: string, u: string) {
    return (
      await this.db.get<{ report: unknown }>(
        "SELECT report FROM lifecycle_reports r JOIN users u ON r.user_id=u.id WHERE tenant_id=? AND user_id=? AND u.platform_role='owner' AND u.status='active' AND period='daily' ORDER BY at DESC LIMIT 1",
        [t, u],
      )
    )?.report;
  }
  async inventory(t: string, u: string) {
    await this.owner(t, u);
    const c = this.ctx.config,
      p = (await this.current(t, u)).settings;
    const [data, models, runtime] = await Promise.all([
      usage(c.dataDir),
      usage(c.modelsDir),
      usage(c.runtimeDir),
    ]);
    const db = await this.db.all<{ name: string; bytes: number }>(
      "SELECT relname name,pg_total_relation_size(relid) bytes FROM pg_stat_user_tables WHERE schemaname=current_schema() ORDER BY bytes DESC",
    );
    const measured =
      data.total +
      models.total +
      runtime.total +
      db.reduce((s, x) => s + x.bytes, 0);
    const partial = data.partial || models.partial || runtime.partial;
    return {
      data,
      models,
      runtime,
      db: db.slice(0, 20),
      measured,
      partial,
      over: !!p.quotaMB && (partial || measured > p.quotaMB * 1048576),
      quotaMB: p.quotaMB,
    };
  }
  async cleanup(o: Owner, now: number, apply = false) {
    await this.owner(o.tenant_id, o.user_id);
    const dir = join(this.ctx.config.dataDir, "lifecycle-scratch");
    let count = 0,
      bytes = 0;
    if ((await lstat(dir).catch(() => null))?.isDirectory()) {
      for (const name of await readdir(dir)) {
        if (!/^scratch_[a-z0-9]+\.tmp$/.test(name)) continue;
        const path = join(dir, name),
          info = await lstat(path);
        if (!info.isFile() || info.mtimeMs > now - day * o.settings.keepDays)
          continue;
        if (apply) {
          if (
            (await this.current(o.tenant_id, o.user_id)).revision !==
              o.revision ||
            !(await this.db.get("SELECT 1 WHERE lifecycle_open('maintenance')"))
          )
            throw AppError.conflict("Maintenance policy changed.");
          await unlink(path);
        }
        count++;
        bytes += info.size;
      }
    }
    if (apply)
      await this.log(o, "scratch cleanup", "completed", { count, bytes });
    return { count, bytes, apply };
  }
  async totals(t: string, u: string, start: number, end: number) {
    const q = [t, u, start, end];
    const tasks = await this.db.all<{ status: string; n: number }>(
      "SELECT status,count(*)::int n FROM assignments WHERE tenant_id=? AND user_id=? AND updated_at BETWEEN ? AND ? GROUP BY status",
      q,
    );
    const practice = await this.db.all(
      "SELECT a.decision,count(*)::int n FROM academy_attempts a JOIN academy_studies s ON s.id=a.study WHERE s.tenant_id=? AND s.user_id=? AND a.at BETWEEN ? AND ? GROUP BY a.decision",
      q,
    );
    const experience = await this.db.all(
      "SELECT outcome,count(*)::int n FROM experiences WHERE tenant_id=? AND user_id=? AND at BETWEEN ? AND ? GROUP BY outcome",
      q,
    );
    const training = await this.db.get(
      `SELECT count(*)::int runs,count(*) FILTER(WHERE status='failed')::int failures,
 count(*) FILTER(WHERE m->>'frozenUnchanged'='true' AND (m->>'deltaNorm')::float>0)::int updates,
 max(updated_at) FILTER(WHERE m->>'frozenUnchanged'='true' AND (m->>'deltaNorm')::float>0) last_artifact_update,
 sum(jsonb_array_length(m->'history')) steps,sum((m->>'elapsedSeconds')::float) seconds,
 sum((m->>'adapterBytes')::bigint) bytes
 FROM (SELECT status,updated_at,nullif(metrics,'')::jsonb m FROM training_runs WHERE tenant_id=? AND created_by=? AND extract(epoch FROM updated_at::timestamptz)*1000 BETWEEN ? AND ?) r`,
      q,
    );
    const competitions = await this.db.all<{
      id: string;
      category: string;
      state: string;
      delta: number | null;
      retention: number | null;
    }>(
      `SELECT id,plan->'spec'->>'category' category,plan->'spec'->>'foundation' foundation,plan->'environment'->>'cpu' cpu,plan->>'panelHash' panel,state,updated,
 (report#>>'{candidates,0,against,0,main,effect}')::float delta,
 (report#>>'{candidates,0,against,0,retention,effect}')::float retention,
 report#>>'{candidates,0,against,0,main,finding}' finding,
 (report#>>'{candidates,0,against,0,main,lower}')::float lower,
 (report#>>'{candidates,0,against,0,main,upper}')::float upper,
 (report#>>'{candidates,0,against,0,main,n}')::int pairs,
 (report#>>'{candidates,0,against,0,main,before}')::float baseline,
 (report#>>'{candidates,0,against,0,main,after}')::float challenger,
 report->'recommendation' recommendation FROM evolution_runs WHERE tenant_id=? AND user_id=? AND updated BETWEEN ? AND ? ORDER BY updated DESC LIMIT 100`,
      q,
    );
    const events = await this.db.all(
      "SELECT kind,count(*)::int n FROM evolution_events WHERE tenant_id=? AND user_id=? AND at BETWEEN ? AND ? GROUP BY kind",
      q,
    );
    const weakness = await this.db.get<{
      report: {
        weaknesses: {
          cause: string;
          capability: string;
          id: string;
          ci: number[];
          ratio: number;
          n: number;
          trend: number;
          modelGap: boolean;
          score: number;
          state: string;
          supported: boolean;
          remediation: string[];
        }[];
        active: string[];
      };
    }>(
      "SELECT report FROM learning_reports WHERE tenant_id=? AND user_id=? AND scope='' AND at BETWEEN ? AND ? ORDER BY id DESC LIMIT 1",
      q,
    );
    const causes =
      weakness?.report.weaknesses?.slice(0, 8).map((x) => ({
        capability: x.capability,
        cause: x.cause,
        reference: x.id,
        observations: x.n,
        failureRate: x.ratio,
        interval: x.ci,
        trend: x.trend,
        state: x.state,
        supported: x.supported,
        modelGap: x.modelGap,
        priority: x.score,
        alternatives: x.remediation,
        recommendation: remedy(
          x.cause,
          competitions.filter(
            (c) => c.state === "rejected" && c.category === x.capability,
          ).length,
        ),
      })) ?? [];
    const resources = await this.db.get(
      "SELECT count(*)::int samples,max((sample->>'cpu')::float) peak_cpu,min((sample->>'freeMB')::int) minimum_free_mb,min((sample->>'diskMB')::int) minimum_disk_mb FROM lifecycle_health WHERE at BETWEEN ? AND ?",
      [start, end],
    );
    const trend = await this.db.all(
      `WITH measurements AS (
 SELECT updated_at at,'assignments' kind,1 n FROM assignments WHERE tenant_id=? AND user_id=? AND status='completed'
 UNION ALL SELECT a.at,'practice',1 FROM academy_attempts a JOIN academy_studies s ON s.id=a.study WHERE s.tenant_id=? AND s.user_id=?
 UNION ALL SELECT (extract(epoch FROM created_at::timestamptz)*1000)::bigint,'examples',train_examples FROM training_datasets WHERE tenant_id=? AND created_by=?
 UNION ALL SELECT at,kind,1 FROM evolution_events WHERE tenant_id=? AND user_id=? AND (kind LIKE '%rollback%' OR kind LIKE '%promot%')
 ) SELECT to_char(to_timestamp(at/1000.0) AT TIME ZONE 'UTC','YYYY-MM-DD') AS "day",kind,sum(n)::int n FROM measurements WHERE at BETWEEN ? AND ? GROUP BY 1,2 ORDER BY 1 DESC LIMIT 500`,
      [t, u, t, u, t, u, t, u, start, end],
    );
    const deliveries = await this.db.get(
      "SELECT count(*)::int total FROM assignment_artifacts a JOIN assignments x ON x.id=a.task_id WHERE x.tenant_id=? AND x.user_id=? AND a.created_at BETWEEN ? AND ?",
      q,
    );
    const studies = await this.db.all(
      "SELECT id,status,data->'plan'->>'lab' subject,data->>'used' elapsed_ms FROM academy_studies WHERE tenant_id=? AND user_id=? AND updated BETWEEN ? AND ? ORDER BY updated DESC LIMIT 40",
      q,
    );
    return {
      start,
      end,
      trend,
      tasks,
      deliveries,
      studies,
      practice,
      experience,
      training,
      competitions,
      events,
      resources,
      causes,
      interpretation:
        "Observed records updated in this period. First challenger versus its own reference. Different panels and workloads are not directly comparable.",
    };
  }
  async report(o: Owner, period: Period, now: number, manual = false) {
    const { tenant_id: t, user_id: u } = o,
      label =
        periodLabel(period, now, o.settings.zone) + (manual ? "-" + now : "");
    if (
      await this.db.get(
        "SELECT 1 FROM lifecycle_reports WHERE tenant_id=? AND user_id=? AND period=? AND label=?",
        [t, u, period, label],
      )
    )
      return;
    const days = {
      daily: 1,
      weekly: 7,
      monthly: 30,
      quarterly: 90,
      annual: 365,
    }[period];
    const summary = await this.totals(t, u, now - days * day, now);
    const work = await this.db.all(
      "SELECT id,status,next_at,deadline FROM assignments WHERE tenant_id=? AND user_id=? AND (next_at IS NOT NULL OR status LIKE '%approval%') ORDER BY next_at LIMIT 20",
      [t, u],
    );
    const review = await this.db.all(
      "SELECT at,activity,status,correlation FROM lifecycle_log WHERE tenant_id=? AND user_id=? AND at BETWEEN ? AND ? AND status IN ('failed','blocked','stopped','completed','submitted') ORDER BY at DESC LIMIT 40",
      [t, u, summary.start, now],
    );
    const result = { period, label, summary, work, review };
    await this.db.run(
      "INSERT INTO lifecycle_reports VALUES(?,?,?,?,?,?::jsonb) ON CONFLICT DO NOTHING",
      [t, u, period, label, now, json(result)],
    );
    return result;
  }
  async sample(now = Date.now()) {
    const sample = this.ctx.assignments.resources.sample();
    const db = await this.db.get<{ bytes: number }>(
      "SELECT pg_database_size(current_database()) bytes",
    );
    return {
      ...sample,
      diskMB: await disk(this.ctx.config.dataDir),
      dbBytes: db?.bytes,
      uptime: Math.floor(process.uptime()),
      rss: process.memoryUsage().rss,
      at: now,
    };
  }
  async board(
    t: string,
    u: string,
    start = Date.now() - 7 * day,
    end = Date.now(),
  ) {
    await this.owner(t, u);
    if (start < 0 || end < start)
      throw AppError.invalid("Invalid reporting interval");
    const current = await this.current(t, u),
      controls = await this.controls(),
      q = [t, u];
    const sample = await this.sample(),
      p = current.settings;
    const models = (await this.ctx.models.list()).map((m) => ({
      id: m.id,
      name: m.name,
      kind: m.kind,
      enabled: m.enabled,
      license: m.licenseVerified,
      training: trainingBases.some((b) => b.ggufCatalogId === m.catalogId),
      catalog: m.catalogId,
    }));
    const workers = this.ctx.engine.pool.status().map((w) => ({
      id: w.id,
      model: w.modelId,
      state: w.state,
      queued: w.queued,
      inflight: w.inflight,
      bytes: w.estimateBytes,
    }));
    const jobs = await this.db.all<{
      id: string;
      type: string;
      status: string;
      heartbeat_at: string;
    }>(
      "SELECT id,type,status,created_at,started_at,heartbeat_at,attempts,progress::jsonb->>'percent' percent FROM jobs WHERE tenant_id=? AND created_by=? AND status IN ('queued','running','failed') ORDER BY (status='failed'),created_at DESC LIMIT 80",
      q,
    );
    const tasks = await this.db.all(
      "SELECT id,status,project_id,next_at,priority,deadline,updated_at,data->>'stage' stage,(data->>'revision')::int revision, data->>'started' started FROM assignments WHERE tenant_id=? AND user_id=? AND status NOT IN ('archived','completed','cancelled') ORDER BY updated_at DESC LIMIT 40",
      q,
    );
    const campaigns = await this.db.all(
      "SELECT id,scope,coalesce((spec->>'allocationVersion')::int,0) version,(spec->>'boostUntil')::bigint boost_until,CASE WHEN state='active' THEN 100.0::float*spent/NULLIF(sum(spent) FILTER(WHERE state='active') OVER (),0)::float END actual,spec->'study'->>'request' objective,spec->>'priority' priority,spec->>'minimum' minimum,spec->>'maximum' maximum,spec->>'target' target,state,due,cycles,spent,study,program,note FROM lifecycle_campaigns WHERE tenant_id=? AND user_id=? ORDER BY at DESC LIMIT 60",
      q,
    );
    const log = await this.db.all(
      "SELECT id,scope,at,revision,activity,correlation,status,detail FROM lifecycle_log WHERE tenant_id=? AND user_id=? ORDER BY id DESC LIMIT 80",
      q,
    );
    const failures = await this.db.all(
      "SELECT id,kind,tries,error FROM lifecycle_events WHERE tenant_id=? AND user_id=? AND state='failed' LIMIT 20",
      q,
    );
    const reports = await this.db.all(
      "SELECT period,label,at,report FROM lifecycle_reports WHERE tenant_id=? AND user_id=? ORDER BY at DESC LIMIT 12",
      q,
    );
    const programs = await this.db.all(
      "SELECT id,note,trials,enabled,due,spec->>'objective' objective FROM training_programs WHERE tenant_id=? AND user_id=? ORDER BY updated DESC LIMIT 50",
      q,
    );
    const lineage = await this.db.all(
      `SELECT d.id,d.created_at,d.train_examples,d.validation_examples,s.blocked,r.id adapter,r.status,r.research_archived,r.configuration::jsonb->>'method' method,r.updated_at,
 nullif(r.metrics,'')::jsonb->>'deltaNorm' delta,nullif(r.metrics,'')::jsonb->>'adapterValidationLoss' loss,
 (SELECT array_agg(DISTINCT study) FROM training_lineage WHERE dataset=d.id) sources FROM training_datasets d LEFT JOIN training_snapshots s ON d.id=s.dataset LEFT JOIN training_runs r ON r.dataset_id=d.id WHERE d.tenant_id=? AND d.created_by=? ORDER BY d.created_at DESC LIMIT 60`,
      q,
    );
    const privacy = {
      scopes: await this.db.all(
        "SELECT scope,policy->'enabled' enabled,policy->'conversation' conversation,policy->'corrections' corrections,policy->'synthetic' synthetic,policy->'export' export,policy->'retention' days FROM learning_settings WHERE tenant_id=? AND user_id=? ORDER BY scope LIMIT 100",
        q,
      ),
      memoryTraining: (await this.ctx.memory.center.settings(t, u)).training,
      collected: await this.db.all(
        "SELECT scope,count(*)::int n,max(at) latest FROM experiences WHERE tenant_id=? AND user_id=? GROUP BY scope ORDER BY latest DESC LIMIT 100",
        q,
      ),
      lineage: await this.db.all(
        "SELECT d.id dataset,l.study,count(*)::int examples,s.blocked FROM training_datasets d JOIN training_lineage l ON l.dataset=d.id JOIN training_snapshots s ON s.dataset=d.id WHERE d.tenant_id=? AND d.created_by=? GROUP BY d.id,l.study,s.blocked ORDER BY d.id DESC LIMIT 100",
        q,
      ),
      queue: await this.db.all(
        "SELECT state,count(*)::int n FROM lifecycle_events WHERE tenant_id=? AND user_id=? GROUP BY state",
        q,
      ),
    };
    const slots = await this.db.all(
      "SELECT * FROM evolution_slots WHERE tenant_id=? AND user_id=? ORDER BY since DESC",
      q,
    );
    const generations = await this.db.all(
      "SELECT g.id,g.run,g.at,g.parent,g.method,r.state,r.plan->'spec'->>'category' category FROM evolution_generations g JOIN evolution_runs r ON r.id=g.run WHERE r.tenant_id=? AND r.user_id=? ORDER BY g.at DESC LIMIT 60",
      q,
    );
    const backups = await this.db.all(
      "SELECT * FROM lifecycle_backups WHERE tenant_id=? AND user_id=? ORDER BY at DESC LIMIT 20",
      q,
    );
    const summary = await this.totals(t, u, start, end);
    const health = await this.db.all(
      "SELECT at,sample FROM lifecycle_health ORDER BY at DESC LIMIT 60",
    );
    const alerts: string[] = [];
    const training = this.ctx.training.status();
    const diagnostics = {
      cpu: training.runtime.ready,
      gpu: training.gpuRuntime.ready,
      bases: training.bases.map(
        ({
          id,
          name,
          ggufCatalogId,
          supportedDevices,
          minimumVramMb,
          minimumCpuRamMb,
          ready,
        }) => ({
          id,
          name,
          ggufCatalogId,
          supportedDevices,
          minimumVramMb,
          minimumCpuRamMb,
          ready,
        }),
      ),
    };
    if (
      p.manage.includes("training") &&
      (!training.bases.some((b) => b.ready) ||
        (!training.runtime.ready && !training.gpuRuntime.ready))
    )
      alerts.push(
        "Training assets incomplete. Check runtimes and matching weights in Training Center.",
      );
    if ((backups[0] as { state: string } | undefined)?.state === "failed")
      alerts.push(
        "Latest backup failed. Check local tools and destination capacity.",
      );
    if (p.manage.includes("backup") && !process.env.NXLLM_BACKUP_KEY)
      alerts.push("Backups require a local directory and separate key.");
    if (tasks.some((x: any) => /approval|failed|blocked/.test(x.status)))
      alerts.push("Review outstanding assignments in Task Center.");
    if (controls.until_training > Date.now())
      alerts.push(
        "Training paused until " +
          new Date(controls.until_training).toISOString(),
      );

    if (controls.stops.length)
      alerts.push("Stopped by owner · " + controls.stops.join(", "));
    if (sample.diskMB < p.diskMB)
      alerts.push(
        "Storage below policy reserve. Free space before starting optional work.",
      );
    if (sample.freeMB < p.ramMB)
      alerts.push("Low free memory. Heavy activities will wait.");
    if (
      jobs.some(
        (x) =>
          x.status === "running" &&
          Date.parse(x.heartbeat_at) < Date.now() - 90000,
      )
    )
      alerts.push("Stale worker heartbeat. Check Jobs before retrying.");
    if (jobs.some((x) => x.status === "failed"))
      alerts.push("Review failed jobs before repeating work.");
    if (failures.length) alerts.push("Review undelivered lifecycle events.");
    if (!models.some((m) => m.enabled && m.kind === "chat"))
      alerts.push("Select an enabled chat model in Model Manager.");
    if (
      summary.competitions.some(
        (x) => x.state === "qualified" || x.state === "ready",
      )
    )
      alerts.push("Review qualified candidates in Evolution Center.");
    if (summary.competitions.filter((x) => x.state === "rejected").length >= 2)
      alerts.push(
        "Repeated rejection. Review evidence before further training.",
      );
    return {
      diagnostics,
      privacy,
      current,
      controls,
      sample,
      alerts,
      models,
      workers,
      jobs,
      tasks,
      campaigns,
      log,
      failures,
      reports,
      programs,
      lineage,
      slots,
      generations,
      backups,
      summary,
      health,
      defaultModel: (await this.ctx.models.defaultModel("chat"))?.id,
      learning: await this.ctx.learning.briefing(t, u),
      environment: {
        os: os.platform(),
        cpu: os.cpus()[0]?.model,
        threads: os.availableParallelism(),
        ramMB: Math.floor(os.totalmem() / 1048576),
        node: process.version,
      },
      backupConfigured:
        !!process.env.NXLLM_BACKUP_DIR && !!process.env.NXLLM_BACKUP_KEY,
    };
  }
}
