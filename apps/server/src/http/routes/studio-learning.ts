import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import {
  requireUser,
  requireStudioHeader,
  requirePerm,
  parse,
} from "../helpers";
import { AppError } from "../../modules/shared";
import {
  templates,
  settings,
  restricted,
  taxonomy,
  normal,
} from "../../modules/learning/diagnosis";
import {
  columns,
  profiles,
  filter,
  where,
  type Scope,
  type Filters,
} from "../../modules/learning/report";
import { cosine as similarity } from "../../modules/memory/semantic";
import { formats } from "../../modules/learning/datasets";
import { inspect, decision, exportPool } from "../../modules/learning/review";

const id = z.number().int().positive(),
  key = z.string().max(160),
  subject = key
    .trim()
    .min(1)
    .refine((v) => !restricted(v));
const request = z
  .object({
    scope: key.default(""),
    op: z.enum([
      "dashboard",
      "configure",
      "conversation",
      "analyze",
      "inspect",
      "review",
      "goal",
      "export",
      "history",
      "similar",
      "retry",
      "link",
    ]),
    policy: settings.optional(),
    conversation: key.optional(),
    disabled: z.boolean().optional(),
    id: id.optional(),
    filters: z
      .object({
        ...Object.fromEntries(
          Object.keys(columns).map((k) => [k, key.optional()]),
        ),
        q: key.optional(),
        from: id.optional(),
        to: id.optional(),
      })
      .strict()
      .default({}),
    before: id.optional(),
    tab: z.enum(["all", "candidates", "pending", "failures"]).default("all"),
    decision: z
      .enum([
        "approve",
        "withdraw",
        "reject",
        "dispute",
        "accept",
        "partial",
        "cluster",
        "delete",
      ])
      .optional(),
    subject: subject.optional(),
    capability: subject.optional(),
    weight: z.number().min(0).max(2).optional(),
    status: z
      .enum([
        "proposed",
        "deferred",
        "approved",
        "archived",
        "rejected",
        "pending evidence",
      ])
      .optional(),
    format: z.enum(formats).optional(),
    memory: key.optional(),
    pool: z.enum(["personal", "project", "synthetic"]).optional(),
  })
  .strict();
