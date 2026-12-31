import { z } from "zod";
import { createHash } from "node:crypto";
import { calculate } from "../reasoning/calculator";
import { recompute, close } from "../reasoning/numeric";
import { secret, sensitive } from "../memory/understand";

export const taxonomy = {
  knowledge: [
    "missing knowledge",
    "outdated knowledge",
    "incorrect recalled fact",
    "unsupported factual assertion",
    "conflicting sources",
    "incorrect domain terminology",
  ],
  reasoning: [
    "invalid inference",
    "incorrect premise",
    "circular reasoning",
    "logical inconsistency",
    "incomplete decomposition",
    "incorrect prioritization",
    "unsupported conclusion",
    "correlation and causation confusion",
  ],
  mathematics: [
    "arithmetic error",
    "percentage calculation error",
    "percentage-point confusion",
    "unit conversion error",
    "incorrect formula",
    "statistical interpretation error",
    "boundary condition error",
    "precision loss",
  ],
  programming: [
    "syntax error",
    "type error",
    "functional defect",
    "incorrect dependency usage",
    "failed build",
    "failed automated test",
    "regression",
    "incorrect implementation of requirements",
  ],
  language: [
    "incorrect translation",
    "misunderstood dialect",
    "incorrect arabic interpretation",
    "incorrect code-switching interpretation",
    "ambiguous reference",
    "contextual misunderstanding",
    "tone mismatch",
  ],
  memory: [
    "missing memory",
    "incorrect memory",
    "stale memory",
    "irrelevant memory",
    "failed correction",
    "incorrect entity relationship",
    "failed temporal interpretation",
    "cross-conversation continuity failure",
  ],
  retrieval: [
    "missing relevant document",
    "incorrect document",
    "incorrect passage",
    "poor ranking",
    "incomplete document coverage",
    "failed extraction",
    "incorrect citation",
    "missing exception or footnote",
  ],
  "tool use": [
    "incorrect tool selection",
    "missing required tool",
    "invalid tool arguments",
    "unnecessary tool invocation",
    "tool availability failure",
    "tool execution failure",
    "incorrect interpretation of tool output",
  ],
  "model routing": [
    "inappropriate model selection",
    "insufficient context capacity",
    "unnecessary model switching",
    "ignored capability evidence",
    "inappropriate performance trade-off",
    "failed escalation",
  ],
  "autonomous execution": [
    "incomplete plan",
    "missing dependency",
    "invalid execution order",
    "duplicate operation",
    "failed checkpoint recovery",
    "incorrect completion detection",
    "missed deadline",
    "missing deliverable",
  ],
  communication: [
    "excessive verbosity",
    "insufficient explanation",
    "missing requested format",
    "failure to follow explicit instructions",
    "unsupported confidence",
    "unnecessary clarification",
    "excessive agreement",
    "unnecessary disagreement",
  ],
  infrastructure: [
    "memory exhaustion",
    "model loading failure",
    "missing runtime dependency",
    "timeout",
    "network failure",
    "storage limitations",
    "database failure",
    "worker termination",
  ],
} as const;
export const version = "experience-v1";
export const templates = {
  "Data science": [
    "Python",
    "R",
    "SQL",
    "statistics",
    "predictive modeling",
    "optimization",
    "visualization",
    "machine learning",
  ],
  "Software development": [
    "JavaScript",
    "TypeScript",
    "React",
    "Node.js",
    "Express",
    "MongoDB",
    "PostgreSQL",
    "React Native",
    "architecture",
    "testing",
  ],
  "Business intelligence": [
    "financial modeling",
    "forecasting",
    "operations",
    "business analysis",
    "entrepreneurship",
    "decision support",
  ],
  Transportation: [
    "paratransit",
    "scheduling",
    "reliability",
    "provider performance",
    "contracts",
    "staffing",
    "operational KPIs",
  ],
  Multilingual: [
    "English",
    "Modern Standard Arabic",
    "Egyptian Arabic",
    "translation",
    "mixed language",
  ],
};
export const restricted = (s: string) =>
  secret(s) ||
  sensitive(s) ||
  /\b(?:confidential|restricted|ssn|secret|privileged|personally identifiable|private key)\b|سري|\d{3}-\d{2}-\d{4}|\b\d{10,}\b|[\w.-]+@[\w.-]+/iu.test(
    s,
  );
