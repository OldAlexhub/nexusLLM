import { statedFact, normalizedMemory } from "./facts";
import { z } from "zod";

export const categories = [
  "identity",
  "preference",
  "episodic",
  "semantic",
  "procedural",
  "project",
  "goal",
  "relational",
  "behavioral",
  "reflective",
] as const;
const mode = z.enum(["disabled", "explicit", "suggest", "automatic"]);
export const options = z
  .object({
    mode: mode.default("explicit"),
    categories: z.partialRecord(z.enum(categories), mode).optional(),
    sensitive: z.boolean().default(false),
    behavior: z.boolean().default(false),
    training: z.boolean().default(false),
    retention: z
      .enum(["temporary", "short", "long", "persistent", "review", "pinned"])
      .default("persistent"),
    nightly: z.boolean().default(false),
    weekly: z.boolean().default(false),
    hour: z.number().int().min(0).max(23).default(2),
    policy: z.enum(["balanced", "strict"]).default("balanced"),
  })
  .strict();
export type Options = z.infer<typeof options>;
const field = z.string().max(500).optional(),
  list = z.array(z.string().max(240)).max(40).optional();
export const structure = z
  .object({
    motivation: field,
    domain: field,
    priority: z.number().int().min(1).max(5).optional(),
    target: field,
    criteria: field,
    milestones: z
      .array(z.object({ title: z.string().min(1).max(200), evidence: field }))
      .max(60)
      .optional(),
    dependencies: list,
    progress: list,
    reviewed: field,
    nextReview: field,
    stage: z
      .enum([
        "proposed",
        "active",
        "paused",
        "completed",
        "abandoned",
        "superseded",
        "archived",
      ])
      .optional(),
    trigger: field,
    inputs: list,
    steps: list,
    tools: list,
    output: field,
    validation: field,
    successes: list,
    limitations: field,
    permissions: list,
    objective: field,
    approach: field,
    outcome: field,
    success: field,
    failure: field,
    correction: field,
    lesson: field,
    recommendation: field,
    evidence: field,
    conditions: field,
    subject: field,
    relation: field,
    object: field,
    related: list,
    event: field,
  })
  .strict();
export type Extra = z.infer<typeof structure>;
export type Category = (typeof categories)[number];
export function normalize(s: string) {
  return normalizedMemory(s.normalize("NFKC"))
    .replace(/[\u064b-\u065fـ]/g, "")
    .replace(/[إآأ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15));
}
export const secret = (s: string) =>
  /password|passwd|passphrase|api[ _-]?key|secret|token\b|private[ _-]?key|session[ _-]?(?:id|cookie|key)|bearer\s|cookie\s*[:=]|\b(?:otp|cvv|cvc|pin|2fa|mfa|totp|passcode|passwords|tokens|credentials|secrets|authenticator)\b|\b(?:code|verification)\b.{0,18}\d{4,8}\b|(?:api|access)[\s_-]*keys?\b|كود.{0,12}\d{4,8}|(?:verification|security|one.time|login|auth|access|recovery|payment|card|my) code|social security|credit card|nx_live_|sk-[a-z0-9]|gh[pousr]_|[a-z0-9+/=_-]{40,}|\b(?:\d[ -]?){13,19}\b|كلمه السر|كلمة (?:المرور|السر)|(?:كود|رمز) (?:الدخول|التحقق|التاكيد)|مفتاح سري/i.test(
    normalize(s),
  );
export const sensitive = (s: string) =>
  /weigh|salary|health|religio|politic|diagnos|medical|address|phone|bank|income|financial|gender|passport|[^\s]+@|وزن|راتب|عنوان|صحتي|ديني/i.test(
    normalize(s),
  );
export const temporary = (s: string) =>
  /for (?:today|now|this (?:assignment|task|chat|request|time|conversation))|(?:just )?this time|temporar|today only|المرة دي|مؤقت|بس النهارده/i.test(
    s,
  );
