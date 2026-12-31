import type { Exercise } from "./labs";
import { sqlQuery } from "../evaluation/verify";
import { runSandbox } from "../coding/sandbox";
import { runScience } from "../skills/science";
import type { StudioRuntimes } from "../skills/studio-runtime";
import { normal } from "../learning/diagnosis";
import { calculate } from "../reasoning/calculator";
export const verifier = "independent-v1";
const clean = (s: string) =>
  s
    .trim()
    .replace(/^\x60\x60\x60\w*\s*|\s*\x60\x60\x60$/g, "")
    .trim();
const near = (a: string, b: string) =>
  /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(a) &&
  Math.abs(Number(a) - Number(b)) <= 1e-6;
const same = (a: string, b: string) =>
  normal(a).replace(/\s*,\s*/g, ",") === normal(b);
export type Runtime = { runtime: StudioRuntimes; signal: AbortSignal };
async function science(env: Runtime, e: Exercise, py: string, r: string) {
  const res = await runScience(
    env.runtime,
    {
      language: e.language === "r" ? "r" : "python",
      code: e.language === "r" ? r : py,
      csv: "value\n" + (e.values ?? e.inputs!).join("\n") + "\n",
    },
    env.signal,
    { timeoutMs: 30000 },
  );
  if (!res.ok) throw Error("Isolated worker could not evaluate the exercise");
  return res.output.trim().split(/\s+/).map(Number);
}
async function program(env: Runtime, e: Exercise, expr: string) {
  // No identifiers other than x, calls, powers, strings, attributes or statements.
  if (
    expr.length > 90 ||
    !/^(?:x|\d{1,5})(?:\s*[+*-]\s*(?:x|\d{1,5})){0,7}$/.test(expr)
  )
    return 0;
  const inputs = e.inputs!,
    expected = JSON.parse(e.oracle) as number[];
  if (["javascript", "typescript"].includes(e.language)) {
    const script =
      'const {assert,test}=require("nexus:test");\n' +
      inputs
        .map(
          (x, i) =>
            'test("v' +
            i +
            '",()=>{const x=' +
            x +
            ";assert.deepEqual(" +
            expr +
            "," +
            expected[i] +
            ")});",
        )
        .join("\n");
    const res = await runSandbox(
      [{ path: "vectors.js", content: script }],
      ["vectors.js"],
      env.signal,
    );
    if (res.error) throw Error("QuickJS tests unavailable");
    return (
      res.tests.filter((t) => t.passed && t.assertions === 1).length /
      inputs.length
    );
  }
  const result = await science(
    env,
    e,
    "for x in [" + inputs + "]: print(" + expr + ")",
    "for(x in c(" + inputs + ")) cat(" + expr + ",'\\n')",
  );
  if (result.length !== expected.length) throw Error("Incomplete test output");
  return expected.filter((v, i) => v === result[i]).length / expected.length;
}
async function query(env: Runtime, e: Exercise, sql: string) {
  if (!/\bjoin\b/i.test(sql)) return 0;
  let passes = 0;
  for (const step of [0, 3]) {
    const rows = e.rows!.map(([i, k, v]) => [i!, k ? "B" : "A", v! + step]);
    const teams: [string, number][] = [
      ["A", e.inputs![0]! + step],
      ["B", e.inputs![1]!],
    ];
    if (step) rows.push([(e.seed % 599) + 5, "A", 15], [e.seed % 599, "B", 25]);
    const expected = step
      ? rows
          .filter(
            ([i]) =>
              Number(i) >=
                (e.seed % 599) +
                  1 +
                  (e.level >= 3 ? ((e.seed % 11) + 1) % 3 : 0) &&
              Number(i) <= (e.seed % 599) + 4,
          )
          .reduce(
            (s, [, k, v]) => s + Number(v) * teams[k === "A" ? 0 : 1]![1],
            0,
          )
      : Number(e.oracle);
    const result = await sqlQuery(sql, rows, env.signal, teams);
    if (
      result.rows?.length === 1 &&
      result.rows[0]?.length === 1 &&
      result.rows[0][0] === expected
    )
      passes++;
  }
  return passes / 2;
}
export async function validate(e: Exercise, env: Runtime) {
  if (e.subjective) return false;
  if (!e.key || !e.prompt) return false;
  if (e.source)
    return (
      e.source.passage.includes(e.source.term) &&
      e.source.passage.includes(e.key) &&
      e.key === e.oracle
    );
  if (e.lab === "programming") return (await program(env, e, e.key)) === 1;
  if (e.lab === "sql") return (await query(env, e, e.key)) === 1;
  if (e.lab === "statistics") {
    const v = e.values!,
      op = e.family;
    const result = await science(
      env,
      e,
      "import statistics\nprint(statistics." + op + "([" + v + "]))",
      "options(digits=15)\ncat(" + op + "(c(" + v + ")))",
    );
    return result.length === 1 && near(e.key, String(result[0]));
  }
  return e.formula ? near(e.key, e.oracle) : e.key === e.oracle;
}
export type Grade = {
  outcome: string;
  score: number | null;
  verified: boolean;
  method: string;
  version: string;
  feedback: string;
};
export async function grade(
  e: Exercise,
  answer: string,
  env: Runtime,
): Promise<Grade> {
  const result = (outcome: string, score: number | null, feedback: string) => ({
    outcome,
    score,
    feedback,
    verified: score !== null,
    method: e.method,
    version: verifier,
  });
  if (e.subjective)
    return result(
      "pending human review",
      null,
      "A qualified reviewer must assess meaning and tone.",
    );
  if (!(await validate(e, env)))
    return result(
      "invalid exercise",
      null,
      "Reference rejected by the independent check.",
    );
  const a = clean(answer);
  if (!a) return result("incomplete", 0, "Missing submission");
  let score: number;
  if (e.source && same(a, e.source.passage))
    return result(
      "format mismatch",
      0,
      "Copied the full sentence. The requested answer is the definition alone.",
    );
  if (e.source) score = Number(same(a, e.oracle));
  else if (e.lab === "programming") score = await program(env, e, a);
  else if (e.lab === "sql") score = await query(env, e, a);
  else if (e.formula || e.values) {
    let equivalent = false;
    if (/^[\d. ()+*/-]{1,70}$/.test(a))
      try {
        equivalent = near(String(calculate(a)), e.key);
      } catch {}
    score = Number(near(a, e.key) || equivalent);
  } else {
    const got = normal(a).split(/\s*,\s*/),
      fields = e.key.split(",");
    score =
      got.length !== fields.length
        ? 0
        : fields.filter((x, i) => same(got[i]!, x)).length / fields.length;
  }
  if (
    score === 0 &&
    (e.formula || e.values) &&
    /(?:\bis|\bequals|=)\s*[+-]?\d+(?:\.\d+)?\.?$/i.test(a) &&
    near(a.match(/([+-]?\d+(?:\.\d+)?)\.?$/)![1]!, e.key)
  )
    return result(
      "format mismatch",
      0,
      "Correct final value, but the submission was not one number.",
    );
  return result(
    score === 1 ? "correct" : score ? "partially correct" : "incorrect",
    score,
    score === 1
      ? "All checks passed"
      : e.method + " failed. " + e.hint + " Checked correction • " + e.key,
  );
}