const tag = z
  .string()
  .trim()
  .min(1)
  .max(96)
  .refine((s) => !restricted(s), "Use a non-sensitive subject.");
const tags = z.array(tag).max(60).default([]);
export const settings = z
  .object({
    enabled: z.boolean().default(false),
    telemetry: z.boolean().default(true),
    conversation: z.boolean().default(false),
    corrections: z.boolean().default(false),
    personal: z.boolean().default(false),
    project: z.boolean().default(false),
    organization: z.boolean().default(false),
    synthetic: z.boolean().default(false),
    review: z.boolean().default(true),
    export: z.boolean().default(false),
    semantic: z.boolean().default(false),
    retention: z.number().int().min(1).max(3650).default(90),
    quota: z.number().int().min(100).max(2000000).default(100000),
    window: z.number().int().min(1).max(180).default(30),
    minimum: z.number().int().min(5).max(1000).default(10),
    floor: z.number().min(0.01).max(0.8).default(0.15),
    quality: z.number().min(0.8).max(1).default(0.9),
    priorityBoost: z.number().min(1).max(2).default(1.3),
    budget: z.number().min(1).max(86400).default(600),
    domains: tags,
    skills: tags,
    languages: tags,
    professional: tags,
    projects: tags,
    specialists: tags,
    retain: tags,
    exclude: tags,
    hourly: z.number().int().min(1).max(24).default(1),
    nightly: z.number().int().min(1).max(7).default(1),
    weekly: z.number().int().min(1).max(8).default(1),
    monthly: z.number().int().min(1).max(12).default(1),
  })
  .strict();
export type Policy = z.infer<typeof settings>;
export const normal = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/[أإآ]/g, "ا")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/\s+/g, " ");
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const lang = (s: string) =>
  /[\u0621-\u064a]/.test(s)
    ? /[A-Za-z]/.test(s)
      ? "mixed"
      : /دي|مش|كده|اللي|غلط/.test(s)
        ? "ar-EG"
        : "ar"
    : /[a-z]/i.test(s)
      ? "en"
      : "und";
