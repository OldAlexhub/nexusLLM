/** Bounded arithmetic parser. It never evaluates JavaScript or accesses server objects. */
export function calculate(expression: string): number {
  if (expression.length > 1000)
    throw new Error("Expression exceeds 1000 characters.");
  const tokens =
    expression.match(
      /(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[A-Za-z_]+|\*\*|[^\s]/gi,
    ) ?? [];
  if (tokens.length > 256) throw new Error("Expression is too complex.");
  let at = 0,
    depth = 0;
  const bounded = (n: number) => {
    if (!Number.isFinite(n) || Math.abs(n) > 1e100)
      throw new Error("Calculation exceeds finite bounds.");
    return n;
  };
  const functions: Record<string, (...args: number[]) => number> = {
    sqrt: Math.sqrt,
    abs: Math.abs,
    round: Math.round,
    floor: Math.floor,
    ceil: Math.ceil,
    min: Math.min,
    max: Math.max,
  };
  function atom(): number {
    if (++depth > 32) throw new Error("Expression nesting is too deep.");
    try {
      const token = tokens[at++];
      if (token === "+" || token === "-")
        return (token === "-" ? -1 : 1) * expressionAt(3);
      if (token === "(") {
        const n = expressionAt(0);
        if (tokens[at++] !== ")")
          throw new Error("Missing closing parenthesis.");
        return n;
      }
      if (token && /^\d|^\.\d/.test(token)) return bounded(Number(token));
      if (token === "pi") return Math.PI;
      if (token === "e") return Math.E;
      if (token && Object.hasOwn(functions, token) && tokens[at++] === "(") {
        const args = [expressionAt(0)];
        while (tokens[at] === ",") {
          at++;
          args.push(expressionAt(0));
          if (args.length > 16) throw new Error("Too many arguments.");
        }
        if (tokens[at++] !== ")")
          throw new Error("Missing closing parenthesis.");
        if (!["min", "max"].includes(token) && args.length !== 1)
          throw new Error("This function takes one argument.");
        return bounded(functions[token]!(...args));
      }
      throw new Error(
        "Use numbers, arithmetic, parentheses, pi/e, or sqrt/abs/round/floor/ceil/min/max.",
      );
    } finally {
      depth--;
    }
  }
  function expressionAt(min: number): number {
    let left = atom();
    for (;;) {
      const op = tokens[at];
      const rank =
        op === "+" || op === "-"
          ? 1
          : op === "*" || op === "/" || op === "%"
            ? 2
            : op === "^" || op === "**"
              ? 3
              : 0;
      if (!rank || rank < min) break;
      at++;
      const right = expressionAt(rank + (rank === 3 ? 0 : 1));
      left = bounded(
        op === "+"
          ? left + right
          : op === "-"
            ? left - right
            : op === "*"
              ? left * right
              : op === "/"
                ? left / right
                : op === "%"
                  ? left % right
                  : left ** right,
      );
    }
    return left;
  }
  const result = expressionAt(0);
  if (at !== tokens.length) throw new Error("Unexpected input in calculation.");
  return bounded(result);
}

/** Supply checked arithmetic for a single, plainly expressed relative change.
 * Never pass the user's prose through as an instruction or verify the premise. */
export function relativeChangeEvidence(query: string): string {
  if (!/%|\bpercent(?:age)?\b/i.test(query)) return "";
  const pairs = [
    ...query.matchAll(
      /\bfrom\s+(\d{1,9}(?:\.\d{1,4})?)(?:\s+([a-z]+))?\s+to\s+(\d{1,9}(?:\.\d{1,4})?)(?![\w%]|[.,]\d)(?:\s+([a-z]+))?/gi,
    ),
  ];
  if (pairs.length !== 1) return "";
  const [, start, before, end, after] = pairs[0]!;
  if (Number(start) === 0) return "";
  const unit = before?.toLowerCase() ?? "";
  const next = after?.toLowerCase() ?? "";
  if (
    next &&
    next !== unit &&
    !/^(is|was|be|would|in|over|by|for|and|or|a|an|as|this|last|during)$/.test(
      next,
    )
  )
    return "";
  if (
    /^(thousand|million|billion|trillion|k|m|b|percent|percentage)$/.test(
      unit,
    ) &&
    next !== unit
  )
    return "";
  const difference = calculate("abs(" + end + "-" + start + ")");
  const percent = calculate(difference + "/" + start + "*100");
  const direction = Number(end) < Number(start) ? "decrease" : "increase";
  const result = difference
    ? Number(percent.toPrecision(8)) + "% " + direction
    : "0% change";
  return (
    "Local calculator, assuming comparable units from " +
    start +
    " to " +
    end +
    ". Checked equation: " +
    Number(difference.toPrecision(12)) +
    " divided by " +
    start +
    " gives a " +
    result +
    ". If relevant, report this result once. Do not add a second calculation. The underlying figures are unverified."
  );
}
