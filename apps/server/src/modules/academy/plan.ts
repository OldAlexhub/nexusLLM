import { z } from "zod";
import { cards, labs, modes, type Lab, type Mode } from "./labs";
import { normal, restricted, type Policy } from "../learning/diagnosis";
import { interval, type Profile } from "../learning/report";
import { AppError } from "../shared";
export const day = 86400000;
const short = z
  .string()
  .trim()
  .max(320)
  .refine((x) => !restricted(x));
export const spec = z
  .object({
    request: short.refine((x) => x.length >= 3),
    kind: z.enum(["owner", "reactive", "proactive"]).default("owner"),
    allowed: z.array(z.enum(labs)).max(10).default([]),
    application: short.default(""),
    language: z.enum(["en", "ar"]).optional(),
    code: z.enum(["python", "r", "javascript", "typescript"]).optional(),
    target: z.number().int().min(1).max(6).optional(),
    starting: short.default("unknown"),
    max: z.number().int().min(3).max(100).default(8),
    seconds: z.number().int().min(5).max(86400).optional(),
    night: z.boolean().optional(),
    daily: z.boolean().optional(),
    priority: z.number().int().min(2).max(5).default(4),
    retries: z.number().int().min(0).max(2).default(1),
    maxSources: z.number().int().min(0).max(4).default(4),
    start: z.number().int().nonnegative().default(0),
    deadline: z.number().int().positive().optional(),
    intervals: z
      .array(z.number().int().min(1).max(365))
      .max(12)
      .default([])
      .refine((a) => a.every((v, i) => !i || v > a[i - 1]!)),
    minimum: z.number().int().min(3).max(50).default(5),
    accuracy: z.number().min(0.6).max(1).default(0.85),
    tools: z.boolean().default(false),
    factory: z.boolean().default(false),
    sources: z
      .array(
        z
          .object({
            kind: z.enum(["local", "project", "web"]),
            name: short.refine(Boolean),
            value: z.string().trim().min(1).max(40000),
            rights: z.enum([
              "original",
              "licensed",
              "public domain",
              "study permission",
            ]),
            publisher: short.optional(),
            validDays: z.number().int().min(1).max(365).default(30),
            edition: short.default("unspecified"),
            published: z.string().date().optional(),
          })
          .strict(),
      )
      .max(4)
      .default([]),
    model: z.string().max(120).optional(),
  })
  .strict();
