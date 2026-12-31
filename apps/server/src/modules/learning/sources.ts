import type { Db } from "../db";
import { classify } from "../orchestration/classify";
import {
  correction,
  validate,
  lang,
  normal,
  restricted,
  hash,
  type Evidence,
  type Policy,
} from "./diagnosis";
import { canonical, type Example } from "./isolation";
import type { Task } from "../automation/plan";
import type { Item } from "../evaluation/definition";
import type { Measurement } from "../evaluation/protocol";

export type Event = {
  id: number;
  tenant_id: string;
  user_id: string;
  scope: string;
  kind: string;
  ref: string;
  at: number;
  tries: number;
  task_id?: string;
  conversation_id?: string;
  message_id?: string;
};
export type Observation = {
  data: Evidence;
  key: string;
  unit?: string;
  request?: string;
  response?: string;
  sample?: Example;
  screen?: string[];
};
type Meta = {
  taskId?: string;
  seriesId?: string;
  labFixture?: boolean;
  execution?: {
    category: string;
    level: string;
    tools: string[];
    verification: string;
    mode: string;
    id: string;
    reasoning?: {
      strategy: string;
      corrections: unknown[];
      verified: number;
      claims: number;
    };
  };
  stats?: { latencyMs?: number };
  memoryIds?: string[];
  citations?: unknown[];
};
type Message = {
  id: string;
  role: string;
  content: string;
  model: string;
  status: string;
  usage: string;
  meta: string;
  ordinal: number;
};
const signal: Record<string, string> = {
  source: "wrong document",
  context: "missing memory",
  math: "arithmetic",
  technical: "failed test",
  intent: "intent",
  format: "format",
};
export async function conversation(
  db: Db,
  r: Event,
  p: Policy,
): Promise<Observation[]> {
  const list = await db.all<Message>(
    "SELECT id,role,content,model,status,usage,meta,ordinal FROM messages WHERE tenant_id=? AND conversation_id=? AND ordinal<=(SELECT ordinal FROM messages WHERE id=?) AND role IN ('user','assistant') ORDER BY ordinal DESC LIMIT 4",
    [r.tenant_id, r.conversation_id!, r.message_id!],
  );
  const current = list[0];
  if (!current) return [];
  const fb =
    r.kind === "feedback"
      ? await db.get<{ correction: string; rating: number; status: string }>(
          "SELECT correction,rating,status FROM feedback WHERE id=? AND created_by=? AND tenant_id=?",
          [r.ref, r.user_id, r.tenant_id],
        )
      : undefined;
  if (r.kind === "feedback" && (!fb || fb.status === "rejected")) return [];
  const follow = current.role === "user",
    response = list[+follow],
    request = list[+follow + 1];
  if (
    response?.role !== "assistant" ||
    request?.role !== "user" ||
    response.status === "cancelled"
  )
    return [];
  const fix = follow ? current.content : fb?.correction || undefined;
  const inputs = [request.content, response.content, fix ?? ""];
  if (inputs.some(restricted) || inputs.some((s) => s.length > 30000))
    return [];
  const repeat = !!fix && normal(fix) === normal(request.content);
  const kind = repeat ? "implicit" : fix ? correction(fix) : "";
  if (follow && (!p.corrections || !kind)) return [];
  if (!p.conversation && !p.corrections) return [];
  const split = response.content.split("=");
  const raw =
    split.length === 2 && canonical(split[0]!) === canonical(request.content)
      ? split[1]!
      : response.content;
  const check = validate(
    request.content,
    response.status === "complete" ? raw : "",
    fix,
  );
  const m = check.m,
    meta = JSON.parse(response.meta) as Meta,
    route = meta.execution;
  if (meta.taskId || meta.seriesId) return [];
  const lab = process.env.NODE_ENV === "test" && meta.labFixture === true;
  const previous = list[+follow + 2];
  const override =
    previous?.role === "assistant" &&
    previous.model &&
    response.model &&
    previous.model !== response.model;
  const category = m
    ? "mathematics"
    : route?.category || classify(request.content).category;
  const isFeedback = follow || !!fb;
  const fail = check.outcome === "failure",
    success = check.outcome === "verified";
  const verifiedFix =
    check.status === "independently verified" && !repeat && fail;
  const fault = fail
    ? m?.capability
    : !success && kind
      ? signal[kind]
      : undefined;
  const unclear = ![
    "implicit",
    "preference",
    "personal",
    "revision",
    "",
  ].includes(kind);
  const status = repeat ? "insufficient evidence" : check.status;
  const observation: Observation = {
    request: request.id,
    response: response.id,
    key: hash(canonical(m?.prompt ?? request.content)),
    screen: inputs,
    data: {
      domain: category,
      capability: m?.capability ?? category,
      outcome: isFeedback
        ? "unknown"
        : fail
          ? "failure"
          : success
            ? "verified"
            : response.status === "failed"
              ? "suspected"
              : "unknown",
      population: isFeedback ? "feedback" : lab ? "raw" : "operational",
      toolAvailable: lab || undefined,
      toolUsed: lab ? false : undefined,
      method: fail || success ? "dual arithmetic" : "none",
      strategy: route?.mode ?? "chat",
      language: lang(fix || request.content),
      outputLanguage: lang(response.content),
      model: response.model,
      elapsed: meta.stats?.latencyMs,
      difficulty: String(route?.level ?? "unspecified"),
      tools: route?.tools,
      reasoning: route?.reasoning?.strategy,
      retrieval: meta.memoryIds?.length
        ? "memory"
        : meta.citations?.length
          ? "knowledge"
          : "none",
      recovered:
        verifiedFix || !!(success && route?.reasoning?.corrections?.length),
      fault: unclear || !isFeedback ? fault : undefined,
      status,
      signal: kind || (fb ? "rating" : override ? "model changed" : undefined),
      origin: lab ? "synthetic" : isFeedback ? "user" : "assistant",
      tokens: response.usage
        ? JSON.parse(response.usage)?.completion_tokens
        : undefined,
      references: {
        route: route?.id,
        memoryCount: meta.memoryIds?.length,
        sourceCount: meta.citations?.length,
        rating: fb?.rating,
        claimsVerified: route?.reasoning?.verified,
        previous: check.outcome,
        verification: route?.verification,
      },
    },
  };
  if (verifiedFix && m && check.value !== undefined)
    observation.sample = {
      prompt: m.prompt,
      response: String(m.value),
      rejected: String(check.value),
    };
  return [observation];
}
export async function read(
  db: Db,
  r: Event,
  p: Policy,
): Promise<Observation[]> {
  const args = [r.ref, r.tenant_id, r.user_id],
    key = hash(r.kind + r.ref);
  if (r.kind==="evolution" && p.telemetry) {
    const x=await db.get<{details:{category:string;state:string}}>("SELECT details FROM evolution_events WHERE kind='feedback' AND tenant_id=? AND user_id=? AND run||'-'||(details->>'state')=?",[r.tenant_id,r.user_id,r.ref]);
    if(!x)return [];
    const {category,state}=x.details;
    return [{key,data:{domain:"model evolution",capability:category,population:"operations",method:"paired evaluation",outcome:["rollback","rejected"].includes(state)?"failure":"unknown",references:{status:state}}}];
  }
  if (r.kind === "messages" || r.kind === "feedback")
    return conversation(db, r, p);
  if (r.kind === "assignment_experiences") {
    const a = await db.get<Task & { series_id: string }>(
      "SELECT * FROM assignments WHERE id=? AND tenant_id=? AND user_id=? AND coalesce(project_id,'')=?",
      [r.task_id!, r.tenant_id, r.user_id, r.scope],
    );
    if (
      !a ||
      restricted(a.data.original) ||
      ![
        a.id + ":" + a.data.revision,
        a.id + ":" + a.data.revision + ":feedback",
      ].includes(r.ref) ||
      a.status === "cancelled"
    )
      return [];
    if (r.ref.endsWith(":feedback"))
      return [
        {
          key,
          data: {
            domain: a.data.category,
            capability: "task feedback",
            population: "feedback",
            signal: "task feedback",
            outcome: "unknown",
            method: "none",
          },
        },
      ];
    const nodes = a.data.nodes,
      failed = nodes.find(
        (n) => n.state === "failed" || (n.error && n.state !== "verified"),
      ),
      verified = nodes.find(
        (n) =>
          ["calculate", "analysis", "contracts", "tests"].includes(n.tool) &&
          n.state === "verified" &&
          n.result?.check,
      );
    const complete = a.status === "completed",
      failedTask = a.status === "failed" || a.status === "expired";
    const cause = failed?.error || a.data.failure || "";
    const fault =
      a.status === "expired"
        ? "deadline"
        : /resources|memory|quota|timeout|verification|database|dependency/i.test(
              cause,
            )
          ? cause.split(".")[0]
          : failed?.tool === "tests"
            ? "failed test"
            : failed
              ? "tool execution"
              : undefined;
    const domain = a.data.category,
      tool = failed?.tool ?? verified?.tool ?? domain;
    return [
      {
        key: hash(
          normal(a.data.original) +
            JSON.stringify(Object.values(a.data.versions).sort()),
        ),
        screen: [a.data.original],
        data: {
          domain,
          capability: tool,
          strategy: nodes.map((n) => n.tool).join(" → "),
          tools: nodes.map((n) => n.tool),
          role: (failed ?? verified)?.role,
          operation: failed?.id ?? verified?.id,
          method: failedTask
            ? "task state"
            : verified
              ? "operation check"
              : "none",
          population: a.series_id ? "scheduled" : "assignment",
          outcome: failedTask
            ? "failure"
            : complete && verified
              ? "verified"
              : "unknown",
          fault,
          model: nodes.find((n) => n.result?.model)?.result?.model,
          references: {
            revision: a.data.revision,
            checks: nodes
              .filter((n) => n.state === "verified")
              .map((n) => n.id),
            failed: failed?.id,
            series: a.series_id,
          },
          elapsed: a.data.used,
          ram: a.data.peakMB,
          attempts: a.data.attempts,
          recovered:
            complete &&
            (nodes.some((n) => n.tries > 1) ||
              (nodes.some(
                (n) =>
                  n.tool === "baseline" && n.result?.text.startsWith("Failed"),
              ) &&
                verified?.tool === "tests")),
          language: lang(a.data.original),
          origin: "assignment",
        },
      },
    ];
  }
  if (r.kind === "route_feedback") {
    const vote = await db.get<{ feedback: string; category: string }>(
      "SELECT feedback,category FROM routing_decisions WHERE id=? AND tenant_id=? AND user_id=?",
      args,
    );
    return vote?.feedback
      ? [
          {
            key,
            data: {
              domain: vote.category,
              capability: "route feedback",
              population: "feedback",
              outcome: "unknown",
              method: "none",
              signal: vote.feedback,
            },
          },
        ]
      : [];
  }
  if (r.kind === "routing_decisions") {
    const d = await db.get<{
      category: string;
      outcome: string;
      verified: boolean;
      decision: string;
    }>(
      "SELECT * FROM routing_decisions WHERE id=? AND tenant_id=? AND user_id=?",
      args,
    );
    if (!d) return [];
    const x = JSON.parse(d.decision);
    return [
      {
        key,
        data: {
          domain: d.category,
          capability: d.category,
          population: "routing",
          method: "route trace",
          outcome: d.outcome === "failed" ? "failure" : "unknown",
          model: x.selectedId,
          adapter: x.adapterId,
          sha: x.sha,
          revision: String(x.revision),
          strategy: x.mode,
          reasoning: x.reasoning?.strategy,
          tools: x.tools,
          elapsed: x.elapsedMs,
          recovered: d.verified && !!x.reasoning?.corrections?.length,
          references: {
            verified: d.verified,
            fallbacks: x.fallbacks?.length,
            claims: x.reasoning?.claims,
            corrected: x.reasoning?.corrections?.length,
            sourceKinds: x.sourceKinds,
          },
        },
      },
    ];
  }
  if (r.kind === "memory_examples") {
    const x = await db.get<{
      original: string;
      correction: string;
      evidence: { expression: string };
    }>(
      "SELECT original,correction,evidence FROM memory_examples e JOIN memories m ON m.id=e.memory_id WHERE e.id=? AND m.tenant_id=? AND m.user_id=? AND e.authorized AND e.review='eligible' AND m.status='active'",
      args,
    );
    if (!x?.evidence.expression) return [];
    const v = validate(
      x.evidence.expression,
      x.original,
      "correct answer " + x.correction,
    );
    if (
      !v.m ||
      v.outcome !== "failure" ||
      v.status !== "independently verified"
    )
      return [];
    return [
      {
        key: hash(canonical(v.m.prompt)),
        sample: {
          prompt: v.m.prompt,
          response: String(v.m.value),
          rejected: x.original,
        },
        data: {
          domain: "mathematics",
          capability: v.m.capability,
          population: "synthetic",
          origin: "synthetic",
          method: "dual arithmetic",
          outcome: "failure",
          fault: v.m.capability,
          recovered: true,
          status: v.status,
        },
      },
    ];
  }
  if (r.kind === "evaluation_runs") {
    const items = await db.get<{
      cases: string;
      sha256: string;
      targets: string;
    }>(
      "SELECT cases,sha256,targets FROM evaluation_runs r JOIN evaluation_suites s ON s.id=r.suite_id WHERE r.id=? AND r.tenant_id=? AND r.created_by=? AND s.lab_pack IS NOT NULL",
      args,
    );
    if (!items) return [];
    const cases = JSON.parse(items.cases) as Item[],
      targets = JSON.parse(items.targets);
    const rows = await db.all<{ payload: string }>(
      "SELECT DISTINCT ON(target_index,case_index) payload FROM evaluation_observations WHERE run_id=? ORDER BY target_index,case_index,trial,attempt DESC LIMIT 2000",
      [r.ref],
    );
    return rows.flatMap(({ payload }): Observation[] => {
      const x = JSON.parse(payload) as Measurement,
        c = cases[x.index];
      if (!c || c.partition !== "development") return [];
      const target = targets[x.target];
      return [
        {
          unit: x.index + "/" + x.target,
          key: hash(c.id),
          data: {
            domain: c.category,
            capability: c.subcategory,
            difficulty: c.difficulty,
            language: lang(c.prompt),
            population: "development",
            origin: "evaluation",
            partition: items.sha256,
            references: {
              item: c.id,
              version: c.version,
              trial: x.trial,
              attempt: x.attempt,
            },
            model: target?.modelId,
            sha: target?.identity?.sha256,
            adapter: target?.adapterId,
            strategy: target?.mode ?? "laboratory",
            method: c.method,
            elapsed: x.latencyMs ?? x.elapsedMs,
            ram: x.ramMB ?? undefined,
            outcome:
              x.outcome === "correct"
                ? "verified"
                : x.outcome === "incorrect"
                  ? "failure"
                  : "unknown",
            fault: x.outcome === "incorrect" ? c.subcategory : undefined,
          },
        },
      ];
    });
  }
  if (!["agent_runs", "training_runs"].includes(r.kind)) return [];
  const run = await db.get<{ status: string; model: string; tokens: number }>(
    r.kind === "training_runs"
      ? "SELECT status,base_model_id model,NULL tokens FROM training_runs WHERE id=? AND tenant_id=? AND created_by=?"
      : "SELECT status,NULL model,tokens_used tokens FROM agent_runs WHERE id=? AND tenant_id=? AND created_by=?",
    args,
  );
  return run
    ? [
        {
          key,
          data: {
            domain: r.kind,
            capability: "execution",
            population: "operations",
            method: "execution status",
            outcome: run.status === "failed" ? "failure" : "unknown",
            model: run.model,
            tokens: run.tokens,
            references: { status: run.status },
          },
        },
      ]
    : [];
}
