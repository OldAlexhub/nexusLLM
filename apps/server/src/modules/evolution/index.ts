import { z } from "zod";
import { newId, AppError } from "../shared";
import { Rollout, nextStage } from "./rollout";
import {
  auto,
  bucket,
  spec,
  categories,
  fingerprint as hash,
  templates,
} from "./policy";
import { slotKey, json, type Context, type Slot, type Run } from "./registry";
import type { Ticket } from "./recovery";
import { monitoring } from "./monitor";
import { planSize } from "./stats";

export const schedule = z
  .object({
    cadence: z.enum(["training", "daily", "weekly", "monthly", "custom"]),
    hours: z.number().int().min(1).max(8760).default(24),
    comparison: spec,
  })
  .strict();
type Schedule = z.infer<typeof schedule>;
export function nextDue(s: Schedule, now: number) {
  const d = new Date(now);
  if (s.cadence === "monthly") {
    const day = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + 2, 0);
    d.setUTCDate(Math.min(day, d.getUTCDate()));
    return +d;
  }
  return (
    now +
    { training: 1, daily: 24, weekly: 168, custom: s.hours }[s.cadence] *
      3600000
  );
}
type Request = {
  tenantId: string;
  userId: string;
  conversationId?: string;
  agentId?: string | null;
  labels: string[];
  query: string;
  allowed: string[];
  fast: boolean;
};
export function interests(r: Pick<Request, "labels" | "query" | "fast">) {
  const set = new Set(r.labels);
  for (const x of [
    "python",
    "javascript",
    "english",
    "multilingual",
    "business",
    "transportation",
    "logic",
    "data",
  ])
    if (new RegExp("\\b" + x + "\\b", "i").test(r.query)) set.add(x);
  if (set.has("automation")) set.add("autonomy");
  if (set.has("review")) set.add("coding");
  if (set.has("browser") || set.has("file")) set.add("tools");
  return [
    ...new Set([
      ...Array.from(set).reverse(),
      ...(r.fast ? ["efficiency"] : []),
      "general",
    ]),
  ];
}
export class Evolution extends Rollout {
  private last = 0;
  constructor(ctx: Context) {
    super(ctx);
    ctx.jobs.register(
      "evolution.govern",
      async (j) => {
        const t = j.job.tenantId!,
          u = j.job.createdBy!,
          r = await this.get(t, u, String(j.job.payload.id));
        if (r.state !== j.job.payload.state) return { stale: true };
        await this.valid(r, true);
        if (r.state === "qualified")
          await this.review(
            t,
            u,
            r.id,
            "shadow",
            "Authorized automatic replay",
            true,
          );
        if (r.state === "ready") await this.activate(t, u, r.id, true);
        if (r.state === "canary")
          await this.advance(t, u, r.slot, Number(j.job.payload.version), true);
        return { reviewed: r.id };
      },
      { concurrency: 1, resumable: true },
    );
  }
  async choose(req: Request): Promise<Ticket | undefined> {
    const { tenantId: t, userId: u, agentId, conversationId } = req;
    const slots = await this.db.all<Slot>(
      "SELECT * FROM evolution_slots WHERE generation IS NOT NULL AND state IN ('stable','canary') AND (scope='installation' OR (tenant_id=? AND (scope='organization' OR user_id=?)))",
      [t, u],
    );
    if (!slots.length) return;
    const project = agentId
      ? await this.db.get<{ id: string }>(
          "SELECT id FROM projects WHERE tenant_id=? AND user_id=? AND agent_id=?",
          [t, u, agentId],
        )
      : undefined;
    const scopes = [
      ...(project ? ["project:" + project.id] : []),
      ...(agentId ? [] : ["personal"]),
      "organization",
      "installation",
    ];
    for (const category of interests(req))
      for (const scope of scopes) {
        const s = slots.find((x) => x.slot === slotKey(t, u, scope, category));
        if (!s?.generation) continue;
        try {
          await this.owner(s.tenant_id, s.user_id);
          const active = await this.generation(s.generation);
          if (!["active", "canary"].includes(active.r.state)) continue;
          const conversation = hash([t, u, conversationId ?? newId("request")]);
          let gen =
            bucket(s.slot, conversation) < s.stage
              ? s.generation
              : active.g.parent;
          if (conversationId) {
            gen = await this.db.transaction(async () => {
              const current = await this.slot(s.slot, true);
              if (current?.version !== s.version) return null;
              await this.db.run(
                "INSERT INTO evolution_bindings VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
                [s.slot, conversation, gen, Date.now()],
              );
              return (await this.db.get<{ generation: string | null }>(
                "SELECT generation FROM evolution_bindings WHERE slot=? AND conversation=?",
                [s.slot, conversation],
              ))!.generation;
            });
          }
          if (!gen) return;
          const { r, g, arm } =
            gen === s.generation ? active : await this.generation(gen);
          if (
            g.slot !== s.slot ||
            !["historical", "canary", "active"].includes(r.state) ||
            !req.allowed.includes(arm.ref.modelId)
          )
            continue;
          if (
            arm.ref.adapterId &&
            (scope !== "personal" ||
              u !== s.user_id ||
              t !== s.tenant_id ||
              !arm.target.adapterSha256)
          )
            continue;
          const m = await this.ctx.models.require(arm.ref.modelId);
          if (!m.licenseVerified || m.sha256 !== arm.target.identity.sha256)
            throw Error("Invalid champion");
          if ((await this.slot(s.slot))?.version !== s.version) return;
          return {
            slot: s.slot,
            generation: gen,
            version: s.version,
            stage: s.stage,
            category,
            ref: arm.ref,
            sha: arm.target.adapterSha256,
            owner: s.user_id,
          };
        } catch {
          await this.rollback(
            s.slot,
            s.version,
            "Authorization or identity changed",
          ).catch(() => {});
        }
      }
  }
  async record(
    t: string,
    u: string,
    key: string,
    version: number,
    request: string,
    passed: boolean,
    source: string,
  ) {
    await this.owner(t, u);
    const s = await this.slot(key);
    if (
      s?.version !== version ||
      s.tenant_id !== t ||
      s.user_id !== u ||
      !s.generation
    )
      throw AppError.conflict("Stale observation");
    const { arm } = await this.generation(s.generation);
    if (
      !(await this.db.get(
        "SELECT 1 FROM evolution_health WHERE generation=? AND stage=? AND request=? AND kind='complete'",
        [s.generation, s.stage, request],
      ))
    )
      throw AppError.invalid("Select a completed route in this stage.");
    if (
      await this.db.get(
        "SELECT 1 FROM evolution_health WHERE generation=? AND request=?",
        [s.generation, "verified-" + request],
      )
    )
      throw AppError.conflict("This route was already verified.");
    await this.audit(
      t,
      u,
      "verified outcome",
      { request, source, passed },
      undefined,
      s.generation,
    );
    await this.health(
      { ...s, generation: s.generation, owner: u, ref: arm.ref },
      "verified-" + request,
      passed ? "pass" : "wrong",
      0,
    );
  }
  async schedule(t: string, u: string, value: unknown, at: number) {
    await this.owner(t, u);
    const s = schedule.parse(value),
      id = newId("sched");
    await this.db.run(
      "INSERT INTO evolution_schedules VALUES(?,?,?,?::jsonb,?,NULL,true,'Scheduled')",
      [id, t, u, json(s), at],
    );
    await this.audit(t, u, "scheduled", { id, at, cadence: s.cadence });
    return { id };
  }
  async due(now: number) {
    if (now - this.last < 30000) return;
    this.last = now;
    await this.tickRecovery();
    const stopped = await this.db.all<Run>(
      "SELECT r.* FROM evolution_runs r JOIN jobs j ON r.job=j.id WHERE r.state IN ('queued','running','shadow') AND j.status IN ('failed','cancelled') LIMIT 10",
    );
    for (const r of stopped)
      await this.db.run(
        "UPDATE evolution_runs SET state=?,error='Worker stopped. Review completed samples before resuming.',updated=? WHERE id=? AND state=? AND job=?",
        [
          r.state === "shadow" ? "shadow_interrupted" : "interrupted",
          now,
          r.id,
          r.state,
          r.job,
        ],
      );
    if (this.ctx.assignments.resources.sample().busy) return;
    const work = await this.db.all<Run>(
      "SELECT * FROM evolution_runs WHERE lifecycle_permit(tenant_id,user_id,'promotion') AND state IN ('qualified','ready','canary') AND plan->'rules'->>'mode' IN ('automatic','specialists') ORDER BY updated LIMIT 25",
    );
    for (const r of work) {
      if (
        !auto(r.plan.rules, r.plan.spec.category) ||
        Date.now() - r.at > 86400000 * r.plan.rules.maxAgeDays
      )
        continue;
      const t = r.tenant_id,
        u = r.user_id,
        s = await this.slot(r.slot);
      if (
        (s && s.cooldown > now) ||
        r.revision !== (await this.current(t, u)).revision
      )
        continue;
      if (r.state === "canary") {
        if (
          !s ||
          !nextStage(
            s,
            r,
            (await this.db.get<{ n: number }>(
              "SELECT count(*)::int n FROM evolution_health WHERE generation=? AND stage=? AND kind='complete' AND at>=?",
              [s.generation, s.stage, s.since],
            ))!.n,
            now,
          )
        )
          continue;
      }
      if (
        await this.db.get(
          "SELECT 1 FROM jobs WHERE type='evolution.govern' AND payload::jsonb->>'id'=? AND (status IN ('queued','running') OR status='failed')",
          [r.id],
        )
      )
        continue;
      await this.ctx.jobs.enqueue(
        "evolution.govern",
        "Authorized evolution review",
        { id: r.id, state: r.state, version: s?.version },
        { tenantId: t, createdBy: u },
      );
    }
    const list = await this.db.all<{
      id: string;
      tenant_id: string;
      user_id: string;
      due: number;
      spec: Schedule;
      last_hash: string;
    }>(
      "SELECT * FROM evolution_schedules WHERE enabled AND lifecycle_permit(tenant_id,user_id,'evaluation') AND due<=? ORDER BY due LIMIT 2",
      [now],
    );
    for (const x of list) {
      const { tenant_id: t, user_id: u, spec: s } = x;
      if (
        !(
          await this.db.run(
            "UPDATE evolution_schedules SET due=?,note='Checking' WHERE id=? AND due=? AND enabled",
            [nextDue(s, now), x.id, x.due],
          )
        ).changes
      )
        continue;
      try {
        const target = s.comparison;
        if (s.cadence !== "training") {
          const models = (await this.ctx.models.list())
            .map((m) => [m.id, m.sha256, m.licenseVerified])
            .sort();
          const signature = hash([
            target,
            models,
            await this.environment(t, u),
            (await this.current(t, u)).revision,
            await this.db.all(
              "SELECT slot,version FROM evolution_slots WHERE tenant_id=? ORDER BY slot",
              [t],
            ),
          ]);
          if (x.last_hash === signature) {
            await this.db.run(
              "UPDATE evolution_schedules SET note='Unchanged evidence and configuration' WHERE id=?",
              [x.id],
            );
            continue;
          }
          x.last_hash = signature;
        }
        if (s.cadence === "training") {
          const row = await this.db.get<{ id: string; adapter_sha256: string }>(
            "SELECT id,adapter_sha256 FROM training_runs WHERE tenant_id=? AND created_by=? AND base_model_id=? AND status='trained' AND NOT research_archived ORDER BY updated_at DESC LIMIT 1",
            [t, u, target.foundation],
          );
          if (!row || row.adapter_sha256 === x.last_hash) {
            await this.db.run(
              "UPDATE evolution_schedules SET note='Waiting for new training' WHERE id=?",
              [x.id],
            );
            continue;
          }
          target.challengers = [
            { adapterId: row.id, modelId: target.foundation },
          ];
          x.last_hash = row.adapter_sha256;
        }
        const result = await this.start(t, u, target);
        await this.db.run(
          "UPDATE evolution_schedules SET last_hash=?,note=?,enabled=? WHERE id=?",
          [x.last_hash, result.id, String(!target.panel), x.id],
        );
      } catch (e) {
        await this.db.run("UPDATE evolution_schedules SET note=? WHERE id=?", [
          (e as Error).message.slice(0, 160),
          x.id,
        ]);
      }
    }
  }
  async briefing(t: string, u: string, days = 1) {
    if (
      !(await this.db.get(
        "SELECT 1 FROM users WHERE id=? AND platform_role='owner' AND status='active'",
        [u],
      ))
    )
      return;
    const since = Date.now() - days * 86400000;
    const history = await this.db.all(
      "SELECT id,plan->'spec'->>'category' category,state,report->'candidates'->0->'against'->0->'main'->'effect' change,report->'candidates'->0->'against'->0->'retention'->'effect' retention FROM evolution_runs WHERE tenant_id=? AND user_id=? AND updated>=? ORDER BY updated DESC LIMIT 50",
      [t, u, since],
    );
    const events = await this.db.all(
      "SELECT at,kind,details FROM evolution_events WHERE tenant_id=? AND user_id=? AND at>=? AND kind IN ('feedback','rollback','health verified','verified outcome') ORDER BY at DESC LIMIT 50",
      [t, u, since],
    );
    return { days, history, events };
  }
  async board(t: string, u: string) {
    await this.owner(t, u);
    const rows = <T = unknown>(table: string, order: string, cols = "*") =>
      this.db.all<T>(
        "SELECT " +
          cols +
          " FROM " +
          table +
          " WHERE tenant_id=? AND user_id=? ORDER BY " +
          order +
          " LIMIT 100",
        [t, u],
      );
    const runs = await rows<Run>(
      "evolution_runs",
      "updated DESC",
      "*,(SELECT count(*)::int FROM evolution_samples WHERE run=evolution_runs.id) completed",
    );
    const policy = await this.current(t, u);
    const models = (await this.ctx.models.list())
      .filter((m) => m.licenseVerified)
      .map((m) => ({ id: m.id, name: m.name }));
    const adapters = await this.db.all(
      "SELECT id,name,base_model_id,adapter_sha256,status FROM training_runs WHERE tenant_id=? AND created_by=? AND status IN ('trained','approved') AND NOT research_archived ORDER BY updated_at DESC LIMIT 100",
      [t, u],
    );
    const slots = await rows<Slot>("evolution_slots", "since DESC");
    const generations = await this.db.all(
      "SELECT g.*,r.state,r.plan->'arms'->g.arm->'ref' configuration FROM evolution_generations g JOIN evolution_runs r ON g.run=r.id WHERE r.tenant_id=? AND r.user_id=? ORDER BY g.at DESC LIMIT 200",
      [t, u],
    );
    const health = await this.db.all(
      "SELECT h.* FROM evolution_health h JOIN evolution_generations g ON h.generation=g.id JOIN evolution_runs r ON r.id=g.run WHERE r.tenant_id=? AND r.user_id=? ORDER BY h.at DESC LIMIT 200",
      [t, u],
    );
    return {
      windows: await monitoring(this, t, u, policy.settings.monitorDays),
      models,
      adapters,
      policy,
      slots,
      generations,
      health,
      categories,
      templates,
      foundation: (await this.ctx.models.defaultModel("chat"))?.id,
      runs: runs.map(({ plan, ...r }) => ({
        ...r,
        spec: plan.spec,
        total: plan.count,
        environment: plan.environment,
        arms: plan.arms.map(({ ref, id, lineage, artifact }) => ({
          ref,
          id,
          lineage,
          artifact,
        })),
      })),
      panels: await rows(
        "evolution_panels",
        "at DESC",
        "id,label,category,hash,jsonb_array_length(items) cases",
      ),
      events: await rows("evolution_events", "id DESC"),
      schedules: await rows("evolution_schedules", "due"),
      daily: await this.briefing(t, u),
      monthly: await this.briefing(t, u, 30),
      planning: planSize(policy.settings.gain, 1, policy.settings.alpha),
    };
  }
  async inspect(t: string, u: string, id: string) {
    await this.owner(t, u);
    const r = await this.get(t, u, id);
    if (r.plan.spec.panel)
      throw AppError.forbidden(
        "Sealed assessments expose aggregate results only.",
      );
    const cases = await this.cases(t, u, r.plan.spec),
      rows = await this.samples(id);
    await this.audit(t, u, "development inspection", {}, id);
    return cases.map((c, index) => ({
      prompt: c.item.prompt,
      role: c.role,
      category: c.item.category,
      answers: rows
        .filter((m) => m.index === index)
        .sort((a, b) =>
          hash([id, index, a.target]).localeCompare(
            hash([id, index, b.target]),
          ),
        )
        .map((m) => ({ answer: m.answer, score: m.score, ms: m.latencyMs })),
    }));
  }
}