export type Spec = z.infer<typeof spec>;
export function subject(text: string): Lab | undefined {
  const x = normal(text);
  const named = labs.find((lab) => x === lab || x === "study " + lab);
  if (named) return named;
  const patterns: [Lab, RegExp][] = [
    ["sql", /sql|database|قواعد البيانات/],
    ["statistics", /statisti|data science|regression|علم البيانات|احصا/],
    ["arabic", /arabic|egyptian|translation|مصري|عربي/],
    ["documents", /contract|document|retrieval|knowledge|عقد|عقود/],
    ["transportation", /transport|schedul|bus |نقل/],
    [
      "programming",
      /python|javascript|program|typescript|react|node\.js|بايثون|برمج/,
    ],
    ["logic", /logic|reasoning|منطق/],
    ["tools", /tools?|ادوات/],
    ["business", /business|profit|margin|ربح/],
    [
      "mathematics",
      /math|calcul|percent|arithmetic|multipli|algebra|ratio\b|geometry|probability|derivative|unit conversion|zero denominator|حساب|رياض|نسب/,
    ],
  ];
  return patterns.find(([, r]) => r.test(x))?.[0];
}
export function permitted(p: Policy, lab: Lab, request: string) {
  return (
    p.enabled &&
    p.synthetic &&
    !p.exclude.some((x) => normal(lab + " " + request).includes(normal(x)))
  );
}
function requestedSeconds(req: string) {
  if (/two hours|ساعتين/.test(req)) return 7200;
  const duration = req.match(
    /(?:^|\s)(\d{1,4})\s*(hours?|minutes?|ساعة|ساعات|دقيقة|دقائق)/,
  );
  return duration
    ? Math.max(
        5,
        Number(duration[1]) * (/hour|ساع/.test(duration[2]!) ? 3600 : 60),
      )
    : 600;
}
export function plan(
  s: Spec,
  p: Policy,
  weak: Profile[] = [],
  coverage: Partial<Record<Lab, number>> = {},
  prior: Lab[] = [],
) {
  const pool = [...new Set(s.allowed)].filter((l) =>
    permitted(p, l, s.request),
  );
  const gap =
    s.kind === "reactive"
      ? weak.find(
          (x) =>
            x.supported &&
            x.population !== "academy" &&
            pool.includes(subject(x.capability + " " + x.domain)!),
        )
      : undefined;
  const lab =
    s.kind === "owner"
      ? subject(s.request)
      : s.kind === "proactive"
        ? pool.sort((a, b) => (coverage[a] ?? 0) - (coverage[b] ?? 0))[0]
        : gap && subject(gap.capability + " " + gap.domain);
  if (!lab || !permitted(p, lab, s.request))
    throw AppError.invalid(
      "Choose a supported subject and enable synthetic learning. Automatic selection needs approved subjects and reactive study needs a supported weakness.",
    );
  const req = normal(s.request);
  const [foundation, defaultSkill, defaultLesson] = cards[lab];
  const mathLesson =
    lab === "mathematics"
      ? [
          [
            "linear algebra|vector",
            "Dot product",
            "Sum the products of corresponding entries.",
          ],
          [
            "algebra",
            "Linear equations",
            "Subtract the offset then divide both sides by the coefficient.",
          ],
          [
            "probability",
            "Probability",
            "Divide favorable outcomes by the total number of equally likely outcomes.",
          ],
          ["ratio\\b", "Ratio", "Scale both quantities by the same factor."],
          [
            "geometry",
            "Triangle area",
            "Multiply the base by half the perpendicular height.",
          ],
          [
            "calculus|derivative",
            "Differentiation",
            "Differentiate each term using the power rule, then substitute.",
          ],
          [
            "unit conversion",
            "Distance",
            "One kilometre equals one thousand metres.",
          ],
          [
            "zero denominator",
            "Missing values",
            "Check whether the denominator is known and nonzero.",
          ],
          [
            "multipli|arithmetic",
            "Multiplication",
            "Multiply the number of groups by the number in each group.",
          ],
        ].find(([pattern]) =>
          new RegExp(pattern!).test(req + " " + (gap?.capability ?? "")),
        )
      : undefined;
  const skill = mathLesson?.[1] ?? defaultSkill,
    lesson = mathLesson?.[2] ?? defaultLesson;
  const target = s.target ?? (/advanced|متقدم/.test(req) ? 4 : 2),
    night = s.night ?? /night|ليلة/.test(req);
  const code =
    s.code ??
    (/typescript/.test(req)
      ? "typescript"
      : /javascript|node\.js|react/.test(req)
        ? "javascript"
        : /\br\b/.test(req)
          ? "r"
          : "python");
  const seconds = Math.min(p.budget, s.seconds ?? requestedSeconds(req));
  const daily =
    s.daily ?? /every night|every day|daily|كل يوم|كل ليلة/.test(req);
  if (s.deadline && s.deadline <= Math.max(s.start, Date.now()))
    throw AppError.invalid("Deadline must follow start.");
  if (s.sources.length > s.maxSources)
    throw AppError.invalid(
      "Reduce the source list or increase the approved source limit.",
    );
  if (
    s.sources.some(
      (x) =>
        x.kind === "web" &&
        (!/^https:\/\/[^?#@]+$/i.test(x.value) || restricted(x.value)),
    )
  )
    throw AppError.invalid(
      "Use an approved public HTTPS document without credentials or query parameters.",
    );
  return {
    lab,
    foundation,
    skill,
    lesson,
    target,
    code: lab === "statistics" && code !== "r" ? "python" : code,
    language: s.language ?? (/[\u0600-\u06ff]/.test(req) ? "ar" : "en"),
    seconds,
    night,
    daily,
    reason: gap
      ? gap.capability + " · " + gap.remediation.join(" / ")
      : s.kind === "proactive"
        ? "Least covered approved subject"
        : "Owner request",
    gap: gap?.id,
    baseline: gap?.n ?? coverage[lab] ?? 0,
    action:
      gap?.domain === "retrieval" || gap?.domain === "knowledge"
        ? "Review indexed evidence before training"
        : lab === "mathematics"
          ? "Check arithmetic using the local calculator"
          : "Test on independent examples",
    modules: [
      {
        name: foundation,
        depends: "",
        lessons: ["Diagnostic", lesson],
        waived: prior.includes(lab),
      },
      {
        name: skill,
        depends: foundation,
        lessons: [
          "Guided example",
          "Independent practice",
          "Correct errors and retry",
        ],
        waived: false,
      },
      {
        name: "Assessment",
        depends: skill,
        lessons: [
          "Closed book",
          "Transfer",
          ...s.intervals.map((n) => "Review +" + n + "d"),
        ],
        waived: false,
      },
    ],
    criteria:
      "At least " +
      s.minimum +
      " closed attempts at target and " +
      Math.round(s.accuracy * 100) +
      "% accuracy, plus transfer and delayed review",
    level: prior.includes(lab) ? target : 1,
  };
}
export type Plan = ReturnType<typeof plan>;
export type Mark = {
  mode: Mode;
  score: number | null;
  level: number;
  ms: number;
};
export function adapt(rows: Mark[], level: number, s: Spec) {
  const usable = rows.filter((x) => x.score !== null),
    recent = usable.slice(-6);
  const failures = recent
      .slice()
      .reverse()
      .findIndex((x) => x.score === 1),
    streak = failures === -1 ? recent.length : failures;
  const tested = usable
    .filter(
      (x) =>
        x.level === level &&
        ["closed", "transfer", "retention"].includes(x.mode),
    )
    .slice(-Math.max(10, s.minimum));
  const n = tested.length,
    wins = tested.filter((x) => x.score === 1).length,
    ci = interval(wins, n);
  const stalled =
    streak >= 5 ||
    (rows.slice(-3).length === 3 &&
      rows.slice(-3).every((x) => x.score === null));
  const retreat = streak >= 2 || (n >= s.minimum && ci[1] < s.accuracy);
  const advance =
    n >= s.minimum &&
    wins / n >= s.accuracy &&
    ci[0] >= 0.4 &&
    tested.at(-1)?.score === 1;
  return {
    level: retreat
      ? Math.max(1, level - 1)
      : advance
        ? Math.min(s.target ?? 6, level + 1)
        : level,
    ci,
    stalled,
    streak,
    strategy: stalled
      ? "Paused • repeated failures or missing verification. Review model and prerequisites."
      : retreat
        ? "Revisit prerequisite and simplify"
        : streak
          ? "Correct with evidence and retry"
          : advance
            ? "Advance with a fresh case"
            : "Continue varied practice",
  };
}
export function reviewAt(
  at: number,
  days: number[],
  index: number,
  pass: boolean,
) {
  const delay = days[index];
  return delay
    ? at + day * (pass ? delay : Math.max(1, Math.ceil(delay / 2)))
    : null;
}
export function nextMode(
  n: number,
  limit: number,
  tools: boolean,
  streak: number,
): Mode {
  if (n === limit - 1) return "transfer";
  if (n === limit - 2) return "closed";
  if (n === 0 || streak === 2) return "guided";
  if (tools && n === 1) return "assisted";
  if (tools && n === 3) return "tool exam";
  return "closed";
}
export function progress(rows: Mark[], s: Spec, level: number) {
  return modes.map((mode) => {
    const cases = rows.filter((x) => x.mode === mode && x.score !== null);
    const n = cases.length,
      correct = cases.filter((x) => x.score === 1).length,
      ci = interval(correct, n);
    const target = cases.filter((x) => x.level >= level),
      qualified =
        target.length >= s.minimum &&
        target.filter((x) => x.score === 1).length / target.length >=
          s.accuracy &&
        ci[0] >= 0.4;
    const proven =
      qualified &&
      mode === "closed" &&
      ["retention", "transfer"].every(
        (m) =>
          rows
            .filter((r) => r.mode === m && r.level >= level && r.score !== null)
            .at(-1)?.score === 1,
      );
    return {
      mode,
      n,
      correct,
      ci,
      accuracy: n ? correct / n : null,
      status: !n
        ? "Unassessed"
        : n < s.minimum
          ? "Insufficient evidence"
          : proven
            ? "Proficient under tested conditions"
            : qualified
              ? "Developing"
              : "Practicing",
    };
  });
}
