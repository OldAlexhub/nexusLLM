import { z } from "zod";
import { AppError } from "../shared";
const zones = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string) {
  let f = zones.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "numeric",
      minute: "2-digit",
      hourCycle: "h23",
    });
    if (zones.size > 64) zones.clear();
    zones.set(zone, f);
  }
  return f;
}
export const timezone = z
  .string()
  .max(64)
  .refine((x) => {
    try {
      formatter(x);
      return true;
    } catch {
      return false;
    }
  }, "Choose an IANA timezone");
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const schedule = z
  .object({
    zone: timezone.default("America/New_York"),
    kind: z.enum(["once", "daily", "weekly", "monthly", "interval", "cron"]),
    at: z.number().int().positive().max(8640000000000000).optional(),
    time: clock.default("07:00"),
    weekday: z.number().int().min(0).max(6).default(1),
    day: z.number().int().min(1).max(31).default(1),
    minutes: z.number().int().min(1).max(525600).default(60),
    cron: z.string().max(120).optional(),
    missed: z.enum(["skip", "once", "catch", "review"]).default("once"),
    limit: z.number().int().min(1).max(10).default(3),
    overlap: z.enum(["skip", "queue", "allow"]).default("queue"),
  })
  .strict()
  .refine((s) => s.kind !== "once" || s.at, "Set the first run");
export type Schedule = z.infer<typeof schedule>;
export function local(at: number, zone: string) {
  const p = Object.fromEntries(
    formatter(zone)
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return {
    day: p.year + "-" + p.month + "-" + p.day,
    time: p.hour + ":" + p.minute,
  };
}
export const inside = (time: string, start: string, end: string) =>
  start < end ? time >= start && time < end : time >= start || time < end;
const dayMs = 86400000;
function civil(at: number, zone: string) {
  const p = local(at, zone);
  return Date.parse(p.day + "T" + p.time + ":00Z");
}
// Try both seasonal offsets. A gap has no candidate and a fold selects the first.
function offsets(day: number, zone: string) {
  return Array.from(
    new Set(
      [-1, 0, 1].map((d) => {
        const t = day + d * dayMs;
        return t - civil(t, zone);
      }),
    ),
  ).sort((a, b) => a - b);
}
function resolveTime(value: number, zone: string, shifts: number[]) {
  return shifts.map((o) => value + o).find((t) => civil(t, zone) === value);
}
function field(raw: string, min: number, max: number) {
  const out = new Set<number>();
  for (const part of raw.split(",")) {
    const m = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(part);
    if (!m || (m[1] === "*" && m[2]))
      throw AppError.invalid("Use numeric five-field cron.");
    const a = m[1] === "*" ? min : Number(m[1]),
      b = m[2] ? Number(m[2]) : m[1] === "*" || m[3] ? max : a,
      step = Number(m[3] ?? 1);
    if (a < min || b > max || a > b || step < 1 || step > max + 1)
      throw AppError.invalid("Cron field out of range.");
    for (let i = a; i <= b; i += step) out.add(i);
  }
  return Array.from(out).sort((a, b) => a - b);
}
export function nextSlot(s: Schedule, after: number): number | null {
  if (s.kind === "once") return s.at! > after ? s.at! : null;
  if (s.kind === "interval")
    return s.at && s.at > after ? s.at : after + s.minutes * 60000;
  const [hour, minute] = s.time.split(":");
  const parts =
    s.kind === "cron"
      ? (s.cron ?? "").trim().split(/\s+/)
      : [
          minute,
          hour,
          s.kind === "monthly" ? String(s.day) : "*",
          "*",
          s.kind === "weekly" ? String(s.weekday) : "*",
        ];
  if (parts.length !== 5) throw AppError.invalid("Expected five cron fields.");
  const [mm, hh, dd, mo, dow] = parts.map((x, i) =>
    field(x!, [0, 0, 1, 1, 0][i]!, [59, 23, 31, 12, 7][i]!),
  ) as [number[], number[], number[], number[], number[]];
  const start = civil(after, s.zone);
  for (let i = 0; i < 2928; i++) {
    const day = Math.floor(start / dayMs) * dayMs + i * dayMs,
      d = new Date(day),
      dom = dd.includes(d.getUTCDate()),
      weekday =
        dow.includes(d.getUTCDay()) || (d.getUTCDay() === 0 && dow.includes(7));
    if (
      !mo.includes(d.getUTCMonth() + 1) ||
      !(parts[2] !== "*" && parts[4] !== "*" ? dom || weekday : dom && weekday)
    )
      continue;
    const shifts = offsets(day, s.zone);
    for (const h of hh)
      for (const m of mm) {
        const v = day + (h * 60 + m) * 60000;
        if (v <= start) continue;
        const t = resolveTime(v, s.zone, shifts);
        if (t && t > after) return t;
      }
  }
  throw AppError.invalid("No valid calendar occurrence in eight years.");
}
export function hints(q: string, zone: string, now = Date.now()) {
  const relative =
    /\b(?:in|within)(?: the next)? (an?|one|two|\d+) (hours?|minutes?)/i.exec(
      q,
    );
  const today = Date.parse(local(now, zone).day + "T00:00Z");
  const time =
    /\b(by|before|after|at) (\d{1,2})(?::(\d\d))?\s*(am|pm)?\b/i.exec(q);
  const morning = /tomorrow morning|قبل ما أصحى/i.test(q);
  const midnight = /after midnight/i.test(q);
  const weekdays = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  const weekday = weekdays.findIndex((day) =>
    q.toLowerCase().includes("before " + day),
  );
  const h = time
    ? time[4]
      ? (+time[2]! % 12) + (/pm/i.test(time[4]) ? 12 : 0)
      : +time[2]!
    : morning
      ? 7
      : 0;
  const at = today + (h * 60 + Number(time?.[3] ?? 0)) * 60000;
  function future() {
    for (let i = /tomorrow/i.test(q) || midnight ? 1 : 0; i < 9; i++) {
      const day = at + i * dayMs;
      if (weekday >= 0 && new Date(day).getUTCDay() !== weekday) continue;
      const t = resolveTime(day, zone, offsets(day, zone));
      if (t && t > now) return t;
    }
  }
  const later = midnight || /at|after/i.test(time?.[1] ?? "");
  return {
    deadline: relative
      ? now +
        (Number(relative[1]) || (/^two$/i.test(relative[1]!) ? 2 : 1)) *
          (/hour/i.test(relative[2]!) ? 3600000 : 60000)
      : !later && (morning || time || weekday >= 0)
        ? future()
        : undefined,
    start: later ? future() : undefined,
    recurring: /\bevery\b|كل يوم|كل أسبوع/i.test(q),
  };
}
