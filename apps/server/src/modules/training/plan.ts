import { z } from "zod";
import { trainingConfigSchema, trainingBases } from "./index";
import { hash, restricted } from "../learning/diagnosis";
import { similar } from "../learning/isolation";
import { labs } from "../academy/labs";
import type { reload } from "../academy/factory";
const int = (a: number, b: number) => z.number().int().min(a).max(b);
export const programSchema = z
  .object({
    objective: z
      .string()
      .trim()
      .min(3)
      .max(90)
      .refine((x) => !restricted(x)),
    mode: z.enum([
      "manual",
      "guided",
      "scheduled",
      "data",
      "weakness",
      "optimize",
    ]),
    model: z.string().min(1).max(128),
    lab: z.enum(labs).default("mathematics"),
    studies: z.array(z.string().min(1).max(100)).max(32).default([]),
    replay: int(0, 50).default(0),
    minimum: int(6, 100).default(12),
    families: int(2, 25).default(3),
    minimumGains: int(1, 8).default(2),
    minimumValidation: int(2, 20).default(2),
    minimumTokens: int(0, 100000).default(0),
    maxTrials: int(1, 8).default(1),
    maxSeconds: int(60, 28800).default(1800),
    maxStorageMB: int(32, 8192).default(256),
    maxFailures: int(1, 5).default(1),
    stagnation: int(1, 5).default(2),
    strategy: z.enum(["grid", "random", "halving"]).default("grid"),
    distill: z.boolean().default(false),
    config: trainingConfigSchema.transform((c) => ({
      ...c,
      method: c.method ?? ("sft" as const),
    })),
  })
  .strict()
  .refine(
    (p) => !p.distill || p.config.method === "sft",
    "Verified teacher answers require SFT",
  );
export type Program = z.infer<typeof programSchema>;
export type Source = ReturnType<typeof reload>[number] & {
  sourceFingerprint: string;
  study: string;
  ordinal: number;
  digest: string;
  teacher?: string;
  gap?: string;
};
export function build(p: Program, all: Source[], gap?: string) {
  const accepted: Source[] = [],
    excluded: Record<string, number> = {};
  function skip(k: string) {
    excluded[k] = (excluded[k] ?? 0) + 1;
  }
  for (const r of [...all].sort((a, b) =>
    a.fingerprint.localeCompare(b.fingerprint),
  )) {
    if (p.distill && !r.teacher) {
      skip("teacher unverified");
      continue;
    }
    if (
      p.config.method === "dpo" &&
      (!r.rejected || r.rejected.trim() === r.preferred.trim())
    ) {
      skip("no verified contrast");
      continue;
    }
    if (
      accepted.some(
        (x) => x.fingerprint === r.fingerprint || similar(x.input, r.input),
      )
    ) {
      skip("duplicate or near duplicate");
      continue;
    }
    if (accepted.filter((x) => x.family === r.family).length >= 5) {
      skip("family cap");
      continue;
    }
    accepted.push(r);
  }
  const domain = accepted.filter((x) => x.capability === p.lab).slice(0, 80);
  const validation = domain.slice(
    -Math.max(p.minimumValidation, Math.ceil(domain.length * 0.2)),
  );
  const train = domain.slice(0, domain.length - validation.length);
  const replay = accepted
    .filter((x) => x.capability !== p.lab)
    .slice(
      0,
      Math.min(
        100 - domain.length,
        Math.floor((train.length * p.replay) / (100 - p.replay)),
      ),
    );
  const sources = [...train, ...replay, ...validation];
  const rows = sources.map((r) => ({
    prompt: r.input,
    response: p.distill ? r.teacher! : r.preferred,
    split: validation.includes(r) ? "validation" : "train",
    purpose: replay.includes(r) ? "replay" : "domain",
    ...(p.config.method === "dpo" ? { rejected: r.rejected } : {}),
  }));
  const membership = sources.map(
    ({
      study,
      ordinal,
      digest,
      fingerprint,
      sourceFingerprint,
      family,
      model,
      verification,
      capability,
      language,
      difficulty,
      gap,
    }) => ({
      study,
      ordinal,
      digest,
      fingerprint,
      sourceFingerprint,
      family,
      model,
      verification,
      capability,
      language,
      difficulty,
      gap,
    }),
  );
  const families = new Set(domain.map((x) => x.family)).size;
  const reason =
    p.mode === "weakness" && (!gap || !train.some((x) => x.gap === gap))
      ? "No matching verified weakness in training split"
      : domain.length < p.minimum
        ? "Insufficient verified examples"
        : train.length < 4 || validation.length < p.minimumValidation
          ? "Insufficient validation evidence"
          : families < p.families
            ? "Insufficient diversity"
            : (p.replay && !replay.length) ||
                (p.config.retentionWeight && !replay.length)
              ? "Approve representative replay examples"
              : undefined;
  return {
    reason,
    rows,
    manifest: {
      format: 1,
      digest: hash(JSON.stringify(rows)),
      gap,
      train: train.length,
      replay: replay.length,
      validation: validation.length,
      families,
      excluded,
      membership,
      technicalOnly: true,
    },
  };
}
export function variant(p: Program, i: number, winner?: Program["config"]) {
  const c = { ...p.config };
  if (p.mode !== "optimize") return c;
  const half = Math.ceil((p.maxTrials * 2) / 3);
  if (p.strategy === "halving" && i >= half && winner)
    return { ...winner, steps: c.steps };
  if (p.strategy === "halving") c.steps = Math.max(1, Math.floor(c.steps / 2));
  const index =
    p.strategy === "random"
      ? Array.from({ length: 16 }, (_, k) => k).sort((a, b) =>
          hash(c.seed + ":" + a).localeCompare(hash(c.seed + ":" + b)),
        )[i]!
      : i;
  c.learningRate = Math.max(
    0.000001,
    c.learningRate / [1, 2, 4, 8][index % 4]!,
  );
  if (index >= 4 && !c.parentId)
    c.rank = Math.max(1, Math.round(c.rank / (index < 8 ? 2 : 4)));
  return c;
}
export function compatible(base: string, c: Program["config"]) {
  const m = trainingBases.find((m) => m.ggufCatalogId === base);
  if (!m) return "Inference only. Choose a pinned Qwen base.";
  if (c.method === "int4" && (c.device !== "cuda" || m !== trainingBases[0]))
    return "INT4 requires the small CUDA base. Use SFT.";
  if (c.method === "dpo" && (c.parentId || c.retentionWeight))
    return "Use fresh DPO without replay KL.";
  if (m === trainingBases[2] && (c.device !== "cuda" || c.vramBudgetMb < 10240))
    return "4B requires CUDA and 10 GiB VRAM. Try 0.5B.";
  if (
    c.ramBudgetMb <
    (c.device === "cpu"
      ? m.estimatedRamMb
      : m === trainingBases[0]
        ? 2560
        : 6144)
  )
    return "Raise host RAM budget or select a smaller base.";
}
