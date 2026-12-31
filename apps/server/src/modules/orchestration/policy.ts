import { z } from "zod";
import type { Task } from "./classify";
export const modeSchema = z.enum([
  "auto",
  "fast",
  "balanced",
  "deep",
  "manual",
]);
export const strategySchema = z.enum([
  "auto",
  "direct",
  "verified",
  "decomposed",
  "comparative",
  "investigative",
  "extended",
]);
const weight = z.number().min(0).max(10);
export const schema = z
  .object({
    enabled: z.boolean().default(true),
    advanced: z.boolean().default(true),
    strategy: strategySchema.default("auto"),
    maxTimeMs: z.number().int().min(1000).max(1800000).default(600000),
    maxToolCalls: z.number().int().min(1).max(32).default(8),
    maxTokens: z.number().int().min(64).max(65536).default(16384),
    mode: modeSchema.default("auto"),
    retries: z.number().int().min(0).max(3).default(1),
    assist: z.boolean().default(false),
    semantic: z.boolean().default(true),
    history: z.boolean().default(true),
    blocked: z.array(z.string().max(48)).max(60).default([]),
    memoryMB: z.number().int().min(0).max(1048576).default(0),
    quality: weight.default(1),
    speed: weight.default(1),
    resources: weight.default(1),
    switching: weight.default(1),
  })
  .strict();
export type Policy = z.infer<typeof schema>;
export const version = "adaptive-1";
export type Metric = {
  run: string;
  families: number;
  n: number;
  lower: number;
  completion: number;
  latency: number | null;
  adherence: number | null;
  citations: number | null;
};
export type Candidate = {
  id: string;
  name: string;
  sha: string | null;
  bytes: number;
  active: number;
  context: number;
  warm: boolean;
  busy: number;
  loadMs: number | null;
  metric: Metric | null;
};
export function rank(task: Task, input: Candidate[], p: Policy) {
  const eligible = input.filter(
    (c) => !p.memoryMB || c.bytes <= p.memoryMB * 1048576,
  );
  const first = eligible[0]?.metric;
  const measured =
    !!first &&
    eligible.every(
      (c) =>
        c.metric?.run === first.run &&
        c.metric.families >= 8 &&
        c.metric.n === first.n,
    );
  const careful =
    task.verification ||
    task.labels.some((i) =>
      ["logic", "arabic", "translation", "debugging", "review"].includes(i),
    ) ||
    task.strict;
  const fast =
    p.mode === "fast" || (p.mode === "auto" && task.level < 3 && !careful);
  const deep =
    p.mode === "deep" || (p.mode === "auto" && (task.level >= 4 || careful));
  const max = Math.max(...eligible.map((c) => c.active), 1),
    ram = Math.max(...eligible.map((c) => c.bytes), 1);
  const common = (key: "latency" | "citations" | "adherence") =>
    measured && eligible.every((c) => c.metric?.[key] != null);
  const latency = common("latency"),
    citations = common("citations") && task.labels.includes("research"),
    adherence = common("adherence");
  const scores = eligible
    .map((c) => {
      const m = c.metric;
      const evidence =
        measured && m
          ? m.lower * (task.verification ? 10 : 6) +
            m.completion +
            (citations ? m.citations! : 0) +
            (adherence ? m.adherence! : 0)
          : 0;
      const capacity = measured
        ? 0
        : ((deep ? 3 : fast ? 0 : 1.2) * c.active) / max;
      const time =
        (latency ? m!.latency! / (m!.latency! + 3000) : c.active / max) +
        c.busy;
      const cost = c.bytes / ram;
      const score =
        p.quality * (evidence + capacity) -
        p.speed * (fast ? 2 : deep ? 0.12 : 0.5) * time -
        p.resources * (fast ? 0.6 : 0.25) * cost -
        p.switching * (c.warm ? 0 : fast ? 1 : deep ? 0.15 : 0.45) * cost +
        (task.long ? Math.min(1, c.context / 16384) : 0);
      return { ...c, score };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return {
    scores,
    measured,
    reason: measured
      ? "Same-run family-adjusted checks, reliability and execution cost."
      : (fast
          ? "Prioritized response time and worker reuse."
          : deep
            ? "Prioritized active capacity and context."
            : "Balanced active capacity, load and server memory.") +
        " Insufficient comparable task evidence. Hardware estimate only.",
  };
}
