export const close = (x: number, y: number) =>
  Number.isFinite(x) &&
  Number.isFinite(y) &&
  Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y));
const show = (n: number) => String(Number(n.toFixed(2)));
type Calculation = {
  expression: string;
  result: number;
  explain: string;
  reverse: (x: number) => boolean;
  assumption?: boolean;
  alternative?: string;
};
function alternate(expression: string) {
  const pair = expression.match(
    /^\s*(\d+(?:\.\d+)?)\s*([+*/-])\s*(\d+(?:\.\d+)?)\s*$/,
  );
  if (pair) {
    const [, a, op, b] = pair;
    if (op === "*") return b + "*" + a;
    if (op === "+") return b + "+" + a;
    if (op === "-") return "-(" + b + "-" + a + ")";
    if (Number(b) > 0) return a + "*(1/" + b + ")";
  }
  const relative = expression.match(
    /^abs\(([-\d.]+) - ([\d.]+)\) \/ \2 \* 100$/,
  );
  if (relative) return "100*abs(1-(" + relative[1] + ")/" + relative[2] + ")";
  return;
}
const missing = (need: string) => ({ need });
const gcd = (x: number, y: number): number => (y ? gcd(y, x % y) : x);
// Independent postfix evaluator for plain decimal arithmetic, no code evaluation.
export function recompute(expr: string) {
  if (
    expr.length > 500 ||
    !/^[\d.()+*/ -]+$/.test(expr) ||
    /\d\s+\d/.test(expr)
  )
    return;
  const stack: number[] = [],
    ops: string[] = [];
  const precedence = (op: string) => (op === "(" ? 0 : /[*/]/.test(op) ? 2 : 1);
  function apply() {
    const b = stack.pop()!,
      a = stack.pop()!,
      op = ops.pop();
    stack.push(
      op === "+"
        ? a + b
        : op === "-"
          ? a - b
          : op === "*"
            ? a * b
            : op === "/"
              ? a / b
              : NaN,
    );
  }
  let number = true;
  for (const token of expr.match(/[\d.]+|[^\s]/g) ?? []) {
    if (token === "(" && number) ops.push(token);
    else if (token === ")" && !number) {
      while (ops.length && ops.at(-1) !== "(") apply();
      if (ops.pop() !== "(") return;
    } else if (number && /^\d/.test(token)) {
      stack.push(Number(token));
      number = false;
    } else if (!number && /^[+*/-]$/.test(token)) {
      while (ops.length && precedence(ops.at(-1)!) >= precedence(token))
        apply();
      ops.push(token);
      number = true;
    } else return;
  }
  while (ops.length) apply();
  if (!number && stack.length === 1 && Number.isFinite(stack[0]))
    return stack[0];
}
export function numeric(
  input: string,
  previous = "",
  depth = 0,
): Calculation | { need: string } | undefined {
  if (input.length > 1500 || depth > 1) return;
  const q = input
    .trim()
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    .replace(/٪/g, "%")
    .replace(/٫/g, ".")
    .replace(/[?.!]+$/, "");
  const calc = (
    expression: string,
    result: number,
    explain: string,
    reverse: (x: number) => boolean,
    claim?: string,
  ): Calculation => ({
    expression,
    result,
    explain,
    reverse,
    alternative: alternate(expression),
    assumption:
      claim === undefined
        ? undefined
        : close(+claim, Number(show(result))) || close(+claim, result),
  });
  if (
    previous &&
    /^(?:no\b|are you sure|check again|recheck|i (?:think|insist)|that.s wrong|متأكد|راجع تاني)/i.test(
      q,
    ) &&
    !/(?:from|من)\s*\d|\d\s*[-+*/]\s*\d/i.test(q)
  ) {
    const old = numeric(previous, "", depth + 1),
      values = q.match(/-?\d+(?:\.\d+)?/g) ?? [];
    if (
      old &&
      "expression" in old &&
      values.length <= 1 &&
      !/\b(instead of|change|different|replace|assume|using)\b/i.test(q)
    )
      return {
        ...old,
        assumption: values.length
          ? close(+values[0]!, Number(show(old.result)))
          : undefined,
        explain: "I rechecked the original inputs. " + old.explain,
      };
  }
  const change = q.match(
    /(?:from|من)\s*(-?\d+(?:\.\d+)?)\s*(%?)\s*(?:to|إلى|الى|لـ?)\s*(-?\d+(?:\.\d+)?)\s*(%?)(.*)/i,
  );
  if (
    change &&
    /percent|%|increas|decreas|improv|reduc|declin|rose|change|انخفاض|نسبة|زاد/i.test(
      q,
    ) &&
    !/\b(?:forecast|compound|annuali[sz]ed|then|per year)\b/i.test(q)
  ) {
    const [, aa, p, bb, t, tail] = change,
      a = Number(aa),
      b = Number(bb),
      points = p && t;
    if (!!p !== !!t || a < 0)
      return missing(
        "Specify comparable units and the intended baseline for the relative change.",
      );
    if (!a)
      return missing(
        "Relative change from a zero starting value is undefined. The absolute change is " +
          show(b) +
          ".",
      );
    const delta = b - a,
      r = (Math.abs(delta) * 100) / a,
      arabic = /[\u0600-\u06ff]/.test(q);
    const why = arabic
      ? (delta < 0 ? "انخفاض" : delta > 0 ? "زيادة" : "ثبات") +
        (points ? " " + show(Math.abs(delta)) + " نقطة مئوية،" : "") +
        (/بالمصري/.test(q) ? " والفرق النسبي طلع " : " التغير النسبي ") +
        show(r) +
        "%"
      : (points ? show(Math.abs(delta)) + " percentage points. " : "") +
        show(r) +
        "% relative " +
        (delta < 0 ? "decrease" : delta > 0 ? "increase" : "change");
    const expression = "abs(" + b + " - " + a + ") / " + a + " * 100";
    return calc(
      expression,
      r,
      why + ". " + expression + " = " + show(r) + "%",
      (x) => close(a * (1 + (Math.sign(delta) * x) / 100), b),
      tail?.match(/(\d+(?:\.\d+)?)\s*%/)?.[1],
    );
  }
  let m = q.match(
    /^(?:(?:simplify|reduce) (?:the )?ratio )?(\d+)\s*:\s*(\d+)$/i,
  );
  if (m && /ratio/i.test(q)) {
    const a = +m[1]!,
      b = +m[2]!,
      d = gcd(a, b);
    if (!b) return missing("A zero denominator gives an undefined quotient.");
    return calc(
      a + "/" + b,
      a / d / (b / d),
      a / d + ":" + b / d + " after dividing both terms by " + d,
      (x) => close(x * b, a),
    );
  }
  m = q.match(
    /^(?:convert )?(\d+(?:\.\d+)?)\s*(km|m|cm|mm|kg|g|mg|h|min|s) (?:to|in) (km|m|cm|mm|kg|g|mg|h|min|s)$/i,
  );
  if (m) {
    const units: Record<string, [number, number]> = {
      km: [1, 1000],
      m: [1, 1],
      cm: [1, 0.01],
      mm: [1, 0.001],
      kg: [2, 1000],
      g: [2, 1],
      mg: [2, 0.001],
      h: [3, 3600],
      min: [3, 60],
      s: [3, 1],
    };
    const a = units[m[2]!.toLowerCase()]!,
      b = units[m[3]!.toLowerCase()]!,
      n = +m[1]!;
    if (a[0] !== b[0])
      return missing("These units measure different quantities.");
    const r = n * (a[1] / b[1]);
    return calc(
      n + "*" + a[1] + "/" + b[1],
      r,
      Number(r.toPrecision(12)) + " " + m[3],
      (x) => close((x * b[1]) / a[1], n),
    );
  }
  if (/simple interest/i.test(q)) {
    m = q.match(
      /(?:on|principal(?: of)?) \$?([\d.]+) at ([\d.]+)%(?: per year| annually)? for ([\d.]+) years?$/i,
    );
    if (!m)
      return missing(
        "I need the principal, annual interest rate and term in years. Which input is missing?",
      );
    const a = +m[1]!,
      b = +m[2]!,
      c = +m[3]!,
      r = a * (b / 100) * c;
    return calc(
      [a, b, c].join("*") + "/100",
      r,
      "Simple interest = " + show(r),
      (x) => close(a + x, a * (1 + (b * c) / 100)),
    );
  }
  if (/weighted average/i.test(q) && !/\bweights?\b|%/i.test(q))
    return missing("What weight should each observation receive?");
  if (
    /speed/i.test(q) &&
    /\bdistance\b/i.test(q) &&
    !/\b(hours?|seconds?|minutes?|hrs?|min|s)\b/i.test(q)
  )
    return missing("What was the elapsed time?");
  if (/percentage (?:increase|decrease) to \d/i.test(q) && !/\bfrom\b/i.test(q))
    return missing("What is the starting value?");
  if (
    /late trips?.*(?:percentage|rate)/i.test(q) &&
    q.match(/\d+/g)?.length === 1
  )
    return missing("How many total trips were observed in the same period?");
  m = q.match(
    /^(?:solve )?(-?[\d.]+)\s*x\s*([+-])\s*([\d.]+)\s*=\s*(-?[\d.]+)$/i,
  );
  if (m) {
    const a = +m[1]!,
      b = +m[3]! * (m[2] === "-" ? -1 : 1),
      c = +m[4]!;
    if (!a)
      return missing(
        b === c
          ? "All real values satisfy the equation."
          : "This equation has no solution.",
      );
    return calc(
      "(" + c + "-(" + b + "))/" + a,
      (c - b) / a,
      "x = " + Number(((c - b) / a).toPrecision(12)),
      (x) => close(x * a + b, c),
    );
  }
  m = q.match(
    /^(?:(?:calculate|find|compute) (?:the )?)?(mean|median|range) of ([\d., -]+)$/i,
  );
  if (m && /^-?\d+(?:\.\d+)?(?:,\s*-?\d+(?:\.\d+)?){1,63}$/.test(m[2]!)) {
    const xs = m[2]!
        .split(",")
        .map(Number)
        .sort((a, b) => a - b),
      n = xs.length,
      l = xs[Math.floor((n - 1) / 2)]!,
      h = xs[Math.floor(n / 2)]!;
    const key = m[1]!.toLowerCase(),
      expr =
        key === "mean"
          ? "(" + xs.join("+") + ")/" + n
          : key === "median"
            ? "(" + l + "+" + h + ")/2"
            : xs[n - 1] + "-(" + xs[0] + ")";
    const v =
      key === "mean"
        ? xs.reduce((a, b) => a + b / n, 0)
        : key === "median"
          ? l + (h - l) / 2
          : Math.max(...xs) - Math.min(...xs);
    return calc(expr, v, key + " = " + Number(v.toPrecision(12)), (x) =>
      key === "mean"
        ? close(
            xs.reduce((s, a) => s + a, 0),
            x * n,
          )
        : key === "median"
          ? close(h - x, x - l)
          : close(xs[0]! + x, xs[n - 1]!),
    );
  }
  if (/^(?:calculate )?\d+\s*\/\s*0(?:\.0+)?$/i.test(q))
    return missing("Division by zero is undefined.");
  m = q.match(
    /^(?:(?:i (?:insist|think)|is|check (?:my calculation:|whether)|calculate|compute|what is|احسب)\s+)?([\d(][\d .+*/()-]*?)(?:\s*=\s*(-?\d+(?:\.\d+)?)(?:[.,]?\s*(?:is that correct|correct|check again))?)?$/i,
  );
  if (m && /[+*/-]/.test(m[1]!)) {
    const expr = m[1]!.trim(),
      n = recompute(expr);
    if (n !== undefined)
      return calc(
        expr,
        n,
        expr + " = " + Number(n.toPrecision(12)),
        (x) => close(x, n),
        m[2],
      );
  }
}
