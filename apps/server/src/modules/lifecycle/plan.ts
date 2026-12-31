import { z } from "zod";
import { spec as study } from "../academy/plan";
import { programSchema } from "../training/plan";
import { categories } from "../evolution/policy";
export const areas = [
  "assignments",
  "experience",
  "maintenance",
  "learning",
  "training",
  "evaluation",
  "promotion",
  "backup",
] as const;
export const stopAreas = [...areas, "research", "background", "all"] as const;
export type Area = (typeof areas)[number];
const number = (min: number, max: number) => z.number().int().min(min).max(max);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const date = z.string().date();
const period = z.object({ start: clock, end: clock }).strict();
const clockWindow = period
  .extend({
    days: z.array(number(0, 6)).min(1).max(7),
    dates: z.array(date).max(100).default([]),
    areas: z.array(z.enum(areas)).min(1).max(8),
  })
  .strict();
export const key = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
export const policy = z
  .object({
    mode: z.enum(["manual", "auto", "paused"]).default("manual"),
    events: z.boolean().default(false),
    manage: z.array(z.enum(areas)).max(8).default([]),
    zone: z
      .string()
      .max(80)
      .refine((x) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: x });
          return true;
        } catch {
          return false;
        }
      })
      .default("UTC"),
    windows: z.array(clockWindow).max(32).default([]),
    blackout: z.array(date).max(366).default([]),
    quiet: period.optional(),
    notices: z
      .enum(["critical", "important", "routine", "digest"])
      .default("important"),
    briefing: clock.default("07:00"),
    cpu: number(5, 100).default(70),
    gpu: number(5, 100).default(80),
    ramMB: number(512, 131072).default(4096),
    diskMB: number(256, 4194304).default(4096),
    lowPower: z.boolean().default(false),
    quotaMB: number(0, 4194304).default(0),
    keepDays: number(1, 3650).default(90),
    cleanup: z.boolean().default(false),
    maxAttempts: number(1, 5).default(2),
    cooldown: number(1, 1440).default(15),
    studyMinutes: number(1, 1440).default(60),
    trainingMinutes: number(1, 1440).default(60),
    comparisons: number(1, 20).default(1),
    cases: number(4, 200).default(24),
    category: key.refine((x) => categories.includes(x)).default("general"),
    programs: z.array(key).max(50).default([]),
    panel: key.optional(),
    priorities: z.partialRecord(z.enum(areas), number(2, 10)).default({}),
    backupHours: number(6, 720).default(24),
    includeArtifacts: z.boolean().default(false),
    layout: z
      .array(z.enum(["Activity", "Performance", "Attention", "Timeline"]))
      .max(4)
      .default(["Activity", "Attention", "Performance", "Timeline"]),
  })
  .strict();
export type Policy = z.infer<typeof policy>;
export const allocation = z
  .strictObject({
    priority: number(1, 10),
    minimum: number(0, 100),
    maximum: number(1, 100),
    boostDays: number(-1, 365),
  })
  .refine((x) => x.minimum <= x.maximum, "Minimum share exceeds maximum.");
export const campaign = z
  .object({
    scope: key.or(z.literal("")).default(""),
    study,
    training: programSchema.optional(),
    poolApproved: z.boolean().default(false),
    target: z.string().trim().min(3).max(220),
    priority: number(1, 10).default(5),
    minimum: number(0, 100).default(0),
    maximum: number(1, 100).default(100),
    reviews: number(1, 365).default(1),
    hours: number(1, 8760).default(24),
    minutes: number(1, 14400).default(60),
    boostUntil: z.number().int().nonnegative().optional(),
    allocationVersion: number(0, 2147483647).default(0),
    baseline: key.optional(),
  })
  .strict()
  .refine(
    (x) =>
      x.minimum <= x.maximum &&
      !(x.scope && x.training) &&
      (!x.training ||
        (x.study.factory &&
          x.study.allowed.includes(x.training.lab) &&
          x.training.studies.length === 0 &&
          x.training.replay === 0)) &&
      !x.study.daily &&
      !x.study.night &&
      !x.study.sources.some((s) => s.kind === "web"),
    "Use bounded local studies. Training requires a personal factory study with a matching subject and no replay.",
  );
