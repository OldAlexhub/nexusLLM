import { z } from "zod";
import { createHash } from "node:crypto";
import { calculate } from "../reasoning/calculator";
import { AppError } from "../shared";
export const levels = [
  "beginner",
  "intermediate",
  "advanced",
  "expert",
] as const;
export const partitions = ["development", "validation", "protected"] as const;
export const methods = [
  "exact",
  "normalized",
  "number",
  "math",
  "json",
  "content",
  "program",
  "sql",
  "citation",
  "grounding",
  "tool",
  "steps",
  "human",
  "uncertainty",
] as const;
const atom = z.string().trim().min(1).max(120);
const label = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const scalar = z.union([
  z.string().max(500),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);
const row = z.array(scalar).min(1).max(12);
export const definition = z
  .object({
    id: label,
    version: z.number().int().min(1).max(1e6),
    category: atom,
    subcategory: atom,
    difficulty: z.enum(levels),
    capabilities: z.array(atom).min(1).max(12),
    prompt: z.string().trim().min(1).max(6000),
    context: z.string().max(16000),
    expected: z.string().min(1).max(8000),
    method: z.enum(methods),
    scoring: z.string().min(1).max(500),
    timeoutMs: z.number().int().min(1000).max(600000),
    provenance: z.string().min(1).max(500),
    partition: z.enum(partitions),
    dependencies: z.array(atom).max(10),
    archived: z.boolean().default(false),
    tolerance: z.number().finite().min(0).optional(),
    prohibited: z.array(atom).max(32).optional(),
    tests: z
      .array(z.object({ input: row, output: scalar }))
      .min(1)
      .max(20)
      .optional(),
    rows: z.array(row).min(1).max(100).optional(),
    confidence: z.boolean().optional(),
    anchors: z
      .array(
        z
          .object({
            answer: z.string().trim().min(1).max(1000),
            score: z.enum(["0", "0.5", "1"]),
          })
          .strict(),
      )
      .min(6)
      .max(12)
      .optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    try {
      if (!c.expected.trim()) fail("Answer key is empty");
      if (
        c.anchors &&
        (c.method !== "human" ||
          new Set(c.anchors.map((a) => a.answer)).size !== c.anchors.length ||
          ["0", "0.5", "1"].some(
            (k) => c.anchors!.filter((a) => a.score === k).length < 2,
          ))
      )
        fail(
          "Human calibration needs at least two distinct anchors for each score",
        );
      if (
        c.confidence &&
        !["exact", "normalized", "number", "math", "uncertainty"].includes(
          c.method,
        )
      )
        fail("Confidence requires a scalar answer");
      if (c.method === "number" && !Number.isFinite(Number(c.expected)))
        fail("Invalid number");
      if (c.method === "math") calculate(c.expected);
      if (
        c.method === "program" &&
        c.tests &&
        new Set(c.tests.map((t) => JSON.stringify(t.input))).size !==
          c.tests.length
      )
        fail("Duplicate executable input");
      if (
        c.method === "sql" &&
        c.rows &&
        !c.rows.every(
          (r) =>
            typeof r[0] === "number" &&
            typeof r[1] === "string" &&
            typeof r[2] === "number",
        )
      )
        fail("Use [id, team, value] SQL rows");
      if (
        [
          "json",
          "steps",
          "sql",
          "tool",
          "content",
          "citation",
          "grounding",
        ].includes(c.method)
      ) {
        const e = JSON.parse(c.expected);
        if (
          c.method === "steps" &&
          (!e ||
            Array.isArray(e) ||
            typeof e !== "object" ||
            !Object.keys(e).length)
        )
          fail("Expected named steps");
        if (
          c.method === "sql" &&
          (!Array.isArray(e) ||
            !e.every((v: unknown) => row.safeParse(v).success) ||
            !c.rows?.every((v) => v.length === 3))
        )
          fail("SQL needs ordered rows and a three-column fixture");
        if (
          c.method === "content" &&
          (!Array.isArray(e) ||
            !e.length ||
            !e.every((v) => atom.safeParse(v).success))
        )
          fail("Expected required phrases");
        if (
          ["citation", "grounding"].includes(c.method) &&
          (!e ||
            typeof e.answer !== "string" ||
            !e.answer.trim() ||
            typeof e.source !== "string" ||
            !e.source ||
            !c.context
              .split("\n")
              .some(
                (line) =>
                  line.startsWith("[" + e.source + "] ") &&
                  line.includes(e.answer),
              ))
        )
          fail("Answer must appear in the cited source line");
        if (
          c.method === "tool" &&
          (!e ||
            !Object.hasOwn(operations, e.tool) ||
            !Array.isArray(e.args) ||
            JSON.stringify(executeTool(e.tool, e.args)) !==
              JSON.stringify(e.result))
        )
          fail("Invalid tool reference");
      }
      if (c.method === "program" && !c.tests?.length)
        fail("Program needs test vectors");
    } catch {
      fail("Invalid reference for " + c.method);
    }
  });
export type Item = z.infer<typeof definition>;
export const suite = z
  .array(definition)
  .min(1)
  .max(2500)
  .refine(
    (items) => new Set(items.map((i) => i.id)).size === items.length,
    "Duplicate case ID",
  );
export function digest(value: unknown) {
  return createHash("sha256")
    .update(typeof value === "string" ? value : JSON.stringify(value))
    .digest("hex");
}
export function parsePack(text: string, format: "json" | "jsonl") {
  try {
    return suite.parse(
      format === "json"
        ? JSON.parse(text)
        : text
            .split(/\r?\n/)
            .filter((l) => l.trim())
            .map((l) => JSON.parse(l)),
    );
  } catch (e) {
    throw AppError.invalid(
      e instanceof z.ZodError
        ? "Invalid suite: " +
            e.issues
              .slice(0, 3)
              .map((i) => i.path.join(".") + " " + i.message)
              .join(", ")
        : "Invalid JSON data",
    );
  }
}
const operations: Record<string, (xs: number[]) => number> = {
  sum: (a) => a.reduce((s, x) => s + x, 0),
  difference: ([a, b]) => a! - b!,
  product: (a) => a.reduce((p, x) => p * x, 1),
  maximum: (a) => Math.max(...a),
  minimum: (a) => Math.min(...a),
  average: (a) => a.reduce((s, x) => s + x, 0) / a.length,
  range: (a) => Math.max(...a) - Math.min(...a),
  median: (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!,
  remainder: ([a, b]) => a! % b!,
  batches: ([a, b]) => Math.ceil(a! / b!),
  percent: ([a, b]) => (a! * b!) / 100,
  afterDiscount: ([a, b]) => (a! * (100 - b!)) / 100,
  weighted: ([a, b, c, d]) => (a! * b! + c! * d!) / (b! + d!),
  elapsed: ([a, b]) => (b! - a! + 1440) % 1440,
  net: ([a, b, c]) => a! + b! - c!,
  convertMinutes: ([h, m]) => 60 * h! + m!,
  breakEven: ([f, p, c]) => Math.ceil(f! / (p! - c!)),
  distance: ([x, y, u, v]) => Math.abs(x! - u!) + Math.abs(y! - v!),
  overtime: ([a, b, c]) => Math.max(0, a! + b! - c!),
  reserve: ([a, b, c]) => Math.ceil((a! * (100 + b!)) / (100 * c!)),
};
export const tools = Object.keys(operations);
export function executeTool(tool: string, args: number[]) {
  if (
    !Object.hasOwn(operations, tool) ||
    !Array.isArray(args) ||
    !args.length ||
    args.length > 20 ||
    !args.every((x) => Number.isFinite(x) && Math.abs(x) < 1e8)
  )
    throw Error("Invalid tool invocation");
  const result = operations[tool]!(args);
  if (!Number.isFinite(result)) throw Error("Invalid arguments");
  return result;
}
