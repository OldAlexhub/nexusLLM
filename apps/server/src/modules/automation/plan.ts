import { createHash } from "node:crypto";
import { z } from "zod";
import { classify } from "../orchestration/classify";
import type { Policy } from "../orchestration/policy";
import { understand } from "../reasoning/assignment";
import { validatePlan } from "../reasoning/graph";
import { AppError } from "../shared";
import { clock, timezone, schedule } from "./schedule";
export const digest = (x: string | Buffer) =>
  createHash("sha256").update(x).digest("hex");
const key = z.string().trim().min(1).max(160);
const int = (min: number, max: number, n: number) =>
  z.number().int().min(min).max(max).default(n);
export const tools = [
  "memory",
  "calculate",
  "read",
  "analysis",
  "science",
  "ocr",
  "contracts",
  "repository",
  "baseline",
  "repair",
  "tests",
  "research",
  "knowledge",
  "database",
  "specialist",
  "model",
  "report",
  "export",
  "qa",
  "client",
  "outbox",
  "information",
] as const;
export type Tool = (typeof tools)[number];
const tool = z.enum(tools),
  level = z.number().int().min(0).max(4);
export const rules = z
  .object({
    level: level.default(4),
    limits: z.partialRecord(tool, level).default({}),
    zone: timezone.default("America/New_York"),
    concurrency: int(1, 3, 2),
    parallel: int(1, 3, 2),
    cpu: int(1, 100, 95),
    ramMB: int(64, 131072, 8192),
    gpu: int(0, 100, 100),
    vramMB: int(0, 131072, 32768),
    diskMB: int(0, 40960, 512),
    keepDays: int(1, 3650, 90),
    night: z
      .object({
        start: clock.default("22:00"),
        end: clock.default("07:00"),
        brief: clock.nullable().default("07:00"),
        projects: z.array(key).max(100).optional(),
        tools: z.array(tool).default(tools.filter((t) => t !== "research")),
        cpu: int(1, 100, 75),
        ramMB: int(64, 131072, 6144),
        gpu: int(0, 100, 80),
        diskMB: int(0, 40960, 256),
        modelSeconds: int(0, 86400, 1800),
        after: z.enum(["finish", "checkpoint", "daytime"]).default("finish"),
      })
      .strict()
      .prefault({}),
  })
  .strict();
export type Rules = z.infer<typeof rules>;
export const spec = z
  .object({
    objective: z.string().trim().min(3).max(5000),
    projectId: key.optional(),
    conversationId: key.optional(),
    files: z.array(key).max(8).default([]),
    repository: key.optional(),
    entries: z.array(key).max(6).default([]),
    expression: z.string().trim().min(1).max(250).optional(),
    query: z.string().trim().min(3).max(300).optional(),
    knowledgeBaseIds: z.array(key).max(5).default([]),
    database: key.optional(),
    specialist: key.optional(),
    language: z.enum(["python", "r"]).optional(),
    ocr: z.boolean().default(false),
    model: z.boolean().default(false),
    memory: z.boolean().default(true),
    client: z.enum(["desktop", "vscode"]).optional(),
    outbox: z.boolean().default(false),
    formats: z
      .array(
        z.enum([
          "md",
          "json",
          "html",
          "pdf",
          "docx",
          "csv",
          "xlsx",
          "pptx",
          "svg",
          "zip",
        ]),
      )
      .max(10)
      .default([]),
    level: int(1, 4, 2),
    limits: z.partialRecord(tool, level).default({}),
    priority: int(1, 5, 3),
    deadline: z.number().int().positive().max(8640000000000000).optional(),
    schedule: schedule.optional(),
    overnight: z.boolean().default(false),
    draft: z.boolean().default(false),
    depends: z.array(key).max(8).default([]),
    parent: key.optional(),
    arrival: key.optional(),
    runtime: int(1, 604800, 14400),
    timeout: int(1, 1800, 180),
    retries: int(0, 3, 2),
    operations: int(1, 128, 64),
    checkpoint: int(1, 300, 15),
    quotaMB: int(0, 512, 64),
  })
  .strict();
