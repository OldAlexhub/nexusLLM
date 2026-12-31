import type { Db, Params } from "../db";
import { hash, normal, type Policy } from "./diagnosis";
export const day = 86400000;
export type Scope = [string, string, string];
export const where = "tenant_id=? AND user_id=? AND scope=?";
export const columns = {
  domain: "domain",
  capability: "capability",
  language: "language",
  model: "model",
  difficulty: "difficulty",
  method: "method",
  strategy: "strategy",
  population: "population",
  adapter: "evidence->>'adapter'",
  reasoning: "evidence->>'reasoning'",
  tool: "evidence->>'tools'",
  retrieval: "evidence->>'retrieval'",
  role: "evidence->>'role'",
  cause: "analysis->'diagnosis'->>'primary'",
};
export type Filters = Partial<Record<keyof typeof columns, string>> & {
  from?: number;
  to?: number;
  q?: string;
};
export function filter(s: Scope, f: Filters) {
  const args: Params = [...s];
  let clause = where;
  for (const [key, col] of Object.entries(columns))
    if (f[key as keyof typeof columns]) {
      clause += " AND " + col + "=?";
      args.push(f[key as keyof typeof columns]!);
    }
  if (f.from) {
    clause += " AND at>=?";
    args.push(f.from);
  }
  if (f.to) {
    clause += " AND at<=?";
    args.push(f.to);
  }
  if (f.q) {
    clause +=
      " AND strpos(lower(concat_ws(' ',domain,capability,strategy,model,method,language,analysis->'diagnosis'->>'detail')),lower(?))>0";
    args.push(f.q);
  }
  return { args, clause };
}
export function interval(bad: number, n: number) {
  if (!n) return [0, 1] as const;
  const z = 1.96,
    k = z * z,
    m = bad / n,
    a = m + k / (2 * n),
    b = z * Math.sqrt((m * (1 - m) + k / (4 * n)) / n),
    d = 1 + k / n;
  return [Math.max(0, (a - b) / d), Math.min(1, (a + b) / d)] as const;
}
export type Stats = {
  domain: string;
  capability: string;
  population: string;
  model: string | null;
  language: string;
  difficulty: string;
  strategy: string;
  adapter: string | null;
  opportunities: number;
  failed: number;
  passed: number;
  unknown: number;
  first: number;
  recovered: number;
  recent: number;
  recentbad: number;
  older: number;
  olderbad: number;
  severity: number;
  latency: number | null;
  median: number | null;
  p95: number | null;
  ram: number | null;
  last: number;
  start: number;
  sample: number;
  controlled: number;
  cause: string;
  action: string;
  detail: string;
  quality: number;
  cost: number;
  workflows: number;
  latest: string;
  lastverified: number;
  tools: string;
  role: string;
  reasoning: string;
  retrieval: string;
  revision: string;
  sha: string;
};
export function rate(x: Stats, p: Policy, weight = 1) {
  const n = x.passed + x.failed,
    f = x.failed,
    ratio = n ? f / n : 0,
    ci = interval(f, n);
  const trend =
    x.recent && x.older ? x.recentbad / x.recent - x.olderbad / x.older : null;
  const before = interval(x.olderbad, x.older),
    current = interval(x.recentbad, x.recent);
  const regressed =
    x.recent >= p.minimum && x.older >= p.minimum && current[0] > before[1];
  const resolved =
    x.recent >= p.minimum &&
    x.older >= p.minimum &&
    current[1] < p.floor &&
    before[0] >= p.floor;
  const state = resolved
    ? "resolved"
    : regressed
      ? "recurring"
      : n < p.minimum
        ? "insufficient evidence"
        : trend !== null && current[1] < before[0]
          ? "improving"
          : f >= 3 && ci[0] >= p.floor
            ? "confirmed"
            : f >= 3 && ratio >= p.floor
              ? "emerging"
              : f
                ? "suspected"
                : "monitor";
  const supported = ["confirmed", "recurring"].includes(state);
  const focus = [
    ...p.domains,
    ...p.languages,
    ...p.skills,
    ...p.professional,
    ...p.specialists,
    ...p.retain,
    ...p.projects,
  ].some((y) =>
    normal([x.domain, x.capability, x.language, x.strategy].join(" ")).includes(
      normal(y),
    ),
  );
  const factors = {
    rate: ci[0] * 30,
    frequency: Math.min(12, f),
    severity: Math.min(15, x.severity * 3),
    trend: regressed ? 10 : 0,
    impact: Math.min(8, x.workflows * 2),
    quality: 10 * x.quality,
    cost: 5 / (1 + (x.cost || 0) / (1000 * p.budget)),
    opportunity: ratio * 10,
  };
  const score = Math.min(
    supported ? 100 : state === "emerging" ? 44 : 19,
    Math.round(
      Object.values(factors).reduce((a, b) => a + b, 0) *
        (focus ? p.priorityBoost : 1) *
        weight,
    ),
  );
  const level =
    n < p.minimum
      ? "insufficient evidence"
      : score >= 80
        ? "critical"
        : score >= 60
          ? "high"
          : score >= 40
            ? "medium"
            : score >= 20
              ? "low"
              : "monitor";
  const modelGap = supported && x.controlled >= p.minimum;
  const remediation = modelGap
    ? ["reasoning strategy", "targeted practice", "model training assessment"]
    : [x.action || "human review"];
  const id = hash(
    JSON.stringify([
      x.domain,
      x.capability,
      x.population,
      x.strategy,
      x.language,
      x.model,
      x.adapter,
      x.difficulty,
      x.sha,
      x.revision,
      x.reasoning,
      x.tools,
      x.retrieval,
      x.role,
    ]),
  ).slice(0, 24);
  return {
    ...x,
    id,
    n,
    ratio: n ? ratio : null,
    ci,
    trend,
    state,
    regressed,
    supported,
    modelGap,
    score,
    level,
    factors,
    focus,
    weight,
    remediation,
  };
}
export type Profile = ReturnType<typeof rate>;
export function strategy(x: Profile, p: Policy) {
  return (
    x.n >= p.minimum &&
    x.passed / x.n >= 0.9 &&
    x.ci[1] < 0.4 &&
    x.population !== "feedback" &&
    x.population !== "academy" &&
    x.strategy !== "unknown"
  );
}
export function objective(x: Profile, all: Profile[]) {
  const dependencies = x.capability.includes("compound")
    ? all
        .filter((y) => y.supported && y.capability === "percentage")
        .map((y) => y.id)
    : [];
  const target = Math.min(1, Math.max(0.9, 1 - (x.ratio ?? 1) + 0.05));
  return {
    id: x.id,
    domain: x.domain,
    capability: x.capability,
    scope: x.population,
    model: x.model,
    evidence: x.sample,
    priority: x.level,
    score: x.score,
    title:
      x.domain === "mathematics"
        ? "Check " +
          (x.capability === "percentage" ? "percentages" : "arithmetic") +
          " with the calculator before answering"
        : "Review " + x.capability + " · " + x.remediation[0],
    baseline: x.n ? x.passed / x.n : null,
    interval: [1 - x.ci[1], 1 - x.ci[0]],
    target,
    dependencies,
    status: dependencies.length ? "pending evidence" : "proposed",
    difficulty: x.difficulty,
    method:
      x.domain === "mathematics"
        ? "two independent calculations"
        : x.domain === "programming"
          ? "isolated regression suite"
          : "independent reference and qualified review",
    exercises: x.capability.includes("percentage")
      ? [
          "Distinguish rates from percentage points",
          "Recompute synthetic changes with a zero-base check",
        ]
      : [
          "New synthetic " + x.capability + " examples",
          "Boundary conditions and negative controls",
        ],
    requirements:
      "Independent unseen evaluation with matched conditions and confidence bounds. Retain general skills.",
    costMs: x.latency,
    action: x.remediation,
  };
}
export function gap(x: Profile) {
  const action =
    x.cause === "memory"
      ? "ask the owner privately"
      : x.cause === "retrieval"
        ? "verify document coverage and ranking"
        : x.cause === "tool use"
          ? "inspect tool availability"
          : x.cause === "reasoning"
            ? "check supplied context"
            : x.detail?.includes("outdated")
              ? "propose dated research"
              : "request approved sources";
  return {
    topic: x.capability,
    domain: x.domain,
    source: x.sample,
    reason: x.detail,
    priority: x.level,
    at: x.last,
    action,
    stability: x.detail?.includes("outdated") ? "changing" : "unknown",
    status: x.state,
    privacy: "owner scope",
  };
}
export async function profiles(
  db: Db,
  s: Scope,
  p: Policy,
  f: Filters = {},
  now = Date.now(),
) {
  const q = filter(s, { ...f, from: f.from ?? now - p.window * day, to: f.to });
  const mid = Math.floor(
    ((f.to ?? now) + (f.from ?? now - p.window * day)) / 2,
  );
  // Count one latest observation per distinct problem and matched execution condition.
  const dims =
    "domain,capability,population,model,language,difficulty,strategy,adapter,tools,role,reasoning,retrieval,revision,sha";
  const rows = await db.all<Stats>(
    `WITH src AS (
 SELECT id,at,domain,coalesce(review->>'cluster',capability) capability,population,model,language,difficulty,strategy,
 evidence->>'adapter' adapter,evidence->>'tools' tools,evidence->>'role' role,evidence->>'reasoning' reasoning,
 evidence->>'retrieval' retrieval,evidence->>'revision' revision,evidence->>'sha' sha,
 outcome,elapsed,fingerprint,evidence->>'operation' operation,(evidence->>'ram')::float ram,
 coalesce((evidence->>'recovered')::boolean,false) recovered,at>=? recent,
 (analysis->'quality'->>'evidence')::float quality,(analysis->'quality'->>'importance')::float severity,
 analysis->'diagnosis' diag FROM experiences e LEFT JOIN LATERAL
 (SELECT revision review FROM learning_reviews WHERE experience_id=e.id ORDER BY id DESC LIMIT 1) v ON true
 WHERE ` +
      q.clause +
      ` AND coalesce(review->>'excluded','false')='false'
 ), unique_cases AS (SELECT DISTINCT ON (` +
      dims +
      `,fingerprint) * FROM src ORDER BY ` +
      dims +
      `,fingerprint,id DESC)
 SELECT ` +
      dims +
      `,count(*) opportunities,count(*) FILTER(WHERE outcome='failure') failed,
 count(*) FILTER(WHERE outcome='verified') passed,count(*) FILTER(WHERE outcome NOT IN ('failure','verified')) unknown,
 count(*) FILTER(WHERE outcome='verified' AND NOT recovered) first,count(*) FILTER(WHERE recovered) recovered,
 count(*) FILTER(WHERE recent AND outcome IN ('verified','failure')) recent,count(*) FILTER(WHERE recent AND outcome='failure') recentbad,
 count(*) FILTER(WHERE NOT recent AND outcome IN ('verified','failure')) older,count(*) FILTER(WHERE NOT recent AND outcome='failure') olderbad,
 count(*) FILTER(WHERE diag->>'controlled'='true') controlled,
 mode() WITHIN GROUP(ORDER BY diag->>'primary') FILTER(WHERE outcome='failure') cause,
 mode() WITHIN GROUP(ORDER BY diag->>'detail') FILTER(WHERE outcome='failure') detail,
 mode() WITHIN GROUP(ORDER BY diag->'actions'->>0) FILTER(WHERE outcome='failure') action,
 avg(quality) quality,max(severity) severity,count(distinct operation)+1 workflows,
 avg(elapsed) latency,sum(elapsed) cost,percentile_cont(0.5) WITHIN GROUP(ORDER BY elapsed) median,
 percentile_cont(0.95) WITHIN GROUP(ORDER BY elapsed) p95,max(ram) ram,min(at) start,max(at) last,
 max(at) FILTER(WHERE outcome IN ('failure','verified')) lastverified,
 (array_agg(outcome ORDER BY id DESC) FILTER(WHERE outcome IN ('failure','verified')))[1] latest,
 coalesce(max(id) FILTER(WHERE outcome='failure'),max(id)) sample
 FROM unique_cases GROUP BY ` +
      dims +
      ` ORDER BY count(*) DESC,domain,capability LIMIT 400`,
    [mid, ...q.args],
  );
  const goals = await db.all<{
    capability: string;
    weight: number;
    status: string;
    detail: { title: string };
    id: number;
  }>(
    "SELECT DISTINCT ON(capability) capability,weight,status,detail,id FROM learning_goals WHERE " +
      where +
      " ORDER BY capability,id DESC LIMIT 200",
    s,
  );
  const eligibleGoal = (x: Stats) =>
    goals.find((g) => [x.capability, x.domain].includes(g.capability)) ??
    goals.find(
      (g) =>
        !["rejected", "deferred", "archived"].includes(g.status) &&
        ([x.domain, x.capability, x.language].some(
          (label) =>
            label.length > 2 && normal(g.detail.title).includes(normal(label)),
        ) ||
          (x.language === "ar-EG" && /egyptian|مصري/i.test(g.detail.title))),
    );
  const list = rows
    .map((x) => rate(x, p, eligibleGoal(x)?.weight))
    .sort((a, b) => b.score - a.score);
  const active = list.filter(
    (x) =>
      x.failed &&
      !goals.some(
        (g) => g.capability === x.capability && g.status === "rejected",
      ),
  );
  const curriculum = active
    .filter(
      (x) =>
        x.supported &&
        !["archived", "deferred"].includes(eligibleGoal(x)?.status ?? ""),
    )
    .map((x) => ({
      ...objective(x, list),
      status:
        goals.find((g) => g.capability === x.capability)?.status ??
        objective(x, list).status,
    }));
  const strategies = list
    .filter((x) => strategy(x, p))
    .map((x) => ({
      id: x.id,
      domain: x.domain,
      capability: x.capability,
      procedure: x.strategy,
      accuracy: x.passed / x.n,
      n: x.n,
      interval: [1 - x.ci[1], 1 - x.ci[0]],
      latency: x.latency,
      sample: x.sample,
      status: "proposed procedural memory",
      alternatives: list
        .filter(
          (y) =>
            y.id !== x.id &&
            y.capability === x.capability &&
            y.population === x.population &&
            y.language === x.language &&
            y.difficulty === x.difficulty,
        )
        .map((y) => y.id)
        .slice(0, 6),
    }));
  const domains = [...new Set(list.map((x) => x.domain))];
  const coverage = {
    domains,
    underrepresented: domains.filter(
      (d) =>
        list.filter((x) => x.domain === d).reduce((n, x) => n + x.n, 0) <
        p.minimum,
    ),
    unseenPriorities: p.domains.filter(
      (d) => !domains.some((x) => normal(x) === normal(d)),
    ),
    regressions: list.filter((x) => x.regressed).map((x) => x.id),
    resolved: list.filter((x) => x.state === "resolved").map((x) => x.id),
    unresolved: active
      .filter((x) => x.supported && !curriculum.some((y) => y.id === x.id))
      .map((x) => x.id),
  };
  return {
    profiles: list,
    weaknesses: active,
    coverage,
    goals,
    curriculum,
    strategies,
    gaps: active
      .filter((x) =>
        ["memory", "knowledge", "retrieval", "tool use", "reasoning"].includes(
          x.cause,
        ),
      )
      .map(gap),
  };
}
