import { step, validatePlan } from "./graph";

// Only accept a fully parsed precedence list. Unknown clauses must stay with
// the model because dropping them can silently remove a user constraint.
export function precedence(query: string) {
  if (
    query.length > 2500 ||
    !/\b(order|sequence|plan|dependencies|schedule)\b/i.test(query)
  )
    return;
  const list = query
    .replace(/^[^\n:]{0,90}[:\n]/, "")
    .replace(/[.?!]\s*$/, "")
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length < 2 || list.length > 30) return;
  const byName = new Map<string, string>(),
    deps = new Map<string, Set<string>>();
  function task(name: string) {
    const id = name.trim().toLowerCase().replace(/\s+/g, " ");
    if (!deps.has(id)) {
      byName.set(id, name.trim());
      deps.set(id, new Set());
    }
    return id;
  }
  for (const item of list) {
    const edge = item.match(
      /^([\p{L}\d _-]{1,48}?)\s+(after|before|depends on|requires)\s+([\p{L}\d _-]{1,48})$/iu,
    );
    if (
      !edge ||
      /\b(before|after|unless|if|and|or|requires|depends)\b/i.test(
        edge[1]! + " " + edge[3],
      )
    )
      return;
    const a = task(edge[1]!),
      b = task(edge[3]!);
    const before = edge[2]!.toLowerCase() === "before";
    deps.get(before ? b : a)!.add(before ? a : b);
  }
  if (deps.size > 32) return;
  const steps = [...deps].map(([id, prior]) =>
    step(
      id,
      [...prior],
      "proposal",
      "predecessors satisfied",
      () => true,
      Boolean,
    ),
  );
  try {
    validatePlan(steps);
  } catch {
    return {
      cycle: true,
      text: "The requested order has a circular dependency. Which requirement can change?",
    };
  }
  const stages: string[] = [];
  const completed = new Set<string>();
  while (completed.size < steps.length) {
    const ready = steps.filter(
      (n) => !completed.has(n.id) && n.depends.every((k) => completed.has(k)),
    );
    if (!ready.length) throw Error("Invalid precedence list");
    stages.push(
      stages.length + 1 + ". " + ready.map((n) => byName.get(n.id)).join(" + "),
    );
    for (const n of ready) completed.add(n.id);
  }
  return {
    cycle: false,
    text: [
      "Proposed order",
      ...stages,
      "Check each stage before starting its dependents. Tasks grouped together have no stated dependency on one another. Nothing has run.",
    ].join("\n\n"),
  };
}
