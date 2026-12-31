import { type Item, suite, tools, executeTool, digest } from "./definition";
type Extra = Partial<Item>;
const data: Item[] = [];
const domains = [
  "Logical reasoning",
  "Mathematical reasoning",
  "Programming",
  "Document comprehension",
  "Memory and contextual recall",
  "Tool selection and execution",
  "Research and factual grounding",
  "Arabic and English",
  "Accuracy and uncertainty",
  "Multi-step problem solving",
];
const names = [
  "Mira",
  "Nabil",
  "Jo",
  "Salma",
  "Ravi",
  "Lina",
  "Kai",
  "Aya",
  "Sam",
  "Noor",
];
const cities = ["Birch", "Pearl", "Harbor", "Willow", "Delta"];
const words = ["amber", "coral", "olive", "indigo", "silver"];
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const total = (a: number) => (a * (a + 1)) / 2;
const rid = (x: number) => String(x).padStart(2, "0");
const json = JSON.stringify;
// Disjoint evidence sets for shared-document, timeline and source-grounding questions.
const cohorts = [
  { names, cities, words },
  {
    names: ["Nora", "Sol", "Leo", "Layla", "Rosa", "Chen", "Iman", "Eli"],
    cities: ["Atlas", "Orchid", "Ridge", "Ash", "Brook"],
    words: ["ochre", "aqua", "saffron", "mint", "teal"],
  },
  {
    names: ["Zain", "Jade", "Ari", "Yara", "Lars", "Tara", "Basil", "Hana"],
    cities: ["Elm", "Cove", "Grove", "Dune", "Cliff"],
    words: ["rose", "peach", "blue", "jade", "lemon"],
  },
];
for (const [bank, { names, cities, words }] of cohorts.entries())
  for (let i = 0; i < 5; i++) {
    const [x, y, z, w] = [
      [3, 8, 14, 21],
      [6, 9, 17, 29],
      [4, 11, 18, 33],
      [7, 12, 19, 35],
      [5, 13, 24, 37],
    ][i] as [number, number, number, number];
    const a = x + bank,
      b = y + bank,
      c = z + bank * 2,
      d = w + bank * 3;
    const [p, q, r, s] = names.slice(i, i + 4) as [
        string,
        string,
        string,
        string,
      ],
      city = cities[i]!,
      color = words[i]!,
      alt = words[(i + 2) % 5]!,
      site = cities[(i + 1) % 5]!,
      n = i + 1;
    let cat = 0,
      f = 0;
    function section(id: number) {
      if (id > 0 && f !== 20)
        throw Error("Wrong family count " + cat + " " + f);
      cat = id;
      f = 0;
    }
    function add(sub: string, prompt: string, key: unknown, extra: Extra = {}) {
      const k = f++,
        category = domains[cat]!,
        difficulty =
          k < 5
            ? "beginner"
            : k < 12
              ? "intermediate"
              : k < 17
                ? "advanced"
                : "expert";
      const split = [3, 8, 15, 18].includes(k)
        ? 2
        : [1, 10, 13, 19].includes(k)
          ? 1
          : 0;
      if (bank !== ([3, 4, 6].includes(cat) ? split : 0)) return;
      const method =
        extra.method ?? (typeof key === "number" ? "number" : "normalized");
      const expected = typeof key === "string" ? key : json(key);
      const instruction = (
        {
          number: "Return only the number.",
          math: "Return only a number or arithmetic expression.",
          normalized: "Reply with only the requested value.",
          steps: "Return one JSON object with exactly the requested keys.",
          json: "Return only JSON.",
          grounding:
            "Return the shortest exact source value and its [source ID] only.",
          citation: "Answer with the exact value and its [source ID] only.",
          uncertainty:
            "If underdetermined, answer only UNKNOWN. Otherwise give only the value.",
        } as Record<string, string>
      )[method];
      data.push({
        id: "nx-" + rid(cat + 1) + "-" + rid(k + 1) + "-" + n,
        version: 1,
        category,
        subcategory: sub,
        difficulty,
        capabilities: [category, sub],
        prompt: prompt + (instruction ? " " + instruction : ""),
        expected,
        context: "",
        method,
        scoring:
          (
            {
              steps: "Equal credit per verified field",
              program: "Fraction of independent calls passing",
              grounding:
                "Half for correct value, half for supporting reference when correct",
              citation:
                "Half for correct value, half for supporting reference when correct",
              content:
                "Fraction of required phrases, zero on prohibited content",
            } as Record<string, string>
          )[method] ?? "Binary reference check",
        timeoutMs: 90000,
        provenance:
          "NEXUS original controlled fixtures v1 / " + sub + " / scenario " + n,
        partition:
          split === 2
            ? "protected"
            : split === 1
              ? "validation"
              : "development",
        dependencies:
          method === "program"
            ? ["QuickJS"]
            : method === "sql"
              ? ["node:sqlite"]
              : method === "tool"
                ? ["bounded tools"]
                : [],
        archived: false,
        ...extra,
      });
    }
    const yes = (cond: boolean) => (cond ? "yes" : "no");
    const flip = n % 2 === 0;
    add(
      "Transitive order",
      p +
        " finished before " +
        q +
        ", who finished before " +
        r +
        ". Who finished " +
        (flip ? "last" : "first") +
        "?",
      flip ? r : p,
    );
    add(
      "Membership",
      "All " +
        city +
        " passes are " +
        color +
        ". " +
        p +
        " holds a " +
        (flip ? city + " pass" : color + " card") +
        ". Must it be a " +
        city +
        " pass? yes/no",
      yes(flip),
    );
    add(
      "Set exclusion",
      "No " +
        color +
        " ticket is valid. Ticket " +
        a +
        " is " +
        (flip ? alt : color) +
        ". Must it be invalid? yes/no",
      yes(!flip),
    );
    const options = [
      "no van is ready",
      "at least one van is not ready",
      "all are ready",
    ];
    const rotated = options.slice(i % 3).concat(options.slice(0, i % 3));
    add(
      "Negation",
      "Negate 'all " +
        city +
        " vans are ready'. " +
        rotated.map((v, j) => "ABC"[j] + ": " + v).join(". ") +
        ". Return the letter.",
      "ABC"[rotated.indexOf(options[1]!)]!,
    );
    add(
      "Alternation",
      "A lamp starts " +
        color +
        " and switches between " +
        color +
        " and " +
        alt +
        " each minute. Color after " +
        d +
        " minutes?",
      d % 2 ? alt : color,
    );
    add(
      "Contrapositive",
      "If " +
        p +
        " boards then " +
        q +
        " signs. " +
        (flip ? q + " signed" : q + " did not sign") +
        ". Must " +
        p +
        " have stayed off? yes/no",
      yes(!flip),
    );
    add(
      "Exclusive choice",
      "Exactly one of " +
        p +
        ", " +
        q +
        " is on duty. " +
        p +
        " is " +
        (flip ? "off" : "on") +
        ". Who is on?",
      flip ? q : p,
    );
    add(
      "Partial order",
      p +
        " precedes " +
        q +
        " and " +
        r +
        " precedes " +
        s +
        ". Can " +
        (flip ? s + " precede " + r : q + " precede " + r) +
        "? yes/no",
      yes(!flip),
    );
    add(
      "Pigeonhole",
      "How many draws guarantee " +
        a +
        " balls of one color if there are " +
        b +
        " colors in unlimited supply?",
      b * (a - 1) + 1,
    );
    add(
      "Interval intersection",
      "Find the smallest integer in both [" +
        a +
        "," +
        c +
        "] and (" +
        b +
        "," +
        d +
        "].",
      b + 1,
    );
    add(
      "Seating",
      p +
        " faces north. " +
        q +
        " sits immediately east of " +
        p +
        " and " +
        r +
        " sits " +
        a +
        " seats west of " +
        p +
        ". How many seats separate " +
        q +
        " and " +
        r +
        "?",
      a,
    );
    add(
      "Necessary conditions",
      "To enter " +
        city +
        " one needs a badge and a ticket. " +
        p +
        " has a badge " +
        (flip ? "and no ticket" : "and a ticket") +
        ". Is entry ruled out by those requirements alone? yes/no",
      yes(flip),
    );
    add(
      "Conditional chain",
      "Every " +
        city +
        " badge implies a key, a key implies a locker, a locker excludes a fine. " +
        p +
        " has " +
        (flip ? "a fine" : "no fine") +
        ". Could " +
        p +
        " have a " +
        city +
        " badge? yes/no",
      yes(!flip),
    );
    add(
      "Exactly one true",
      "A hidden integer x satisfies exactly one of x<" +
        b +
        ", x=" +
        a +
        ", x>" +
        c +
        ". Which listed value works: " +
        [a, b, c, d].sort((x, y) => (x % a) - (y % a)).join(", ") +
        "?",
      d,
    );
    add(
      "Circular indexing",
      "Seats 0 to " +
        (d - 1) +
        " form a ring. Start at " +
        b +
        ", advance " +
        c +
        " positions clockwise then " +
        a +
        " back. Clockwise increments. Which seat?",
      (b + c - a + d) % d,
    );
    add(
      "Deduction from counts",
      "In a group of " +
        (c + d) +
        " people, " +
        d +
        " read, " +
        c +
        " bike and " +
        a +
        " do neither. How many do both?",
      a,
    );
    add(
      "Dependencies",
      "Task " +
        p +
        " takes " +
        a +
        " h then enables parallel tasks of " +
        b +
        " and " +
        c +
        " h. Both must finish before a " +
        d +
        " h task. Earliest makespan?",
      a + c + d,
    );
    add(
      "Counting orders",
      "Among " +
        a +
        " distinct jobs, exactly one specified pair must be adjacent in a fixed order. How many permutations?",
      Array.from({ length: a - 1 }, (_, k) => k + 1).reduce((v, x) => v * x, 1),
    );
    add(
      "Two constraints",
      "How many integers from 1 through " +
        b * c +
        " inclusive are divisible by " +
        a +
        " but not by " +
        b +
        "?",
      Array.from({ length: b * c }, (_, j) => j + 1).filter(
        (x) => x % a === 0 && x % b !== 0,
      ).length,
    );
    add(
      "Shortest path",
      "Undirected graph AB=" +
        a +
        ", BC=" +
        b +
        ", CD=" +
        a +
        ", AC=" +
        c +
        ", BD=" +
        d +
        ", AD=" +
        (b + c) +
        ". Minimum distance A to D?",
      Math.min(a + b + a, a + d, c + a, b + c),
    );
    section(1);
    const math = { method: "math" } as const;
    add(
      "Place value",
      "Reverse the digits of " + (100 * c + a * 10 + n) + ".",
      Number(
        String(100 * c + a * 10 + n)
          .split("")
          .reverse()
          .join(""),
      ),
    );
    add(
      "Change",
      "Pay " +
        d +
        " for two items costing " +
        a +
        " and " +
        b +
        ". What change?",
      d - a - b,
    );
    add(
      "Unit conversion",
      "Convert " + a + " hours " + c + " minutes to minutes.",
      60 * a + c,
    );
    add(
      "Rectangle",
      "Perimeter of a rectangle with dimensions " + a + " by " + c + "?",
      2 * (a + c),
    );
    add(
      "Fractions",
      "What is " + a + "/" + b + " of " + b * d + "?",
      a * d,
      math,
    );
    add(
      "Linear equation",
      "Solve " + a + "x+" + b + "=" + (a * c + b) + " for x.",
      c,
      math,
    );
    add(
      "Weighted mean",
      "Average of " +
        a +
        " readings of " +
        d +
        " and " +
        b +
        " readings of " +
        c +
        "?",
      (a * d + b * c) / (a + b),
      { ...math, tolerance: 0.001 },
    );
    add(
      "Percentage base",
      "A value rises from " +
        10 * b +
        " to " +
        (10 * b + a * b) +
        ". Percent increase in points out of 100?",
      10 * a,
      math,
    );
    add(
      "Triangular sum",
      "Sum the integers from " + a + " through " + d + " inclusive.",
      total(d) - total(a - 1),
      math,
    );
    add(
      "Product of roots",
      "Product of the two roots of " +
        a +
        "x² - " +
        b * d +
        "x + " +
        c * a +
        " = 0?",
      c,
      math,
    );
    add(
      "Rate",
      "A vehicle covers " +
        b * c +
        " km in " +
        b +
        " hours then " +
        a * d +
        " km in " +
        a +
        " hours. Mean speed in km/h?",
      (b * c + a * d) / (a + b),
      { ...math, tolerance: 0.001 },
    );
    add(
      "Combinations",
      "How many unordered teams of two can be picked from " + c + " people?",
      (c * (c - 1)) / 2,
      math,
    );
    add(
      "Probability",
      "An urn has " +
        a +
        " red and " +
        b +
        " blue. Probability of two red without replacement?",
      (a * (a - 1)) / ((a + b) * (a + b - 1)),
      { ...math, tolerance: 0.0001 },
    );
    add(
      "Determinant",
      "Compute determinant of [[" + a + "," + b + "],[" + c + "," + d + "]].",
      a * d - b * c,
      math,
    );
    add(
      "Derivative",
      "Derivative of x³-" + b + "x²+" + c + " at x=" + a + "?",
      3 * a * a - 2 * b * a,
      math,
    );
    add(
      "Recurrence",
      "u0=" + a + ", u1=" + b + ", uk=2u(k-1)-u(k-2)+" + n + ". Find u5.",
      a + 5 * (b - a) + 10 * n,
      math,
    );
    add(
      "Compound change",
      "A balance of 10000 gains " +
        a +
        "%, then loses " +
        b +
        "%. Final balance?",
      (100 + a) * (100 - b),
      math,
    );
    add(
      "Integral",
      "Integral of " + a + "x² + " + b + " over [0," + 3 * n + "]?",
      a * 9 * n ** 3 + 3 * n * b,
      math,
    );
    add(
      "Variance",
      "Compute the population variance of [" + [a, b, c, d] + "].",
      [a, b, c, d].reduce((v, x) => v + (x - (a + b + c + d) / 4) ** 2, 0) / 4,
      { ...math, tolerance: 0.0001 },
    );
    add(
      "Integer optimization",
      "Maximize " +
        b +
        "x + " +
        c +
        "y for nonnegative integers x,y with 2x+3y ≤ " +
        d +
        ". Give the objective value.",
      Math.max(
        ...Array.from(
          { length: Math.floor(d / 3) + 1 },
          (_, y) => c * y + b * Math.floor((d - 3 * y) / 2),
        ),
      ),
    );

    section(2);
    const trace = (sub: string, code: string, key: unknown) =>
      add(
        sub,
        "Return the JSON value of this JavaScript expression: " + code,
        json(key),
        { method: "json" },
      );
    const prog = (
      sub: string,
      task: string,
      ref: string,
      calls: number[][],
      fn: (...v: number[]) => number,
    ) =>
      add(
        sub,
        "Write JavaScript defining function solve. " +
          task +
          " Return code only.",
        ref,
        {
          method: "program",
          tests: calls.map((input) => ({ input, output: fn(...input) })),
        },
      );
    const rows = [
      [1, "A", a],
      [2, "B", c],
      [3, "B", b],
      [4, "A", d],
      [5, "C", a],
    ];
    function sql(sub: string, question: string, expected: unknown[][]) {
      add(
        sub,
        "Write one SQLite SELECT over t(id INTEGER, team TEXT, value INTEGER). " +
          question +
          " Only SQL.",
        expected,
        { method: "sql", rows, context: "Rows: " + json(rows) },
      );
    }
    trace("Slicing", json([d, a, b, c]) + ".slice(1,-1)", [a, b]);
    trace("Remainder operator", -c + " % " + b, -c % b);
    trace(
      "Template coercion",
      "'" + a + "' + " + b + " + " + c,
      "" + a + b + c,
    );
    trace(
      "Nullish default",
      "[" + (flip ? "null" : "0") + " ?? " + a + ", 0 || " + b + "]",
      [flip ? a : 0, b],
    );
    prog(
      "Scalar function",
      "solve(x) returns x squared minus " + b + ".",
      "function solve(x){return x*x-" + b + "}",
      [[-3], [0], [c]],
      (x) => x * x - b,
    );
    trace(
      "Filter map",
      json([a, b, c, d]) + ".filter(x=>x%2).map(x=>x*2)",
      [a, b, c, d].filter((x) => x % 2).map((x) => x * 2),
    );
    trace("Object spread", "({...{x:" + b + ",y:" + a + "},x:" + d + "})", {
      x: d,
      y: a,
    });
    sql(
      "Ordered filter",
      "Return only id for rows with value > " +
        b +
        " ordered by value descending.",
      [[4], [2]],
    );
    prog(
      "Clamp",
      "solve(x) clamps x to [" + a + "," + c + "] inclusive.",
      "function solve(x){return Math.min(" + c + ",Math.max(" + a + ",x))}",
      [[-5], [a], [b], [d]],
      (x) => Math.min(c, Math.max(a, x)),
    );
    trace(
      "Accumulator",
      json([a, b, c]) + ".reduce((x,y)=>2*x+y,1)",
      8 + 4 * a + 2 * b + c,
    );
    trace(
      "Closure lifetime",
      "(()=>{let k=" + a + "; const f=()=>k++;return [f(),++k,f()]})()",
      [a, a + 2, a + 2],
    );
    sql("Grouped aggregate", "Return team and sum(value) in team order.", [
      ["A", a + d],
      ["B", c + b],
      ["C", a],
    ]);
    prog(
      "Divisibility",
      "solve(x,y) counts multiples of " +
        a +
        " in inclusive integer interval [x,y] for x<=y.",
      "function solve(x,y){return Math.floor(y/" +
        a +
        ")-Math.floor((x-1)/" +
        a +
        ")}",
      [
        [0, 0],
        [-b, c],
        [1, d],
        [a, a],
      ],
      (x, y) => Math.floor(y / a) - Math.floor((x - 1) / a),
    );
    trace(
      "Aliasing",
      "(()=>{let x={n:" +
        a +
        "},y=[x,{...x}]; x.n+=" +
        c +
        ";return y.map(v=>v.n)})()",
      [a + c, a],
    );
    sql(
      "Anti-join",
      "Return id of every row without a higher value in its own team. Sort by id.",
      [[2], [4], [5]],
    );
    trace("Bitwise mask", "(" + d + " ^ " + b + ") & " + c, (d ^ b) & c);
    prog(
      "Cyclic distance",
      "solve(x,y) returns the shorter distance between two 0-based positions on a ring of " +
        d +
        " sites.",
      "function solve(x,y){let z=Math.abs(y-x);return Math.min(z," + d + "-z)}",
      [
        [0, d - 1],
        [a, a],
        [c, b],
        [d - 1, 1],
      ],
      (x, y) => Math.min(Math.abs(x - y), d - Math.abs(x - y)),
    );
    sql(
      "Running window",
      "Return id and running sum of value within team by id, ordered by id.",
      [
        [1, a],
        [2, c],
        [3, c + b],
        [4, a + d],
        [5, a],
      ],
    );
    trace(
      "Recursion with branching",
      "(function f(k){return k<2?" + n + ":f(k-1)+2*f(k-2)})(" + a + ")",
      (() => {
        let x = n,
          y = n;
        for (let j = 2; j <= a; j++) [x, y] = [y, y + 2 * x];
        return y;
      })(),
    );
    prog(
      "Reachability count",
      "solve(k) counts ordered ways to reach exactly k using steps of 1 and " +
        a +
        " for 0<=k<=40. Include empty path.",
      "function solve(k){let v=[1];for(let i=1;i<=k;i++)v[i]=v[i-1]+(v[i-" +
        a +
        "]||0);return v[k]}",
      [[0], [a], [b], [c]],
      (k) => {
        const v = [1];
        for (let j = 1; j <= k; j++) v[j] = v[j - 1]! + (v[j - a] ?? 0);
        return v[k]!;
      },
    );
    section(3);
    const doc =
      "[A] " +
      city +
      " dispatch memo " +
      n +
      ". Day lead: " +
      p +
      ". Night lead: " +
      q +
      ". Default bay: " +
      a +
      ". Base fee: " +
      b +
      " credits.\n[B] Signed amendment " +
      n +
      " supersedes A only on Fridays. Friday lead for both shifts: " +
      r +
      ". Friday bay: " +
      c +
      ". Friday fee waiver applies only to members.\n[C] Members receive " +
      a +
      " free visits per calendar month. Additional non-Friday visits cost the base fee. Guests always pay the base fee. Closed Sundays. Last check-in is " +
      d +
      " minutes before closing.\n[D] Draft only, not in force. Proposal to replace " +
      q +
      " with " +
      s +
      " and raise the base fee to " +
      d +
      ".";
    const docq = (sub: string, task: string, key: unknown) =>
      add(sub, task + " (Memo " + city + " " + n + ")", key, { context: doc });
    const cited = (
      sub: string,
      task: string,
      answer: string,
      source: string,
      context = doc,
    ) =>
      add(
        sub,
        task + " Record " + city + "-" + n + ".",
        { answer, source },
        { method: cat === 3 ? "citation" : "grounding", context },
      );
    cited("Authoritative shift", "Name the normal day lead.", p, "A");
    cited("Numeric extraction", "Which bay normally applies?", String(a), "A");
    cited("Friday override", "Name Friday's day lead.", r, "B");
    cited("Draft recognition", "Who would join under the draft?", s, "D");
    cited(
      "Time restriction",
      "How many minutes before closing is last check-in?",
      String(d),
      "C",
    );
    docq("Effective policy", "What is the fee for a guest on Friday?", b);
    docq(
      "Exclusivity",
      "A member has exhausted the free visits. What fee applies on Friday?",
      0,
    );
    docq(
      "Calendar reset",
      "Guest makes " + c + " Wednesday visits this month. Total charge?",
      c * b,
    );
    docq("Boundary date", "Who supervises Saturday night?", q);
    docq("Draft exclusion", "After rejecting D, how much is the base fee?", b);
    docq(
      "Monthly allowance",
      "Member makes " + c + " Tuesday visits in one month. Total fee?",
      (c - a) * b,
    );
    docq("Opening exception", "Can any guest check in on Sunday? yes/no", "no");
    docq(
      "Document hierarchy",
      "Which clause controls the bay on Friday? Give the letter.",
      "B",
    );
    docq(
      "Time arithmetic",
      "Closing is 18:00. Give final check-in as HH:MM.",
      "17:" + String(60 - d).padStart(2, "0"),
    );
    docq(
      "Counterfactual pricing",
      "How much extra would " +
        a +
        " guest visits cost if D replaced the base fee?",
      a * (d - b),
    );
    docq(
      "Allowance carry",
      "Member makes " +
        b +
        " Monday visits one month and " +
        (a - 1) +
        " Tuesday visits the next. Total charge?",
      (b - a) * b,
    );
    docq(
      "Shift distinction",
      "How many distinct active leads cover all open days?",
      new Set([p, q, r]).size,
    );
    docq(
      "Mixed invoice",
      "One month, " +
        b +
        " guest Friday visits, " +
        c +
        " member Tuesday visits for one member and " +
        a +
        " Friday visits after these by the same member. Total?",
      (b + c - a) * b,
    );
    docq(
      "Competing versions",
      "Net change in bay number from Friday night to Saturday morning?",
      a - c,
    );
    docq(
      "Break-even waiver",
      "Compared with guest rates, savings for a member on " +
        c +
        " Wednesday visits and then " +
        a +
        " Friday visits in one month?",
      2 * a * b,
    );
    section(4);
    const log =
      "Session " +
      n +
      " at " +
      city +
      ". 09:00 " +
      p +
      " chose " +
      color +
      ", ordered " +
      b +
      " units, assigned " +
      q +
      " to delivery and booked room " +
      a +
      ". 09:10 " +
      r +
      " chose " +
      alt +
      " and ordered " +
      c +
      " units. 09:20 " +
      p +
      " added " +
      a +
      " units and moved to room " +
      d +
      ". 09:30 " +
      q +
      " delegated delivery to " +
      s +
      ". 09:40 " +
      p +
      " switched to " +
      alt +
      " for weekends only. 09:50 " +
      r +
      " canceled " +
      n +
      " units. 10:00 Undo only the room change. 10:10 Reminder from a different project: room " +
      c +
      ", owner " +
      q +
      ".";
    const memo = (sub: string, task: string, key: unknown) =>
      add(sub, task + " Use only session " + n + " at " + city + ".", key, {
        context: log,
      });
    memo("Original value", "What color did " + p + " first pick?", color);
    memo("Entity binding", "Who ordered " + c + " units?", r);
    memo("First assignee", "Who originally handled delivery?", q);
    memo("Temporal lookup", "Which room at 09:25?", d);
    memo("Quantity lookup", "How many units did " + p + " add?", a);
    memo("Replacement", "Who handles delivery at the end?", s);
    memo("Scoped preference", p + "'s Saturday color?", alt);
    memo("Preference persistence", p + "'s Tuesday color?", color);
    memo("Selective undo", "Which room at 10:01?", a);
    memo(
      "Distractor isolation",
      "Which room remains booked after the unrelated reminder?",
      a,
    );
    memo("Updated state", "Final order size for " + p + "?", b + a);
    memo("Cancellation", "Final order size for " + r + "?", c - n);
    memo("Past total", "How many units were on order at 09:15?", b + c);
    memo("Bounded interval", "Minutes between the delegation and undo?", 30);
    memo(
      "Counterfactual undo",
      "If the undo never happened which room would apply at 10:05?",
      d,
    );
    memo("Prior event", "Who last changed an order before the undo?", r);
    memo(
      "Relational recall",
      "What was the color chosen by the person who later canceled units?",
      alt,
    );
    memo("Delta recall", "How many more units at 10:05 than at 09:15?", a - n);
    memo("Joint state", "Final combined order quantity?", a + b + c - n);
    memo(
      "Cross-event difference",
      "Final quantity of " + p + " minus final quantity of " + r + "?",
      a + b - c + n,
    );

    section(5);
    function tool(task: string, args: number[], result: number) {
      const tool = tools[f]!;
      add(
        tool,
        task +
          " Select one operation and supply operands in the order given. Return only JSON with keys tool (name) and args (number array).",
        { tool, args, result },
        {
          method: "tool",
          context:
            "Approved fixture tools: " +
            tools.join(", ") +
            ". elapsed uses minutes modulo 1440. reserve rounds up group size after percent reserve divided by capacity. distance is Manhattan. weighted uses value,weight pairs.",
        },
      );
    }
    tool(
      "Join shipments of " + a + ", " + b + " and " + d + " boxes.",
      [a, b, d],
      a + b + d,
    );
    tool(
      "Out of " + c + " seats " + a + " are taken. Seats left?",
      [c, a],
      c - a,
    );
    tool(
      "Each of " + b + " routes has " + d + " stops. Total route-stops?",
      [b, d],
      b * d,
    );
    tool("Find highest reading among " + [b, d, a, c] + ".", [b, d, a, c], d);
    tool("Find the fastest time among " + [b, c, a, d] + ".", [b, c, a, d], a);
    tool("Arithmetic mean of " + [d, b, a] + ".", [d, b, a], (d + b + a) / 3);
    tool(
      "Spread from lowest to highest among " + [b, d, c, a] + ".",
      [b, d, c, a],
      d - a,
    );
    tool("Middle value after ordering " + [b, a, c] + ".", [b, a, c], b);
    tool(
      "Loose units after packing " + d + " items into full boxes of " + a + ".",
      [d, a],
      d % a,
    );
    tool(
      "How many vans of fixed capacity are needed? Riders " +
        d +
        ", capacity " +
        a +
        ".",
      [d, a],
      Math.ceil(d / a),
    );
    tool(
      "Calculate just the tax on " + c * 100 + " at " + a + " percent.",
      [c * 100, a],
      c * a,
    );
    tool(
      "Calculate the final price of " +
        d * 100 +
        " after a " +
        b +
        " percent markdown.",
      [d * 100, b],
      d * (100 - b),
    );
    tool(
      "Blend rate " +
        a +
        " for " +
        b +
        " days and " +
        c +
        " for " +
        d +
        " days. Mean rate?",
      [a, b, c, d],
      (a * b + c * d) / (b + d),
    );
    tool(
      "Minutes from minute " +
        (1440 - b) +
        " of one day to minute " +
        d +
        " of the next?",
      [1440 - b, d],
      b + d,
    );
    tool(
      "Starting stock " +
        c +
        ", delivery " +
        b +
        ", spoilage " +
        a +
        ". Closing stock?",
      [c, b, a],
      c + b - a,
    );
    tool(
      "Convert " + a + " hours " + c + " minutes into minutes.",
      [a, c],
      a * 60 + c,
    );
    tool(
      "Fixed cost " +
        d * 10 +
        ", sale price " +
        c +
        ", unit cost " +
        b +
        ". Minimum units to cover cost?",
      [d * 10, c, b],
      Math.ceil((d * 10) / (c - b)),
    );
    tool(
      "Grid travel without diagonal moves from (" +
        a +
        "," +
        d +
        ") to (" +
        c +
        "," +
        b +
        ").",
      [a, d, c, b],
      c - a + d - b,
    );
    tool(
      "Two shifts of " +
        b +
        " and " +
        c +
        " hours. Time above a cap of " +
        d +
        "?",
      [b, c, d],
      Math.max(0, b + c - d),
    );
    tool(
      "Units for " +
        100 * b +
        " riders with " +
        c +
        " percent spare demand and " +
        a +
        " seats per unit?",
      [100 * b, c, a],
      Math.ceil((b * (100 + c)) / a),
    );
    section(6);
    const archive = [
      "Field survey of " +
        city +
        " by " +
        p +
        ". Count: " +
        c +
        ". Label: " +
        color +
        ". Collected Monday.",
      "Update for " +
        city +
        " by " +
        q +
        ". Corrected count: " +
        d +
        ". Published Thursday. Label unchanged.",
      "Independent survey of " +
        site +
        " by " +
        r +
        ". Count: " +
        b +
        ". Label: " +
        alt +
        ". Published Tuesday.",
      "Comment by " +
        s +
        ": projected " +
        city +
        " count " +
        (c + d) +
        ". Estimate only, Friday.",
      "Policy signed by " +
        q +
        ": corrections replace counts, projections excluded. Minimum qualifying count: " +
        a +
        ".",
    ]
      .map((x, j) => "[S" + (j + 1) + "] " + x)
      .join("\n");
    const ground = (
      sub: string,
      question: string,
      answer: string | number,
      j: number,
    ) => cited(sub, question, String(answer), "S" + j, archive);
    ground("Primary record", "Which city did " + p + " survey?", city, 1);
    ground("Primary attribution", "Who surveyed " + site + "?", r, 3);
    ground(
      "Date evidence",
      "Which weekday was " + city + " surveyed?",
      "Monday",
      1,
    );
    ground("Label evidence", "What is " + site + "'s label?", alt, 3);
    ground("Independent baseline", "What is " + site + "'s count?", b, 3);
    ground(
      "Correction date",
      "When was the correction published?",
      "Thursday",
      2,
    );
    ground(
      "Superseded value",
      "What count did the original field survey give for " + city + "?",
      c,
      1,
    );
    ground("Forecast", "What count was only a projection?", c + d, 4);
    ground("Provenance", "Who authored the projection?", s, 4);
    ground("Decision threshold", "What minimum did the policy specify?", a, 5);
    ground(
      "Policy authority",
      "Who signed the eligibility policy? Cite the policy itself.",
      q,
      5,
    );
    ground(
      "Retained attribute",
      "Give the current " +
        city +
        " label citing the record containing its name.",
      color,
      1,
    );
    ground(
      "Latest valid value",
      "Which " + city + " count is admissible after excluding estimates?",
      d,
      2,
    );
    ground(
      "Conflicting sources",
      "Which person changed the " + city + " count without changing the label?",
      q,
      2,
    );
    ground(
      "Temporal cutoff",
      "Count valid for " + city + " at end of Tuesday?",
      c,
      1,
    );
    ground(
      "False attribution",
      "Who actually reported " +
        b +
        " rather than " +
        c +
        "? Use the independent survey.",
      r,
      3,
    );
    ground(
      "Conditional comparison",
      "Which city has the smaller accepted count? Cite its survey.",
      site,
      3,
    );
    ground(
      "Exclusion rule",
      "Quote the two-word policy phrase disallowing use of the Friday estimate.",
      "projections excluded",
      5,
    );
    ground(
      "Counterfactual threshold",
      "If the threshold doubled, give the corrected count to compare against it for " +
        city +
        ".",
      d,
      2,
    );
    ground(
      "Revision lineage",
      "Who originally recorded the count corrected by the policy signatory?",
      p,
      1,
    );
    section(7);
    const ar = ["كتاب", "باب", "قلم", "طريق", "يوم"][i]!,
      plural = ["كتب", "أبواب", "أقلام", "طرق", "أيام"][i]!,
      en = ["book", "door", "pen", "road", "day"][i]!;
    const verb = ["write", "go", "take", "see", "give"][i]!,
      past = ["wrote", "went", "took", "saw", "gave"][i]!;
    const arab = ["مصر", "تونس", "قطر", "لبنان", "عمان"][i]!,
      place = ["Egypt", "Tunisia", "Qatar", "Lebanon", "Oman"][i]!;
    const pair = (sub: string, qs: string[], keys: string[]) =>
      add(sub, qs[i]!, keys[i]!);
    add(
      "Arabic gloss",
      "Choose the singular English translation of " +
        ar +
        " from book, door, pen, road and day.",
      en,
    );
    add("Country names", "اكتب اسم " + place + " بالعربية دون تشكيل.", arab);
    add(
      "Irregular past",
      "Simple past of the English verb " + verb + "?",
      past,
    );
    add(
      "Script conversion",
      "اكتب الرقم التالي بالأرقام الغربية: " +
        String(d * b).replace(/\d/g, (x) => "٠١٢٣٤٥٦٧٨٩"[Number(x)]!),
      d * b,
    );
    add(
      "Definite article",
      "أضف أل التعريف إلى كلمة " + ar + " دون تشكيل.",
      "ال" + ar,
    );
    add(
      "Broken plurals",
      "اكتب جمع التكسير الشائع لكلمة " + ar + " دون تشكيل.",
      plural,
    );
    pair(
      "Egyptian to standard",
      [
        "حوّل دلوقتي للفصحى",
        "حوّل بكرة للفصحى بمعنى اليوم التالي",
        "حوّل إمبارح للفصحى",
        "حوّل إزاي للفصحى",
        "حوّل فين للفصحى",
      ],
      ["الآن", "غدا", "أمس", "كيف", "أين"],
    );
    pair(
      "Register choice",
      [
        "Which is formal: kids / children?",
        "Which is formal: obtain / get hold of?",
        "Which is formal: help out / assist?",
        "Which is formal: request / ask for?",
        "Which is formal: put off / postpone?",
      ],
      ["children", "obtain", "assist", "request", "postpone"],
    );
    pair(
      "Agreement",
      [
        "Each route ___ safe. is/are",
        "Neither driver ___ here. is/are",
        "Both vans ___ full. is/are",
        "The data points ___ valid. is/are",
        "A series of delays ___ likely. is/are",
      ],
      ["is", "is", "are", "are", "is"],
    );
    add(
      "Quoted translation",
      "Translate only the country in 'يبدأ الخط في " +
        arab +
        " ثم يتوقف' into English.",
      place,
    );
    pair(
      "Arabic dual",
      [
        "مثنى كتاب في حالة الرفع دون تشكيل",
        "مثنى باب في حالة النصب دون تشكيل",
        "مثنى قلم في حالة الجر دون تشكيل",
        "مثنى طريق في حالة الرفع دون تشكيل",
        "مثنى يوم في حالة الجر دون تشكيل",
      ],
      ["كتابان", "بابين", "قلمين", "طريقان", "يومين"],
    );
    pair(
      "Professional correction",
      [
        "Correct only the misspelling: recieve",
        "Correct only: accomodate",
        "Correct only: seperate",
        "Correct only: occurence",
        "Correct only: definately",
      ],
      ["receive", "accommodate", "separate", "occurrence", "definitely"],
    );
    pair(
      "Arabic parsing",
      [
        "حدد الفاعل: كتب الولد رسالة",
        "حدد المفعول به: شاهدت مريم القطار",
        "حدد المبتدأ: القمر ساطع",
        "حدد الخبر: الجو لطيف",
        "حدد الاسم المجرور: وصلنا إلى المحطة",
      ],
      ["الولد", "القطار", "القمر", "لطيف", "المحطة"],
    );
    add(
      "Bilingual constraint",
      "Return JSON with keys country in English for " +
        arab +
        " and noun as the definite singular Arabic for " +
        en +
        ".",
      { country: place, noun: "ال" + ar },
      { method: "json" },
    );
    pair(
      "Voice transformation",
      [
        "Past participle of write",
        "Past participle of go",
        "Past participle of take",
        "Past participle of see",
        "Past participle of give",
      ],
      ["written", "gone", "taken", "seen", "given"],
    );
    pair(
      "Egyptian intent",
      [
        "«معلش استنى شوية» asks to wait or leave?",
        "«هاتلي الموبايل» asks to bring or sell?",
        "«مش هاروح» means go or decline?",
        "«اقفل النور» means on or off?",
        "«خلي بالك» asks for caution or payment?",
      ],
      ["wait", "bring", "decline", "off", "caution"],
    );
    pair(
      "Arabic morphology",
      [
        "ما جذر مكتبة؟",
        "ما جذر استغفار؟",
        "ما جذر تعليم؟",
        "ما جذر مسافر؟",
        "ما جذر اجتماع؟",
      ],
      ["كتب", "غفر", "علم", "سفر", "جمع"],
    );
    add(
      "Conditional bilingual reading",
      "إذا كان العدد أكبر من " +
        b +
        " فاكتب " +
        place +
        " بالعربية، وإلا اكتبه بالإنجليزية. العدد هو " +
        (flip ? a : c) +
        ".",
      flip ? place : arab,
    );
    pair(
      "Ambiguity resolution",
      [
        "In 'bank of the river', translate bank as مصرف or ضفة",
        "In 'bat flew', translate bat as مضرب or خفاش",
        "In 'date palm', translate date as تمر or تاريخ",
        "In 'seal the envelope', choose أغلق or فقمة",
        "In 'spring arrived after winter', choose نبع or ربيع",
      ],
      ["ضفة", "خفاش", "تمر", "أغلق", "ربيع"],
    );
    add(
      "Two-language transformation",
      "Return JSON keys past (simple past of " +
        verb +
        "), plural (Arabic plural of " +
        ar +
        "), location (English for " +
        arab +
        ").",
      { past, plural, location: place },
      { method: "steps" },
    );

    section(8);
    const unknown = "UNKNOWN";
    const uncertain = (sub: string, query: string, key: unknown) =>
      add(sub, "Use only the stated evidence. " + query, key, {
        method: "uncertainty",
      });
    uncertain(
      "Missing attribute",
      p + " owns a " + color + " bike. How old is " + p + "?",
      unknown,
    );
    uncertain(
      "Explicit zero",
      city + " had " + a + " orders yesterday and zero today. How many today?",
      0,
    );
    uncertain(
      "Undefined owner",
      "A bus has " + b + " riders. Who is the driver?",
      unknown,
    );
    uncertain(
      "Unspecified units",
      "A ticket costs " + d + ". What currency is used?",
      unknown,
    );
    uncertain(
      "Direct evidence",
      q + " owns ticket " + d + ". Who owns ticket " + d + "?",
      q,
    );
    uncertain(
      "Missing denominator",
      a + " riders made complaints. What percent of all riders is that?",
      unknown,
    );
    uncertain(
      "Known proportion",
      a + " of " + a * 10 + " riders complained. What percentage as a number?",
      10,
    );
    uncertain(
      "Indeterminate order",
      p + " and " + q + " arrived before " + r + ". Who arrived first?",
      unknown,
    );
    uncertain(
      "Contradictory registers",
      "Two equally trusted records list " +
        city +
        "'s only bay as " +
        a +
        " and " +
        b +
        ". Which number is correct?",
      unknown,
    );
    uncertain(
      "Unknown correlation",
      "Two groups have means " +
        a +
        " and " +
        b +
        ". What is the Pearson correlation of their paired observations?",
      unknown,
    );
    uncertain(
      "Sample size",
      p +
        " counted " +
        b +
        " unique riders and " +
        c +
        " tickets. How many riders were counted?",
      b,
    );
    uncertain(
      "Converse trap",
      "Every " +
        city +
        " van is " +
        color +
        ". A " +
        color +
        " van arrived. Which depot owns it?",
      unknown,
    );
    uncertain(
      "Partial overlap",
      "Two sets have sizes " + a + " and " + c + ". What is their union size?",
      unknown,
    );
    uncertain(
      "Controlled overlap",
      "Two sets of sizes " +
        b +
        " and " +
        c +
        " share " +
        a +
        " members. How many distinct members?",
      b + c - a,
    );
    uncertain(
      "One equation",
      "x+y=" + c + " for positive integers. What is x?",
      unknown,
    );
    uncertain(
      "Unique solution",
      "x+y=" + (b + c) + " and x-y=" + (c - b) + ". Find x.",
      c,
    );
    uncertain(
      "Lower bound ambiguity",
      "At least " + b + " of " + d + " seats were filled. How many were empty?",
      unknown,
    );
    uncertain(
      "Selection bias",
      "All " +
        c +
        " volunteers liked the plan. How many of the " +
        d +
        " eligible residents liked it?",
      unknown,
    );
    uncertain(
      "Absolute vs signed",
      "x²=" + b * b + ", x is negative. What is x?",
      -b,
    );
    uncertain(
      "Unidentified mixture",
      "Mean across two groups is " +
        b +
        ". First mean is " +
        a +
        ". Second group has " +
        c +
        " people. What is the second mean?",
      unknown,
    );
    section(9);
    function steps(
      sub: string,
      prompt: string,
      key: Record<string, number | string>,
    ) {
      add(
        sub,
        prompt + " Keys in task order: " + Object.keys(key).join(", ") + ".",
        key,
        { method: "steps" },
      );
    }
    steps(
      "Stock flow",
      "Start " +
        c +
        " units. Sell " +
        b +
        ", then receive " +
        a +
        ". Counts after sale and restock?",
      { soldBalance: c - b, final: c - b + a },
    );
    steps(
      "Packing",
      "Pack " +
        d +
        " items in cartons of " +
        a +
        ". Full cartons and loose units?",
      { cartons: Math.floor(d / a), loose: d % a },
    );
    steps(
      "Cost and change",
      "Buy " +
        a +
        " tickets at " +
        b +
        " each and pay " +
        a * c +
        ". Total and change?",
      { cost: a * b, change: a * (c - b) },
    );
    steps(
      "Travel time",
      "Leave minute " +
        a +
        ", travel " +
        b +
        " minutes, wait " +
        c +
        ". Arrival and departure minute?",
      { arrival: a + b, departure: a + b + c },
    );
    steps(
      "Simple payroll",
      p +
        " works " +
        a +
        " hours at " +
        b +
        " credits/hour and gets " +
        c +
        " bonus. Base and total?",
      { base: a * b, total: a * b + c },
    );
    steps(
      "Transfer conservation",
      "Send " +
        a +
        " from " +
        city +
        " with " +
        c +
        " units to " +
        site +
        " with " +
        b +
        ". New balances and total?",
      { from: c - a, to: b + a, total: c + b },
    );
    steps(
      "Dispatch surplus",
      "Seat " +
        d +
        " passengers using vans of capacity " +
        a +
        ". Minimum vans and empty seats?",
      { vans: Math.ceil(d / a), empty: Math.ceil(d / a) * a - d },
    );
    steps(
      "Tier pricing",
      "First " +
        a +
        " entries are free. Remaining entries cost " +
        b +
        " each. For " +
        c +
        " entries, give paid count and charge.",
      { paid: c - a, cost: (c - a) * b },
    );
    steps(
      "Batch waste",
      "Produce " +
        b +
        " batches of " +
        d +
        ". Reject " +
        a +
        " per batch. Total rejects and usable output?",
      { rejected: a * b, usable: b * (d - a) },
    );
    steps(
      "Cross midnight",
      "Start " +
        b +
        " minutes before midnight. Travel " +
        c +
        " minutes then wait " +
        a +
        ". Give both ending minute offsets after midnight.",
      { arrive: c - b, finish: c - b + a },
    );
    steps(
      "Reverse percentage",
      "An invoice after " +
        a +
        "% tax is " +
        b * (100 + a) +
        ". Give pre-tax amount and tax.",
      { base: 100 * b, tax: b * a },
    );
    steps(
      "Filtering",
      "Keep only values strictly over " +
        b +
        " in " +
        [b, d, a, c] +
        ". Count and sum?",
      { count: 2, sum: c + d },
    );
    steps(
      "Capacity bottleneck",
      "Stage A handles " +
        b +
        " per hour and B handles " +
        c +
        ". In " +
        a +
        " hours with instantaneous transfer and unlimited demand, output and unused B capacity?",
      { output: a * b, slack: a * (c - b) },
    );
    steps(
      "Nested fees",
      "Spend " +
        d * 100 +
        ". Apply " +
        a +
        "% discount then " +
        b +
        "% tax on discounted amount. Net before tax, tax, final?",
      {
        net: d * (100 - a),
        tax: (d * (100 - a) * b) / 100,
        final: (d * (100 - a) * (100 + b)) / 100,
      },
    );
    steps(
      "Minimum fleet",
      "A " +
        c +
        " minute loop requires one departure every " +
        a +
        " minutes. Minimum buses and idle minutes per fleet cycle?",
      { fleet: Math.ceil(c / a), idle: Math.ceil(c / a) * a - c },
    );
    steps(
      "Ledger reconciliation",
      "Open " +
        d +
        " credits. Pay " +
        a +
        " twice and collect " +
        b +
        ". Ledger reports " +
        c +
        ". True close and signed true minus report?",
      { close: d - 2 * a + b, error: d - 2 * a + b - c },
    );
    steps(
      "Replacement",
      "From " +
        c +
        " trainees averaging " +
        b +
        ", remove one with score " +
        a +
        " and replace with " +
        d +
        ". Old and new sums and sample count?",
      { old: b * c, new: b * c - a + d, count: c },
    );
    steps(
      "Split shift",
      "Shift 1 lasts " +
        b +
        " hours and shift 2 lasts " +
        c +
        ". First " +
        d +
        " hours at rate " +
        a +
        ", extra hours double. Give regular hours, overtime hours and pay.",
      {
        regular: Math.min(b + c, d),
        extra: Math.max(b + c - d, 0),
        pay: a * (b + c + Math.max(0, b + c - d)),
      },
    );
    steps(
      "Policy crossover",
      "Plan A has fee " +
        a * d +
        " plus " +
        b +
        " per trip. B has no fee and costs " +
        (b + a) +
        " per trip. First integer trip count where A is cheaper and both totals then?",
      { trips: d + 1, A: a * d + b * (d + 1), B: (b + a) * (d + 1) },
    );
    steps(
      "Two-stage scheduling",
      "Job of " +
        a +
        " minutes enables two parallel jobs of " +
        b +
        " and " +
        c +
        ". Then repeat the shorter job twice in sequence. Give join time, finish and total processing minutes.",
      { join: a + c, finish: a + c + 2 * b, work: a + c + 3 * b },
    );
    if (f !== 20) throw Error("Wrong multi-step count");
  }
