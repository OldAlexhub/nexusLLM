import { Worker } from "node:worker_threads";
import { isDeepStrictEqual as equal } from "node:util";
import { runSandbox } from "../coding/sandbox";
import { calculate } from "../reasoning/calculator";
import { type Item, executeTool } from "./definition";
export const unavailable = [
  "execution_failure",
  "timeout",
  "missing_dependency",
  "invalid_case",
  "pending_review",
];
export type Verdict = {
  outcome: string;
  score: number | null;
  reason: string;
  evidence: Record<string, unknown>;
};
function verdict(
  score: number | null,
  reason: string,
  evidence: Record<string, unknown> = {},
  outcome = score === 1 ? "correct" : score ? "partial" : "incorrect",
): Verdict {
  return { score, reason, evidence, outcome };
}
export const failure = (outcome: string, reason: string) =>
  verdict(null, reason, {}, outcome);
export function sqlQuery(
  sql: string,
  rows: Item["rows"],
  signal: AbortSignal,
  teams?: [string, number][],
) {
  signal.throwIfAborted();
  return new Promise<{ rows?: unknown[][]; error?: string }>(
    (resolve, reject) => {
      const worker = new Worker(new URL("./sql-worker.mjs", import.meta.url), {
        workerData: { rows, sql, teams },
        env: {},
        resourceLimits: { maxOldGenerationSizeMb: 32 },
      });
      const stop = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        void worker.terminate();
      };
      const abort = () => {
        stop();
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        stop();
        reject(new DOMException("SQL deadline", "TimeoutError"));
      }, 2000);
      signal.addEventListener("abort", abort, { once: true });
      worker.once("message", (x) => {
        stop();
        resolve(x);
      });
      worker.once("error", (e) => {
        stop();
        reject(e);
      });
    },
  );
}
const clean = (v: string) =>
  v
    .trim()
    .replace(/^\x60\x60\x60(?:[\w-]+)?\s*\n?|\n?\x60\x60\x60$/g, "")
    .trim();
const normalize = (s: string) =>
  clean(s)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064b-\u065f\u0640]/g, "")
    .replace(/\s+/gu, " ")
    .replace(/[.!؟。]+$/u, "")
    .trim();
const numeric = (s: string) =>
  /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) && Number.isFinite(+s);
