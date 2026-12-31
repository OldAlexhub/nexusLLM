import { createHash } from "node:crypto";
import type { Db } from "../db";
import type { MemoryService, Memory } from "./index";
import { AppError, nowIso, newId } from "../shared";
import {
  extract,
  describe,
  normalize,
  options,
  period,
  intent,
  sensitive,
  secret,
  explicit,
  temporary,
  type Extra,
  type Options,
  type Category,
} from "./understand";
import { blobToVector, dot } from "../knowledge/embedder";
import { freemem } from "node:os";
export type Origin = {
  conversation?: string;
  message?: string;
  mentioned?: string;
  zone?: string;
  method: string;
  change?: boolean;
  error?: boolean;
  retention?: Options["retention"];
};
export type Details = Extra & {
  method?: string;
  state?: string;
  language?: string;
  retention?: string;
  verified?: string;
  sensitive?: boolean;
  period?: ReturnType<typeof period>;
};
type Entry = {
  predecessor: string | null;
  id: string;
  tenant_id: string;
  user_id: string;
  project_id: string | null;
  content: string;
  created_at: string;
  details: Details;
  slot: string | null;
  category: Category;
  revision: number;
  status: string;
  pinned: boolean;
  valid_until: string | null;
};
export const owned =
  "tenant_id=? AND user_id=? AND scope IN ('user','project')";
export const conflict =
  "m.status='active' AND EXISTS(SELECT 1 FROM memories b WHERE b.tenant_id=m.tenant_id AND b.user_id=m.user_id AND b.project_id IS NOT DISTINCT FROM m.project_id AND b.fact_key=m.fact_key AND lower(trim(b.fact_value))<>lower(trim(m.fact_value)) AND b.status='active' AND (b.valid_until IS NULL OR b.valid_until>now()::text))";
