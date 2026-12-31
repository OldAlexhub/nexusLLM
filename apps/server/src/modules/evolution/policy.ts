import { z } from "zod";
import { digest, definition, type Item } from "../evaluation/definition";
import { library } from "../evaluation/library";
import type { Measurement } from "../evaluation/protocol";
import { template } from "../learning/isolation";
import { paired, shuffle, frontier, type Pair } from "./stats";

const int = (a: number, b: number) => z.number().int().min(a).max(b);
const rate = z.number().min(0).max(1);
const key = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{1,110}$/);
export const categories = [
  "general",
  "logic",
  "math",
  "coding",
  "debugging",
  "python",
  "javascript",
  "data",
  "statistics",
  "database",
  "research",
  "document",
  "contract",
  "business",
  "transportation",
  "english",
  "arabic",
  "egyptian",
  "multilingual",
  "tools",
  "autonomy",
  "efficiency",
];
export const templates = {
  general: [0.7, 0.2, 0.1],
  accuracy: [0.95, 0.04, 0.01],
  interactive: [0.45, 0.45, 0.1],
  efficiency: [0.4, 0.25, 0.35],
  engineering: [0.85, 0.1, 0.05],
  science: [0.8, 0.05, 0.15],
  research: [0.9, 0.06, 0.04],
  multilingual: [0.8, 0.15, 0.05],
  autonomous: [0.75, 0.15, 0.1],
  business: [0.8, 0.12, 0.08],
};
export const rules = z
  .object({
    mode: z
      .enum(["manual", "recommend", "automatic", "specialists"])
      .default("manual"),
    template: z
      .enum(Object.keys(templates) as [string, ...string[]])
      .default("general"),
    weights: z
      .tuple([rate, rate, rate])
      .refine((w) => Math.abs(w.reduce((a, b) => a + b) - 1) < 1e-6)
      .optional(),
    automaticCategories: z.array(key).max(30).default([]),
    scope: z
      .string()
      .regex(
        /^(personal|organization|installation|project:[a-zA-Z0-9_-]{1,110})$/,
      )
      .default("personal"),
    minimum: int(10, 1000).default(80),
    retention: int(10, 1000).default(100),
    gain: z.number().min(0.005).max(0.5).default(0.05),
    margin: z.number().min(0.001).max(0.25).default(0.05),
    alpha: z.number().min(0.001).max(0.05).default(0.05),
    floor: rate.default(0.75),
    maxLatency: z.number().min(1).max(5).default(1.25),
    maxMemory: z.number().min(1).max(3).default(1.3),
    speedup: z.number().min(0.01).max(0.8).default(0.15),
    stages: z
      .array(int(1, 100))
      .min(2)
      .max(10)
      .refine((a) => a.at(-1) === 100 && a.every((n, i) => !i || n > a[i - 1]!))
      .default([5, 25, 100]),
    events: int(1, 5000).default(20),
    minutes: int(0, 43200).default(60),
    failures: int(2, 100).default(3),
    qualityWindow: int(5, 200).default(20),
    badRate: z.number().min(0.01).max(0.8).default(0.2),
    cooldownHours: int(1, 720).default(24),
    maxAgeDays: int(1, 180).default(14),
    monitorDays: int(31, 730).default(90),
    shadowMin: int(2, 100).default(10),
  })
  .strict();
export type Rules = z.infer<typeof rules>;
export const ref = z
  .object({ modelId: key, adapterId: key.optional(), agentId: key.optional() })
  .strict();
export type Ref = z.infer<typeof ref>;
export const spec = z
  .object({
    objective: z.string().trim().min(4).max(300),
    category: key.default("general"),
    mode: z
      .enum([
        "direct",
        "three",
        "multiple",
        "specialist",
        "efficiency",
        "retention",
        "system",
        "historical",
        "cross",
      ])
      .default("direct"),
    foundation: key,
    challengers: z.array(ref).min(1).max(5),
    references: z.array(ref).max(2).default([]),
    panel: key.optional(),
    seed: int(1, 2147483600).default(42),
    trials: int(1, 5).default(1),
    maxTokens: int(16, 1024).default(64),
    temperature: z.number().min(0).max(1).default(0),
    seconds: int(60, 86400).default(3600),
    ramMB: int(512, 131072).default(8192),
    cases: int(4, 200).default(20),
    context: int(2048, 32768).default(2048),
  })
  .strict()
  .refine(
    (s) =>
      new Set(s.challengers.map((x) => fingerprint(x))).size ===
      s.challengers.length,
    "Duplicate challengers",
  )
  .refine(
    (s) =>
      s.mode === "multiple"
        ? s.challengers.length > 1
        : s.challengers.length === 1,
    "Select multiple mode for multiple challengers",
  )
  .refine(
    (s) =>
      s.mode !== "specialist" ||
      !["general", "efficiency"].includes(s.category),
    "Select a specialist category",
  )
  .refine(
    (s) => (s.mode === "efficiency") === (s.category === "efficiency"),
    "Efficiency requires its own scope and test",
  )
  .refine(
    (s) =>
      s.mode === "system"
        ? !s.panel && s.challengers.every((x) => !!x.agentId && !x.adapterId)
        : ![...s.challengers, ...s.references].some((x) => x.agentId),
    "System comparisons are isolated development trials",
  )
  .refine(
    (s) => s.mode !== "historical" || s.references.length > 0,
    "Choose a historical reference",
  )
  .refine(
    (s) =>
      s.mode !== "cross" ||
      s.challengers.every((x) => x.modelId !== s.foundation),
    "Choose different bases",
  );
