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