export type Spec = z.infer<typeof spec>;
export type Output = {
  text: string;
  check: string;
  rows?: (string | number)[][];
  source?: string;
  code?: string;
  path?: string;
  model?: string;
  memory?: string[];
  limitations?: string[];
  references?: string[];
};
export type Node = {
  id: string;
  tool: Tool;
  role: string;
  depends: string[];
  objective: string;
  check: string;
  expected: string;
  timeoutMs: number;
  budget: number;
  retries: number;
  environment: string;
  key: string;
  input: string;
  state: "pending" | "running" | "verified" | "failed";
  tries: number;
  result?: Output;
  ms?: number;
  artifacts?: string[];
  error?: string;
};
export type Approval = {
  action: string;
  target: string;
  reason: string;
  input: string;
  effect: string;
  hash: string;
  expires: number;
  by?: string;
  status: "pending" | "approved" | "rejected" | "revoked" | "used";
};
export type State = {
  spec: Spec;
  original: string;
  revision: number;
  nodes: Node[];
  category: string;
  criteria: string[];
  started?: number;
  ended?: number;
  used: number;
  modelMs: number;
  inflightSince?: number;
  attempts: number;
  stage: string;
  failure?: string;
  issue?: string;
  outcome?: string;
  approvals: Record<string, Approval>;
  versions: Record<string, string>;
  risk?: string;
  estimate?: string;
  pair?: { hash: string; expires: number };
  remote?: { hash: string; expires: number };
  feedback?: string;
  remaining?: string[];
  lastWindow?: string;
  peakMB?: number;
};
export type Task = {
  id: string;
  tenant_id: string;
  user_id: string;
  project_id: string | null;
  conversation_id: string | null;
  series_id: string | null;
  slot: number | null;
  status: string;
  priority: number;
  next_at: number | null;
  deadline: number | null;
  job_id: string | null;
  created_at: number;
  updated_at: number;
  data: State;
};
export const terminal = [
  "completed",
  "failed",
  "cancelled",
  "expired",
  "partially completed",
  "archived",
];
const active = [
  "queued",
  "planning",
  "ready",
  "running",
  "verifying",
  "retrying",
  "recovering",
  "waiting for dependencies",
  "waiting for resources",
  "waiting for client",
  "waiting for information",
  "waiting for approval",
];
export function transition(t: Task, to: string) {
  const from = t.status;
  if (from === to) return;
  const allowed =
    from === "archived"
      ? []
      : terminal.includes(from)
        ? [
            "archived",
            ...(["failed", "partially completed", "expired"].includes(from)
              ? ["queued"]
              : []),
          ]
        : from === "paused" || from === "draft"
          ? ["queued", "cancelled", "expired", "paused"]
          : active.includes(from)
            ? [...active, ...terminal.slice(0, -1), "paused"]
            : [];
  if (
    !allowed.includes(to) ||
    (to === "completed" &&
      (!t.data.nodes.length ||
        t.data.nodes.some((n) => n.state !== "verified")))
  )
    throw AppError.conflict(
      "Invalid assignment transition from " + from + " to " + to,
    );
  t.status = to;
}
export function effective(rules: Rules[], s: Spec, tool?: Tool) {
  return Math.min(
    s.level,
    ...rules.map((r) => r.level),
    ...(tool
      ? [s.limits[tool] ?? 4, ...rules.map((r) => r.limits[tool] ?? 4)]
      : []),
  );
}
export function graph(
  s: Spec,
  policy: Policy,
  versions: Record<string, string>,
  old: Node[] = [],
) {
  const q = s.objective,
    c = classify(q),
    a = understand(q, c, policy, [], s.files);
  const nodes: Node[] = [];
  const add = (
    tool: Tool,
    role: string,
    objective: string,
    depends: string[],
    check: string,
    input = "",
    id: string = tool,
  ) => {
    const key = digest(
      JSON.stringify([
        id,
        input,
        versions[input],
        depends.map((k) => nodes.find((n) => n.id === k)?.key),
      ]),
    );
    const saved = old.find(
      (n) =>
        n.key === key &&
        n.state === "verified" &&
        ![
          "outbox",
          "client",
          "qa",
          "research",
          "memory",
          "model",
          "specialist",
          "knowledge",
          "database",
        ].includes(tool),
    );
    nodes.push(
      saved ?? {
        id,
        tool,
        role,
        objective,
        expected: objective,
        check,
        depends,
        input,
        key,
        state: "pending",
        tries: 0,
        environment: tool === "client" ? s.client! : "server",
        budget: ["model", "specialist"].includes(tool) ? 16 : 1,
        timeoutMs: 1000 * s.timeout,
        retries: s.retries,
      },
    );
    return id;
  };
  const info = (reason: string) =>
    add(
      "information",
      "Coordinator",
      reason,
      [],
      "Owner supplies the missing scope",
      reason,
      "scope-" + nodes.length,
    );
  if (s.memory)
    add(
      "memory",
      "Memory",
      "Apply authorized report preferences",
      [],
      "Recheck memory scope",
      q,
    );
  const expr =
    s.expression ??
    q
      .replace(/\b\d{4}-\d\d(?:-\d\d)?\b/g, "")
      .replace(/[٠-٩]/g, (x) => String(x.charCodeAt(0) - 1632))
      .match(
        /(?:^|[^\w])(\d+(?:\.\d+)?(?:\s*[+*/-]\s*\d+(?:\.\d+)?)+)(?!\w)/,
      )?.[1];
  if (expr)
    add(
      "calculate",
      "Data science",
      "Calculate " + expr,
      [],
      "Independent numeric parser",
      expr,
    );
  if (
    !s.expression &&
    (q.match(/\d+(?:\.\d+)?\s*[+*/]\s*\d+(?:\.\d+)?/g)?.length ?? 0) > 1
  )
    info(
      "Provide a single combined expression or split independent calculations into separate assignments.",
    );
  const docs = s.files.map((f, i) =>
    add(
      "read",
      "Documents",
      "Inspect input " + (i + 1),
      [],
      "Owned attachment and SHA-256",
      f,
      "input-" + i,
    ),
  );
  if (docs.length) {
    const contracts = /contract|rate schedule|amendment|عقد/i.test(q);
    const ocr = s.ocr || /\bocr\b|scanned/i.test(q);
    if (ocr)
      add(
        "ocr",
        "Documents",
        "Extract local OCR text",
        docs,
        "Non-empty OCR and document coverage",
      );
    if (contracts || !ocr)
      add(
        contracts ? "contracts" : "analysis",
        contracts ? "Documents" : "Data science",
        contracts
          ? "Reconcile rates and amendments"
          : "Validate and analyze inputs",
        ocr ? [...docs, "ocr"] : docs,
        "Reconcile against source rows",
        q,
      );
    const language =
      s.language ??
      (/\bpython\b/i.test(q)
        ? "python"
        : /\b(?:in|using) R\b/.test(q)
          ? "r"
          : undefined);
    if (language)
      add(
        "science",
        "Data science",
        "Cross-check the dataset in " + language,
        docs,
        "Verify dimensions independently",
        language,
      );
  } else if (s.arrival) info("Waiting for " + s.arrival);
  else if (
    /\b(dataset|attached|contracts?|spreadsheet|transit|documents?)\b/i.test(
      q,
    ) &&
    !s.database &&
    !expr
  )
    info("Which conversation files should I use?");
  if (s.repository) {
    add(
      "repository",
      "Engineering",
      "Inspect isolated snapshot",
      [],
      "Revision and file hashes",
      s.repository,
    );
    if (
      /\bbranch\b|add tests/i.test(q) ||
      (!s.model && /implement|refactor|new feature/i.test(q))
    )
      info(
        "Specify a supported correction to test. New feature generation and branch creation require Coding Workspace.",
      );
    if (!/review only|do not modify|read.only/i.test(q)) {
      add(
        "baseline",
        "Engineering",
        "Run baseline tests",
        ["repository"],
        "QuickJS assertions",
        JSON.stringify(s.entries),
      );
      add(
        "repair",
        "Engineering",
        "Prepare isolated correction",
        ["baseline"],
        "Scoped source change",
        q,
      );
      add(
        "tests",
        "Verification",
        "Rerun tests and package proposed change",
        ["repair"],
        "Assertions and unchanged baseline sources",
      );
    }
  } else if (/fix (?:the )?(?:code|tests|bug)|repository|unit tests/i.test(q))
    info("Select a saved repository snapshot and its test entry.");
  if (s.query)
    add(
      "research",
      "Research",
      "Collect and compare public evidence",
      [],
      "Deduplicate and cite fetched sources",
      s.query,
    );
  else if (/\b(research|search the web|online)\b/i.test(q))
    info("What exact public search query may I send?");
  if (s.knowledgeBaseIds.length)
    add(
      "knowledge",
      "Research",
      "Search selected knowledge bases",
      [],
      "Source references",
      q,
    );
  if (s.specialist)
    add(
      "specialist",
      "Specialist",
      "Consult the selected specialist",
      [],
      "Review as unverified advice",
      s.specialist,
    );
  if (s.database)
    add(
      "database",
      "Data science",
      "Run approved lookup",
      [],
      "Read-only configured query",
      s.database,
    );
  if (s.client)
    add(
      "client",
      "Engineering",
      "Receive authorized workspace manifest",
      [],
      "One-time paired inventory",
      s.client,
    );
  if (
    /\b(deploy|publish|delete|merge|pay|send|email|purchase)\b/i.test(
      q
        .replace(
          /\b(?:draft|write|compose|prepare) (?:an? )?email\b/gi,
          "draft",
        )
        .replace(
          /(?:do not|never|don't) (?:deploy|publish|delete|merge|pay|send|email|purchase)/gi,
          "",
        ),
    )
  )
    info(
      "External actions are unavailable here. Amend the scope to a draft for manual review.",
    );
  if (
    /\b(?:forecast|predict|regression|optimize|optimise)\b/i.test(q) &&
    !docs.length
  )
    info("Provide a suitable dataset for the requested analysis.");
  if (
    !nodes.some((n) => n.tool !== "memory") &&
    (!s.model ||
      !/\b(draft|write|outline|plan|suggest|recommend|summarize|compose)\b|اكتب|خطة/i.test(
        q,
      ))
  )
    info("Choose an input, calculation, or local model draft to work on.");
  const ready = () =>
    nodes
      .filter((n) => !["information", "client", "outbox"].includes(n.tool))
      .map((n) => n.id);
  if (s.model && !s.repository)
    add(
      "model",
      "Coordinator",
      "Choose a report structure and draft a recommendation",
      ready(),
      "Constrained local output with numeric guard",
      q,
    );
  add(
    "report",
    "Writing",
    "Prepare evidence report",
    ready().some((id) => id !== "memory") ? ready() : nodes.map((n) => n.id),
    "Trace findings to results",
    q,
  );
  const formats = new Set<string>(["md", ...s.formats]);
  for (const [f, re] of Object.entries({
    xlsx: /spreadsheet|excel|xlsx/i,
    svg: /chart|visualiz/i,
    docx: /docx/i,
    pdf: /\bpdf\b/i,
    pptx: /presentation|powerpoint|pptx/i,
    csv: /\bcsv export\b/i,
    html: /\bhtml\b/i,
    json: /\bjson\b/i,
    zip: /\bzip\b/i,
  }))
    if (re.test(q)) formats.add(f);
  for (const f of formats)
    add(
      "export",
      "Reporting",
      "Generate " + f.toUpperCase(),
      ["report"],
      "Reopen and inspect " + f,
      f,
      "export-" + f,
    );
  if (s.outbox)
    add(
      "outbox",
      "Coordinator",
      "Record report in private local outbox",
      ["report"],
      "Reconcile durable receipt",
      "local",
    );
  add(
    "qa",
    "Quality assurance",
    "Inspect all requirements",
    nodes.map((n) => n.id),
    "Check all artifacts and evidence",
    q,
  );
  // Reuse only an unbroken chain of verified prerequisites.
  for (const n of nodes)
    if (
      n.depends.some(
        (d) => nodes.find((p) => p.id === d)?.state !== "verified",
      ) &&
      n.state === "verified"
    ) {
      n.state = "pending";
      n.tries = 0;
      delete n.result;
      delete n.artifacts;
    }
  validatePlan(nodes);
  return {
    nodes,
    criteria: Array.from(
      new Set([
        ...a.criteria,
        ...nodes
          .filter((n) => ["export", "tests", "client"].includes(n.tool))
          .map((n) => n.objective),
      ]),
    ),
    category: c.category,
  };
}