export type Spec = z.infer<typeof spec>;
export function fingerprint(x: unknown): string {
  return digest(
    JSON.stringify(x, (_, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, v[k]]),
          )
        : v,
    ),
  );
}
export const panelSchema = z
  .array(
    z
      .object({
        role: z.enum(["primary", "retention", "shadow"]),
        family: key,
        item: definition,
      })
      .strict(),
  )
  .min(4)
  .max(1200)
  .refine(
    (rows) =>
      rows.every(
        (r) =>
          !r.item.archived &&
          r.item.partition === "protected" &&
          !["tool", "human"].includes(r.item.method),
      ),
    "Use protected independently gradable items",
  )
  .refine(
    (rows) =>
      new Set(rows.map((r) => r.item.id)).size === rows.length &&
      new Set(rows.map((r) => exposure(r.item))).size === rows.length,
    "Repeated case",
  )
  .refine(
    (rows) =>
      new Set(rows.map((r) => template(r.item.prompt))).size ===
      new Set(rows.map((r) => template(r.item.prompt) + "/" + r.family)).size,
    "A repeated template must be one family",
  )
  .refine(
    (rows) =>
      new Set(rows.map((r) => r.family)).size ===
      new Set(rows.map((r) => r.role + "/" + r.item.category + "/" + r.family))
        .size,
    "Family crosses assessment strata",
  );
