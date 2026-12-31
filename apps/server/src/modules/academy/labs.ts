import { calculate } from "../reasoning/calculator";
import { hash } from "../learning/diagnosis";
export const labs = [
  "mathematics",
  "programming",
  "statistics",
  "sql",
  "documents",
  "arabic",
  "logic",
  "business",
  "transportation",
  "tools",
] as const;
export type Lab = (typeof labs)[number];
export const modes = [
  "guided",
  "assisted",
  "closed",
  "tool exam",
  "retention",
  "transfer",
] as const;
export type Mode = (typeof modes)[number];
export const cards: Record<Lab, [string, string, string]> = {
  mathematics: [
    "Fractions and units",
    "Percentage of a quantity",
    "Multiply the base by the rate divided by 100. A percentage point is a difference of rates.",
  ],
  programming: [
    "Variables and operators",
    "Pure transformations",
    "Use x for input. Multiply the variable by the per-unit amount before adding fixed charges. Test zero and negative inputs.",
  ],
  statistics: [
    "Missing values",
    "Descriptive statistics",
    "Remove missing observations before sorting. The median is the middle order statistic or the average of the middle pair.",
  ],
  sql: [
    "Keys and rows",
    "Join aggregates",
    "Join a foreign key to its unique code. Multiply each value by its own factor before summing. Check the cardinality.",
  ],
  documents: [
    "Dates and clauses",
    "Amendments and exceptions",
    "Apply the effective amendment before using an original tier. Explicit exceptions take precedence.",
  ],
  arabic: [
    "Dialect vocabulary",
    "Egyptian Arabic intent",
    "بكرة means tomorrow. امبارح means yesterday. فاضل indicates what remains. خدنا means we took.",
  ],
  logic: [
    "Necessary conditions",
    "Entailment",
    "A rule from A to B does not license the converse. Missing facts do not imply negation.",
  ],
  business: [
    "Units and costs",
    "Contribution and fixed costs",
    "Contribution equals revenue less variable costs. Deduct fixed charges once.",
  ],
  transportation: [
    "Demand and capacity",
    "Dispatch planning",
    "Round vehicle demand upward after excluding unusable seats. Count reserve vehicles separately.",
  ],
  tools: [
    "Permissions",
    "Minimal sufficient tools",
    "Use no tool for literal copying, a calculator for arithmetic, SQL for relational data and retrieval for authorized documents.",
  ],
};
export const version = "academy-1";
export type SourceQuestion = {
  chapter: string;
  passage: string;
  term: string;
  definition: string;
  source: string;
};
export type Exercise = {
  lab: Lab;
  mode: Mode;
  seed: number;
  level: number;
  prompt: string;
  key: string;
  oracle: string;
  family: string;
  method: string;
  hint: string;
  formula?: string;
  language: string;
  source?: SourceQuestion;
  values?: number[];
  inputs?: number[];
  rows?: number[][];
  subjective?: boolean;
};
export function generate(
  lab: Lab,
  seed: number,
  level: number,
  mode: Mode,
  language = "python",
  source?: SourceQuestion,
  topic = "",
): Exercise {
  const transfer = mode === "transfer",
    a = (seed % 97) + level * 3 + 3,
    b = (Math.floor(seed / 7) % 31) + 2,
    c = (seed % 11) + 1,
    base = (a + (Math.floor(seed / 97) % 40)) * 100,
    rate = b + level,
    scenario = transfer ? "transit depot" : "retail outlet";
  const make = (
    family: string,
    prompt: string,
    key: string | number,
    oracle: string | number,
    method: string,
    extra: Partial<Exercise> = {},
  ): Exercise => ({
    lab,
    mode,
    seed,
    level,
    family,
    method,
    prompt,
    key: String(key),
    oracle: String(oracle),
    hint: cards[lab][2],
    language: "en",
    ...extra,
  });
  const numeric = (
    family: string,
    q: string,
    expression: string,
    expected: number,
  ) =>
    make(
      family,
      q + " Return one number.",
      calculate(expression),
      expected,
      "calculator vs independent arithmetic",
      { formula: expression },
    );
  if (source) {
    const { term, definition, passage, chapter } = source;
    const missing = passage.indexOf(definition);
    return make(
      "read-back",
      "Return only the words after the definition marker (means, is, or colon). Omit the final period. From " +
        chapter +
        ", extract the definition of " +
        term +
        ".\n" +
        passage,
      definition,
      missing < 0 ? "" : passage.slice(missing, missing + definition.length),
      "literal span in approved text",
      { source, hint: "Copy only the definition without its final period." },
    );
  }
  switch (lab) {
    case "mathematics": {
      if (/multipli|arithmetic|ضرب/i.test(topic))
        return numeric(
          "product",
          transfer
            ? "Cases of " +
                a +
                " seats arrive in " +
                b +
                " loads of " +
                c +
                " cases. Total seats?"
            : "Multiply " + a + " by " + b * c,
          a + "*" + b * c,
          a * (b * c),
        );
      const where = transfer ? "regional rail yard" : "local shop";
      if (/ratio\b/i.test(topic))
        return numeric(
          "ratio",
          "Red to blue in a " +
            where +
            " is " +
            a +
            " to " +
            b +
            ". There are " +
            a * c +
            " red items. How many blue?",
          a * c + "/" + a + "*" + b,
          b * c,
        );
      if (/unit conversion|kilomet/i.test(topic))
        return numeric(
          "distance",
          "At a " +
            where +
            ", convert " +
            a +
            " km and " +
            b +
            " metres to metres.",
          a + "*1000+" + b,
          Number(String(a) + String(b).padStart(3, "0")),
        );
      if (/linear algebra|vector/i.test(topic))
        return numeric(
          "dot",
          "Compute the dot product of [" +
            a +
            ",-" +
            b +
            "] and [" +
            c +
            "," +
            level +
            "].",
          a + "*" + c + "-" + b + "*" + level,
          [a * c, -b * level].reduce((x, y) => x + y),
        );
      if (/algebra/i.test(topic))
        return numeric(
          "equation",
          "Solve " + a + "x + " + b + " = " + (b - a * c) + " for x.",
          "(" + (b - a * c) + "-" + b + ")/" + a,
          -c,
        );
      if (/geometry/i.test(topic))
        return numeric(
          "triangle",
          "A triangular sign at a " +
            where +
            " has base " +
            a +
            " and perpendicular height " +
            2 * b +
            ". Area?",
          a + "*" + 2 * b + "/2",
          a * b,
        );
      if (/probability/i.test(topic))
        return numeric(
          "probability",
          "Draw uniformly from " +
            a +
            " red and " +
            b +
            " blue tickets. Probability of red as a decimal?",
          a + "/(" + a + "+" + b + ")",
          1 - b / (a + b),
        );
      if (/calculus|derivative/i.test(topic))
        return numeric(
          "derivative",
          "For f(x) = " +
            a +
            "x^2 + " +
            b +
            "x find the derivative at x = " +
            c +
            ".",
          2 * a + "*" + c + "+" + b,
          (a * (c + 1) ** 2 + b * (c + 1) - (a * (c - 1) ** 2 + b * (c - 1))) /
            2,
        );
      if (/zero denominator/i.test(topic))
        return make(
          "insufficient",
          "Only " +
            a +
            " sales are recorded. Total visits unknown. Is conversion rate identifiable? Reply yes or no.",
          "no",
          a / (a + 1) !== a / (a + 2) ? "no" : "yes",
          "two consistent counterexamples",
        );
      const offset = level >= 3 ? c * 100 : 0,
        op = level >= 5 ? "net" : "portion";
      return numeric(
        "percentage-" + op,
        (transfer
          ? "A transit depot retains " +
            rate +
            "% of its fare revenue. Revenue is " +
            base +
            "."
          : "A retail outlet earmarks " + rate + "% of " + base + ".") +
          (offset ? " Exclude " + offset + " from the base first." : "") +
          (op === "net"
            ? " How much remains in the eligible base after allocation?"
            : " How much is allocated?"),
        "(" +
          base +
          "-" +
          offset +
          ")*" +
          (op === "net" ? 100 - rate : rate) +
          "/100",
        ((base - offset) / 100) * (op === "net" ? 100 - rate : rate),
      );
    }
    case "programming": {
      const inputs = [0, -1, 1, c, -b, (seed % 137) + 25],
        factor = level >= 4 ? a - b : a,
        fee = level >= 3 ? -b : b;
      return make(
        "linear-" + language,
        (transfer
          ? "A sensor maps reading x to " + a + " times x"
          : "At a " +
            scenario +
            " the charge for x units is " +
            a +
            " per unit") +
          (level >= 4 ? " less " + b + " per unit" : "") +
          (fee < 0 ? ", minus a fixed " + b : ", plus a fixed " + b) +
          ". Return only a " +
          language +
          " arithmetic expression in x using integers, +, - and *. No assignment.",
        factor + " * x " + (fee < 0 ? "- " : "+ ") + b,
        JSON.stringify(
          inputs.map((x) => a * x - (level >= 4 ? b * x : 0) + fee),
        ),
        "isolated " + language + " · six hidden vectors",
        { inputs, language },
      );
    }
    case "statistics": {
      const values = [
          a,
          b,
          a + b,
          c,
          a + 2 * c,
          b + level,
          level > 2 ? 1000 + c : a + c,
        ],
        sorted = [...values].sort((x, y) => x - y);
      const median = level >= 2;
      return make(
        median ? "median" : "mean",
        (transfer ? "Sensor readings" : "Orders") +
          " [" +
          values.join(", ") +
          ", null]. Ignore null. Report the " +
          (median ? "median" : "mean") +
          " as one number.",
        median ? sorted[3]! : values.reduce((x, y) => x + y) / values.length,
        "runtime",
        "isolated " + language + " vs ordered sample",
        { values, language },
      );
    }
    case "sql": {
      const from = (seed % 599) + 1,
        rows = [
          [from, 0, a],
          [from + 1, 1, b],
          [from + 2, 0, c],
          [from + 3, 1, level + 2],
        ];
      const min = from + (level >= 3 ? c % 3 : 0),
        max = from + 3;
      return make(
        "weighted-join",
        "SQLite " +
          (transfer ? "service records" : "stock counts") +
          " t(id,team,value) and teams(code,factor). Match t.team to teams.code. Return one SELECT computing sum of each value times its factor" +
          " for ids " +
          min +
          " through " +
          max +
          " inclusive" +
          ".",
        "SELECT sum(value * factor) FROM t JOIN teams ON t.team=teams.code" +
          " WHERE id BETWEEN " +
          min +
          " AND " +
          max,
        rows
          .filter(([id]) => id! >= min)
          .reduce((n, r) => n + r[2]! * (r[1] ? b : a), 0),
        "SQLite vs independent fold",
        { rows, inputs: [a, b] },
      );
    }
    case "documents": {
      const waived = seed % 4 === 0,
        high = a > 40,
        tier = high ? b + 5 : b;
      const due = waived ? 0 : a * tier;
      return make(
        "amendment",
        "Fictional " +
          (transfer ? "rail" : "supply") +
          " agreement. Original due May 3 at 8 per unit. Signed amendment supersedes original, due June " +
          c +
          ", rate " +
          b +
          " up to 40 units or " +
          (b + 5) +
          " on all units above 40. Pilot orders waive all fees. " +
          a +
          " units, " +
          (waived ? "pilot" : "standard") +
          ". Return June day and total fee as day,fee.",
        c + "," + due,
        c +
          "," +
          (waived ? 0 : calculate(a + "*(" + b + "+" + (high ? 5 : 0) + ")")),
        "two-field reconciliation",
      );
    }
    case "arabic": {
      if (/translation|ترجم/i.test(topic))
        return make(
          "translation",
          "Translate naturally into Egyptian Arabic. We need " +
            a +
            " more tickets tomorrow.",
          "",
          "",
          "qualified bilingual review",
          { subjective: true, language: "ar-EG" },
        );
      const tomorrow = seed % 2 === 0;
      return make(
        "dialect-slot",
        (transfer ? "العيادة" : "المحطة") +
          " فيها " +
          a +
          " " +
          (transfer ? "ميعاد" : "تذكرة") +
          "، خدنا " +
          c +
          " " +
          (tomorrow ? "بكرة" : "امبارح") +
          ". Return the English time word and quantity taken as word,number.",
        (tomorrow ? "tomorrow" : "yesterday") + "," + c,
        ["yesterday", "tomorrow"][Number(tomorrow)] + "," + c,
        "authored bilingual slots",
        { language: "ar-EG" },
      );
    }
    case "logic": {
      const n = seed % 3,
        item = (transfer ? "Truck " : "Parcel ") + a,
        fact = n === 0 ? "sealed" : n === 1 ? "cleared" : "barred";
      const possible = [0, 1, 2, 3].filter(
        (m) =>
          (!(m & 1) || !!(m & 2)) &&
          (n === 0 ? !!(m & 1) : n === 1 ? !!(m & 2) : !(m & 2)),
      );
      return make(
        "entailment",
        "Every sealed item is cleared. Barred items are never cleared. " +
          item +
          " is " +
          fact +
          ". Must it be sealed? Reply yes, no or unknown.",
        ["yes", "unknown", "no"][n]!,
        possible.every((m) => m & 1)
          ? "yes"
          : possible.every((m) => !(m & 1))
            ? "no"
            : "unknown",
        "finite possible worlds",
      );
    }
    case "business":
      return numeric(
        "contribution",
        scenario +
          " sold " +
          a +
          " passes at " +
          (b + c) +
          " each. Per pass cost " +
          b +
          ", fixed expense " +
          level * b +
          ". Profit?",
        a + "*" + (b + c) + "-" + a + "*" + b + "-" + level * b,
        a * c - level * b,
      );
    case "transportation": {
      const demand = a * level + b,
        seats = c + 4,
        extra = level > 2 ? 2 : 0;
      return numeric(
        "capacity",
        "Move " +
          demand +
          (transfer ? " crates by vans" : " people by bus") +
          ". Capacity " +
          (seats + level) +
          " each, " +
          level +
          " slots unusable. Add " +
          extra +
          " reserve vehicles. Minimum fleet?",
        String(Math.ceil(demand / seats)) + "+" + extra,
        Math.floor((demand - 1) / seats) + 1 + extra,
      );
    }
    case "tools": {
      const n = seed % 4;
      const q = [
        "Copy literally " + a + " * " + b,
        "Compute " + a + " * " + b,
        "Read approved clause " + a,
        "Join authorized " + scenario + " tables on id " + a,
      ][n]!;
      return make(
        "tool-choice",
        "Choose none, calculator, retrieval or sql for this task. Include the first numeric argument as tool,number. " +
          q,
        ["none", "calculator", "retrieval", "sql"][n] + "," + a,
        (q.startsWith("Copy")
          ? "none"
          : q.startsWith("Compute")
            ? "calculator"
            : q.startsWith("Read")
              ? "retrieval"
              : "sql") +
          "," +
          q.match(/\d+/)![0],
        "intent and argument checks",
      );
    }
  }
}
export function fingerprint(e: Exercise) {
  return hash(
    e.prompt.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim(),
  );
}