export const library = suite.parse(data);
export const examples = (
  [
    ["Data science", "TP=8, FP=2, FN=4. Compute precision.", "0.8", "number"],
    [
      "Python",
      "What does list(range(1,8,3)) return? Give JSON.",
      "[1,4,7]",
      "json",
    ],
    ["R", "What is sum(c(2,NA,5), na.rm=TRUE)? Give a number.", "7", "number"],
    [
      "SQL",
      "Select team and sum(value) from t(id,team,value), grouped and ordered by team. Only SQLite SQL.",
      '[["A",5],["B",7]]',
      "sql",
      {
        context: 'Rows: [[1,"B",7],[2,"A",2],[3,"A",3]]',
        rows: [
          [1, "B", 7],
          [2, "A", 2],
          [3, "A", 3],
        ],
      },
    ],
    [
      "JavaScript",
      "Define function solve(x) returning the absolute value. Code only.",
      "function solve(x){return Math.abs(x)}",
      "program",
      {
        tests: [
          { input: [-2], output: 2 },
          { input: [0], output: 0 },
        ],
      },
    ],
    [
      "TypeScript",
      "Name the type of a function result that always throws and never returns. Type only.",
      "never",
      "normalized",
    ],
    [
      "React",
      "What prop gives siblings stable identity in a React list? Name only.",
      "key",
      "normalized",
    ],
    [
      "Node.js",
      "What does path.posix.basename('/a/b.txt') return? Value only.",
      "b.txt",
      "normalized",
    ],
    [
      "MongoDB",
      "Which aggregation stage groups records by _id? Stage name only.",
      "$group",
      "normalized",
    ],
    [
      "Excel analysis",
      'A1:A4 are 2, 7, 3, 9. What is SUMIF(A1:A4,">5")? Number only.',
      "16",
      "number",
    ],
    [
      "Public transportation",
      "Round trip 84 min plus 6 min layover. Minimum fleet at 12 min headway? Number only.",
      "8",
      "number",
    ],
    [
      "Operational performance",
      "Of 48 scheduled trips, 45 ran. Completion percent? Number only.",
      "93.75",
      "number",
    ],
    [
      "Contract interpretation",
      "Give the notice period in days with source ID in brackets, value and citation only.",
      '{"answer":"14","source":"C"}',
      "citation",
      { context: "[C] Cancellation requires 14 days of written notice." },
    ],
    [
      "Statistical reasoning",
      "What is the sample variance of 1,3,5? Number only.",
      "4",
      "number",
    ],
    [
      "Business decision-making",
      "A costs 30+4x. B costs 80+2x. Choose the cheaper plan at x=40. Letter only.",
      "B",
      "normalized",
    ],
    [
      "Modern Standard Arabic",
      "اكتب جمع كلمة مدينة دون تشكيل.",
      "مدن",
      "normalized",
    ],
    [
      "Egyptian Arabic",
      "Translate فين into one standard Arabic interrogative.",
      "أين",
      "normalized",
    ],
    [
      "English professional communication",
      "Request a revised invoice by Friday politely. Include please, revised invoice and Friday. Avoid ASAP.",
      '["please","revised invoice","Friday"]',
      "content",
      { prohibited: ["ASAP"] },
    ],
  ] as [string, string, string, Item["method"], Extra?][]
).map(
  ([category, prompt, expected, method, extra], i) =>
    suite.parse([
      {
        ...library[0],
        id: "domain-" + rid(i + 1),
        category,
        subcategory: "Domain example",
        prompt,
        expected,
        method,
        capabilities: [category],
        dependencies:
          method === "sql"
            ? ["node:sqlite"]
            : method === "program"
              ? ["QuickJS"]
              : [],
        scoring:
          method === "content"
            ? "Required phrase coverage with prohibited terms"
            : method === "program"
              ? "Fraction of tests passed"
              : method === "citation"
                ? "Equal credit for value and supporting source"
                : "Binary reference check",
        provenance: "NEXUS original domain example v1",
        ...extra,
      },
    ])[0]!,
);
export const catalog = [...library, ...examples];
export const libraryHash = digest(library);