export class MemoryCenter {
  constructor(
    readonly db: Db,
    readonly service: MemoryService,
  ) {}
  extract = extract;
  async settings(t: string, u: string) {
    const row = await this.db.get<{ auto_suggest: boolean; settings: unknown }>(
      "SELECT auto_suggest,settings FROM memory_preferences WHERE tenant_id=? AND user_id=?",
      [t, u],
    );
    return options.parse({
      mode: row?.auto_suggest ? "suggest" : "explicit",
      ...(row?.settings as object),
    });
  }
  async configure(t: string, u: string, value: Options) {
    const previous = await this.settings(t, u);
    return this.db.transaction(async () => {
      await this.db.run(
        "INSERT INTO memory_preferences(tenant_id,user_id,settings,auto_suggest) VALUES(?,?,?::jsonb,?::boolean) ON CONFLICT(tenant_id,user_id) DO UPDATE SET settings=excluded.settings,auto_suggest=excluded.auto_suggest",
        [t, u, JSON.stringify(value), String(value.mode === "suggest")],
      );
      if (!value.training)
        await this.db.run(
          "DELETE FROM memory_examples WHERE memory_id IN (SELECT id FROM memories WHERE " +
            owned +
            ")",
          [t, u],
        );
      if (previous.policy !== value.policy)
        await this.track(t, u, "policy", {
          from: previous.policy,
          to: value.policy,
        });
      return value;
    });
  }
  async track(t: string, u: string, kind: string, data: object) {
    await this.db.run(
      "INSERT INTO memory_events(tenant_id,user_id,kind,metrics) SELECT ?,?,?,?::jsonb WHERE EXISTS(SELECT 1 FROM users WHERE id=?) AND EXISTS(SELECT 1 FROM tenants WHERE id=?)",
      [t, u, kind, JSON.stringify(data), u, t],
    );
  }
  async link(id: string, origin?: Origin) {
    if (origin?.message && origin.conversation) {
      if (
        await this.db.get("SELECT 1 FROM memory_erased WHERE message_id=?", [
          origin.message,
        ])
      )
        throw AppError.conflict("Source has been forgotten.");
      await this.db.run(
        "INSERT INTO memory_origins VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
        [id, origin.conversation, origin.message, origin.mentioned ?? nowIso()],
      );
    }
  }
  async describe(
    id: string,
    content: string,
    origin?: Origin,
    extra?: Extra,
    category?: Category,
  ) {
    const r = (await this.db.get<Entry>("SELECT * FROM memories WHERE id=?", [
      id,
    ]))!;
    const info = describe(content),
      at = origin?.mentioned ?? r.created_at;
    const p = period(content, new Date(at), origin?.zone);
    const cat = category ?? info.category,
      retention = origin?.retention ?? "persistent";
    const expiry =
      retention === "temporary" ? 1 : retention === "short" ? 30 : 0;
    const details: Details = {
      subject: info.subject,
      relation: info.relation,
      object: info.object,
      method: origin?.method ?? "direct",
      sensitive: info.sensitive,
      language: info.language,
      retention,
      period: p,
      ...(cat === "goal" ? { stage: "active" as const, priority: 3 } : {}),
      ...extra,
    };
    const slot = info.slot ?? null;
    let prior: string | null = null;
    const exclusive =
      !!slot &&
      !["episodic", "reflective", "goal", "procedural", "behavioral"].includes(
        cat,
      ) &&
      ![
        "issue",
        "constraint",
        "milestone",
        "next",
        "preference",
        "study",
      ].includes(slot);
    if (
      r.user_id &&
      slot &&
      (origin?.change || info.change) &&
      (exclusive || cat === "goal")
    ) {
      const old = await this.db.all<Entry>(
        "SELECT * FROM memories WHERE " +
          owned +
          " AND project_id IS NOT DISTINCT FROM ? AND slot=? AND category=? AND id<>? AND status='active' AND (starts IS NULL OR starts<=?) FOR UPDATE",
        [r.tenant_id, r.user_id, r.project_id, slot, cat, id, p?.start ?? at],
      );
      if (cat !== "goal" || old.length === 1)
        for (const prev of old) {
          prior = prev.id;
          const state =
            origin?.error ||
            /never true|mistake|incorrect|كان غلط/.test(normalize(content))
              ? "error"
              : "superseded";
          await this.db.run(
            "UPDATE memories SET status='archived',valid_until=least(valid_until,?),updated_at=?,details=details||?::jsonb WHERE id=?",
            [p?.start ?? at, nowIso(), JSON.stringify({ state }), prev.id],
          );
        }
    }
    // A slot can disambiguate context, but should never turn two independent goals into a contradiction.
    const key = exclusive ? slot : null;
    const value = info.object ?? content;
    await this.db.run(
      "UPDATE memories SET category=?,slot=?,starts=?,predecessor=?,details=?::jsonb,pinned=pinned OR ?::boolean,valid_until=coalesce(valid_until,?),fact_key=?,fact_value=? WHERE id=?",
      [
        cat,
        slot,
        cat === "goal" ? null : (p?.start ?? null),
        prior,
        JSON.stringify(details),
        String(retention === "pinned"),
        expiry
          ? new Date(Date.parse(at) + expiry * 86400000).toISOString()
          : null,
        key,
        key ? value : null,
        id,
      ],
    );
    await this.link(id, origin);
  }
  async one(t: string, u: string, id: string) {
    const row = await this.db.get<Entry>(
      "SELECT * FROM memories WHERE " + owned + " AND id=?",
      [t, u, id],
    );
    if (!row) throw AppError.notFound("Memory");
    return row;
  }
  async source(id: string) {
    return this.db.get<{
      conversation_id: string;
      message_id: string;
      mentioned: string;
    }>(
      "SELECT * FROM memory_origins WHERE memory_id=? ORDER BY mentioned DESC LIMIT 1",
      [id],
    );
  }