export type Case = z.infer<typeof panelSchema>[number];
export function reserve(cases: Case[]) {
  return [
    ...new Set(
      cases.flatMap((c) => [
        exposure(c.item),
        digest(["template", template(c.item.prompt)]),
        digest(["family", c.family]),
      ]),
    ),
  ];
}
export function exposure(c: Item) {
  return digest(
    c.prompt
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\s\p{P}]+/gu, ""),
  );
}
export function development(s: Spec): Case[] {
  const candidates = shuffle(
    library.filter(
      (c) =>
        c.partition === "development" &&
        !c.archived &&
        !["human", "tool"].includes(c.method),
    ),
    s.seed,
  );
  const selected: Case[] = [],
    used = new Set<string>();
  const topic: Record<string, string> = {
    math: "mathematical",
    coding: "programming",
    python: "programming",
    javascript: "programming",
    arabic: "arabic",
    logic: "logical",
    contract: "document",
    research: "research",
  };
  for (const role of ["primary", "retention"] as const) {
    for (const item of candidates) {
      const family = item.category + "/" + item.subcategory;
      if (used.has(family)) continue;
      if (
        topic[s.category] &&
        (role === "primary") !==
          item.category.toLowerCase().includes(topic[s.category]!)
      )
        continue;
      if (
        selected.filter((x) => x.role === role).length >=
        (role === "primary" ? Math.ceil(s.cases / 2) : Math.floor(s.cases / 2))
      )
        break;
      used.add(family);
      selected.push({ role, item, family });
    }
  }
  return selected;
}
export function auto(p: Rules, category: string) {
  return (
    p.automaticCategories.includes(category) &&
    (p.mode === "automatic" ||
      (p.mode === "specialists" &&
        !["general", "efficiency"].includes(category)))
  );
}
export function decide(
  p: Rules,
  category: string,
  primary: Pair[],
  retained: Pair[],
  tests: number,
  seed: number,
) {
  if (!primary.length || !retained.length)
    throw Error("Missing primary or retention observations");
  const check = (a: Pair[]) => paired(a, seed, p.alpha, tests, p.margin);
  const main = check(primary),
    retention = check(retained);
  const groups = [...new Set(retained.map((r) => r.group))].map((group) => ({
    group,
    ...check(retained.filter((r) => r.group === group)),
  }));
  const breaches: string[] = [],
    uncertain: string[] = [];
  if (main.n < p.minimum || retention.n < p.retention)
    uncertain.push("More independent families required");
  for (const x of [{ ...retention, group: "overall retention" }, ...groups]) {
    if (x.effect < -p.margin) breaches.push("Regression in " + x.group);
    else if (!x.nonInferior)
      uncertain.push("Retention bound unresolved in " + x.group);
  }
  if (main.after < p.floor || main.effect < -p.margin)
    breaches.push("Primary quality floor or regression limit");
  if (category === "efficiency") {
    if (
      !main.nonInferior ||
      main.latency.upper >= 1 - p.speedup ||
      main.latency.signP > p.alpha
    )
      uncertain.push("Efficiency benefit or quality preservation unproved");
  } else if (main.lower < p.gain || main.adjusted > p.alpha)
    uncertain.push("Meaningful paired gain unproved");
  for (const x of [main, retention]) {
    if (x.latency.p95B > x.latency.p95A * p.maxLatency)
      breaches.push("P95 latency ceiling exceeded");
    if (!x.peakA || !x.peakB) uncertain.push("Missing measured memory");
    else if (x.peakB > x.peakA * p.maxMemory)
      breaches.push("Memory ceiling exceeded");
  }
  const weights = p.weights ?? templates[p.template as keyof typeof templates];
  const priority =
    main.after * weights[0]! +
    weights[1]! / (1 + main.latency.ratio) +
    weights[2]! / (1 + (main.peakB ?? Infinity) / (main.peakA ?? 1));
  return {
    main,
    retention,
    groups,
    priority,
    weights,
    breaches: [...new Set(breaches)],
    uncertain: [...new Set(uncertain)],
    result: breaches.length
      ? "rejected"
      : uncertain.length
        ? "insufficient"
        : "qualified",
  };
}
export function analyze(
  cases: Case[],
  measurements: Measurement[],
  first: number,
  count: number,
  p: Rules,
  s: Spec,
) {
  const map = new Map(
    measurements.map((m) => [[m.target, m.index, m.trial].join(), m]),
  );
  if (map.size !== measurements.length) throw Error("Duplicate measurement");
  const comparisons =
    count *
    first *
    (4 +
      new Set(
        cases.filter((c) => c.role === "retention").map((c) => c.item.category),
      ).size);
  const candidates = Array.from({ length: count }, (_, k) => {
    const arm = first + k;
    const against = Array.from({ length: first }, (_, ref) => {
      const primary: Pair[] = [],
        retained: Pair[] = [];
      cases.forEach((c, index) => {
        if (c.role === "shadow") return;
        for (let trial = 0; trial < s.trials; trial++) {
          const a = map.get([ref, index, trial].join()),
            b = map.get([arm, index, trial].join());
          if (
            !a ||
            !b ||
            typeof a.score !== "number" ||
            typeof b.score !== "number" ||
            !Number.isFinite(a.score) ||
            !Number.isFinite(b.score) ||
            !a.latencyMs ||
            !b.latencyMs
          )
            throw Error("Incomplete or invalid infrastructure evidence");
          (c.role === "primary" ? primary : retained).push({
            group: c.item.category,
            family: c.family,
            before: +(a.score === 1),
            after: +(b.score === 1),
            msA: a.latencyMs,
            msB: b.latencyMs,
            ramA: a.ramMB,
            ramB: b.ramMB,
          });
        }
      });
      return {
        ref,
        ...decide(p, s.category, primary, retained, comparisons, s.seed),
      };
    });
    const result = against.some((x) => x.result === "rejected")
      ? "rejected"
      : against.some((x) => x.result === "insufficient")
        ? "insufficient"
        : s.panel
          ? "qualified"
          : "development only";
    const x = against[0]!;
    return {
      arm,
      result,
      against,
      quality: x.main.after,
      ms: x.main.latency.medianB,
      memory: x.main.peakB ?? 0,
      priority: x.priority,
    };
  });
  return {
    candidates,
    frontier: frontier(candidates.filter((x) => x.memory)).map((x) => x.arm),
    recommendation:
      candidates
        .filter((c) => c.result === "qualified")
        .sort((a, b) => b.priority - a.priority)[0]?.arm ?? null,
  };
}
export type Report = ReturnType<typeof analyze>;
export function bucket(slot: string, conversation: string) {
  return parseInt(digest([slot, conversation]).slice(0, 8), 16) % 100;
}
export function alarm(p: Rules, signals: string[]) {
  if (["integrity", "isolation", "load"].includes(signals[0]!))
    return "critical";
  if (
    signals.length >= p.failures &&
    signals
      .slice(0, p.failures)
      .every((x) => ["timeout", "failure"].includes(x))
  )
    return "operational";
  const quality = signals
    .filter((x) => x === "pass" || x === "wrong")
    .slice(0, p.qualityWindow);
  if (
    quality.length === p.qualityWindow &&
    quality.filter((x) => x === "wrong").length / quality.length > p.badRate
  )
    return "verified regression";
  return null;
}
