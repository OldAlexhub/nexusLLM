import { z } from "zod";
import { digest, levels, partitions, type Item } from "./definition";
import { library } from "./library";
import type { AppContext } from "../../context";
import type { AgentConfig } from "../agents";
import type { Verdict } from "./verify";
import { AppError } from "../shared";
export type Services = Pick<
  AppContext,
  | "config"
  | "db"
  | "jobs"
  | "engine"
  | "models"
  | "training"
  | "automation"
  | "agents"
  | "chat"
  | "audit"
>;
const names = z.array(z.string().min(1).max(160)).max(2500).default([]);
const target = z
  .object({
    judgeId: z.string().min(1).optional(),
    label: z.string().trim().min(1).max(80),
    mode: z.enum(["raw", "assisted", "system"]),
    modelId: z.string().optional(),
    adapterId: z.string().optional(),
    agentId: z.string().optional(),
    temperature: z.number().min(0).max(2).default(0),
    topP: z.number().gt(0).max(1).default(1),
    maxTokens: z.number().int().min(16).max(4096).default(128),
    contextLength: z.number().int().min(2048).max(131072).optional(),
    tools: z
      .array(z.enum(["calculate", "time"]))
      .max(2)
      .default([]),
    support: z.string().max(4000).default(""),
    personalMemory: z.boolean().default(false),
  })
  .strict()
  .refine(
    (t) =>
      t.mode === "system"
        ? !t.adapterId && !t.modelId
        : !!t.modelId && !t.agentId && !t.personalMemory,
    "Select a model for raw or assisted runs. System runs use routing or a specialist.",
  )
  .refine(
    (t) => t.mode === "assisted" || (!t.tools.length && !t.support),
    "Only assisted targets take extra tools and context",
  );
export const protocol = z
  .object({
    profile: z.enum(["quick", "standard", "comprehensive", "custom"]),
    targets: z.array(target).min(1).max(8),
    pack: z.string().optional(),
    ids: names,
    categories: names,
    capabilities: names,
    difficulties: z.array(z.enum(levels)).default([]),
    partitions: z.array(z.enum(partitions)).default([]),
    trials: z.number().int().min(1).max(20).default(1),
    seed: z.number().int().min(0).max(2147483600).default(42),
    concurrency: z.number().int().min(1).max(4).default(1),
    timeoutMs: z.number().int().min(1000).max(600000).optional(),
    ramLimitMB: z.number().int().min(1).max(1048576).optional(),
    interactivePriority: z.boolean().default(true),
  })
  .strict()
  .refine(
    (c) => new Set(c.targets.map((t) => t.label)).size === c.targets.length,
    "Use unique target labels",
  );
export type Protocol = z.infer<typeof protocol>;
export type Target = Protocol["targets"][number] & {
  modelId: string;
  name: string;
  identity: { sha256: string; fileSize: number };
  quantization: string | null;
  config: AgentConfig;
  adapterSha256?: string;
  route?: string;
  agentHash?: string;
  judgeHash?: string;
};
export type Measurement = Verdict & {
  target: number;
  index: number;
  trial: number;
  attempt: number;
  seed: number;
  answer: string;
  at: string;
  latencyMs: number | null;
  elapsedMs: number;
  ttftMs: number | null;
  verifyMs: number | null;
  toolMs: number | null;
  loadMs: number | null;
  promptSpeed: number | null;
  generationSpeed: number | null;
  ramMB: number | null;
  cpu: number | null;
  gpu: number | null;
  vramMB: number | null;
  trace: Record<string, unknown>;
};
export function select(p: Protocol, source = library) {
  if (p.profile === "comprehensive") return library;
  if (p.profile === "custom") {
    const selected = source.filter(
      (c) =>
        !c.archived &&
        (!p.ids.length || p.ids.includes(c.id)) &&
        (!p.categories.length || p.categories.includes(c.category)) &&
        (!p.capabilities.length ||
          p.capabilities.some((k) => c.capabilities.includes(k))) &&
        (!p.difficulties.length || p.difficulties.includes(c.difficulty)) &&
        (!p.partitions.length || p.partitions.includes(c.partition)),
    );
    if (!selected.length)
      throw AppError.invalid("No active cases match the filters.");
    return selected;
  }
  // Entire families are held out. Sample one scenario per selected family, rotating difficulty across categories.
  const groups = new Map<string, Map<string, Item[]>>();
  for (const item of library.filter((c) => c.partition !== "protected")) {
    if (!groups.has(item.category)) groups.set(item.category, new Map());
    const g = groups.get(item.category)!;
    if (!g.has(item.subcategory)) g.set(item.subcategory, []);
    g.get(item.subcategory)!.push(item);
  }
  return Array.from(groups.values()).flatMap((group, i) => {
    const families = [...group.values()];
    const n = p.profile === "quick" ? 2 : 10;
    return Array.from({ length: n }, (_, j) => {
      const items =
        families[
          (i + Math.floor((j * families.length) / n)) % families.length
        ]!;
      return items[
        Number.parseInt(digest([p.seed, i, j]).slice(0, 8), 16) % items.length
      ]!;
    });
  });
}
