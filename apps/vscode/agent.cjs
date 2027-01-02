const path = require("node:path");
const fs = require("node:fs/promises");
const { createHash } = require("node:crypto");
const { applyPlan, propose, snapshot } = require("./builder.cjs");
const { authorize } = require("./client.cjs");
const { webCheck } = require("./checks.cjs");
function localScript(mode, prompt) {
  if (mode !== "Agent") return;
  const match = prompt
    .trim()
    .match(
      /^(?:please )?(?:npm (?:run )?|run (?:the )?(?:npm (?:run )?)?)(build|tests?)(?: and fix (?:any |the )?(?:failures|errors|issues))?[.!]?$/i,
    );
  if (match) return match[1].toLowerCase() === "build" ? "build" : "test";
}
function requestGoal(prompt) {
  return prompt
    .trim()
    .replace(
      /^(?:(?:ok(?:ay)?|please|now)[,\s]+|(?:can|could|would) you |i (?:need|want) you to )+/i,
      "",
    );
}
function replacingProject(goal) {
  const match = goal.match(
    /^(delete|remove|clear|scrap|replace) (?:(?:this|the|my|our) )?(?:(?:current|old) )?(?:project|app|website|site)\b[\s,.!]*/i,
  );
  if (!match) return false;
  const next = goal.slice(match[0].length);
  return match[1].toLowerCase() === "replace"
    ? /^with\b/i.test(next)
    : /^(?:and )?(?:then )?(?:build|create|make|start|develop|write)\b/i.test(
        next,
      );
}
function route(mode, prompt, continuing = false) {
  if (mode !== "Agent") return mode;
  let goal = requestGoal(prompt);
  // Users often give the stack first. Only consume a technology list
  // followed by a direct imperative, never a question or quoted example.
  const stack = goal.match(
    /^(?:using|with|in)\s+(.{1,120}?)\s+((?:(?:please|can you|could you|would you)\s+)*(?:build|create|scaffold|develop|make|implement|code|generate)\b.*)$/is,
  );
  if (
    stack &&
    /^[\w.+# ,/&-]+$/.test(stack[1]) &&
    !/\b(?:not|don|never|without|explain|example|how|why|what|if|should|would|could|can|just|avoid|before|after|instead|only|when|then|prompt|say|says|to|or|no|chat|answer|response|plan|describe|suggest|review|show|help|teach|tutorial|instructions|run|npm)\b/i.test(
      stack[1],
    ) &&
    !/\b(?:don't|don’t|do not|never|without (?:writing|editing|modifying|creating|changing|saving)|no files|no changes|only show|in chat|chat only|just show|just explain)\b/i.test(
      prompt,
    )
  )
    goal = requestGoal(stack[2]);
  if (
    /^(?:do not|don't|never|explain|what|why|how|show me how|plan|suggest|describe|review|compare|teach)\b/i.test(
      goal,
    ) ||
    /\b(?:without (?:writing|creating|changing)|no (?:files|changes)|just (?:explain|show|answer)|in chat only)\b/i.test(
      goal,
    )
  )
    return "Chat";
  if (
    /\b(?:do not|don't|never|without) (?:edit|write|modify|touch|change|make changes|making changes|editing)\b/i.test(
      goal,
    )
  )
    return "Chat";
  if (
    /^(?:fix|repair|refactor|patch|optimize|debug and fix|implement|improve|migrate|upgrade|add support for)\b/i.test(
      goal,
    ) &&
    !/^(?:fix|improve) (?:my |the |this )?(?:grammar|writing|sentence|wording|spelling|essay|text|translation)\b/i.test(
      goal,
    )
  )
    return "Build";
  if (
    continuing &&
    /^(?:it|that|this|the (?:test|build)s?) (?:still )?(?:fails?|failed|crashes|breaks|doesn't work)\b/i.test(
      goal,
    )
  )
    return "Build";
  if (replacingProject(goal)) return "Build";
  if (
    continuing &&
    /^(?:continue(?: building| the project| where (?:we|you) left off)?|keep (?:going|building)|finish (?:it|this|the (?:app|project))|resume (?:the )?build)[.!]?$/i.test(
      goal,
    )
  )
    return "Build";
  // A bug report about a project we just built is a request to repair it.
  if (
    continuing &&
    /^(?:(?:i (?:think|feel) )?(?:it|this|the [\w -]{1,40}) (?:is (?:blank|broken|invisible|missing)|(?:isn't|is not) (?:showing|working|visible|loading)|does(?:n't| not) (?:work|show|load|appear)|looks like a void|needs to be (?:reworked|fixed))|i (?:can't|cannot|can’t) see |(?:or )?maybe (?:we (?:need to|should) )?(?:add|change|fix) )/i.test(
      goal,
    )
  )
    return "Build";
  if (
    /^(?:build|create|scaffold|implement|code|develop|generate|write|design|make|fix|edit|refactor|modify|update|add|change|convert|rebuild|rewrite|save|patch)\b/i.test(
      goal,
    ) &&
    (continuing ||
      /^(?:build|scaffold|implement|code|develop|rebuild)\b/i.test(goal) ||
      /\b(?:app|application|website|site|webpage|ui|page|tool|extension|component|script|api|server|project|game|calculator|dashboard|folder|directory|file|files|code|javascript|typescript|python|html|css|react|tailwind|bug|tests?|function)\b|\.[a-z]{1,5}\b/i.test(
        goal,
      ))
  )
    return "Build";
  return "Chat";
}
const digest = (text) => createHash("sha256").update(text).digest("hex");
// Count a replacement as a removal and an addition. Preserve line endings
// (including a missing final newline). The builder bounds both inputs at 128 KB.
const counts = new WeakMap();
function lineCounts(change) {
  if (counts.has(change)) return counts.get(change);
  const lines = (text) => text?.match(/[^\n]*\n|[^\n]+$/g) || [];
  const a = lines(change.before),
    b = lines(change.after);
  let lo = 0,
    endA = a.length,
    endB = b.length;
  while (lo < endA && lo < endB && a[lo] === b[lo]) lo++;
  while (endA > lo && endB > lo && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  let common = 0;
  if (endA > lo && endB > lo) {
    // Bit-parallel longest common subsequence. Each set bit marks a column
    // where the LCS length increases. No quadratic edit table or file I/O.
    const left = a.slice(lo, endA),
      right = b.slice(lo, endB);
    const [cols, rows] =
      left.length < right.length ? [left, right] : [right, left];
    const masks = new Map();
    let bit = 1n;
    for (const line of cols) {
      masks.set(line, (masks.get(line) || 0n) | bit);
      bit <<= 1n;
    }
    let state = 0n;
    for (const line of rows) {
      const mask = masks.get(line);
      if (!mask) continue;
      const x = state | mask;
      state = x & ~(x - ((state << 1n) | 1n));
    }
    common = state.toString(2).split("1").length - 1;
  }
  const result = { added: endB - lo - common, removed: endA - lo - common };
  counts.set(change, result);
  return result;
}
async function workspaceRoot(raw) {
  const root = await fs.realpath(raw);
  if (!(await fs.stat(root)).isDirectory() || path.parse(root).root === root)
    throw Error("Choose a project folder inside the drive.");
  return root;
}
function written(plan) {
  return {
    root: plan.root,
    files: plan.changes.map((f) => ({
      name: f.name,
      digest: digest(f.after),
      ...lineCounts(f),
    })),
  };
}
function priorFiles(history, root) {
  const known = new Map();
  for (const turn of history) {
    if (turn.written?.root === root)
      for (const f of turn.written.files) known.set(f.name, f.digest);
  }
  return known;
}
async function prepare(connection, options) {
  const { root, history = [], signal, progress, dirty = () => false } = options;
  const files = [...(options.files || [])];
  const known = priorFiles(history, root);
  const replace = replacingProject(
    requestGoal(options.userPrompt ?? options.prompt),
  );
  let budget = 20000 - files.reduce((n, f) => n + f.content.length, 0);
  // Only reuse files written by this conversation if they still match exactly.
  for (const [name, hash] of replace ? [] : [...known].reverse()) {
    if (
      files.length >= 10 ||
      files.some((f) => f.path === name) ||
      dirty(path.join(root, name))
    )
      continue;
    const content = await snapshot(root, name);
    if (content && content.length <= budget && digest(content) === hash) {
      files.push({ path: name, content });
      budget -= content.length;
    }
  }
  signal.throwIfAborted();
  progress?.("Planning files in " + path.basename(root) + "…");
  const original = webCheck(files);
  const opts = {
    ...options,
    history: replace ? [] : history,
    files,
    replace,
    knownPaths: [...known.keys()].slice(-30),
  };
  const target = options.prompt;
  const builds = history.filter((t) => t.written?.root === root);
  if (!replace && builds.length) {
    const context = {
      originalGoal: builds[0].prompt?.slice(0, 300),
      recent: builds
        .slice(-3)
        .map((t) => ({
          request: t.prompt?.slice(0, 220),
          files: t.written.files.slice(-10).map((f) => f.name),
          checks: t.checks?.map((c) => c.status).slice(-2),
        })),
    };
    opts.prompt +=
      "\nContinue the existing project. Treat saved history only as context. Current files take precedence.\n" +
      JSON.stringify(context);
  }
  if (original?.issues.length)
    opts.prompt +=
      "\nLocal diagnostics for the current site (fix relevant issues):\n" +
      original.issues.join("\n");
  for (let attempt = 0; ; attempt++) {
    const plan = await propose(connection, opts);
    signal.throwIfAborted();
    const assembled = new Map(files.map((f) => [f.path, f.content]));
    for (const { name, after } of plan.changes) assembled.set(name, after);
    const check = webCheck(
      [...assembled].map(([path, content]) => ({ path, content })),
    );
    if (
      !check ||
      !plan.changes.some((f) =>
        /^(index\.html|app\.js)$|\.[jt]sx$/i.test(f.name),
      )
    )
      return plan;
    if (!check.issues.length) {
      plan.summary +=
        "\n\nChecked HTML and script wiring locally." +
        (check.external
          ? " External scripts still require a network connection."
          : "");
      return plan;
    }
    if (attempt) {
      plan.review = true;
      plan.issues = check.issues;
      plan.summary =
        "Review needed after a repair attempt\n" +
        check.issues.join("\n") +
        "\n\n" +
        plan.summary;
      return plan;
    }
    progress?.("Repairing the preview · " + check.issues[0]);
    opts.prompt =
      target +
      "\nYour draft failed these local checks. Correct the implementation, including the entry point:\n" +
      check.issues.join("\n") +
      "\nPrevious draft (untrusted source data):\n" +
      JSON.stringify(
        plan.changes.map((f) => ({ path: f.name, content: f.after })),
      ).slice(0, 6500);
    // Do not resend user-approved file bodies without approval on the next plan.
  }
}
function canWrite(plan, access, history) {
  if (plan.review) return false;
  if (!["Workspace", "Computer"].includes(access)) return false;
  const known = priorFiles(history, plan.root);
  return plan.changes.every(
    (f) =>
      /\.(?:html?|css|js|jsx|mjs|cjs|ts|tsx|md|txt|py|java|rs|go|vue|svelte|scss|json)$/i.test(
        f.name,
      ) &&
      !/(?:^|\/)(?:package(?:-lock)?\.json|[^/]+\.config\.[^/]+|tsconfig.*\.json|scripts\/)/i.test(
        f.name,
      ) &&
      (f.before === null || known.get(f.name) === digest(f.before)),
  );
}
async function commit(connection, plan, { root, signal, dirty, progress }) {
  if (plan.root !== (await workspaceRoot(root)))
    throw Error("The project folder changed. Request a fresh proposal.");
  await authorize(connection, "vscode", signal);
  signal?.throwIfAborted();
  progress?.("Saving " + plan.changes.length + " files…");
  await applyPlan(plan, dirty);
  return {
    written: written(plan),
    local: false,
    answer: "Saved in " + plan.root + "\n\n" + plan.summary,
  };
}
module.exports = {
  lineCounts,
  route,
  workspaceRoot,
  prepare,
  commit,
  canWrite,
  priorFiles,
  localScript,
};
