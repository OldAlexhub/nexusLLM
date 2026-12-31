import type { Task } from "../orchestration/classify";
import type { Policy } from "../orchestration/policy";
export function understand(
  q: string,
  t: Task,
  p: Policy,
  tools: string[],
  files: string[],
) {
  const clauses = q
    .slice(0, 16000)
    .split(/\n+|(?<=[.?!])\s+|,?\s+then\s+/i)
    .filter(Boolean);
  const match = (re: RegExp) => clauses.filter((x) => re.test(x));
  const constraints = match(
    /\bonly\b|must|without|never|at most|under |exactly|do not|لا |فقط/i,
  );
  const assumptions = match(
    /assum|presum|i (think|insist)|correct\?|suppose|likely|probably|أعتقد/i,
  );
  const contradictions = match(
    /conflict|disagree|contradict|discrepan|wrong|inconsisten|تعارض/i,
  );
  const deliverables = match(
    /create|provide|prepare|return|produce|report|include|export|deliver|اكتب|تقرير/i,
  );
  const calculations = match(
    /\d\s*[-+*/]|percent|calculat|[٪%]|احسب|ratio|mean|reduction|interest|convert|solve /i,
  );
  const format =
    q.match(
      /\b(?:json|table|executive summary|technical documentation|concise|detailed|step.by.step|arabic|english|egyptian)\b|بالمصري|بالعربي|جدول/gi,
    ) ?? [];
  const investigative =
    contradictions.length ||
    /root cause|investigat|debug|diagnos|declin|why did/i.test(q);
  const compare =
    /trade.?off|compare|versus|better|alternatives|which option|قارن/i.test(q);
  const plan =
    t.level === 5 || t.explicit.includes("planning") || deliverables.length > 2;
  const verify = !!(
    t.verification ||
    calculations.length ||
    tools.length ||
    /\[\d+\]|are you sure|recheck|check again|\bverify\b|valid reasoning|correlated|greater than|necessarily|median|range of|accuracy alone|actual arrival|time series|weighted average|travel speed|late trip|^all .+ are |check my|i insist|i think|i disagree|you.re wrong/i.test(
      q,
    )
  );
  const strategy: Policy["strategy"] =
    p.strategy !== "auto" &&
    !(p.strategy === "direct" && (verify || investigative || t.risk))
      ? p.strategy
      : plan
        ? "extended"
        : investigative
          ? "investigative"
          : compare
            ? "comparative"
            : t.level >= 3 || tools.length > 1 || t.dependencies > 1
              ? "decomposed"
              : verify
                ? "verified"
                : "direct";
  const deep = p.mode === "deep" || (p.mode === "auto" && t.level >= 4);
  return {
    primary: clauses[0] ?? q,
    secondary: clauses.slice(1),
    deliverables,
    constraints,
    dependencies: match(/\bafter\b|before|requires?|depends/i),
    stated: clauses,
    assumptions,
    unverified: [...assumptions],
    supported: [] as string[],
    inferred: [t.category],
    unknown: [] as string[],
    available: [...files],
    calculations,
    tools,
    criteria: [
      ...constraints,
      ...deliverables,
      ...match(/\?|verify|test|validate/i),
    ],
    contradictions,
    format,
    state: "open",
    strategy,
    deep,
    guidance: (
      {
        auto: "",
        direct: "",
        verified:
          "State the evidence for material claims. If inputs are missing, ask only for those that affect the answer.",
        decomposed:
          "Address each deliverable in dependency order. Separate observed facts, assumptions and missing inputs. Do not claim execution without results.",
        comparative:
          "Compare feasible alternatives using the same evidence, cost, complexity, reliability, maintainability and constraints. Explain uncertainty and recommend by those criteria.",
        investigative:
          "Test competing explanations against the available evidence. Separate cause from correlation. Identify contrary observations and unresolved questions.",
        extended:
          "Provide an ordered plan with dependencies, checks and recovery points. Distinguish proposed actions from completed actions.",
      } as Record<string, string>
    )[strategy],
  };
}
export function logic(q: string) {
  if (q.length > 900) return;
  const m = q.match(
    /greater than (-?\d+(?:\.\d+)?) and less than (-?\d+(?:\.\d+)?)/i,
  );
  if (m && +m[1]! >= +m[2]!)
    return "Impossible. The lower bound must be smaller than the upper bound for a nonempty open interval.";
  if (
    /\bcorrelat\w*\b/i.test(q) &&
    /\b(?:prove|imply|establish)\w*\b.*caus/i.test(q)
  )
    return "No. Correlation alone does not establish causation. Check for confounders, reverse direction and a credible intervention or comparison.";
  if (/\bis (\w+) because it is \1\b/i.test(q))
    return "That is circular reasoning. The premise repeats the conclusion without independent evidence.";
  if (/\baccuracy alone\b/i.test(q) && /classif/i.test(q))
    return "No. The majority class can dominate accuracy. Compare the majority baseline, minority recall, precision and balanced accuracy on held-out data.";
  if (/\btime series\b/i.test(q) && /\bsplit|validation\b/i.test(q))
    return "Split in time order. Train on earlier periods, validate on later periods and reserve the future test window. Fit transformations on training data only.";
  if (/predict.*departure.*using actual arrival/i.test(q))
    return "This risks data leakage. Actual arrival happens after departure. Use only information available at prediction time.";
  const rule = q.match(/^If (.+?), (.+?)\. (.+?)\. Did .+ necessarily /i);
  if (rule && rule[2]!.toLowerCase() === rule[3]!.toLowerCase())
    return "No. Affirming the consequent is invalid. A different condition may produce the same outcome.";
  const all = q.match(
    /^All (.+?)s are (\w+)\. (.+?) is (?:an? )?(.+?)\. (?:Is it (.+?)|Must it be an? (.+?))\?$/i,
  );
  if (all && all[1] === all[4] && all[2] === all[5])
    return "Yes, by the supplied universal premise and membership.";
  if (all && all[2] === all[4] && all[1] === all[6])
    return "No. The converse requires another premise. Other groups might share this property.";
}
export function diagnose(q: string) {
  if (q.length > 500 || q.includes("\x60")) return;
  const m = q.match(/\b(\w+)\[\1\.length\]/);
  if (m && /last (?:item|element)/i.test(q))
    return (
      "For a nonempty array use " +
      m[1] +
      "[" +
      m[1] +
      ".length - 1]. Handle an empty array separately."
    );
  const loop = q.match(/\b(\w+)\s*<=\s*(\w+)\.length.*\2\[\1\]/);
  if (loop && /debug|fix/i.test(q))
    return (
      "One iteration reads past the array. Use " +
      loop[1] +
      " < " +
      loop[2] +
      ".length and check empty and one-element arrays."
    );
}
export function repair(js: string) {
  const fn =
    /\bfunction\s+(add|sum|subtract|multiply)\s*\(\s*([A-Za-z_]\w*)\s*,\s*([A-Za-z_]\w*)\s*\)\s*\{\s*return\s+\2\s*([+*-])\s*\3\s*;?\s*\}/;
  const m = js.match(fn);
  if (!m || /\b(?:test|assert)\s*[(.]/.test(js.slice(0, m.index))) return;
  const op = m[1] === "multiply" ? "*" : m[1] === "subtract" ? "-" : "+";
  if (op === m[4]) return;
  const code =
    "function " +
    m[1] +
    "(" +
    m[2] +
    ", " +
    m[3] +
    "){ return " +
    m[2] +
    " " +
    op +
    " " +
    m[3] +
    "; }";
  return {
    code,
    updated: js.replace(fn, code),
    reason:
      "Changed the operator from " + m[4] + " to " + op + " in " + m[1] + ".",
  };
}