  private async forget(
    t: string,
    u: string,
    project: string | null,
    conv: string,
    text: string,
  ) {
    return this.db.transaction(async () => {
      await this.db.get("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
        "memory:" +
          JSON.stringify([
            t,
            project ? "project" : "user",
            u,
            project ?? "",
            "",
            "",
          ]),
      ]);
      const args = [t, u, project, conv];
      const confirm = text.match(/^confirm forget ([a-z0-9_]+)$/)?.[1];
      const previous = await this.db.get<{
        metrics: { token: string; all: boolean; digest: string };
      }>(
        "SELECT metrics FROM memory_events WHERE tenant_id=? AND user_id=? AND kind='forget_request' AND metrics->>'conversation'=? AND occurred>now()-interval '10 minutes' ORDER BY id DESC LIMIT 1 FOR UPDATE",
        [t, u, conv],
      );
      const all = confirm
        ? previous?.metrics.all
        : /conversation|المحادثة/.test(text);
      if (confirm && previous?.metrics.token !== confirm)
        return {
          reply: "No matching confirmation. Ask to forget the memory again.",
        };
      const rows = await this.db.all<{ id: string; revision: number }>(
        "SELECT id,revision FROM memories WHERE " +
          owned +
          " AND project_id IS NOT DISTINCT FROM ? AND id IN (SELECT memory_id FROM memory_origins WHERE conversation_id=?) ORDER BY id LIMIT 501 FOR UPDATE",
        args,
      );
      const pending = await this.db.all<{ id: string; message_id: string }>(
        "SELECT id,message_id FROM memory_suggestions WHERE tenant_id=? AND user_id=? AND project_id IS NOT DISTINCT FROM ? AND conversation_id=? AND memory_id IS NULL ORDER BY id LIMIT 501 FOR UPDATE",
        args,
      );
      const count = rows.length + pending.length;
      if (!count)
        return {
          reply:
            "I found no saved memories or suggestions from this conversation. The chat is unchanged.",
        };
      if ((!all && count !== 1) || count > 500)
        return {
          reply:
            "Select the records to remove in Memory Center. The conversation ID is " +
            conv +
            ".",
        };
      const digest = createHash("sha256")
        .update(JSON.stringify([rows, pending]))
        .digest("hex");
      await this.db.run(
        "DELETE FROM memory_events WHERE tenant_id=? AND user_id=? AND kind='forget_request' AND metrics->>'conversation'=?",
        [t, u, conv],
      );
      if (!confirm) {
        const token = newId("remove").toLowerCase();
        await this.track(t, u, "forget_request", {
          conversation: conv,
          token,
          all,
          digest,
        });
        return {
          reply:
            "This permanently deletes " +
            rows.length +
            " linked memories and " +
            pending.length +
            " suggestions from this chat, including linked versions, shared copies and derived records. The chat itself stays. To proceed within 10 minutes, reply exactly with: Confirm forget " +
            token,
        };
      }
      if (digest !== previous?.metrics.digest)
        return {
          reply:
            "The records changed. Ask to forget them again before confirming.",
        };
      for (const s of pending) {
        await this.db.run(
          "INSERT INTO memory_erased(memory_id,message_id) VALUES(?,?) ON CONFLICT DO NOTHING",
          [s.id, s.message_id],
        );
        await this.db.run("DELETE FROM memory_suggestions WHERE id=?", [s.id]);
      }
      for (const m of rows)
        await this.db.run("DELETE FROM memories WHERE id=?", [m.id]);
      await this.db.run(
        "DELETE FROM memory_events WHERE tenant_id=? AND user_id=? AND kind='observation' AND metrics->>'conv'=?",
        [t, u, conv],
      );
      await this.track(t, u, "erase", { count });
      return {
        reply: "Forgot the confirmed records. The original chat is unchanged.",
      };
    });
  }
  async command(
    t: string,
    u: string,
    project: string | null,
    conversation: string,
    message: string,
    text: string,
    zone: string,
    disabled: boolean,
  ): Promise<{ reply?: string; saved?: Memory; pending?: number }> {
    const n = normalize(text),
      prefs = await this.settings(t, u);
    const requested = explicit.test(n),
      ar = /[\u0600-\u06ff]/.test(text);
    if (disabled || prefs.mode === "disabled")
      return requested
        ? { reply: "Memory is off for this conversation. Nothing was saved." }
        : {};
    if (/^(?:don['’]?t remember|do not remember|متفتكرش)/.test(n))
      return {
        reply:
          "I won’t save that as a memory. The conversation stays in chat history.",
      };
    if (
      /^(?:remember|save) (?:your |that |the )?(?:last )?(?:recommendation|advice)$/.test(
        n,
      )
    ) {
      if (prefs.categories?.episodic === "disabled")
        return { reply: "Episodic memory is disabled." };
      return this.confirmRecommendation(t, u, project, conversation, message);
    }
    const where = owned + " AND project_id IS NOT DISTINCT FROM ?",
      args = [t, u, project];
    const latest = async () =>
      this.db.all<Entry>(
        "SELECT * FROM memories WHERE " +
          where +
          " AND status='active' AND id IN (SELECT memory_id FROM memory_origins WHERE conversation_id=?) ORDER BY updated_at DESC LIMIT 2",
        [...args, conversation],
      );
    if (
      /^(?:forget (?:that|this|that conversation|this conversation)|انسي الموضوع ده|امسح المعلومة دي|امسح المحادثة|confirm forget [a-z0-9_]+)$/.test(
        n,
      )
    )
      return this.forget(t, u, project, conversation, n);
    if (/^(?:forget|delete my memor|انسي|امسح المعلومة)/.test(n))
      return {
        reply:
          "Select the memory or conversation in Memory Center → Privacy and Settings and confirm deletion. This keeps the original chat.",
      };
    if (
      /^(?:that (?:is|was) (?:no longer|never) true|you misunderstood|i no longer work there|المعلومة دي غلط|انا غيرت رايي$|i changed my mind$)/.test(
        n,
      )
    ) {
      const rows = /no longer work/.test(n)
        ? await this.db.all<Entry>(
            "SELECT * FROM memories WHERE " +
              where +
              " AND status='active' AND slot='employer' LIMIT 2",
            args,
          )
        : await latest();
      if (rows.length !== 1)
        return {
          reply: "Which memory should I correct? Select it in Memory Center.",
        };
      const state = /no longer/.test(n) ? "superseded" : "error";
      await this.db.run(
        "UPDATE memories SET status='archived',valid_until=?,updated_at=?,details=details||?::jsonb WHERE id=? AND " +
          where,
        [nowIso(), nowIso(), JSON.stringify({ state }), rows[0]!.id, ...args],
      );
      return {
        reply:
          state === "error"
            ? "Marked the earlier memory as incorrect."
            : "That memory is now historical.",
      };
    }
    const i = intent(text, zone);
    const why =
      /^(?:why do you (?:think|believe)|where did you get|how do you know|مصدر|عرفت منين)/.test(
        n,
      );
    if (
      why ||
      i.resume ||
      (/^(?:which|when|how|what|why|where|who)\b/.test(n) &&
        i.history &&
        i.keys.length > 0 &&
        !i.reconsider) ||
      /^(?:what (?:do you remember|have you learned|did we decide|was my|is my|were the next)|show (?:me )?my .*goals|who (?:is|was) my|where (?:was i working|do i work)|(?:انت )?فاكر|انا بشتغل فين)/.test(
        n,
      )
    ) {
      const disputed = await this.db.get(
        "SELECT id FROM memories m WHERE " +
          where +
          " AND " +
          conflict +
          " AND (slot=ANY(?::text[]) OR fact_key=ANY(?::text[])) LIMIT 1",
        [...args, "{" + i.keys.join() + "}", "{" + i.keys.join() + "}"],
      );
      if (disputed)
        return {
          reply:
            "I found conflicting memories. Which value is current? Review the sources in Memory Center.",
        };
      const rows = await this.service.retrieve(
        { tenantId: t, userId: u, projectId: project, timeZone: zone },
        text,
        8,
      );
      if (why && !rows.length) {
        const previous = await this.db.get<{ meta: string }>(
          "SELECT meta FROM messages WHERE tenant_id=? AND conversation_id=? AND role='assistant' AND status='complete' ORDER BY ordinal DESC LIMIT 1",
          [t, conversation],
        );
        const ids = previous
          ? JSON.parse(previous.meta || "{}")?.memoryIds
          : undefined;
        const last =
          Array.isArray(ids) && ids.length
            ? await this.db.all<Entry>(
                "SELECT * FROM memories WHERE " +
                  where +
                  " AND id IN (" +
                  ids
                    .slice(0, 8)
                    .map(() => "?")
                    .join() +
                  ") AND status='active'",
                [...args, ...ids.slice(0, 8)],
              )
            : await latest();
        if (last.length === 1)
          rows.push(
            ...(await this.service.revalidate(
              { tenantId: t, userId: u, projectId: project },
              text,
              [await this.service.require(t, last[0]!.id)],
            )),
          );
      }
      if (!rows.length)
        return {
          reply:
            "I couldn't find an authorized memory for that. Which project or detail should I look up?",
        };
      if (
        i.resume &&
        !project &&
        new Set(rows.filter((m) => m.category === "goal").map((m) => m.id))
          .size > 1
      )
        return {
          reply:
            "Which objective should we resume? " +
            rows
              .filter((m) => m.category === "goal")
              .slice(0, 3)
              .map((r) => r.content)
              .join(" / "),
        };
      const snapshot =
        project &&
        (i.resume ||
          i.keys.includes("architecture") ||
          i.keys.includes("stack"))
          ? await this.snapshot(t, u, project)
          : "";
      const lines = [];
      for (const r of rows) {
        const src = await this.source(r.id);
        const milestones = r.details?.milestones
          ?.map((m) => (m.evidence ? "Completed " : "Open ") + m.title)
          .join(", ");
        lines.push(
          "- " +
            r.content +
            (milestones ? " · " + milestones : "") +
            " (" +
            (r.status === "archived" ? "historical, " : "") +
            (r.details?.period?.expression ??
              (r.starts ?? r.createdAt).slice(0, 10)) +
            " · " +
            (src
              ? "conversation " +
                src.conversation_id +
                " / " +
                src.message_id +
                " · " +
                src.mentioned.slice(0, 10)
              : r.source + " " + r.id) +
            ")",
        );
      }
      return {
        reply:
          snapshot +
          (i.resume
            ? "Saved context to resume from. Check current files before relying on implementation details.\n"
            : "") +
          lines.join("\n"),
      };
    }
    let c = extract(text);
    if (!c && /^(?:remember this|keep this in mind|افتكر الكلام ده)$/.test(n)) {
      const prev = await this.db.get<{ id: string; content: string }>(
        "SELECT id,content FROM messages WHERE tenant_id=? AND conversation_id=? AND role='user' AND id<>? ORDER BY created_at DESC LIMIT 1",
        [t, conversation, message],
      );
      if (prev) {
        message = prev.id;
        c = extract("Remember " + prev.content);
      }
    }
    if (!c)
      return requested
        ? {
            reply:
              "Nothing saved. State one durable fact in your own words without credentials or quoted material.",
          }
        : {};
    const mode = prefs.categories?.[c.category] ?? prefs.mode;
    if (mode === "disabled" || (!requested && mode === "explicit"))
      return requested ? { reply: "That memory category is disabled." } : {};
    if (c.sensitive && !prefs.sensitive)
      return requested
        ? {
            reply:
              "Sensitive memory is off. Review Privacy and Settings to enable it.",
          }
        : {};
    if (
      !requested &&
      (mode === "suggest" ||
        c.category === "relational" ||
        c.category === "reflective")
    ) {
      return {
        pending: await this.suggest(
          t,
          u,
          project,
          conversation,
          message,
          c.content,
          c.slot ?? c.category,
        ),
      };
    }
    const source = await this.db.get<{ created_at: string }>(
      "SELECT created_at FROM messages WHERE id=? AND tenant_id=? AND conversation_id=? AND role='user'",
      [message, t, conversation],
    );
    if (!source) throw AppError.notFound("Source message");
    const saved = await this.service.add({
      tenantId: t,
      userId: u,
      projectId: project,
      scope: project ? "project" : "user",
      source: "user_stated",
      content: c.content,
      kind: c.category === "preference" ? "preference" : "semantic",
      importance: requested
        ? 0.85
        : c.category === "goal" || project
          ? 0.75
          : 0.55,
      origin: {
        message,
        conversation,
        mentioned: source.created_at,
        zone,
        method: requested ? "explicit" : "automatic",
        change: c.change,
        error: /^correction\b/.test(n),
        retention: prefs.retention,
      },
    });
    const disputed = await this.db.get(
      "SELECT id FROM memories m WHERE id=? AND " + conflict,
      [saved.id],
    );
    return {
      saved,
      reply: disputed
        ? "I found conflicting memories. Which is correct? Both are excluded from recall until resolved."
        : requested
          ? ar
            ? "تم حفظ المعلومة في الذاكرة."
            : project
              ? "Saved to this project’s memory."
              : "Saved to your personal memory. You can review it in Memory."
          : undefined,
    };
  }
  async suggest(
    t: string,
    u: string,
    project: string | null,
    conv: string,
    msg: string,
    content: string,
    key: string,
  ) {
    if (secret(content)) return 0;
    return (
      await this.db.run(
        "INSERT INTO memory_suggestions(id,tenant_id,user_id,project_id,conversation_id,message_id,fact_key,fact_value,content,created_at,payload) SELECT ?,?,?,?,?,?,?,?,?,?,?::jsonb WHERE NOT EXISTS(SELECT 1 FROM memory_erased WHERE message_id=?) AND (SELECT count(*) FROM memory_suggestions WHERE tenant_id=? AND user_id=? AND status='pending')<100 ON CONFLICT DO NOTHING",
        [
          newId("suggestion"),
          t,
          u,
          project,
          conv,
          msg,
          key,
          describe(content).object ?? content,
          content,
          nowIso(),
          JSON.stringify({
            category: key.startsWith("behavior ")
              ? "behavioral"
              : describe(content).category,
          }),
          msg,
          t,
          u,
        ],
      )
    ).changes;
  }

  async snapshot(t: string, u: string, project: string) {
    const files = await this.db.all<{
      path: string;
      revision: number;
      updated_at: string;
      content: string;
    }>(
      "SELECT f.path,r.revision,r.updated_at,left(f.content,16000) content FROM coding_repositories r JOIN coding_files f ON f.repository_id=r.id WHERE r.tenant_id=? AND r.user_id=? AND r.project_id=? AND f.path IN ('package.json','requirements.txt','Cargo.toml','go.mod','pyproject.toml','pom.xml','composer.json','README.md') ORDER BY f.path LIMIT 8",
      [t, u, project],
    );
    if (!files.length) return "";
    const technologies = new Set<string>();
    for (const f of files)
      for (const match of f.content.matchAll(
        /\b(?:react|vue|svelte|express|next|postgres(?:ql)?|sqlite|mongodb|django|flask|fastapi|angular|prisma|typescript|redis|mysql|laravel|spring)\b/gi,
      ))
        technologies.add(match[0].toLowerCase());
    return (
      "Imported snapshot r" +
      files[0]!.revision +
      " (" +
      files[0]!.updated_at.slice(0, 10) +
      "). Checked " +
      files.map((f) => f.path).join(", ") +
      ". " +
      (technologies.size
        ? "Mentions " + [...technologies].join(", ") + ". "
        : "") +
      "Verify against the current working tree before editing.\n"
    );
  }
  async confirmRecommendation(
    t: string,
    u: string,
    project: string | null,
    conversation: string,
    current: string,
  ) {
    const s = await this.db.get<{
      content: string;
      id: string;
      meta: string;
      created_at: string;
    }>(
      "SELECT m.id,m.content,m.created_at,m.meta FROM messages m JOIN conversations c ON c.id=m.conversation_id AND c.tenant_id=m.tenant_id WHERE c.tenant_id=? AND c.user_id=? AND c.project_id IS NOT DISTINCT FROM ? AND c.id=? AND NOT c.temporary AND c.agent_id IS NULL AND m.role='assistant' AND m.status='complete' AND m.id<>? ORDER BY m.ordinal DESC LIMIT 1",
      [t, u, project, conversation, current],
    );
    if (
      !s ||
      s.content.length > 1000 ||
      !s.content.trim() ||
      /^(?:I could not verify|The answer was truncated|I couldn't find|I don.t have enough|I cannot verify|Saved to your|Saved to this project)/i.test(
        s.content.trim(),
      ) ||
      JSON.parse(s.meta || "{}")?.execution?.verification === "partial" ||
      JSON.parse(s.meta || "{}")?.skill === "memory" ||
      secret(s.content) ||
      (sensitive(s.content) && !(await this.settings(t, u)).sensitive)
    )
      return {
        reply:
          "Which recommendation should I remember? Summarize it in your own words.",
      };
    const pending = await this.suggest(
      t,
      u,
      project,
      conversation,
      s.id,
      "Previous recommendation (unverified): " + s.content,
      "recommendation",
    );
    return {
      pending,
      reply: pending
        ? "Review the recommendation in Memory Center to save it. It will remain labeled as model advice."
        : "No new suggestion was saved.",
    };
  }
  async refreshVectors(t: string, u: string, busy: () => boolean) {
    const model = await this.service.embeddingModel();
    if (!model) return 0;
    const rows = await this.db.all<{ id: string; content: string }>(
      "SELECT id,content FROM memories WHERE " +
        owned +
        " AND status='active' AND (embedding IS NULL OR embedding_model_id IS DISTINCT FROM ?) AND (valid_until IS NULL OR valid_until>?) ORDER BY updated_at DESC LIMIT 12",
      [t, u, model.id, nowIso()],
    );
    for (const row of rows) {
      if (busy()) break;
      await this.service.embedOne(row.id, row.content);
    }
    return rows.length;
  }
  async observe(
    t: string,
    u: string,
    project: string | null,
    conv: string,
    msg: string,
    text: string,
  ) {
    const prefs = await this.settings(t, u);
    if (
      !prefs.behavior ||
      prefs.mode === "disabled" ||
      prefs.mode === "explicit" ||
      prefs.categories?.behavioral === "disabled" ||
      temporary(text) ||
      secret(text) ||
      /[?"“”\n]|translate|rewrite/i.test(text)
    )
      return 0;
    for (const [pattern, label] of [
      ["keep it short", "concise replies"],
      ["use bullet points", "bullet lists"],
      ["show an example", "examples"],
      ["use python for analysis", "Python for analysis"],
    ]) {
      if (!normalize(text).startsWith(pattern!)) continue;
      await this.track(t, u, "observation", { pattern, conv, msg, project });
      const row = await this.db.get<{ n: number }>(
        "SELECT count(distinct metrics->>'conv') n FROM memory_events WHERE tenant_id=? AND user_id=? AND kind='observation' AND metrics->>'pattern'=? AND metrics->>'project' IS NOT DISTINCT FROM ? AND occurred>now()-interval '90 days'",
        [t, u, pattern!, project],
      );
      if (
        (row?.n ?? 0) >= 3 &&
        !(await this.db.get(
          "SELECT 1 FROM memory_suggestions WHERE tenant_id=? AND user_id=? AND project_id IS NOT DISTINCT FROM ? AND fact_key=?",
          [t, u, project, "behavior " + pattern],
        ))
      )
        return this.suggest(
          t,
          u,
          project,
          conv,
          msg,
          "I prefer " + label + ".",
          "behavior " + pattern,
        );
    }
    return 0;
  }
  async health(t: string, u: string) {
    const disputes = await this.db.get(
      "SELECT count(*) FILTER(WHERE " +
        conflict +
        ") disputes,count(*) FILTER(WHERE updated_at::timestamptz<now()-interval '180 days') stale,count(*) FILTER(WHERE category='goal' AND details->>'stage'='active') goals,count(*) FILTER(WHERE category='goal' AND details->>'nextReview'<=?) dueGoals,count(*) FILTER(WHERE revision>=4) frequentChanges,count(*) FILTER(WHERE category='preference' AND last_used IS NULL AND importance>=0.8) unusedPreferences FROM memories m WHERE " +
        owned +
        " AND status='active'",
      [nowIso().slice(0, 10), t, u],
    );
    const trends = await this.db.all(
      "SELECT (occurred>now()-interval '7 days') recent,kind,metrics->>'policy' policy,metrics->>'language' language,count(*) n,count(*) FILTER(WHERE metrics->>'count'='0') misses,count(*) FILTER(WHERE metrics->>'cross'='true') cross_language,count(*) FILTER(WHERE metrics->>'category'='relational') relationships FROM memory_events WHERE tenant_id=? AND user_id=? AND occurred>now()-interval '14 days' GROUP BY 1,2,3,4",
      [t, u],
    );
    return { review: disputes, health: trends };
  }
  async duplicateHints(t: string, u: string) {
    // Reuse cached vectors only. Similarity can flag a pair but cannot merge it.
    const rows = await this.db.all<{
      embedding: Uint8Array;
      project_id: string | null;
      embedding_model_id: string;
    }>(
      "SELECT embedding,project_id,embedding_model_id FROM memories WHERE " +
        owned +
        " AND status='active' AND embedding IS NOT NULL ORDER BY updated_at DESC LIMIT 64",
      [t, u],
    );
    const vectors = rows.map((r) => blobToVector(r.embedding));
    let pairs = 0;
    for (const [j, r] of rows.entries())
      for (let k = 0; k < j; k++)
        if (
          r.project_id === rows[k]!.project_id &&
          r.embedding_model_id === rows[k]!.embedding_model_id &&
          dot(vectors[j]!, vectors[k]!) > 0.86
        )
          pairs++;
    return { examined: rows.length, pairs };
  }
  async maintain(
    t: string,
    u: string,
    weekly: boolean,
    manual = false,
    busy = () => false,
  ) {
    // Vector inference can take seconds. Never hold owner locks during that work.
    const indexed =
      weekly || manual || busy() ? 0 : await this.refreshVectors(t, u, busy);
    if (busy()) return;
    return this.db.transaction(async () => {
      const key = weekly ? "weekly" : "nightly";
      const lock = await this.db.get<{ ok: boolean }>(
        "SELECT pg_try_advisory_xact_lock(hashtextextended(?,0)) ok",
        ["maintain:" + t + ":" + u],
      );
      if (!lock?.ok) return;
      const due = await this.db.get(
        "SELECT 1 FROM memory_preferences WHERE tenant_id=? AND user_id=? AND (" +
          key +
          " IS NULL OR " +
          key +
          "::timestamptz < now() - interval '" +
          (weekly ? "7 days" : "23 hours") +
          "')",
        [t, u],
      );
      if (!due && !manual) return;
      const result = weekly ? undefined : await this.service.consolidate(t, u);
      if (!weekly) {
        const projects = await this.db.all<{ project_id: string }>(
          "SELECT DISTINCT project_id FROM memories WHERE " +
            owned +
            " AND project_id IS NOT NULL LIMIT 8",
          [t, u],
        );
        for (const p of projects)
          await this.service.consolidate(t, u, p.project_id);
      }
      const { review, health } = await this.health(t, u);
      const duplicates = await this.duplicateHints(t, u);

      await this.track(t, u, key, {
        result,
        review,
        health,
        indexed,
        duplicates,
      });
      await this.db.run(
        "UPDATE memory_preferences SET " +
          key +
          "=? WHERE tenant_id=? AND user_id=?",
        [nowIso(), t, u],
      );
      await this.db.run(
        "DELETE FROM memory_events WHERE tenant_id=? AND user_id=? AND kind IN ('lookup','observation') AND occurred<now()-interval '90 days'",
        [t, u],
      );
      return { result, review, health };
    });
  }
  async tick(busy: () => boolean) {
    if (freemem() < 1024 ** 3 || busy()) return;
    const hour = new Date().getHours();
    const rows = await this.db.all<{
      tenant_id: string;
      user_id: string;
      settings: Options;
    }>(
      "SELECT * FROM memory_preferences WHERE lifecycle_permit(tenant_id,user_id,'maintenance') AND (settings->>'hour')::int<=? AND settings->>'mode'<>'disabled' AND ((settings->>'nightly'='true' AND (nightly IS NULL OR nightly::timestamptz<now()-interval '23 hours')) OR (settings->>'weekly'='true' AND (weekly IS NULL OR weekly::timestamptz<now()-interval '7 days'))) LIMIT 4",
      [hour],
    );
    for (const r of rows)
      for (const weekly of [false, true])
        if (!busy() && r.settings[weekly ? "weekly" : "nightly"])
          await this.maintain(r.tenant_id, r.user_id, weekly, false, busy);
  }
}
