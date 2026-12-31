import { render, type formats } from "./datasets";
import { AppError } from "../shared";
import {
  eligible,
  partitions,
  validateExample,
  type Example,
} from "./isolation";
import type { Learning } from "./index";
import { where, type Scope } from "./report";
import { restricted, version } from "./diagnosis";
export type Decision =
  | "approve"
  | "withdraw"
  | "dispute"
  | "reject"
  | "accept"
  | "cluster"
  | "delete"
  | "partial";
type Candidate = {
  experience_id: number;
  pool: string;
  example: Example;
  format: string;
  lineage: Record<string, unknown>;
  status: string;
  model: string;
  language: string;
  difficulty: string;
  domain: string;
};
async function check(l: Learning, s: Scope, rows: Candidate[]) {
  const p = await l.policy(s),
    training = (await l.ctx.memory.center.settings(s[0], s[1])).training;
  const guard = await partitions(l.db, s[0]);
  for (const c of rows) {
    if (
      !c.example ||
      !eligible(p, training, s[2], c.pool === "synthetic") ||
      validateExample(c.example, guard) !== "pending review" ||
      c.lineage.partition !== guard.stamp
    )
      throw AppError.forbidden(
        "Consent, source verification or evaluation partitions changed. Review again.",
      );
  }
  return guard;
}
export async function exportPool(
  l: Learning,
  s: Scope,
  pool: string,
  format: (typeof formats)[number] = "verified correction",
) {
  const p = await l.policy(s);
  if (!p.export || !p.review || !p.enabled)
    throw AppError.forbidden("Enable owner export and review first.");
  const data = await l.db.all<Candidate>(
    "SELECT c.*,e.model,e.language,e.difficulty,e.domain FROM learning_candidates c JOIN experiences e ON c.experience_id=e.id WHERE c.tenant_id=? AND c.user_id=? AND c.scope=? AND c.pool=? AND status='approved' ORDER BY experience_id LIMIT 501 FOR SHARE OF c,e",
    [...s, pool],
  );
  if (!data.length || data.length > 500)
    throw AppError.invalid(
      "Choose a reviewed pool containing 1 to 500 approved records.",
    );
  const guard = await check(l, s, data);
  return {
    version,
    pool,
    usage: "Local review only",
    scope: s[2] || "personal",
    records: data.map((c) => ({
      ...render(c.example, format, guard),
      experience: c.experience_id,
      format,
      projection: format !== c.format ? "synthetic view" : "reviewed source",
      model: c.model,
      domain: c.domain,
      language: c.language,
      difficulty: c.difficulty,
      source: c.lineage,
      verifiedBy: "dual arithmetic",
    })),
  };
}
export async function decision(
  l: Learning,
  s: Scope,
  id: number,
  action: Decision,
  cluster?: string,
) {
  const db = l.db;
  const x = await db.get<{
    event_id: number;
    response_id: string;
    population: string;
  }>(
    "SELECT event_id,response_id,population FROM experiences WHERE " +
      where +
      " AND id=? FOR UPDATE",
    [...s, id],
  );
  if (!x) throw AppError.notFound("Experience");
  if (action === "delete" || action === "withdraw") {
    if (x.response_id && x.population !== "feedback")
      await db.run(
        "DELETE FROM learning_events WHERE id IN (SELECT event_id FROM experiences WHERE " +
          where +
          " AND response_id=?)",
        [...s, x.response_id],
      );
    else
      await db.run("DELETE FROM learning_events WHERE " + where + " AND id=?", [
        ...s,
        x.event_id,
      ]);
    return { removed: true };
  }
  if (!(await l.policy(s)).review)
    throw AppError.forbidden("Human review is disabled.");
  const c = await db.get<Candidate>(
    "SELECT * FROM learning_candidates WHERE " +
      where +
      " AND experience_id=? FOR UPDATE",
    [...s, id],
  );
  if (action === "approve") {
    if (c?.status !== "pending review")
      throw AppError.invalid(
        "Only independently verified candidates can be approved.",
      );
    await check(l, s, [c]);
    await db.run(
      "UPDATE learning_candidates SET status='approved' WHERE experience_id=?",
      [id],
    );
  }
  const last = await db.get<{
    revision: { cluster?: string; excluded?: boolean };
  }>(
    "SELECT revision FROM learning_reviews WHERE experience_id=? ORDER BY id DESC LIMIT 1",
    [id],
  );
  const rev = { ...last?.revision };
  if (action === "cluster") {
    if (!cluster || restricted(cluster))
      throw AppError.invalid("Choose a non-sensitive cluster label.");
    rev.cluster = cluster;
  }
  if (["dispute", "reject", "partial"].includes(action)) {
    rev.excluded = true;
    await db.run(
      "UPDATE learning_candidates SET status=?,example=NULL WHERE experience_id=? OR experience_id IN (SELECT id FROM experiences WHERE parent_id=?)",
      [
        action === "partial"
          ? "partially verified"
          : action === "dispute"
            ? "disputed"
            : "rejected",
        id,
        id,
      ],
    );
  }
  if (action === "accept") rev.excluded = false;
  await db.run(
    "INSERT INTO learning_reviews(experience_id,decision,revision) VALUES(?,?,?::jsonb)",
    [id, action, JSON.stringify(rev)],
  );
  await db.run(
    "UPDATE learning_settings SET dirty=true,due=0 WHERE " + where,
    s,
  );
  return { reviewed: true };
}
export async function inspect(l: Learning, s: Scope, id: number) {
  const x = await l.db.get<{
    request_id: string;
    response_id: string;
    event_id: number;
    fingerprint: string;
    analysis: unknown;
  }>("SELECT * FROM experiences WHERE " + where + " AND id=?", [...s, id]);
  if (!x) throw AppError.notFound("Experience");
  const p = await l.policy(s);
  const original =
    p.conversation && p.review
      ? await l.db.get<{
          request: string;
          response: string;
          correction: string;
        }>(
          `SELECT q.content request,r.content response,CASE WHEN m.role='user' THEN m.content ELSE f.correction END correction FROM learning_events ev JOIN messages q ON q.id=? AND q.conversation_id=ev.conversation_id JOIN messages r ON r.id=? AND r.conversation_id=ev.conversation_id LEFT JOIN messages m ON m.id=ev.message_id LEFT JOIN feedback f ON ev.feedback_id=f.id WHERE ev.id=?`,
          [x.request_id, x.response_id, x.event_id],
        )
      : undefined;
  const related = await l.db.all(
    "SELECT id,at,outcome FROM experiences WHERE " +
      where +
      " AND fingerprint=? AND id<>? ORDER BY id DESC LIMIT 12",
    [...s, x.fingerprint, id],
  );
  const history = await l.db.all(
    "SELECT decision,at,revision FROM learning_reviews WHERE experience_id=? ORDER BY id DESC LIMIT 20",
    [id],
  );
  const candidate = await l.db.get(
    "SELECT format,pool,lineage,status FROM learning_candidates WHERE experience_id=? AND " +
      where,
    [id, ...s],
  );
  const procedure = await l.db.get(
    "SELECT memory_id,revision FROM learning_procedures WHERE experience_id=?",
    [id],
  );
  return {
    experience: x,
    history,
    related,
    candidate,
    procedure,
    original:
      original && !Object.values(original).some((v) => v && restricted(v))
        ? original
        : undefined,
  };
}