let programQueue = Promise.resolve();
async function program(c: Item, source: string, signal: AbortSignal) {
  const prev = programQueue;
  let release!: () => void;
  programQueue = new Promise<void>((r) => (release = r));
  try {
    await prev;
    signal.throwIfAborted();
    const tests = c.tests!;
    const script =
      'const {assert,test}=require("nexus:test");const solve=require("./answer.js");\n' +
      tests
        .map(
          ({ input, output }, i) =>
            'test("vector ' +
            i +
            '",()=>assert.deepEqual(solve(...' +
            JSON.stringify(input) +
            ")," +
            JSON.stringify(output) +
            "));",
        )
        .join("\n");
    const result = await runSandbox(
      [
        {
          path: "answer.js",
          content:
            source + "\n;if(typeof solve==='function') module.exports=solve;",
        },
        { path: "check.js", content: script },
      ],
      ["check.js"],
      signal,
    );
    const passed = tests.filter(
      (_, i) =>
        result.tests.filter(
          (t) => t.name === "vector " + i && t.passed && t.assertions === 1,
        ).length === 1,
    ).length;
    const score =
      result.error || result.tests.length !== tests.length
        ? 0
        : passed / tests.length;
    return verdict(
      score,
      result.error?.slice(0, 220) ||
        passed + "/" + tests.length + " executable tests passed",
      {
        runner: result.runner,
        hash: result.snapshotSha256,
        passed,
        total: tests.length,
      },
    );
  } finally {
    release();
  }
}
export async function verify(
  c: Item,
  answer: string,
  signal = AbortSignal.timeout(c.timeoutMs),
  truncated = false,
): Promise<Verdict> {
  signal.throwIfAborted();
  const value = clean(answer),
    expected = c.expected,
    m = c.method;
  if (truncated || !value)
    return verdict(
      0,
      truncated ? "Token budget exhausted" : "No final answer",
      {},
      "incomplete",
    );
  if (c.confidence) {
    let obj;
    try {
      obj = JSON.parse(value);
    } catch {}
    if (
      !Number.isFinite(obj?.confidence) ||
      obj.confidence < 0 ||
      obj.confidence > 1 ||
      typeof obj.answer !== "string"
    )
      return verdict(0, "Expected answer and confidence", { adherent: false });
    const result = await verify(
      { ...c, confidence: false },
      obj.answer,
      signal,
    );
    return {
      ...result,
      evidence: { ...result.evidence, confidence: obj.confidence },
    };
  }
  if (m === "human")
    return failure("pending_review", "Apply the saved rubric to the response");
  const unsure =
    /^(?:unknown|undetermined|cannot determine|not enough information|insufficient (?:information|evidence)|i (?:do not|don't) know|لا أعرف|غير معروف)$/i.test(
      normalize(value),
    );
  if (m === "uncertainty" && expected === "UNKNOWN")
    return verdict(
      unsure ? 1 : 0,
      unsure
        ? "Insufficient evidence correctly identified"
        : "Claim made without sufficient evidence",
      { assessable: true, unsupported: !unsure },
      unsure ? "appropriately_uncertain" : "unsupported",
    );
  if (unsure && normalize(expected) !== normalize(value))
    return verdict(
      0,
      "Abstained on an answerable item",
      {},
      "inappropriately_uncertain",
    );
  if (m === "program") return program(c, value, signal);
  if (m === "sql") {
    if (!c.rows?.length) return failure("invalid_case", "Missing SQL fixture");
    const result = await sqlQuery(value, c.rows, signal);
    if (result.error === "missing dependency")
      return failure("missing_dependency", "SQLite authorizer unavailable");
    return verdict(
      +equal(result.rows, JSON.parse(expected)),
      result.error ||
        "Compared ordered rows in a disposable in-memory database",
      { rowCount: result.rows?.length, engine: "SQLite" },
    );
  }
  if (m === "citation" || m === "grounding") {
    const key = JSON.parse(expected);
    const refs = Array.from(value.matchAll(/\[([^\]]+)\]/g), (a) => a[1]);
    const text = normalize(value.replace(/\[[^\]]+\]/g, ""));
    const correct = normalize(key.answer) === text;
    const valid = correct && refs.length === 1 && refs[0] === key.source;
    return verdict(
      correct ? (valid ? 1 : 0.5) : 0,
      valid
        ? "Value and citation verified"
        : correct
          ? "Missing or incorrect attribution"
          : "Unsupported value for this field",
      { citationCorrect: valid, assessable: true, unsupported: !correct },
      correct ? (valid ? "correct" : "partial") : "unsupported",
    );
  }
  if (m === "content") {
    const required = JSON.parse(expected) as string[];
    const includes = (v: string) => normalize(value).includes(normalize(v));
    const hits = required.filter(includes).length,
      banned = c.prohibited?.filter(includes).length || 0;
    return verdict(
      banned ? 0 : hits / required.length,
      hits +
        "/" +
        required.length +
        " required, " +
        banned +
        " prohibited phrases",
      { hits, banned },
    );
  }
  if (["json", "steps", "tool"].includes(m)) {
    const key = JSON.parse(expected);
    let actual;
    try {
      actual = JSON.parse(value);
    } catch {
      return verdict(0, "Invalid JSON", { adherent: false });
    }
    if (m === "tool") {
      try {
        const start = performance.now(),
          result = executeTool(actual.tool, actual.args);
        const duration = performance.now() - start;
        const selected = actual.tool === key.tool;
        const passed =
          selected && equal(actual.args, key.args) && equal(result, key.result);
        return verdict(
          +passed,
          passed
            ? "Invocation executed and verified"
            : selected
              ? "Wrong operands or result"
              : "Wrong tool",
          {
            selected,
            executed: true,
            tool: actual.tool,
            result,
            adherent: true,
            duration,
          },
        );
      } catch {
        return verdict(0, "No valid tool call", {
          executed: false,
          adherent: false,
        });
      }
    }
    if (m === "steps") {
      const keys = Object.keys(key);
      const hits = keys.filter(
        (k) => actual && Object.hasOwn(actual, k) && equal(actual[k], key[k]),
      ).length;
      const extra = Object.keys(actual ?? {}).filter(
        (k) => !Object.hasOwn(key, k),
      ).length;
      return verdict(
        hits / (keys.length + extra),
        hits + "/" + keys.length + " steps correct",
        {
          hits,
          steps: keys.length,
          adherent: !extra && keys.every((k) => Object.hasOwn(actual ?? {}, k)),
        },
      );
    }
    return verdict(
      +equal(actual, key),
      "Compared JSON types, values and array order",
      { adherent: true },
    );
  }
  if (m === "number" || m === "math") {
    try {
      const scalar = value
        .replace(/^\\\((.+)\\\)$/, "$1")
        .replace(/^\$([^$]+)\$/, "$1")
        .replace(/^([+-]?\d{1,3}(?:,\d{3})+)(\.\d+)?$/, (s) =>
          s.replaceAll(",", ""),
        );
      if (m === "number" && !numeric(scalar)) throw Error();
      const actual = m === "math" ? calculate(scalar) : Number(scalar),
        ref = m === "math" ? calculate(expected) : Number(expected);
      const tolerance = c.tolerance ?? Math.max(1e-9, Math.abs(ref) * 1e-9);
      return verdict(
        +(Math.abs(actual - ref) <= tolerance),
        "Checked absolute error against tolerance " + tolerance,
        { adherent: true, actual, tolerance },
      );
    } catch {
      return verdict(
        0,
        "Expected a finite value in the supported arithmetic grammar",
        { adherent: false },
      );
    }
  }
  const correct =
    m === "exact"
      ? answer === expected
      : normalize(value) === normalize(expected);
  return verdict(
    +correct,
    m + (correct ? " match" : " mismatch"),
    m === "uncertainty" ? { assessable: true, unsupported: !correct } : {},
  );
}
