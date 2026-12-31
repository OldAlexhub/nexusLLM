import { z } from "zod";
import type { FastifyInstance } from "fastify";
import type { AppContext } from "../../context";
import { AppError, newId, nowIso } from "../../modules/shared";
import {
  requireUser,
  parse,
  requirePerm,
  requireStudioHeader,
  disconnectSignal,
} from "../helpers";
import { owned, conflict } from "../../modules/memory/center";
import {
  categories,
  options,
  structure,
  secret,
} from "../../modules/memory/understand";
import { calculate } from "../../modules/reasoning/calculator";
import { recommend } from "../../modules/memory/recommend";
const id = z.string().min(1).max(128),
  cat = z.enum(categories);
const filter = z
  .object({
    category: cat.optional(),
    project: id.optional(),
    conversation: id.optional(),
    from: z.string().date().optional(),
    to: z.string().date().optional(),
    search: z.string().max(200).optional(),
    source: id.optional(),
    personal: z.boolean().optional(),
  })
  .strict();
const change = { id, revision: z.number().int().positive() };
const command = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("view"),
    filter,
    offset: z.number().int().nonnegative().default(0),
  }),
  z.object({ op: z.literal("settings"), settings: options }),
  z.object({ op: z.literal("review"), message: id }),
  z.object({ op: z.literal("inspect"), id }),
  z.object({ op: z.literal("maintain"), weekly: z.boolean() }),
  z.object({
    op: z.literal("create"),
    category: cat,
    content: z.string().trim().min(1).max(4000),
    project: id.optional(),
    extra: structure,
  }),
  z.object({ op: z.literal("erase"), filter, confirm: z.literal("DELETE") }),
  z.object({
    op: z.literal("learning"),
    ...change,
    expression: z.string().regex(/^[0-9+*/(). -]{1,100}$/),
    wrong: z.number(),
    answer: z.number(),
    authorize: z.literal(true),
  }),
  z.object({
    op: z.literal("rejectExample"),
    ...change,
    reason: z.string().min(1).max(220),
  }),
  z.object({
    op: z.literal("change"),
    ...change,
    action: z.enum([
      "confirm",
      "reject",
      "pin",
      "archive",
      "restore",
      "edit",
      "share",
      "unshare",
      "irrelevant",
      "incorrect",
      "useful",
      "delete",
    ]),
    content: z.string().trim().min(1).max(4000).optional(),
    extra: structure.optional(),
    project: id.optional(),
    version: z.number().int().positive().optional(),
  }),
]);
function where(f: z.infer<typeof filter>) {
  const parts: string[] = [],
    params: string[] = [];
  const add = (sql: string, value: string) => {
    parts.push(sql);
    params.push(value);
  };
  if (f.personal) parts.push("scope='user'");
  if (f.category) add("category=?", f.category);
  if (f.project) add("project_id=?", f.project);
  if (f.conversation)
    add(
      "id IN (SELECT memory_id FROM memory_origins WHERE conversation_id=?)",
      f.conversation,
    );
  if (f.from) add("coalesce(starts,created_at)>=?", f.from);
  if (f.to) add("left(coalesce(starts,created_at),10)<=?", f.to);
  if (f.source) add("source=?", f.source);
  if (f.search)
    add("strpos(lower(content||' '||details::text),lower(?))>0", f.search);
  return {
    sql: owned + (parts.length ? " AND " + parts.join(" AND ") : ""),
    params,
  };
}
export function centerRoutes(app: FastifyInstance, ctx: AppContext) {
  const db = ctx.db,
    c = ctx.memory.center;
  app.post("/api/studio/memory/center", async (req, reply) => {
    requireStudioHeader(req);
    const p = await requireUser(ctx, req);
    requirePerm(p, "memory.read");
    const t = p.tenantId,
      u = p.userId,
      a = [t, u],
      b = parse(command, req.body);
    reply.header("Cache-Control", "no-store");
    if (b.op === "settings") return c.configure(t, u, b.settings);
    if (b.op === "review")
      return recommend(
        ctx,
        t,
        u,
        b.message,
        disconnectSignal(req, reply).signal,
      );
    if (b.op === "maintain")
      return (await c.maintain(t, u, b.weekly, true)) ?? { busy: true };
    if (b.op === "view") {
      const w = where(b.filter);
      const [rows, stats, projects, quality, reports, settings] =
        await Promise.all([
          db.all(
            "SELECT id,content,source,category,slot,starts,valid_until,status,details,revision,pinned,created_at,updated_at,project_id,predecessor,last_used,relevance,(" +
              conflict +
              ") disputed FROM memories m WHERE " +
              w.sql +
              " ORDER BY coalesce(starts,created_at) DESC,id LIMIT 51 OFFSET ?",
            [...a, ...w.params, b.offset],
          ),
          db.get(
            "SELECT count(*) FILTER(WHERE status='active' AND (valid_until IS NULL OR valid_until>?)) active,count(*) FILTER(WHERE created_at::timestamptz>now()-interval '7 days') recent,count(*) FILTER(WHERE revision>1) changed,count(*) FILTER(WHERE " +
              conflict +
              ") conflicts,count(*) FILTER(WHERE category='goal' AND details->>'stage'='active' AND status='active') goals,coalesce(sum(pg_column_size(m)),0) bytes,(SELECT count(*) FROM memory_suggestions WHERE tenant_id=? AND user_id=? AND status='pending') pending FROM memories m WHERE " +
              owned,
            [nowIso(), ...a, ...a],
          ),
          db.all(
            "SELECT id,name FROM projects WHERE tenant_id=? AND user_id=? ORDER BY name",
            a,
          ),
          db.get(
            "SELECT count(*) FILTER(WHERE kind='lookup') searches,count(*) FILTER(WHERE kind='lookup' AND metrics->>'count'<>'0') hits,count(*) FILTER(WHERE kind='incorrect') incorrect,count(*) FILTER(WHERE kind='irrelevant') irrelevant,max(occurred) FILTER(WHERE kind='nightly') consolidated FROM memory_events WHERE tenant_id=? AND user_id=?",
            a,
          ),
          db.all(
            "SELECT kind,metrics,occurred FROM memory_events WHERE tenant_id=? AND user_id=? AND kind IN ('weekly','nightly','policy') ORDER BY occurred DESC LIMIT 20",
            a,
          ),
          c.settings(t, u),
        ]);
      const completed = await db.all(
        "SELECT part->>'title' title,part->>'evidence' evidence FROM memories CROSS JOIN LATERAL jsonb_array_elements(details->'milestones') part WHERE " +
          owned +
          " AND category='goal' AND status='active' AND length(trim(part->>'evidence'))>0 AND updated_at::timestamptz>now()-interval '30 days' ORDER BY updated_at DESC LIMIT 6",
        a,
      );
      return {
        completed,
        rows: rows.slice(0, 50),
        more: rows.length > 50,
        stats,
        quality,
        projects,
        reports,
        settings,
      };
    }
    if (b.op === "create") {
      if (secret(b.content)) throw AppError.invalid("Remove credentials.");
      return ctx.memory.add({
        scope: b.project ? "project" : "user",
        projectId: b.project ?? null,
        userId: u,
        tenantId: t,
        source: "owner_entered",
        content: b.content,
        category: b.category,
        extra: b.extra,
        origin: {
          method: "owner",
          retention: (await c.settings(t, u)).retention,
        },
      });
    }
    if (b.op === "erase") {
      const w = where(b.filter);
      if (b.filter.search || b.filter.source)
        throw AppError.invalid(
          "Select a category, project, conversation or date range to forget.",
        );
      if (!w.params.length && !b.filter.personal)
        throw AppError.invalid("Choose a scope.");
      return db.transaction(async () => {
        const result = await db.run("DELETE FROM memories WHERE " + w.sql, [
          ...a,
          ...w.params,
        ]);
        const f = b.filter;
        const conditions = ["tenant_id=?", "user_id=?"],
          params = [...a];
        if (f.personal) conditions.push("project_id IS NULL");
        for (const [sql, v] of [
          ["project_id=?", f.project],
          ["conversation_id=?", f.conversation],
          ["created_at>=?", f.from],
          ["left(created_at,10)<=?", f.to],
        ] as const)
          if (v) {
            conditions.push(sql);
            params.push(v);
          }
        if (!f.search && !f.source) {
          if (f.category)
            (conditions.push("payload->>'category'=?"),
              params.push(f.category));
          const clause = conditions.join(" AND ");
          await db.run(
            "INSERT INTO memory_erased(memory_id,message_id) SELECT id,message_id FROM memory_suggestions WHERE " +
              clause +
              " ON CONFLICT DO NOTHING",
            params,
          );
          await db.run(
            "DELETE FROM memory_suggestions WHERE " + clause,
            params,
          );
        }
        await db.run(
          "DELETE FROM memory_events WHERE tenant_id=? AND user_id=? AND kind='observation'",
          a,
        );
        await c.track(t, u, "erase", { count: result.changes });
        return { removed: result.changes };
      });
    }
    if (b.op === "inspect") {
      const row = await c.one(t, u, b.id);
      const history = await db.all(
        "SELECT revision,snapshot FROM memory_history WHERE memory_id=? ORDER BY revision DESC LIMIT 100",
        [b.id],
      );
      const origins = await db.all(
        "SELECT o.*,c.title FROM memory_origins o LEFT JOIN conversations c ON c.id=o.conversation_id AND c.tenant_id=? AND c.user_id=? WHERE o.memory_id=? ORDER BY mentioned DESC LIMIT 50",
        [...a, b.id],
      );
      const example = await db.get(
        "SELECT * FROM memory_examples WHERE memory_id=?",
        [b.id],
      );
      const shares = await db.all(
        "SELECT project_id FROM memory_shares WHERE memory_id=?",
        [b.id],
      );
      const related = await db.all(
        "SELECT id,content FROM memories WHERE " +
          owned +
          " AND project_id IS NOT DISTINCT FROM ? AND id<>? AND (predecessor=? OR id=? OR details->>'subject'=? OR details->>'object'=?) LIMIT 20",
        [
          ...a,
          row.project_id,
          b.id,
          b.id,
          row.predecessor,
          row.details.object ?? null,
          row.details.subject === "self" ? null : (row.details.subject ?? null),
        ],
      );
      return {
        summary: row.content,
        history,
        origins,
        example,
        shares,
        related,
      };
    }
    return db.transaction(async () => {
      const row = await c.one(t, u, b.id);
      await db.get("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
        "memory:" +
          JSON.stringify([
            t,
            row.project_id ? "project" : "user",
            u,
            row.project_id ?? "",
            "",
            "",
          ]),
      ]);
      const current = await db.get<{ revision: number }>(
        "SELECT revision FROM memories WHERE " + owned + " AND id=? FOR UPDATE",
        [...a, b.id],
      );
      if (current?.revision !== b.revision)
        throw AppError.conflict("Memory changed. Reopen it before editing.");
      if (b.op === "learning") {
        if (
          !["reflective", "procedural"].includes(row.category) ||
          row.status !== "active" ||
          row.details.sensitive ||
          !(await c.settings(t, u)).training
        )
          throw AppError.forbidden(
            "Only opted-in, active, non-sensitive procedures or lessons are eligible.",
          );
        const verified = calculate(b.expression);
        if (
          !Number.isFinite(verified) ||
          verified !== b.answer ||
          verified === b.wrong
        )
          throw AppError.invalid(
            "Independent calculator did not verify this correction.",
          );
        const key = newId("candidate");
        await db.run(
          "INSERT INTO memory_examples(id,memory_id,task,original,correction,preferred,evidence,privacy,authorized,review,created) VALUES(?,?,'calculation',?,?,?,?::jsonb,'synthetic arithmetic',true,'eligible',?)",
          [
            key,
            b.id,
            String(b.wrong),
            String(b.answer),
            String(b.answer),
            JSON.stringify({
              expression: b.expression,
              verified,
              verifier: "local calculator",
              revision: b.revision,
            }),
            nowIso(),
          ],
        );
        return { id: key };
      }
      if (b.op === "rejectExample") {
        if (secret(b.reason)) throw AppError.invalid("Remove credentials.");
        await db.run(
          "UPDATE memory_examples SET review='rejected',authorized=false,reason=? WHERE memory_id=?",
          [b.reason, b.id],
        );
        return { ok: true };
      }
      const action = b.action;
      if (action === "delete") {
        await ctx.memory.delete(t, b.id);
        return { removed: 1 };
      }
      if (action === "share" || action === "unshare") {
        if (action === "unshare")
          await db.run("DELETE FROM memory_shares WHERE memory_id=?", [b.id]);
        else {
          if (
            !b.project ||
            row.status !== "active" ||
            !(await db.get(
              "SELECT 1 FROM projects WHERE tenant_id=? AND user_id=? AND id=?",
              [...a, b.project],
            ))
          )
            throw AppError.notFound("Project");
          await db.run(
            "INSERT INTO memory_shares VALUES(?,?) ON CONFLICT DO NOTHING",
            [b.id, b.project],
          );
        }
      } else if (["irrelevant", "incorrect", "useful"].includes(action))
        await c.track(t, u, action, { category: row.category });
      else if (action === "edit") {
        if (secret(JSON.stringify(b.extra ?? {})))
          throw AppError.invalid("Remove credentials.");
        await ctx.memory.update(t, b.id, { content: b.content ?? row.content });
        await db.run(
          "UPDATE memories SET category=?,details=details||?::jsonb,updated_at=? WHERE id=?",
          [row.category, JSON.stringify(b.extra ?? {}), nowIso(), row.id],
        );
      } else if (action === "restore") {
        if (b.version) {
          const v = await db.get<{
            snapshot: {
              content: string;
              category: string;
              details: object;
              until: string | null;
              starts: string | null;
            };
          }>(
            "SELECT snapshot FROM memory_history WHERE memory_id=? AND revision=?",
            [b.id, b.version],
          );
          if (!v) throw AppError.notFound("Version");
          const s = v.snapshot;
          await ctx.memory.update(t, b.id, {
            content: s.content,
            status: "active",
            validUntil: s.until,
          });
          await db.run(
            "UPDATE memories SET category=?,starts=?,details=?::jsonb WHERE id=?",
            [s.category, s.starts, JSON.stringify(s.details), b.id],
          );
        } else
          await ctx.memory.update(t, b.id, {
            status: "active",
            validUntil: null,
          });
        await db.run("UPDATE memories SET details=details-'state' WHERE id=?", [
          b.id,
        ]);
      } else if (action === "pin")
        await db.run(
          "UPDATE memories SET pinned=NOT pinned,updated_at=? WHERE id=?",
          [nowIso(), b.id],
        );
      else
        await db.run(
          "UPDATE memories SET status=?,details=details||?::jsonb,updated_at=? WHERE id=?",
          [
            action === "confirm" ? "active" : "archived",
            JSON.stringify(
              action === "confirm"
                ? { verified: nowIso(), state: "confirmed" }
                : { state: action === "reject" ? "rejected" : "archived" },
            ),
            nowIso(),
            b.id,
          ],
        );
      await c.track(t, u, "change", { action });
      return { ok: true };
    });
  });
}
