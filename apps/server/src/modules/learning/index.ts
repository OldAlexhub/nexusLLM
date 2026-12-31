import { AppError } from "../shared";
import type { AppContext } from "../../context";
import {
  normal,
  restricted,
  diagnose,
  assess,
  settings,
  version,
  hash,
  type Policy,
} from "./diagnosis";
import {
  validateExample,
  partitions,
  eligible,
  membership,
  canonical,
  template,
  type Guard,
  type Example,
} from "./isolation";
import { read, type Observation, type Event } from "./sources";
import {
  where,
  day,
  profiles,
  filter,
  type Scope,
  type Filters,
} from "./report";

const json = JSON.stringify;
type Dependencies = Pick<
  AppContext,
  "db" | "memory" | "assignments" | "automation" | "embedder" | "log"
>;
type Scheduled = {
  tenant_id: string;
  user_id: string;
  scope: string;
  policy: Policy;
  clock: Record<string, number>;
  dirty: boolean;
  due: number;
};
const gates = [
  "enabled",
  "conversation",
  "corrections",
  "telemetry",
  "personal",
  "project",
  "organization",
  "synthetic",
  "review",
  "export",
  "semantic",
] as const;
const eventScope = (e: Event): Scope => [e.tenant_id, e.user_id, e.scope];
const cycles = ["hourly", "nightly", "weekly", "monthly"] as const;
function slots(p: Policy, now: number) {
  const periods = {
    hourly: (p.hourly * day) / 24,
    nightly: p.nightly * day,
    weekly: p.weekly * 7 * day,
    monthly: p.monthly * 30 * day,
  };
  return Object.fromEntries(
    cycles.map((k) => [k, (Math.floor(now / periods[k]) + 1) * periods[k]]),
  );
}
export class Learning {
  constructor(readonly ctx: Dependencies) {}
  get db() {
    return this.ctx.db;
  }
  async policy(s: Scope) {
    const list = await this.db.all<Scheduled>(
      "SELECT * FROM learning_settings WHERE tenant_id=? AND user_id=? AND scope IN ('',?)",
      s,
    );
    const root = settings.parse(list.find((x) => !x.scope)?.policy ?? {}),
      p = settings.parse(list.find((x) => x.scope === s[2])?.policy ?? {});
    for (const g of gates) p[g] = p[g] && root[g];
    p.exclude = [...new Set([...root.exclude, ...p.exclude])];
    p.retention = Math.min(p.retention, root.retention);
    p.quota = Math.min(p.quota, root.quota);
    p.budget = Math.min(p.budget, root.budget);
    return p;
  }
  async configure(s: Scope, value: unknown) {
    const p = settings.parse(value);
    return this.db.transaction(async () => {
      if (
        s[2] &&
        !(await this.db.get(
          "SELECT id FROM projects WHERE tenant_id=? AND user_id=? AND id=?",
          s,
        ))
      )
        throw AppError.notFound("Project");
      // Compare only the local grant. Inherited exclusions must not cause data
      // removal when the owner edits an unrelated project setting.
      const current = await this.db.get<Scheduled>(
        "SELECT * FROM learning_settings WHERE " + where + " FOR UPDATE",
        s,
      );
      const old = settings.parse(current?.policy ?? {});
      await this.db.run(
        "INSERT INTO learning_settings(tenant_id,user_id,scope,project_id,policy) VALUES(?,?,?,nullif(?,''),?::jsonb) ON CONFLICT(tenant_id,user_id,scope) DO UPDATE SET policy=excluded.policy,dirty=true,due=0,clock='{}'",
        [...s, s[2], json(p)],
      );
      const clause = s[2] ? where : "tenant_id=? AND user_id=?",
        args = s[2] ? s : s.slice(0, 2);
      if (
        !p.enabled ||
        (old.conversation && !p.conversation) ||
        (old.corrections && !p.corrections) ||
        (old.telemetry && !p.telemetry) ||
        p.exclude.some((item) => !old.exclude.includes(item))
      ) {
        await this.db.run("DELETE FROM learning_events WHERE " + clause, args);
        await this.db.run("DELETE FROM learning_reports WHERE " + clause, args);
      }
      if (!p.enabled || !p.synthetic) {
        await this.db.run("DELETE FROM academy_studies WHERE " + clause, args);
        await this.db.run(
          "DELETE FROM academy_screenings WHERE " + clause,
          args,
        );
      } else if (old.project && !p.project) {
        await this.db.run(
          "DELETE FROM academy_studies WHERE scope<>'' AND " + clause,
          args,
        );
        await this.db.run(
          "DELETE FROM academy_screenings WHERE scope<>'' AND " + clause,
          args,
        );
      }
      if ((old.corrections && !p.corrections) || (old.review && !p.review)) {
        await this.db.run(
          "UPDATE academy_attempts SET decision='withdrawn' WHERE decision IN ('pending','approved') AND study IN (SELECT id FROM academy_studies WHERE " +
            clause +
            ")",
          args,
        );
      }
      if (gates.some((g) => old[g] && !p[g])) {
        await this.db.run(
          "DELETE FROM learning_candidates WHERE " + clause,
          args,
        );
        await this.db.run("DELETE FROM learning_reports WHERE " + clause, args);
        await this.db.run(
          "UPDATE learning_settings SET dirty=true,due=0 WHERE " + clause,
          args,
        );
      }
      return this.policy(s);
    });
  }
  async save(
    r: Event,
    o: Observation,
    p: Policy,
    training: boolean,
    guard?: Guard,
  ) {
    const e = o.data,
      s = eventScope(r);
    if (
      p.exclude.some((d) =>
        [e.domain, e.capability, e.language, e.model].some(
          (v) => v && normal(v) === normal(d),
        ),
      )
    )
      return false;
    const synthetic = e.origin === "synthetic",
      pool = synthetic ? "synthetic" : r.scope ? "project" : "personal";
    const allowed = eligible(p, training, r.scope, synthetic);
    const sample = o.sample;
    let status = sample ? "privacy-ineligible" : "",
      family = "",
      key = "",
      overlap = "";
    if (sample && allowed && guard) {
      key = hash(canonical(sample.prompt));
      family = hash(template(sample.prompt));
      status = validateExample(sample, guard);
      for (const text of o.screen ?? []) {
        overlap = guard.check(text);
        if (overlap) {
          status = "quarantine";
          break;
        }
      }
      if (status === "pending review") {
        const siblings = await this.db.all<{ example: Example }>(
          "SELECT example FROM learning_candidates WHERE " +
            where +
            " AND pool=? AND (family=? OR key=?) AND status IN ('pending review','approved') ORDER BY experience_id LIMIT 50",
          [...s, pool, family, key],
        );
        const found = membership(
          sample,
          siblings.map((x) => x.example),
        );
        if (found !== "distinct") status = found;
        else if (siblings.length >= 30) status = "repetition";
      }
    }
    const quality = assess(
      e,
      !!sample && allowed && status === "pending review",
      !!sample,
      !status.includes("duplicate"),
      status === "quarantine",
      p.quality,
    );
    const diagnosis = diagnose(e);
    let parent: number | null = null;
    if (e.population === "feedback" && o.response)
      parent =
        (
          await this.db.get<{ id: number }>(
            "SELECT id FROM experiences WHERE " +
              where +
              " AND response_id=? AND population IN ('operational','raw') ORDER BY id LIMIT 1",
            [...s, o.response],
          )
        )?.id ?? null;
    const row = await this.db.get<{ id: number }>(
      `INSERT INTO experiences(event_id,tenant_id,user_id,scope,at,request_id,response_id,parent_id,unit,domain,capability,population,strategy,model,language,difficulty,outcome,method,elapsed,fingerprint,evidence,analysis)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?::jsonb) ON CONFLICT DO NOTHING RETURNING id`,
      [
        r.id,
        ...s,
        r.at,
        o.request ?? null,
        o.response ?? null,
        parent,
        o.unit ?? "",
        e.domain,
        e.capability,
        e.population ?? "operational",
        e.strategy ?? "unknown",
        e.model ?? null,
        e.language ?? "und",
        e.difficulty ?? "unspecified",
        e.outcome,
        e.method,
        Number.isFinite(e.elapsed) ? Math.round(e.elapsed!) : null,
        o.key,
        json({ ...e, version, privacy: "owner scope" }),
        json({ diagnosis, quality, version }),
      ],
    );
    if (!row) return false;
    if (sample) {
      const record = [
        row.id,
        ...s,
        pool,
        "verified correction",
        status,
        key,
        family,
        json({
          event: r.id,
          parent,
          version,
          partition: guard?.stamp,
          authorization: allowed,
          origin: e.origin,
          overlap,
        }),
        quality.trainingReady ? json(sample) : null,
      ];
      const inserted = await this.db.run(
        "INSERT INTO learning_candidates VALUES(?,?,?,?,?,?,?,?,?,?::jsonb,?::jsonb,DEFAULT) ON CONFLICT DO NOTHING",
        record,
      );
      if (!inserted.changes)
        await this.db.run(
          "INSERT INTO learning_candidates VALUES(?,?,?,?,?,?,'duplicate',?,?,?::jsonb,NULL,DEFAULT)",
          [row.id, ...s, pool, "verified correction", key, family, record[9]!],
        );
    }
    return true;
  }
  async drain(limit = 48, only?: Scope) {
    const guards = new Map<string, Guard>();
    let processed = 0;
    for (let i = 0; i < limit; i++) {
      const found = await this.db.transaction(async () => {
        const r = await this.db.get<Event>(
          "SELECT * FROM learning_events q WHERE lifecycle_permit(q.tenant_id,q.user_id,'experience') AND next_at<=? AND (q.conversation_id IS NULL OR NOT EXISTS (SELECT 1 FROM learning_events earlier WHERE earlier.conversation_id=q.conversation_id AND earlier.next_at IS NOT NULL AND earlier.id<q.id)) " +
            (only ? "AND " + where : "") +
            " ORDER BY next_at,id LIMIT 1 FOR UPDATE SKIP LOCKED",
          [Date.now(), ...(only ?? [])],
        );
        if (!r) return false;
        const s = eventScope(r);
        try {
          await this.db.transaction(async () => {
            const p = await this.policy(s);
            await this.ctx.automation.authorize(s[0], s[1], "chat.use");
            await this.ctx.automation.authorize(s[0], s[1], "memory.write");
            const rows = p.enabled ? await read(this.db, r, p) : [];
            const training =
              rows.some((o) => o.sample) &&
              (await this.ctx.memory.center.settings(s[0], s[1])).training;
            if (training && !guards.has(s[0]))
              guards.set(s[0], await partitions(this.db, s[0]));
            let changed = false;
            for (const o of rows)
              if (await this.save(r, o, p, training, guards.get(s[0])))
                changed = true;
            if (changed) {
              await this.db.run(
                "UPDATE learning_events SET state='processed',next_at=NULL WHERE id=?",
                [r.id],
              );
              await this.db.run(
                "UPDATE learning_settings SET dirty=true WHERE " +
                  where +
                  " AND NOT dirty",
                s,
              );
            } else
              await this.db.run("DELETE FROM learning_events WHERE id=?", [
                r.id,
              ]);
          });
        } catch (err) {
          const end =
            r.tries >= 3 || (err instanceof AppError && err.status === 403);
          await this.db.run(
            "UPDATE learning_events SET tries=tries+1,next_at=?,state=? WHERE id=?",
            [
              end ? null : Date.now() + 1000 * 2 ** r.tries,
              end ? "blocked" : "retry",
              r.id,
            ],
          );
          this.ctx.log.warn("Learning event deferred", {
            source: r.kind,
            attempt: r.tries + 1,
            blocked: end,
          });
        }
        return true;
      });
      if (!found) break;
      processed++;
    }
    return processed;
  }
  async summary(s: Scope, f: Filters = {}, now = Date.now()) {
    const q = filter(s, f);
    const counts = await this.db.get<Record<string, number>>(
      `SELECT count(*) total,count(*) FILTER(WHERE at>=?) today,
 count(*) FILTER(WHERE outcome='verified') verified,count(*) FILTER(WHERE outcome='failure') failed,
 count(*) FILTER(WHERE outcome='unknown' OR outcome='suspected') unverified,
 count(*) FILTER(WHERE population='feedback') feedback,count(*) FILTER(WHERE evidence->>'status'='independently verified') validated,
 count(*) FILTER(WHERE evidence->>'status'='incorrect') incorrect,
 count(*) FILTER(WHERE evidence->>'status'='pending validation') pending,
 count(*) FILTER(WHERE evidence->>'origin'='synthetic') synthetic,count(*) FILTER(WHERE evidence->>'origin'='assistant') generated,
 count(*) FILTER(WHERE (analysis->'quality'->>'evidence')::float>=.9) strong,
 count(*) FILTER(WHERE evidence->>'recovered'='true') recovered FROM experiences WHERE ` +
        q.clause,
      [Math.floor(now / day) * day, ...q.args],
    );
    const pools = await this.db.all<{
      status: string;
      n: number;
      pool: string;
      domain: string;
      language: string;
      difficulty: string;
    }>(
      "SELECT status,pool,domain,language,difficulty,count(*) n FROM learning_candidates c JOIN (SELECT id,domain,language,difficulty FROM experiences WHERE " +
        q.clause +
        ") x ON x.id=c.experience_id GROUP BY 1,2,3,4,5 ORDER BY n DESC LIMIT 200",
      q.args,
    );
    const queue = await this.db.get(
      "SELECT count(*) FILTER(WHERE next_at IS NOT NULL) queued,count(*) FILTER(WHERE state='blocked') blocked FROM learning_events WHERE " +
        where,
      s,
    );
    return { counts, pools, queue };
  }
  async analyze(
    s: Scope,
    cycle = "manual",
    now = Date.now(),
    scheduled = false,
  ) {
    return this.db.transaction(async () => {
      const r = await this.db.get<Scheduled>(
        "SELECT * FROM learning_settings WHERE " +
          where +
          " FOR UPDATE SKIP LOCKED",
        s,
      );
      if (!r || (scheduled && r.due > now)) return;
      const p = await this.policy(s);
      if (!p.enabled) {
        await this.db.run("UPDATE learning_settings SET due=? WHERE " + where, [
          now + day,
          ...s,
        ]);
        return;
      }
      const due = cycles.filter((k) => !r.clock[k] || r.clock[k]! <= now);
      const clock = { ...slots(p, now), ...r.clock };
      for (const k of due) clock[k] = slots(p, now)[k]!;
      if (scheduled) cycle = due.at(-1) ?? "hourly";
      if (cycle !== "hourly") {
        await this.db.run(
          "DELETE FROM learning_events WHERE id IN (SELECT id FROM learning_events WHERE " +
            where +
            " ORDER BY at DESC,id DESC OFFSET ? LIMIT 5000)",
          [...s, p.quota],
        );
        await this.db.run(
          "DELETE FROM learning_events WHERE id IN (SELECT id FROM learning_events WHERE " +
            where +
            " AND at<? LIMIT 5000)",
          [...s, now - day * p.retention],
        );
        await this.db.run(
          "DELETE FROM learning_reports WHERE " + where + " AND at<?",
          [...s, now - day * p.retention],
        );
      }
      await this.db.run(
        "UPDATE learning_settings SET due=?,clock=?::jsonb,dirty=false WHERE " +
          where,
        [Math.min(...Object.values(clock)), json(clock), ...s],
      );
      if (!r.dirty && cycle === "hourly") return;
      const result = await profiles(this.db, s, p, {}, now);
      const stats = await this.summary(s, {}, now);
      const previous = await this.db.get<{ ids: string[] }>(
        "SELECT report->'active' ids FROM learning_reports WHERE " +
          where +
          " ORDER BY id DESC LIMIT 1",
        s,
      );
      const active = result.weaknesses
        .filter((x) => x.supported)
        .map((x) => x.id);
      const candidates = stats.pools.reduce((n, x) => n + x.n, 0);
      const diversity = {
        candidates,
        largestCellShare: candidates
          ? Math.max(...stats.pools.map((x) => x.n)) / candidates
          : null,
        concentrationWarning:
          candidates >= p.minimum &&
          stats.pools.some((x) => x.n / candidates > 0.75),
      };
      const report = {
        version,
        at: now,
        cycle,
        diversity,
        ...stats,
        ...result,
        active,
        discovered: active.filter((id) => !previous?.ids.includes(id)),
        training: false,
        changes: "No automatic changes to models, configuration or memory.",
        uncertainty:
          "Matched historical observations only. No independent promotion evaluation.",
      };
      await this.db.run(
        "INSERT INTO learning_reports(tenant_id,user_id,scope,at,cycle,report) VALUES(?,?,?,?,?,?::jsonb)",
        [...s, now, cycle, json(report)],
      );
      return report;
    });
  }
  async tick(now: number) {
    const sample = this.ctx.assignments.resources.sample();
    if (sample.active || sample.busy || sample.freeMB < 512 || sample.cpu > 90)
      return;
    await this.drain();
    const s = await this.db.get<Scheduled>(
      "SELECT * FROM learning_settings WHERE lifecycle_permit(tenant_id,user_id,'experience') AND due<=? AND policy->>'enabled'='true' ORDER BY due LIMIT 1",
      [now],
    );
    if (s) await this.analyze([s.tenant_id, s.user_id, s.scope], "", now, true);
  }
  async briefing(t: string, u: string) {
    const row = await this.db.get<{ summary: object }>(
      `SELECT jsonb_build_object('at',at,'counts',report->'counts','active',jsonb_array_length(report->'active'),'priority',report->'curriculum'->0->>'title','cause',report->'weaknesses'->0->>'cause','strategy',report->'strategies'->0->>'procedure','gap',report->'gaps'->0->>'topic','pools',report->'pools') summary FROM learning_reports WHERE ` +
        where +
        " ORDER BY id DESC LIMIT 1",
      [t, u, ""],
    );
    return row?.summary;
  }
}