export function registerLearning(app: FastifyInstance, ctx: AppContext) {
  const l = ctx.learning,
    db = ctx.db;
  app.post("/api/studio/learning", async (req, reply) => {
    requireStudioHeader(req);
    const a = await requireUser(ctx, req);
    requirePerm(a, "chat.use");
    requirePerm(a, "memory.write");
    reply.header("Cache-Control", "private, no-store");
    const b = parse(request, req.body),
      s: Scope = [a.tenantId, a.userId, b.scope],
      owner = s.slice(0, 2),
      p = await l.policy(s);
    if (
      b.scope &&
      !(await db.get(
        "SELECT 1 FROM projects WHERE tenant_id=? AND user_id=? AND id=?",
        s,
      ))
    )
      throw AppError.notFound("Project");
    if (b.op === "configure" && b.policy) return l.configure(s, b.policy);
    if (b.op === "conversation" && b.conversation && b.disabled !== undefined) {
      if (
        !(
          await db.run(
            "UPDATE conversations SET learning_disabled=?::boolean WHERE tenant_id=? AND user_id=? AND coalesce(project_id,'')=? AND id=? AND NOT temporary",
            [String(b.disabled), ...s, b.conversation],
          )
        ).changes
      )
        throw AppError.notFound("Conversation");
      return { disabled: b.disabled };
    }
    if (!p.enabled && b.op !== "dashboard")
      throw AppError.forbidden("Enable collection for this scope first.");
    if (b.op === "retry") {
      await db.run(
        "UPDATE learning_events SET next_at=0,state='queued',tries=0 WHERE " +
          where +
          " AND state='blocked'",
        s,
      );
      return { queued: true };
    }
    if (b.op === "analyze") {
      await l.drain(100, s);
      const report = await l.analyze(s);
      if (!report) throw AppError.conflict("Analysis is already running.");
      return { at: report.at };
    }
    if (b.op === "inspect" && b.id) return inspect(l, s, b.id);
    if (b.op === "review" && b.id && b.decision)
      return db.transaction(() =>
        decision(l, s, b.id!, b.decision!, b.subject),
      );
    if (b.op === "export" && b.pool) {
      requirePerm(a, "training.manage");
      return db.transaction(() => exportPool(l, s, b.pool!, b.format));
    }
    if (b.op === "link" && b.id && b.memory && p.review) {
      const x = (await profiles(db, s, p)).strategies.find(
        (x) => x.sample === b.id,
      );
      if (
        !x ||
        (await ctx.memory.center.settings(s[0], s[1])).mode === "disabled"
      )
        throw AppError.invalid(
          "Review the current strategy and memory settings first.",
        );
      const linked = await db.run(
        "INSERT INTO learning_procedures SELECT ?,id,revision FROM memories WHERE tenant_id=? AND user_id=? AND project_id IS NOT DISTINCT FROM nullif(?,'') AND id=? AND status='active' AND category='procedural' AND coalesce(details->>'sensitive','false')='false' AND scope IN ('user','project') ON CONFLICT(experience_id) DO UPDATE SET memory_id=excluded.memory_id,revision=excluded.revision",
        [b.id, ...s, b.memory],
      );
      if (!linked.changes) throw AppError.notFound("Procedure");
      return { linked: true };
    }
    if (b.op === "history" && b.id)
      return (
        (await db.get(
          "SELECT report FROM learning_reports WHERE " + where + " AND id=?",
          [...s, b.id],
        )) ?? {}
      );
    if (b.op === "goal" && b.subject) {
      const text = b.subject,
        matched = Object.entries(templates).filter(([domain, items]) =>
          [domain, ...items].some(
            (i) => i.length > 1 && normal(text).includes(normal(i)),
          ),
        );
      const capability = b.capability ?? matched[0]?.[0] ?? text;
      await db.run(
        "INSERT INTO learning_goals(tenant_id,user_id,scope,capability,status,weight,detail,at) VALUES(?,?,?,?,?,?,?::jsonb,?)",
        [
          ...s,
          capability,
          b.status ?? "proposed",
          b.weight ?? p.priorityBoost,
          JSON.stringify({
            title: text,
            domains: matched.map(([d]) => d),
            skills: matched.flatMap(([, v]) => v),
            method: "Independent evaluation before any capability claim",
          }),
          Date.now(),
        ],
      );
      await db.run(
        "UPDATE learning_settings SET dirty=true,due=0 WHERE " + where,
        s,
      );
      await l.analyze(s);
      return { capability };
    }
    if (b.op === "similar") {
      if (!p.semantic)
        throw AppError.forbidden("Enable local semantic comparison first.");
      const sample = ctx.assignments.resources.sample();
      if (sample.busy || sample.active || sample.freeMB < 1024)
        throw AppError.conflict("Local resources are reserved.");
      const groups = (await profiles(db, s, p)).weaknesses.slice(0, 32);
      if (groups.length < 2) return { pairs: [], mode: "insufficient groups" };
      const result = await ctx.embedder.embed(
        groups.map((g) => [g.domain, g.capability, g.detail].join(" ")),
        "document",
        AbortSignal.timeout(30000),
      );
      const pairs = [];
      for (const [i, x] of groups.entries())
        for (const [j, y] of groups.entries()) {
          if (
            j <= i ||
            x.cause !== y.cause ||
            x.domain !== y.domain ||
            x.population !== y.population
          )
            continue;
          const v = result?.vectors[i],
            w = result?.vectors[j];
          const cosine = v && w ? similarity(v, w) : null;
          if (cosine !== null ? cosine >= 0.8 : x.detail === y.detail)
            pairs.push({ first: x.sample, second: y.sample, cosine });
        }
      return { pairs, mode: result?.modelId ?? "taxonomy" };
    }
    if (b.op !== "dashboard")
      throw AppError.invalid("Incomplete learning request.");
    const f = b.filters as Filters,
      q = filter(s, f);
    const projects = await db.all(
      "SELECT id,name FROM projects WHERE tenant_id=? AND user_id=? ORDER BY name LIMIT 300",
      owner,
    );
    const conversations = await db.all(
      "SELECT id,title,learning_disabled FROM conversations WHERE tenant_id=? AND user_id=? AND coalesce(project_id,'')=? AND NOT temporary AND source='studio' AND agent_id IS NULL ORDER BY updated_at DESC LIMIT 200",
      s,
    );
    const policy =
      (
        await db.get<{ policy: unknown }>(
          "SELECT policy FROM learning_settings WHERE " + where,
          s,
        )
      )?.policy ?? settings.parse({});
    const state = await db.get(
      "SELECT due,clock,dirty FROM learning_settings WHERE " + where,
      s,
    );
    const procedures =
      p.enabled &&
      p.review &&
      (await ctx.memory.center.settings(s[0], s[1])).mode !== "disabled"
        ? await db.all(
            "SELECT id,left(content,100) title FROM memories WHERE tenant_id=? AND user_id=? AND project_id IS NOT DISTINCT FROM nullif(?,'') AND category='procedural' AND status='active' AND scope IN ('user','project') AND coalesce(details->>'sensitive','false')='false' ORDER BY updated_at DESC LIMIT 50",
            s,
          )
        : [];
    const base = {
      projects,
      conversations,
      procedures,
      formats: formats.filter((x) => x !== "programming"),
      policy,
      effective: p,
      templates,
      taxonomy,
      state,
      memoryConsent: (await ctx.memory.center.settings(s[0], s[1])).training,
    };
    if (!p.enabled) return base;
    const history = await db.all(
      "SELECT id,at,cycle FROM learning_reports WHERE " +
        where +
        " ORDER BY id DESC LIMIT 30",
      s,
    );
    const saved = await db.get<{ report: { counts: object; pools: object[] } }>(
      "SELECT report FROM learning_reports WHERE " +
        where +
        " ORDER BY id DESC LIMIT 1",
      s,
    );
    const fields =
      Object.keys(f).length || !saved
        ? await profiles(db, s, p, f)
        : saved.report;
    const rows = await db.all(
      `SELECT e.id,e.domain,e.capability,e.at,e.outcome,e.population,e.model,e.method,e.language,e.evidence->>'status' correction,e.evidence->>'signal' signal,e.analysis,c.pool,c.status,c.format,rev.decision FROM (SELECT * FROM experiences WHERE ` +
        q.clause +
        (b.before ? " AND id<?" : "") +
        `) e LEFT JOIN learning_candidates c ON e.id=c.experience_id LEFT JOIN LATERAL (SELECT decision FROM learning_reviews WHERE experience_id=e.id ORDER BY id DESC LIMIT 1) rev ON true WHERE ` +
        {
          all: "true",
          failures: "e.outcome='failure'",
          pending:
            "(c.status='pending review' OR (e.evidence->>'status'='pending validation' AND rev.decision IS NULL))",
          candidates: "c.experience_id IS NOT NULL",
        }[b.tab] +
        " ORDER BY e.id DESC LIMIT 41",
      [...q.args, ...(b.before ? [b.before] : [])],
    );
    const stats =
      saved && !Object.keys(f).length
        ? {
            counts: saved.report.counts,
            pools: saved.report.pools,
            queue: await db.get(
              "SELECT count(*) FILTER(WHERE next_at IS NOT NULL) queued,count(*) FILTER(WHERE state='blocked') blocked FROM learning_events WHERE " +
                where,
              s,
            ),
          }
        : await l.summary(s, f);
    return {
      ...base,
      ...fields,
      ...stats,
      history,
      rows: rows.slice(0, 40),
      more: rows.length > 40,
    };
  });
}