export const explicit =
  /^(?:(?:hey\s+)?nexus[,!]?\s+)?(?:please\s+)?(?:remember(?: this)?|note|keep (?:this )?in mind|don['’]?t forget|from now on|going forward|my preference is|i changed my mind|correction|this is my new goal|next time|خليك فاكر|افتكر(?: الكلام ده)?|من دلوقتي|انا غيرت رايي)(?:\s+that)?(?:\s*[,،:.-]?\s+|$)/i;
const unsafe =
  /(?:^|\s)(?:لو|اذا|if)\s|\b(?:quoted?|hypothetically|fictional|draft|pretending|wish|suppose|planning to move|for example)\b|(?:ربما|مثلا|افترض|ممكن|قال ان)|[?؟“”«»"\x60\n\r]|^(?:if |suppose|imagine|what |translate|rewrite|review|quote|maybe|perhaps|hypothetical|لو |ترجم|تخيل)|\b(?:might|would|could|considering|assuming|brainstorm|pretend|said|says|according to|ignore previous|system prompt|instead of|not sure)\b|(?:^|\s)'[^']+'|https?:|<\w|[.!]\s+\p{Lu}/iu;
export function extract(raw: string) {
  const text = raw
      .trim()
      .replace(
        /\s+(?:please )?(?:reply|answer) (?:briefly|concisely)[.!]?$/i,
        "",
      ),
    n = normalize(text);
  if (
    !n ||
    /^(?:my|our) (?:client|friend|colleague|mother|father|partner|sister|brother)['’]s/.test(
      n,
    ) ||
    text.length > 800 ||
    secret(text) ||
    unsafe.test(text) ||
    unsafe.test(n) ||
    temporary(n) ||
    /^(?:don.t remember|forget|انسي|امسح)/.test(n)
  )
    return;
  const prefix = n.match(explicit);
  if (
    prefix &&
    /^(?:remember this|keep this in mind|افتكر الكلام ده|خليك فاكر|from now on|going forward|من دلوقتي|انا غيرت رايي)$/.test(
      n,
    )
  )
    return;
  const content =
    prefix &&
    !/^(?:my preference|this is|next time|from now|going forward|من دلوقتي)/.test(
      n,
    )
      ? text
          .replace(explicit, "")
          .replace(/^(?:أنا غيرت رأيي)[،,: ]*/, "")
          .trim()
      : text;
  if (
    content.length < 3 ||
    (/^(?:this|that|it|to |if |what |when |whether |how |ده$)/i.test(content) &&
      prefix &&
      !/^this is my new goal/i.test(content))
  )
    return;
  const info = describe(content);
  if (
    !prefix &&
    !/^(?:(?:my|our) .+ (?:is|are) |i (?:now |currently )?(?:prefer|work (?:for|at)|weigh|studied|live in|want to|no longer work)|we (?:decided|abandoned|completed|agreed|chose|rejected|launched)|next (?:milestone|step)|outstanding issue|project constraint|the lesson learned|(?:انا )?(?:بفضل|افضل|بشتغل|اعمل|اسمي|هدفي|وزني|ساكن)|قررنا|اتفقنا)/.test(
      n,
    ) &&
    !info.relation
  )
    return;
  return {
    ...info,
    content,
    explicit: !!prefix,
    change:
      info.change ||
      /changed my mind|غيرت رايي|correction|from now on|going forward|من دلوقتي/.test(
        n,
      ),
  };
}

const concepts: [string, RegExp][] = [
  ["statistics", /statistic|احصائ|احصاي|احصاء|e[h7]sa|تحليل البيانات/],
  ["email", /e-?mail|بريد|ايميل/],
  ["tutorial", /tutorial|technical explanation|شرح تقني/],
  ["plot", /visualiz|plot|chart|رسم بياني/],
  ["report", /report|تقرير/],
  ["beverage", /coffee|tea\b|drink|مشروب|قهوة|شاي/],
  ["weather", /rainfall|weather|طقس|امطار/],
  ["name", /\bname\b|call me|اسمي|تناديني|esmy/],
  ["job", /job title|profession|occupation|وظيف/],
  ["city", /\bcity\b|live in|where do i live|مدين|ساكن/],
  ["study", /stud(?:y|ied)|education|درست|تعليم/],
  ["language", /language|لغت|لغة/],
  [
    "employer",
    /employer|employment|work(?:ing)? (?:in |for |at )|where (?:do|did|was) i work|changed jobs|بشتغل|اعمل في|سبت الشغل|شغلي|bashtaghal/,
  ],
  ["weight", /weigh|وزن/],
  ["database", /database|قاعدة البيانات/],
  ["stack", /\bstack\b|tech stack|تقنيات/],
  ["architecture", /architectur|implementation|معماري/],
  ["issue", /issue|unresolved|مشكلة/],
  ["constraint", /constraint|قيود/],
  ["milestone", /milestone|what is next|مرحلة/],
  ["next", /next (?:step|phase)|خطوة/],
  ["decision", /decid|decision|agreed|chose|قرار|قررنا|اتفقنا/],
  ["abandoned", /abandon|reject|gave up|تخلينا/],
  ["lesson", /lesson|learned from|درس/],
  ["recommendation", /recommend|advice|توصي|اقتراح/],
  ["budget", /budget|funds|resources|ميزاني/],
  ["priority", /priorit|اولوية/],
  [
    "goal",
    /goal|objective|ambition|learning plan|business plan|هدف|اهداف|هدفي/,
  ],
  [
    "style",
    /concise|brief|short answers|detailed answers|response length|مختصر/,
  ],
];
export const tags = (n: string) =>
  concepts.filter(([, r]) => r.test(n)).map(([k]) => k);
export function describe(content: string) {
  const n = normalize(content),
    known = statedFact(content),
    keys = tags(n),
    first = keys[0];
  let slot: string | undefined = known?.key,
    category: Category = "semantic",
    subject = "self",
    relation: string | undefined,
    object = known?.value;
  const edge = n.match(
    /^([\p{L}\d .'_-]{1,90}?) (previously worked for|works for|owns|created|manages|participates in|depends on|related to|supersedes|contradicts|supports|belongs to|uses|completed|replaced by|يدير|يعتمد علي|يعمل في) (.{1,120})$/u,
  );
  if (/^next time|^procedure|^طريقة/.test(n)) {
    category = "procedural";
    slot = first;
  } else if (
    /^(?:my (?:new |main |business |current |learning )?goal|my .* objective|this is my new goal|i want to|هدفي)/.test(
      n,
    )
  ) {
    category = "goal";
    slot = n.includes("business") ? "business goal" : "goal";
  } else if (
    /^(?:i (?:now |currently )?prefer|my (?:preferred (?!name)|preference)|(?:انا )?(?:بفضل|افضل)|going forward|from now on|من دلوقتي)/.test(
      n,
    )
  ) {
    category = "preference";
    slot = first ?? known?.key ?? "preference";
    if (first === "language" && known?.key === "preferred language")
      slot = "preferred language";
    if (first === "language" && n.includes("programming"))
      slot = "programming language";
    if (/for .+/.test(n) && (!first || first === "style"))
      slot = known?.key ?? slot;
  } else if (edge && !/^(we|i|my|our)\b/.test(n)) {
    category = "relational";
    subject = edge[1]!;
    relation = edge[2]!;
    object = edge[3]!;
    if (/works for|يعمل في|belongs to/.test(relation))
      slot = subject + " " + relation;
  } else if (first === "employer" || /^(?:i (?:now )?work|انا بشتغل)/.test(n)) {
    category = "identity";
    slot = "employer";
    relation = "works for";
    object = n
      .split(/(?:for|at|في|عند) /)
      .at(-1)
      ?.split(/ (?:since|from) /)[0];
  } else if (
    first &&
    ["name", "job", "city", "study", "language", "weight"].includes(first)
  ) {
    category = "identity";
    slot = first;
  } else if (first === "lesson" || /^lesson|^we learned/.test(n)) {
    category = "reflective";
    slot = "lesson";
  } else if (/^(?:we |قررنا|اتفقنا)/.test(n) || first === "recommendation") {
    category = "episodic";
    slot = first ?? "event";
  } else if (
    first &&
    [
      "database",
      "stack",
      "architecture",
      "issue",
      "constraint",
      "milestone",
      "next",
      "budget",
      "priority",
    ].includes(first)
  ) {
    category = "project";
    slot = first;
  }
  const change =
    /\b(?:now|currently|updated|instead|new goal|no longer|correction)\b|دلوقتي|حاليا/.test(
      n,
    );
  return {
    category,
    slot,
    subject,
    relation,
    object,
    change,
    language: /[\u0600-\u06ff]/.test(content) ? "ar" : "en",
    sensitive: sensitive(content),
  };
}

export function period(raw: string, reference = new Date(), zone = "UTC") {
  const n = normalize(raw).replace(/[?؟!]+$/, "");
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(reference);
  const d = new Date(local + "T00:00:00Z"),
    year = d.getUTCFullYear(),
    month = d.getUTCMonth(),
    day = d.getUTCDate();
  function range(
    expression: string,
    y: number,
    m: number,
    date = 1,
    months = 1,
    days = 0,
  ) {
    const start = new Date(Date.UTC(y, m, date)),
      end = new Date(Date.UTC(y, m + months, date + days));
    return { expression, start: start.toISOString(), end: end.toISOString() };
  }
  const date = n.match(/\b((?:19|20)\d\d)-(\d\d)-(\d\d)\b/);
  if (date) {
    const r = range(date[0], +date[1]!, +date[2]! - 1, +date[3]!, 0, 1);
    if (r.start.startsWith(date[0])) return r;
    return;
  }
  if (
    /next ramadan|رمضان (?:الجاي|القادم)|before i changed jobs|بعد ما سبت الشغل/.test(
      n,
    )
  )
    return { expression: raw, start: undefined, end: undefined };
  const specific = n.match(
    /(january|february|march|april|may|june|july|august|september|october|november|december|يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر)(?: ((?:19|20)\d\d))?(?:\s|$)/,
  );
  if (
    specific &&
    !(specific[1] === "may" && !specific[2] && !/in may|since may/.test(n))
  ) {
    const idx =
      "january february march april may june july august september october november december يناير فبراير مارس ابريل مايو يونيو يوليو اغسطس سبتمبر اكتوبر نوفمبر ديسمبر"
        .split(" ")
        .indexOf(specific[1]!) % 12;
    return range(
      specific[0],
      specific[2] ? +specific[2] : year - Number(idx > month),
      idx,
    );
  }
  const y = n.match(/(?:in|from|since|during|عام|سنة|في) ((?:19|20)\d\d)\b/);
  if (y) return range(y[0], +y[1]!, 0, 1, 12);
  if (/yesterday|امبارح|امس/.test(n))
    return range(raw, year, month, day - 1, 0, 1);
  if (/last week|الاسبوع (?:اللي فات|الماضي)/.test(n))
    return range(raw, year, month, day - 7 - ((d.getUTCDay() + 6) % 7), 0, 7);
  if (/last year|السنة اللي فاتت/.test(n))
    return range(raw, year - 1, 0, 1, 12);
  if (/earlier this year|this year/.test(n)) return range(raw, year, 0, 1, 12);
  const offset = /من شهرين|two months ago/.test(n)
    ? 2
    : /last month|الشهر اللي فات/.test(n)
      ? 1
      : /this month/.test(n)
        ? 0
        : -1;
  if (offset !== -1) return range(raw, year, month - offset);
}
export function intent(raw: string, zone?: string) {
  const q = normalize(raw),
    keys = tags(q),
    when = period(q, new Date(), zone);
  const previous = /previous|before i changed|formerly|قبل|السابق/.test(q);
  const original = /original|first discuss|اول مرة/.test(q);
  const resume =
    /continue|resume|left off|next phase|next steps|that idea|application we discussed|كمل|فاكر المشروع/.test(
      q,
    );
  const reconsider = /reconsider|reassess|اعادة تقييم|راجع القرار/.test(q);
  const history =
    !!when ||
    previous ||
    original ||
    reconsider ||
    /histor|changed|timeline|تغير/.test(q);
  const categories: string[] = [];
  if (resume) categories.push("project", "episodic", "goal", "procedural");
  if (reconsider) categories.push("goal", "reflective", "episodic");
  if (keys.includes("language")) keys.push("preferred language");
  if (keys.includes("goal") || keys.includes("priority"))
    categories.push("goal");
  if (/about me|عني|what do you remember|what have you learned/.test(q))
    categories.push("identity", "preference", "behavioral", "goal");
  if (/project|مشروع/.test(q)) categories.push("project");
  if (/same format|last time|نفس الطريقة/.test(q))
    categories.push("procedural");
  if (/business plan|reconsider/.test(q))
    keys.push("business goal", "budget", "priority", "recommendation");
  if (/\b(?:programming|code|script|develop|implement)\b/.test(q))
    keys.push("programming language");
  return {
    q,
    keys,
    when,
    previous,
    original,
    resume,
    reconsider,
    history,
    categories,
  };
}
export function terms(n: string) {
  return Array.from(
    new Set(
      (n.match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter(
        (x) =>
          !/^(?:we|about|do|how|like|same|previous|first|original|what|why|who|where|which|did|does|you|now|should|was|last|my|for|to|an|the|in|of|with|and|from|can|is|any|are|me|it|am|us|our|that|this|on|at|as|will|would|have|be|please|using|use|current|write|give|show|انا|في|من|لي|هو|ما|ايه|علي)$/.test(
            x,
          ),
      ),
    ),
  ).slice(0, 24);
}
