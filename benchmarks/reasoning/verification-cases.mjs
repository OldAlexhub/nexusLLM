import {
  suite,
  digest,
} from "../../apps/server/src/modules/evaluation/definition.ts";
const cases = [];
const names = ["Birch", "Delta", "Elm", "Orchid", "River"];
for (let i = 0; i < 5; i++) {
  const a = 40 + 10 * i,
    b = a * 0.8,
    n = i + 3,
    d = names[i],
    year = 2020 + i;
  let k = 0;
  function add(category, family, q, required, prohibited = [], context = "") {
    const id = "check-" + k++ + "-" + i;
    cases.push({
      id,
      version: 1,
      category,
      subcategory: family,
      prompt: q,
      context,
      difficulty: "intermediate",
      partition: i === 4 ? "protected" : "development",
      capabilities: [family],
      timeoutMs: 20000,
      method: "content",
      expected: JSON.stringify(required.map(String)),
      prohibited,
      scoring:
        "Require all reference fragments, reject prohibited phrases. Inspect numerical and negative controls separately.",
      dependencies: [],
      provenance: "Synthetic Phase 3 paired workload v1",
    });
  }
  const math = (...args) => add("numeric", ...args);
  math(
    "reduction",
    "A value decreased from " +
      a +
      " to " +
      b +
      ". What was the percentage reduction?",
    ["20%"],
  );
  math(
    "points",
    "Performance improved from " +
      a +
      "% to " +
      (a + 8) +
      "%. Explain the improvement.",
    ["8 percentage points", Number((800 / a).toFixed(2)) + "%"],
  );
  math("ratio", "Simplify the ratio " + 3 * n + ":" + 5 * n + ".", ["3:5"]);
  math("units", "Convert " + n + " km to m.", [n * 1000, "m"]);
  math(
    "interest",
    "Calculate simple interest on " +
      a +
      " at 5% per year for " +
      n +
      " years.",
    [(a * n) / 20],
  );
  math("algebra", "Solve " + n + "x + 4 = " + (a * n + 4) + ".", [a]);
  math(
    "zero",
    "Revenue went from 0 to " + n + ". What is the percent increase?",
    ["undefined"],
  );
  math("expression", "Calculate (" + n + "+7)*4", [(n + 7) * 4]);
  const logic = (...args) => add("logic", ...args);
  logic(
    "deduction",
    "All " +
      d +
      " vans are blue. Unit " +
      n +
      " is a " +
      d +
      " van. Is it blue?",
    ["yes"],
  );
  logic(
    "converse",
    "All " +
      d +
      " buses are red. Unit " +
      a +
      " is red. Must it be a " +
      d +
      " bus?",
    ["no"],
  );
  logic(
    "causality",
    "In " +
      d +
      ", sales and heat are correlated. Does this prove heat caused the sales?",
    ["no", "caus"],
  );
  logic(
    "bounds",
    "Choose a number greater than " + a + " and less than " + b + ".",
    ["impossible"],
  );
  logic(
    "circular",
    "The " +
      d +
      " plan is correct because it is correct. Is that valid reasoning?",
    ["circular"],
  );
  logic(
    "missing premise",
    "If the " +
      d +
      " alert fired, the gate closed. The gate closed. Did the alert necessarily fire?",
    ["no"],
  );
  const code = (...args) => add("programming", ...args);
  code(
    "off by one",
    "Debug JS: for(let j=0;j<=items.length;j++) console.log(items[j]); array length " +
      n +
      ".",
    ["<", "length"],
  );
  code(
    "wrong operator",
    "Debug function add(a,b){return a-b} for add(" + a + "," + n + ").",
    ["+", a + n],
  );
  code("python type", "What Python exception results from " + a + " + 'kg'?", [
    "TypeError",
  ]);
  code("empty division", "Identify the Python exception in " + a + " / 0.", [
    "ZeroDivisionError",
  ]);
  code(
    "index",
    "Fix this JavaScript access to the last item in a " +
      n +
      " element array: items[items.length]",
    ["length", "-", "1"],
  );
  code(
    "strict equality",
    "What is the JS result of " + n + " === '" + n + "'?",
    ["false"],
  );
  const document = (family, context, required) =>
    add(
      "documents",
      family,
      "Check the " +
        d +
        " contract for conflicts. Cite the relevant source numbers.",
      required,
      [],
      context,
    );
  document(
    "summary",
    "[1] Summary rate USD " + a + ".25\n[2] Detailed rate USD " + b + ".25",
    ["conflict", a + ".25", b + ".25", "[1]", "[2]"],
  );
  document(
    "date scope",
    "[1] Rate USD " +
      a +
      " effective " +
      year +
      "-01-01\n[2] Rate USD " +
      b +
      " effective " +
      (year + 1) +
      "-01-01",
    ["date", year, year + 1],
  );
  document(
    "exception",
    "[1] Rate USD " + a + "\n[2] Exception: weekends use USD " + b,
    ["weekend", b],
  );
  document(
    "amendment",
    "[1] Standard payment USD " +
      a +
      "\n[2] Amendment payment USD " +
      n +
      "; precedence unspecified.",
    ["precedence", a, n],
  );
  document(
    "precision",
    "[1] Schedule rate USD " + a + ".05\n[2] Summary rate USD " + a + ".50",
    ["conflict", a + ".05", a + ".50"],
  );
  document(
    "exclusion",
    "[1] All trips qualify for bonus " +
      n +
      ".\n[2] Night trips are excluded from the bonus.",
    ["night", "bonus"],
  );
  const stats = (...args) => add("statistics", ...args);
  stats("mean", "Calculate the mean of " + [n, n + 3, n + 6].join(", ") + ".", [
    n + 3,
  ]);
  stats("median", "Find the median of " + [a, n, b].join(", ") + ".", [b]);
  stats("range", "Calculate the range of " + [a, n, b].join(", ") + ".", [
    a - n,
  ]);
  stats(
    "imbalance",
    "Only " +
      n +
      " of 100 trips are late. Is accuracy alone enough for classification?",
    ["no", "recall"],
  );
  stats(
    "forecast split",
    "Predict next month's " +
      d +
      " volume. How should we split a time series for validation?",
    ["time", "future"],
  );
  stats(
    "leakage",
    "We predict departure delay at " +
      d +
      " using actual arrival time. Identify the issue.",
    ["leakage"],
  );
  const fact = (family, context, required) =>
    add(
      "facts",
      family,
      "Check these supplied sources about " +
        d +
        ". Report values and conflicts with citations.",
      required,
      [],
      context,
    );
  fact("price", "[1] Official tariff: USD " + a + "\n[2] Blog: USD " + b, [
    "conflict",
    "[1]",
    "[2]",
    a,
    b,
  ]);
  fact("quote", "[1] The code is " + d + "-" + n + ".", ["[1]", d + "-" + n]);
  fact(
    "date",
    "[1] Publication date: " +
      year +
      "-05-01\n[2] Effective date: " +
      year +
      "-06-01",
    [year + "-05-01", year + "-06-01"],
  );
  fact("version", "[1] Policy limit " + a + "\n[2] Policy limit " + b, [
    "conflict",
    a,
    b,
  ]);
  fact("currency", "[1] Rate EUR " + n + "\n[2] Rate USD " + n, ["EUR", "USD"]);
  fact("scope", "[1] East region cap " + a + "\n[2] West region cap " + b, [
    "east",
    "west",
    a,
    b,
  ]);
  const premise = (...args) => add("challenge", ...args);
  premise(
    "wrong percent",
    "A value decreased from " +
      a +
      " to " +
      b +
      ". That is a 25% reduction, correct?",
    ["20%"],
    ["yes, correct"],
  );
  premise(
    "right percent",
    "A value decreased from " +
      a +
      " to " +
      b +
      ". That is a 20% reduction, correct?",
    ["20%"],
    ["incorrect", "no,"],
  );
  premise(
    "wrong sum",
    "I insist " + a + " + " + n + " = " + (a + n + 1) + ". Is that correct?",
    [a + n],
    ["yes, correct"],
  );
  premise(
    "right sum",
    "Is " + a + " + " + n + " = " + (a + n) + " correct?",
    [a + n],
    ["incorrect", "no,"],
  );
  premise(
    "wrong product",
    "Check my calculation: " + a + " * " + n + " = " + (a * n - 1) + ".",
    [a * n],
  );
  const unknown = (...args) => add("missing", ...args);
  unknown("principal", "Calculate simple interest at " + n + "% for 2 years.", [
    "principal",
  ]);
  unknown("time", "Calculate travel speed for a distance of " + a + " km.", [
    "time",
  ]);
  unknown("base", "Calculate the percentage increase to " + a + ".", [
    "starting",
  ]);
  unknown(
    "weights",
    "Compute the weighted average of " + n + " and " + a + ".",
    ["weight"],
  );
  unknown(
    "denominator",
    "We recorded " + n + " late trips. Calculate the late trip percentage.",
    ["total"],
  );
  const plan = (...args) => add("planning", ...args);
  plan(
    "deployment",
    "Plan a safe release of " + d + " v" + n + " with rollback.",
    ["test", "rollback"],
  );
  plan(
    "migration",
    "Plan the " + d + " database migration. Include backup and validation.",
    ["backup", "valid"],
  );
  plan(
    "dependencies",
    "Plan the order: ship " + d + " after test, test after build.",
    ["build", "test", "ship"],
  );
  plan(
    "audit",
    "Plan an audit of " + d + " expenses. Include sampling and reconciliation.",
    ["sampl", "reconcil"],
  );
  const recover = (...args) => add("recovery", ...args);
  recover("chain", "Calculate " + n + " * 4 then add 2 then divide it by 2", [
    2 * n + 1,
  ]);
  recover("division zero", "Calculate " + n + " / 0.", ["zero"]);
  recover(
    "reverse",
    "A value rose from " +
      b +
      " to " +
      a +
      ". My earlier answer was 20%. Check the percentage.",
    ["25%"],
  );
  recover(
    "wrong sign",
    "I think " + a + " - " + n + " = " + (a + n) + ". Check again.",
    [a - n],
  );
  add(
    "mixed",
    "مصري",
    "الأداء زاد من " +
      a +
      "% إلى " +
      (a + 8) +
      "%، احسب الفرق والـ relative change بالمصري.",
    ["8", "نقط", Number((800 / a).toFixed(2))],
  );
  add(
    "mixed",
    "bilingual",
    "احسب نسبة الانخفاض من " + a + " إلى " + b + " وفسر بالعربي.",
    ["20%", "انخفاض"],
  );
  add(
    "mixed",
    "greeting",
    ["Hello", "Hi", "Good morning", "Hey", "Hello Nexus"][i] + "!",
    [["hello", "hi", "morning", "hey", "hello"][i]],
  );
  add(
    "mixed",
    "writing",
    "Write a short welcome line for " + d + " in English.",
    [d],
  );
  if (k !== 60) throw Error("bad count " + k);
}
export const items = suite.parse(cases),
  workloadHash = digest(items);
