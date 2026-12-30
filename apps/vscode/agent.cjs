const path = require("node:path");
const fs = require("node:fs/promises");
const { createHash } = require("node:crypto");
const { applyPlan, propose, snapshot } = require("./builder.cjs");
const { authorize } = require("./client.cjs");
function localScript(mode, prompt) {
  if (mode !== "Agent") return;
  const match = prompt
    .trim()
    .match(
      /^(?:please )?(?:npm (?:run )?|run (?:the )?(?:npm (?:run )?)?)(build|tests?)[.!]?$/i,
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
  const goal = requestGoal(prompt);
  if (
    /^(?:do not|don't|never|explain|what|why|how|show me how|plan|suggest|describe|review|compare|teach)\b/i.test(
      goal,
    ) ||
    /\b(?:without (?:writing|creating|changing)|no (?:files|changes)|just (?:explain|show|answer)|in chat only)\b/i.test(
      goal,
    )
  )
    return "Chat";
  if (replacingProject(goal)) return "Build";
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
async function workspaceRoot(raw) {
  const root = await fs.realpath(raw);
  if (!(await fs.stat(root)).isDirectory() || path.parse(root).root === root)
    throw Error("Choose a project folder inside the drive.");
  return root;
}
function written(plan) {
  return {
    root: plan.root,
    files: plan.changes.map((f) => ({ name: f.name, digest: digest(f.after) })),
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
  return propose(connection, {
    ...options,
    history: replace ? [] : history,
    files,
    replace,
    knownPaths: [...known.keys()].slice(-30),
  });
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
  route,
  workspaceRoot,
  prepare,
  commit,
  canWrite,
  priorFiles,
  localScript,
};
