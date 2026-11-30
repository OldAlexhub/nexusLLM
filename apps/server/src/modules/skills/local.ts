import { z } from "zod";
import { calculate } from "../reasoning/calculator";
import { AppError } from "../shared";

export function validTimeZone(zone: string): string {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions()
      .timeZone;
  } catch {
    throw AppError.invalid(
      "Choose a valid IANA time zone, such as America/New_York or Europe/London.",
    );
  }
}
export function clockContext(zone: string, now = new Date()) {
  zone = validTimeZone(zone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return {
    iso: now.toISOString(),
    timeZone: zone,
    date: `${part("year")}-${part("month")}-${part("day")}`,
    local: new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      dateStyle: "full",
      timeStyle: "long",
    }).format(now),
  };
}
export const timeInput = z.object({
  operation: z
    .enum(["now", "add_days", "difference", "calendar"])
    .default("now"),
  timeZone: z.string().max(100).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  days: z.number().int().min(-36500).max(36500).optional(),
});
function calendarDate(text: string) {
  const date = new Date(`${text}T12:00:00Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== text
  )
    throw AppError.invalid("That calendar date is invalid.");
  return date;
}
export function dateTool(
  input: z.infer<typeof timeInput>,
  defaultZone: string,
) {
  const now = clockContext(input.timeZone ?? defaultZone);
  if (input.operation === "now")
    return {
      ...now,
      text: `${now.local} (${now.timeZone}).\n\nSource: the server clock, read at ${now.iso}.`,
    };
  const date = calendarDate(input.date ?? now.date);
  if (input.operation === "add_days") {
    date.setUTCDate(date.getUTCDate() + (input.days ?? 0));
    const result = date.toISOString().slice(0, 10);
    return {
      ...now,
      result,
      text: `${input.days ?? 0} calendar days from ${input.date ?? now.date}: **${result}**.`,
    };
  }
  if (input.operation === "calendar") {
    const daysInMonth = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
    ).getUTCDate();
    const weekday = new Intl.DateTimeFormat("en", {
      weekday: "long",
      timeZone: "UTC",
    }).format(date);
    return {
      ...now,
      weekday,
      daysInMonth,
      text: `${date.toISOString().slice(0, 10)} is a ${weekday}. That month has ${daysInMonth} days.`,
    };
  }
  if (!input.endDate)
    throw AppError.invalid("Choose an end date for the comparison.");
  const days = Math.round(
    (calendarDate(input.endDate).getTime() - date.getTime()) / 86400000,
  );
  if (Math.abs(days) > 36500)
    throw AppError.invalid("Compare dates within 100 years.");
  let weekdays = 0;
  for (let i = 0; i < Math.abs(days); i++) {
    date.setUTCDate(date.getUTCDate() + Math.sign(days));
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6)
      weekdays += Math.sign(days);
  }
  return {
    ...now,
    days,
    weekdays,
    text: `${days} calendar days; ${weekdays} weekdays (excluding the start date, including the end date; holidays are not subtracted).`,
  };
}

export const mathInput = z.object({
  operation: z
    .enum(["expression", "convert", "statistics"])
    .default("expression"),
  expression: z.string().min(1).max(1000).optional(),
  value: z.number().finite().optional(),
  from: z.string().max(32).optional(),
  to: z.string().max(32).optional(),
  values: z.array(z.number().finite()).min(1).max(10000).optional(),
});
const units: Record<string, [string, number]> = {
  m: ["length", 1],
  km: ["length", 1000],
  cm: ["length", 0.01],
  mm: ["length", 0.001],
  in: ["length", 0.0254],
  ft: ["length", 0.3048],
  mi: ["length", 1609.344],
  kg: ["mass", 1],
  g: ["mass", 0.001],
  lb: ["mass", 0.45359237],
  oz: ["mass", 0.028349523125],
  l: ["volume", 1],
  ml: ["volume", 0.001],
  gal_us: ["volume", 3.785411784],
  s: ["duration", 1],
  min: ["duration", 60],
  h: ["duration", 3600],
  day: ["duration", 86400],
};
export function mathTool(input: z.infer<typeof mathInput>) {
  if (input.operation === "statistics") {
    if (!input.values?.length)
      throw AppError.invalid("Supply numeric values for the statistics.");
    const values = [...input.values].sort((a, b) => a - b),
      count = values.length;
    const sum = values.reduce((a, b) => a + b, 0),
      mean = sum / count;
    const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / count;
    const result = {
      count,
      sum,
      mean,
      min: values[0]!,
      max: values.at(-1)!,
      median:
        count % 2
          ? values[Math.floor(count / 2)]!
          : (values[count / 2 - 1]! + values[count / 2]!) / 2,
      populationStandardDeviation: Math.sqrt(variance),
    };
    if (Object.values(result).some((n) => !Number.isFinite(n)))
      throw AppError.invalid("These statistics exceed finite numeric limits.");
    return {
      ...result,
      text: Object.entries(result)
        .map(([k, v]) => `${k}: ${v}`)
        .join("\n\n"),
    };
  }
  if (input.operation === "convert") {
    if (input.value === undefined || !input.from || !input.to)
      throw AppError.invalid("Choose a value and both units.");
    const from = input.from.toLowerCase(),
      to = input.to.toLowerCase();
    let result: number;
    if (["c", "f", "k"].includes(from) && ["c", "f", "k"].includes(to)) {
      const c =
        from === "c"
          ? input.value
          : from === "f"
            ? ((input.value - 32) * 5) / 9
            : input.value - 273.15;
      if (c < -273.15)
        throw AppError.invalid("The temperature is below absolute zero.");
      result = to === "c" ? c : to === "f" ? (c * 9) / 5 + 32 : c + 273.15;
    } else {
      const a = units[from],
        b = units[to];
      if (!a || !b || a[0] !== b[0])
        throw AppError.invalid(
          "Use compatible supported units: m/km/cm/mm/in/ft/mi, kg/g/lb/oz, l/ml/gal_us, s/min/h/day, or C/F/K. Currency requires a live source.",
        );
      result = (input.value * a[1]) / b[1];
    }
    if (!Number.isFinite(result))
      throw AppError.invalid("Conversion exceeds finite numeric limits.");
    return {
      result,
      text: `${input.value} ${input.from} = **${Number(result.toPrecision(12))} ${input.to}**.`,
    };
  }
  if (!input.expression)
    throw AppError.invalid("Enter an arithmetic expression.");
  const result = calculate(input.expression);
  return {
    expression: input.expression,
    result,
    text: `${input.expression} = **${result}**`,
  };
}

/** Conservative routing: only unambiguous expressions bypass generation. */
export function localIntent(
  query: string,
): { id: "time" | "calculate"; input: Record<string, unknown> } | null {
  const text = query.trim().replace(/[\u2018\u2019]/g, "'");
  if (
    /^(?:what (?:day|date) is (?:it|today)|what is the (?:date|time)(?: today)?|what time is it|today\'s date)[?.!\s]*$/i.test(
      text,
    )
  )
    return { id: "time", input: { operation: "now" } };
  if (
    /^(?:(?:please|hey nexus|nexus)[,:]?\s*)?(?:(?:what(?:'s| is)|tell me|give me)\s+)?(?:(?:today(?:'s)?|current)\s+date|(?:current|local)\s+time|date\s+today|time(?:\s+is it)?)(?:\s+(?:in|for)\s+([A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?))?[?.!\s]*$/i.test(
      text,
    )
  ) {
    const zone = text.match(
      /\b(?:in|for)\s+([A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)/,
    )?.[1];
    return {
      id: "time",
      input: { operation: "now", ...(zone ? { timeZone: zone } : {}) },
    };
  }
  const expression = text
    .replace(
      /^(?:please\s+)?(?:calculate|compute|evaluate|what(?:'s| is))\s+/i,
      "",
    )
    .replace(/[?!.]+$/, "")
    .replace(/\bmultiplied by\b|\btimes\b|×/gi, "*")
    .replace(/\bdivided by\b|÷/gi, "/")
    .replace(/\bplus\b/gi, "+")
    .replace(/\bminus\b/gi, "-")
    .replace(/(\d+(?:\.\d+)?)\s*%\s+of\s+(\d+(?:\.\d+)?)/gi, "($1/100)*$2")
    .trim();
  if (
    expression.length <= 1000 &&
    /\d/.test(expression) &&
    /^[\d\s.,+\-*/%^()e]+$/i.test(expression) &&
    /[+\-*/%^]/.test(expression)
  ) {
    try {
      calculate(expression);
      return { id: "calculate", input: { expression } };
    } catch {
      /* leave non-arithmetic prose to the assistant */
    }
  }
  return null;
}
