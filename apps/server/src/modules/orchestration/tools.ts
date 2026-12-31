import { arithmetic, type Task } from "./classify";
import { requestsR } from "../skills/science-intent";
export { requestsR };
import type { Services } from "./profiles";
import type { SkillResult } from "../skills";
import { AppError } from "../shared";
import { calculate } from "../reasoning/calculator";

export type Invocation = { id: string; input: Record<string, unknown> };
export function allowed(id: string, blocked: string[], project?: string[]) {
  return !blocked.includes(id) && (!project || project.includes(id));
}
export function inlineTest(text: string) {
  return text
    .trim()
    .match(
      /^run (?:these |this )?(?:javascript |js )?tests?\s*:?\s*\x60{3}(?:js|javascript)\s+([\s\S]{1,20000}?)\x60{3}$/i,
    )?.[1];
}
export function planTools(task: Task, text: string, files: string[]) {
  if (inlineTest(text)) return ["coding"];
  const local = arithmetic(text);
  if (local) return [local.id];
  const has = (i: Task["category"]) => task.explicit.includes(i);
  const sheet = files.some((f) => /\.(csv|tsv|xlsx)$/i.test(f));
  if (
    sheet &&
    (has("statistics") ||
      has("forecast") ||
      requestsR(text) ||
      /\b(python|transform|clean|machine learning)\b/i.test(text))
  )
    return ["science"];
  if (sheet && (has("spreadsheet") || has("analysis") || has("document")))
    return has("document") ? ["data", "documents"] : ["data"];
  if (
    /^(?:calculate |compute |احسب )?[\d.+*/() %^-]+\s*,?\s*(?:and )?then /i.test(
      text,
    )
  )
    return ["calculate"];
  if (has("audio") && /transcrib|recording|audio file/i.test(text))
    return ["transcribe"];
  if (has("image"))
    return [/ocr|scan|extract text/i.test(text) ? "ocr" : "vision"];
  if (has("browser")) return ["browser_read"];
  if (has("desktop")) return ["desktop_apps"];
  if (
    (has("database") || /^lookup "/i.test(text)) &&
    /\b(?:lookup|look up|query (?:my|our|the) database)\b/i.test(text)
  )
    return ["database"];
  if (
    (has("research") || has("current")) &&
    !/don't search|do not search|without (?:the )?(?:web|internet)|offline|no web/i.test(
      text,
    )
  )
    return ["research"];
  if (has("knowledge")) return ["knowledge"];
  if (has("document") && files.length) return ["documents"];
  if (has("memory") && !has("correction")) return ["memory"];
  return [];
}

export async function inventory(
  ctx: Services,
  t: string,
  u: string,
  history: { tools: string[]; outcome: string; verification: string }[],
) {
  const [skills, db, http, mcp, embedding] = await Promise.all([
    ctx.skills.catalog(t, u),
    ctx.databaseTools.list(t, u).catch(() => []),
    ctx.integrations.list(t, u).catch(() => []),
    ctx.mcp.list(t, u).catch(() => []),
    ctx.embedder.model(),
  ]);
  const connections: Record<string, number> = {
    database: db.length,
    http: http.length,
    mcp: mcp.flatMap((s) => s.tools).length,
  };
  const operations: Record<string, string[]> = {
    science: ["Python", "R", "statistics", "forecasting"],
    database: ["approved SQL lookups"],
    knowledge: ["lexical retrieval", ...(embedding ? ["semantic search"] : [])],
    coding: ["Git repository inspection", "reviewed QuickJS testing"],
    research: ["SearXNG", "page excerpts"],
    documents: ["document extraction", "PDF"],
    data: ["CSV", "Excel"],
    ocr: ["scans", "PDF"],
    export: ["generate local files"],
  };
  const list = skills.map((s) => {
    const samples = history.filter((h) => h.tools.includes(s.id));
    return {
      ...s,
      operations: operations[s.id] ?? [s.name],
      availability:
        s.availability === "available" && connections[s.id] === 0
          ? "needs_setup"
          : s.availability,
      connections: connections[s.id],
      resource: s.configurationRequirements,
      sideEffects: ["research", "database", "http", "mcp"].includes(s.id)
        ? "external request"
        : ["export", "data", "science", "transcribe", "speak"].includes(s.id)
          ? "may create a private artifact"
          : s.approval,
      verification:
        s.id === "calculate"
          ? "numeric evaluation"
          : "skill schema and execution status",
      samples: samples.length,
      completionRate: samples.length
        ? samples.filter((x) => x.outcome === "complete").length /
          samples.length
        : null,
    };
  });
  return [
    ...list,
    ...["browser_read", "desktop_apps", "vscode"].map((id) => ({
      id,
      name: id,
      availability: "requires connected client",
      operations: [
        id === "browser_read"
          ? "public page routines"
          : id === "vscode"
            ? "local project files and tests"
            : "approved application launch",
      ],
      inputSchema: { type: "object", required: ["task"] },
      outputSchema: { type: "object", required: ["status"] },
      permissions: ["client approval"],
      resource: "connected computer",
      executionLimits: { timeoutMs: null },
      sideEffects: "client gated",
      verification: "client result",
      completionRate: null,
    })),
  ];
}
export const review = (text: string): SkillResult => ({
  text,
  status: "needs_review",
  skill: "routing_review",
});
export async function chain(
  text: string,
  invoke: (arg: Invocation) => Promise<SkillResult | null>,
) {
  const steps = text.split(/\s*,?\s+(?:and )?then\s+/i);
  if (steps.length < 2 || steps.length > 6) return null;
  let value: number | undefined;
  const work: { expression: string; value: number }[] = [];
  for (const step of steps) {
    const normalized = step
      .replace(/^multiply (?:it|that) by /i, "it * ")
      .replace(/^divide (?:it|that) by /i, "it / ")
      .replace(/^add ([\d.]+)(?: to (?:it|that))?$/i, "it + $1")
      .replace(/^subtract ([\d.]+)(?: from (?:it|that))?$/i, "it - $1");
    const local = arithmetic(
      value === undefined
        ? step
        : normalized.replace(/\b(it|that|the result)\b/gi, "(" + value + ")"),
    );
    if (local?.id !== "calculate") return null;
    const expression = String(local.input.expression);
    value = calculate(expression);
    work.push({ expression, value });
  }
  const parts: string[] = [];
  let result: SkillResult | null = null;
  for (const item of work) {
    try {
      result = await invoke({
        id: "calculate",
        input: { expression: item.expression },
      });
    } catch (e) {
      if (!parts.length || (e instanceof AppError && e.status < 500)) throw e;
      return review(
        parts.join("\n") + "\nCalculation stopped. Retry the remaining steps.",
      );
    }
    if (!result || result.skill !== "calculate") return result;
    if ((result.data as { result: number })?.result !== item.value)
      throw AppError.unavailable("Calculation did not validate.");
    parts.push(result.text);
  }
  return result && { ...result, text: parts.join("\n"), data: { steps: work } };
}