export function correction(s: string) {
  const x = normal(s);
  if (/changed my mind|on second thought|instead i now|غيرت رايي/.test(x))
    return "revision";
  if (
    /prefer|from now on|remember this|please always|i like|افضل|افتكر/.test(x)
  )
    return "preference";
  if (/my name is|i live in|اسمي /.test(x)) return "personal";
  if (
    /wrong (?:file|source|document)|incorrect (document|source)|الملف الغلط/.test(
      x,
    )
  )
    return "source";
  if (/calculat.*wrong|wrong (calculation|sum)|الحسب[ةه]|الحساب/.test(x))
    return "math";
  if (/misunderstood|not what i asked|فهمتني غلط|مش اللي طلبته/.test(x))
    return "intent";
  if (/already told|قلتلك|ركز في/.test(x)) return "context";
  if (/missed|incomplete|forgot to|نسيت/.test(x)) return "incomplete";
  if (/wrong format|formatting|too verbose/.test(x)) return "format";
  if (/bug|doesn.t compile|tests? fail|broken code/.test(x)) return "technical";
  if (
    /\b(incorrect|wrong|correct answer|actually|should be|not correct)\b|غلط|الصح|الصحيح/.test(
      x,
    )
  )
    return "factual";
  if (/try again|regenerate|another version|حاول تاني/.test(x))
    return "implicit";
  return "";
}
export function math(s: string) {
  const x = normal(s)
    .replace(/^(?:please )?(?:calculate|compute|solve|what is|احسب)\s+/, "")
    .replace(/[?؟.]$/, "")
    .trim();
  const pct = x.match(/^(\d+(?:\.\d+)?)\s*[%٪]\s*(?:of|من)\s*(\d+(?:\.\d+)?)$/);
  const expr = pct ? pct[1] + "*" + pct[2] + "/100" : x;
  if (
    !/^[\d.() +*/-]{3,100}$/.test(expr) ||
    !/[+*/-]/.test(expr) ||
    /\d{9}/.test(expr)
  )
    return;
  try {
    const other = recompute(expr),
      value = calculate(expr);
    if (
      other !== undefined &&
      close(other, value) &&
      Number.isSafeInteger(Math.trunc(value)) &&
      Math.abs(value) < 1e8 &&
      +value.toFixed(8) === value
    )
      return {
        prompt: pct ? pct[1] + "% of " + pct[2] : expr,
        value,
        capability: pct ? "percentage" : "arithmetic",
      };
  } catch {
    return;
  }
}
export function answer(s: string, fix = false) {
  let x = normal(s)
    .replace(/[.!؟]$/, "")
    .trim();
  if (fix)
    x = x.replace(
      /^(?:that(?:'s| is) (?:incorrect|wrong)|wrong|incorrect|the calculation is wrong|انت غلط|الحسبه دي غلط|الحسبة دي غلط|غلط)[.,،! :\-]*/,
      "",
    );
  x = x.replace(
    /^(?:(?:the )?(?:correct )?(?:answer|result)(?: is)?|it(?:'s| is| should be)|الصح|الصحيح|الاجابة الصحيحة|المفروض)[ :=]*/,
    "",
  );
  return /^-?\d{1,9}(?:\.\d{1,8})?$/.test(x) ? Number(x) : undefined;
}
export function validate(prompt: string, response: string, fix?: string) {
  const m = math(prompt),
    value = answer(response),
    kind = fix ? correction(fix) : "",
    suggested = fix ? answer(fix, true) : undefined;
  const outcome =
    m && value !== undefined
      ? value === m.value
        ? "verified"
        : "failure"
      : "unknown";
  const status = !fix
    ? "none"
    : kind === "preference"
      ? "user-confirmed preference"
      : kind === "personal"
        ? "user-confirmed personal information"
        : kind === "revision"
          ? "change of opinion"
          : kind === "implicit"
            ? "insufficient evidence"
            : m && suggested !== undefined
              ? suggested === m.value
                ? "independently verified"
                : "incorrect"
              : "pending validation";
  return { m, outcome, status, kind, suggested, value };
}
export type Evidence = {
  domain: string;
  capability: string;
  outcome: "verified" | "failure" | "unknown" | "suspected";
  method: string;
  population?: string;
  strategy?: string;
  model?: string;
  language?: string;
  difficulty?: string;
  origin?: string;
  elapsed?: number;
  ram?: number;
  tokens?: number;
  fault?: string;
  context?: boolean;
  toolAvailable?: boolean;
  toolUsed?: boolean;
  recovered?: boolean;
  severity?: number;
  signal?: string;
  status?: string;
  operation?: string;
  adapter?: string;
  sha?: string;
  revision?: string;
  reasoning?: string;
  retrieval?: string;
  tools?: string[];
  role?: string;
  references?: Record<string, unknown>;
  attempts?: number;
  outputLanguage?: string;
  family?: string;
  partition?: string;
};
const rules: [RegExp, keyof typeof taxonomy, number, string][] = [
  [/invalid case|invalid evaluation/, "reasoning", 2, "human review"],
  [
    /out of memory|insufficient resources|memory exhaustion|ram budget/,
    "infrastructure",
    0,
    "infrastructure improvement",
  ],
  [/model load/, "infrastructure", 1, "infrastructure improvement"],
  [/missing runtime/, "infrastructure", 2, "infrastructure improvement"],
  [/timeout|timed out/, "infrastructure", 3, "infrastructure improvement"],
  [/network|econn/, "infrastructure", 4, "infrastructure improvement"],
  [/storage|disk|quota/, "infrastructure", 5, "infrastructure improvement"],
  [/database/, "infrastructure", 6, "infrastructure improvement"],
  [/worker/, "infrastructure", 7, "infrastructure improvement"],
  [
    /wrong document|wrong file|incorrect document|source selection/,
    "retrieval",
    1,
    "knowledge retrieval",
  ],
  [/not retrieved|missing relevant/, "retrieval", 0, "knowledge retrieval"],
  [/extraction|ocr/, "retrieval", 5, "knowledge retrieval"],
  [/citation/, "retrieval", 6, "knowledge retrieval"],
  [/missing exception|footnote/, "retrieval", 7, "knowledge retrieval"],
  [/stale memory/, "memory", 2, "memory correction"],
  [/irrelevant memory/, "memory", 3, "memory correction"],
  [/missing memory|missing private/, "memory", 0, "memory correction"],
  [/unavailable tool/, "tool use", 4, "tool improvement"],
  [/tool selection|unused calculator/, "tool use", 0, "tool improvement"],
  [/tool execution/, "tool use", 5, "tool improvement"],
  [
    /context.*(excluded|capacity|missing)/,
    "model routing",
    1,
    "context management",
  ],
  [/wrong model|model selection/, "model routing", 0, "model routing"],
  [/percentage.point/, "mathematics", 2, "tool improvement"],
  [/percentage/, "mathematics", 1, "tool improvement"],
  [/arithmetic/, "mathematics", 0, "tool improvement"],
  [/syntax/, "programming", 0, "engineering improvement"],
  [/failed test|test failure/, "programming", 5, "engineering improvement"],
  [/build/, "programming", 4, "engineering improvement"],
  [/deadline/, "autonomous execution", 6, "engineering improvement"],
  [/dependency/, "autonomous execution", 1, "engineering improvement"],
  [/missing deliverable/, "autonomous execution", 7, "engineering improvement"],
  [/dialect/, "language", 1, "targeted practice"],
  [/intent/, "language", 5, "human review"],
  [/format/, "communication", 2, "engineering improvement"],
  [/outdated|current information/, "knowledge", 1, "knowledge acquisition"],
  [
    /missing knowledge|terminology|absent document/,
    "knowledge",
    0,
    "knowledge acquisition",
  ],
  [/unsupported/, "knowledge", 3, "human review"],
  [/reasoning|inference|verification/, "reasoning", 0, "reasoning strategy"],
];
export function diagnose(e: Evidence) {
  const signal = e.fault || "";
  const causes = rules
    .filter(([p]) => p.test(signal.toLowerCase()))
    .map(([, category, i, action]) => ({
      category,
      detail: taxonomy[category][i]!,
      action,
    }));
  if (
    e.toolAvailable &&
    !e.toolUsed &&
    e.domain === "mathematics" &&
    e.outcome === "failure"
  )
    causes.unshift({
      category: "tool use",
      detail: "missing required tool",
      action: "tool improvement",
    });
  const main = causes[0],
    verified = e.outcome === "failure" && e.method !== "none";
  const controlled =
    verified &&
    e.context &&
    e.population === "raw" &&
    main?.category === "reasoning";
  const direct =
    verified &&
    ((e.method === "dual arithmetic" && main?.category === "mathematics") ||
      (main?.category === "retrieval" &&
        e.references?.expectedAvailable === true) ||
      (main?.category === "infrastructure" && e.method === "zero budget"));
  return {
    version,
    causes,
    primary: main?.category ?? "unattributed",
    detail: main?.detail ?? "insufficient evidence",
    confidence: !main
      ? "insufficient"
      : !verified
        ? "suspected"
        : direct
          ? "confirmed"
          : "supported",
    actions: [
      ...new Set([
        main?.action ?? "human review",
        ...(controlled ? ["targeted practice"] : []),
      ]),
    ],
    controlled: !!controlled,
  };
}
export function assess(
  e: Evidence,
  authorized: boolean,
  independent: boolean,
  novel = true,
  overlap = false,
  threshold = 0.9,
) {
  const checked =
    independent ||
    (e.method !== "none" && ["verified", "failure"].includes(e.outcome));
  const evidence = checked
    ? independent
      ? 1
      : 0.9
    : e.method === "none"
      ? 0.1
      : 0.35;
  const usefulness =
    Math.round(
      100 *
        (evidence * 0.5 +
          (novel ? 0.2 : 0) +
          (e.recovered || independent ? 0.2 : 0) +
          (e.difficulty === "hard" ? 0.1 : 0)),
    ) / 100;
  return {
    version,
    evidence,
    usefulness,
    privacyEligible: authorized,
    trainingReady:
      authorized && independent && novel && !overlap && evidence >= threshold,
    importance: e.severity ?? (e.outcome === "failure" ? 3 : 1),
  };
}