export type Campaign = z.infer<typeof campaign>;
export function local(now: number, zone: string) {
  const part = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  const day = part.year + "-" + part.month + "-" + part.day;
  return {
    day,
    time: part.hour + ":" + part.minute,
    weekday: new Date(day).getUTCDay(),
  };
}
export const inside = (time: string, w: { start: string; end: string }) =>
  w.start === w.end ||
  (w.start < w.end
    ? time >= w.start && time < w.end
    : time >= w.start || time < w.end);
export function allowed(p: Policy, a: Area, now: number) {
  const d = local(now, p.zone);
  if (p.mode !== "auto" || !p.manage.includes(a) || p.blackout.includes(d.day))
    return false;
  const windows = p.windows.filter((x) => x.areas.includes(a));
  return (
    !windows.length ||
    windows.some((w) => {
      const startDay =
        w.start > w.end && d.time < w.end
          ? new Date(Date.parse(d.day) - 86400000).toISOString().slice(0, 10)
          : d.day;
      return (
        inside(d.time, w) &&
        (w.dates.length
          ? w.dates.includes(startDay)
          : w.days.includes(new Date(startDay).getUTCDay()))
      );
    })
  );
}
export type Sample = {
  cpu: number;
  gpu?: { use: number } | null;
  busy: boolean;
  active: number;
  diskMB: number;
  freeMB: number;
  workerQueue: number;
};
export type Work = {
  area: Area;
  since: number;
  priority?: number;
  reason: string;
  remaining?: number;
  active?: boolean;
};
const priorities = {
  assignments: 4,
  experience: 5,
  maintenance: 6,
  learning: 7,
  training: 8,
  evaluation: 9,
  promotion: 9,
  backup: 10,
};
export function rank(p: Policy, work: Work[], sample: Sample, now: number) {
  return work
    .map((x) => {
      const heavy = ["learning", "training", "evaluation", "backup"].includes(
        x.area,
      );
      const age = Math.min(8, Math.floor(Math.max(0, now - x.since) / 3600000));
      const priority = x.priority ?? p.priorities[x.area] ?? priorities[x.area];
      const blocked = !allowed(p, x.area, now)
        ? "Outside authorization or window"
        : heavy && (sample.busy || sample.workerQueue > 0 || sample.active)
          ? "Interactive or active work"
          : heavy &&
              (sample.cpu > p.cpu ||
                (sample.gpu?.use ?? 0) > p.gpu ||
                sample.freeMB < p.ramMB ||
                sample.diskMB < p.diskMB)
            ? "Resource pressure"
            : p.lowPower && ["training", "evaluation"].includes(x.area)
              ? "Low power mode"
              : null;
      return {
        ...x,
        priority,
        score: Math.max(
          priority <= 3 ? priority : 3.5,
          priority - age - (x.active ? 1 : 0),
        ),
        blocked,
      };
    })
    .sort((a, b) => a.score - b.score || a.since - b.since);
}
export function remedy(cause: string, failed: number) {
  if (/memory|preference/i.test(cause)) return "Review and correct memory";
  if (/retriev|knowledge|document|source/i.test(cause))
    return "Check source freshness and retrieval";
  if (/math|arithmet|calculat/i.test(cause))
    return "Try deterministic calculation before practice";
  if (/tool|rout/i.test(cause)) return "Verify tool availability and routing";
  if (/resource|time|worker/i.test(cause))
    return "Check worker health and scheduling";
  return failed >= 2
    ? "Pause repeated experiments for engineering review"
    : "Review the verified weakness and practice independently";
}
export function intent(text: string) {
  const s = text
    .trim()
    .toLowerCase()
    .replace(/[؟.?]+$/, "");
  if (/^(stop all background activities|emergency stop|وقف كل المهام)$/.test(s))
    return "all";
  if (/^(pause all training until tomorrow|وقف التدريب لحد بكرة)$/.test(s))
    return "tomorrow";
  if (
    /^(restore the previous approved champion|restore previous champion)$/.test(
      s,
    )
  )
    return "restore";
  if (/^(use fewer resources during working hours)$/.test(s))
    return "resources";
  if (/^(study|prioritize|عايزك تركز)/.test(s)) return "campaign";
  if (/weak|ضعف/.test(s)) return "weakness";
  if (/rejected|مرفوض/.test(s)) return "rejected";
  if (/train|تدريب/.test(s)) return "training";
  if (/improv|اتحسنت|generation|promot|champion/.test(s)) return "evolution";
  if (/learn|study|بتتعلم|last night|امبارح/.test(s)) return "review";
  if (/working|activity|currently|بتعمل/.test(s)) return "activity";
  return "unknown";
}
