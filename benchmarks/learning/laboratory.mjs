import { setup } from "./fixture.mjs";
import { classifyFailure } from "../../apps/server/src/modules/automation/assignments.ts";
import {
  diagnose,
  correction,
  validate,
  settings,
  assess,
  restricted,
  normal,
} from "../../apps/server/src/modules/learning/diagnosis.ts";
import {
  guard,
  eligible,
  membership,
  validateExample,
} from "../../apps/server/src/modules/learning/isolation.ts";
import {
  rate,
  objective,
  strategy,
} from "../../apps/server/src/modules/learning/report.ts";
import { verify } from "../../apps/server/src/modules/evaluation/verify.ts";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const f = await setup(),
  { l, p, s, db } = f;
const rows = [],
  start = performance.now();
async function test(group, name, expected, actual) {
  const result = await verify(
    { method: "exact", expected: JSON.stringify(expected), timeoutMs: 5000 },
    JSON.stringify(actual),
  );
  const ok = result.score === 1;
  if (!ok) console.error(group, name, expected, actual);
  rows.push({ group, name, ok, expected, actual });
}
const stat = (n, bad, v = {}) => ({
  domain: "mathematics",
  capability: "percentage",
  population: "operational",
  strategy: "validated",
  quality: 1,
  severity: 3,
  failed: bad,
  passed: n - bad,
  workflows: 1,
  action: "tool improvement",
  ...v,
});
try {
  const capture = [];
  for (let i = 0; i < 40; i++) {
    const a = i + 101,
      op = ["+", "-", "*", "/", "% of"][i % 5],
      b = i % 5 === 3 ? a : i + 5;
    const ans = [a + b, a - b, a * b, 1, (a * b) / 100][i % 5],
      mode = Math.floor(i / 5);
    const expected = [
      "verified",
      "failure",
      "unknown",
      "verified",
      "failure",
      "excluded",
      "unknown",
      "verified",
    ][mode];
    const prompt = a + " " + op + " " + b,
      output = [
        String(ans),
        String(ans + 1),
        "I am unsure.",
        String(ans),
        String(ans - 1),
        "password=fixture",
        "maybe " + ans,
        String(ans),
      ][mode];
    const ids = await f.pair(
      prompt,
      output,
      mode === 4 ? "The correct answer is " + ans : undefined,
    );
    capture.push({ ids, expected, prompt });
  }
  await l.drain(160);
  for (const { ids, expected, prompt } of capture) {
    const got = await db.get(
      "SELECT outcome FROM experiences WHERE response_id=? AND population='operational'",
      [ids.response],
    );
    await test("capture", prompt, expected, got?.outcome ?? "excluded");
  }
  const prompts = [
    ["That is incorrect.", "factual"],
    ["You misunderstood me.", "intent"],
    ["I already told you this.", "context"],
    ["That calculation is wrong.", "math"],
    ["This is the correct answer.", "factual"],
    ["You missed an important requirement.", "incomplete"],
    ["You used the wrong file.", "source"],
    ["That is not what I asked.", "intent"],
    ["Remember this for next time.", "preference"],
    ["أنت غلط.", "factual"],
    ["إنت فهمتني غلط.", "intent"],
    ["أنا قلتلك قبل كده.", "context"],
    ["الحسبة دي غلط.", "math"],
    ["ده مش اللي طلبته.", "intent"],
    ["ركز في الكلام اللي قولته.", "context"],
    ["I changed my mind.", "revision"],
    ["Another version please", "implicit"],
    ["The tests failed", "technical"],
    ["Wrong format", "format"],
    ["Hello", ""],
  ];
  for (const [x, y] of prompts) await test("correction", x, y, correction(x));
  for (const [q, a, b, correct] of [
    ["10% of 50", "8", "5", true],
    ["4 * 11", "45", "44", true],
    ["3 / 4", "4", ".75", null],
    ["87 - 18", "70", "69", true],
    ["احسب ٧ + ٤", "10", "١١", true],
    ["95 + 9", "104", "103", false],
    ["99 / 3", "33", "32", false],
    ["6 * 7", "42", "41", false],
    ["3 - 4", "-1", "1", false],
    ["15% of 500", "75", "80", false],
    ["2 + 2", "4", "4.00000001", false],
    ["4 / 0", "4", "0", null],
    ["2 +", "5", "2", null],
    ["USD 150", "15", "5", null],
    ["120% of 50", "80", "60", true],
  ]) {
    await test(
      "correction",
      q,
      correct === null
        ? "pending validation"
        : correct
          ? "independently verified"
          : "incorrect",
      validate(q, a, "The correct answer is " + b).status,
    );
  }
  const faultCases = {
    infrastructure: [
      "memory exhaustion",
      "model loading failure",
      "missing runtime",
      "timeout",
      "network failure",
      "disk limitation",
      "database failure",
      "worker exit",
    ],
    retrieval: [
      "wrong document",
      "missing relevant document",
      "extraction",
      "citation",
      "footnote",
    ],
    memory: ["missing memory", "stale memory", "irrelevant memory"],
    "tool use": ["unavailable tool", "tool selection", "tool execution"],
    "model routing": ["context capacity", "wrong model"],
    mathematics: ["arithmetic", "percentage change", "percentage-point"],
    programming: ["syntax error", "failed test", "failed build"],
    "autonomous execution": [
      "missed deadline",
      "missing deliverable",
      "missing dependency",
    ],
    knowledge: ["outdated facts", "missing knowledge", "unsupported claim"],
    language: ["dialect"],
    communication: ["format"],
  };
  const base = { domain: "analysis", outcome: "failure", method: "controlled" };
  for (const [group, cases] of Object.entries(faultCases))
    for (const fault of cases)
      await test(
        "classification",
        fault,
        group,
        diagnose({ ...base, fault }).primary,
      );
  for (const [fault, expected] of [
    ["network and citation", "infrastructure"],
    ["worker and failed test", "infrastructure"],
    ["timeout with missing knowledge", "infrastructure"],
    ["invalid evaluation with arithmetic", "reasoning"],
    ["database and tool selection", "infrastructure"],
    ["not retrieved and unsupported", "retrieval"],
    ["wrong document and reasoning", "retrieval"],
    ["wrong file with outdated data", "retrieval"],
    ["extraction and missing knowledge", "retrieval"],
    ["stale memory with reasoning", "memory"],
    ["irrelevant memory plus wrong model", "memory"],
    ["context excluded during reasoning", "model routing"],
    ["model selection with arithmetic", "model routing"],
    ["failed build and inference", "programming"],
    ["deadline and reasoning", "autonomous execution"],
    ["tool execution and unsupported", "tool use"],
    ["tool selection and percentage", "tool use"],
    ["terminology confusion", "knowledge"],
    ["inference failure", "reasoning"],
    ["not enough data", "unattributed"],
  ])
    await test("root", fault, expected, diagnose({ ...base, fault }).primary);
  for (const [fault, expected] of [
    ["verification", "reasoning strategy"],
    ["missing private information", "memory correction"],
    ["wrong model", "model routing"],
    ["context missing", "context management"],
    ["missing knowledge", "knowledge acquisition"],
    ["ocr", "knowledge retrieval"],
    ["unknown", "human review"],
    ["memory exhaustion", "infrastructure improvement"],
    ["failed test", "engineering improvement"],
    ["dialect", "targeted practice"],
  ])
    await test(
      "root",
      "route " + fault,
      expected,
      diagnose({ ...base, fault }).actions[0],
    );
  for (const [n, bad, expected] of [
    [1, 1, false],
    [2, 2, false],
    [3, 3, false],
    [4, 4, false],
    [5, 5, false],
    [6, 3, true],
    [6, 2, false],
    [6, 6, true],
    [7, 1, false],
    [7, 5, true],
    [8, 0, false],
    [8, 4, true],
    [10, 3, false],
    [10, 5, true],
    [10, 6, true],
    [12, 7, true],
    [14, 6, true],
    [20, 2, false],
    [20, 6, false],
    [20, 8, true],
    [30, 10, true],
    [40, 12, true],
    [50, 8, false],
    [50, 20, true],
    [60, 10, false],
    [80, 20, true],
    [100, 15, false],
    [100, 26, true],
    [500, 85, false],
    [500, 100, true],
  ])
    await test(
      "weakness",
      bad + "/" + n,
      expected,
      rate(stat(n, bad), p).supported,
    );
  for (const n of [6, 12, 25, 50, 100]) {
    const x = rate(stat(n, Math.ceil(n * 0.5)), p);
    await test(
      "curriculum",
      "priority " + n,
      true,
      rate(stat(n, Math.ceil(n * 0.5)), p, 1.5).score >= x.score,
    );
    await test(
      "curriculum",
      "severity " + n,
      true,
      rate({ ...x, severity: 1 }, p).score < x.score,
    );
    await test(
      "curriculum",
      "low support " + n,
      true,
      rate(stat(2, 2), p, 2).score < x.score,
    );
    await test(
      "curriculum",
      "prerequisite " + n,
      "pending evidence",
      objective({ ...x, capability: "compound percentage" }, [x]).status,
    );
    await test(
      "curriculum",
      "goal " + n,
      true,
      objective(x, [x]).target > x.passed / x.n,
    );
  }
  for (const [label, x, scope, training, synth, expected] of [
    ["personal", {}, "", true, false, true],
    ["project", {}, "a", true, false, true],
    ["synthetic", {}, "", true, true, true],
    ["no review", { review: false }, "", true, false, false],
    ["no consent", {}, "", false, false, false],
    ["no project", { project: false }, "a", true, false, false],
    ["no personal", { personal: false }, "", true, false, false],
    ["no corrections", { corrections: false }, "", true, false, false],
    ["no synthetic", { synthetic: false }, "", true, true, false],
    ["off", { enabled: false }, "", true, false, false],
    ["no chat", { conversation: false }, "", true, false, false],
    ["synthetic only", { conversation: false }, "", true, true, true],
    ["review only", { export: false }, "", true, false, true],
    ["no organization", { organization: false }, "a", true, false, true],
    ["no telemetry", { telemetry: false }, "", true, false, true],
  ])
    await test(
      "eligibility",
      label,
      expected,
      eligible({ ...p, ...x }, training, scope, synth),
    );
  for (const [allow, checked, novel, overlap] of [
    [1, 1, 1, 0],
    [0, 1, 1, 0],
    [1, 0, 1, 0],
    [1, 1, 0, 0],
    [1, 1, 1, 1],
    [0, 0, 1, 1],
    [0, 0, 0, 0],
    [0, 1, 0, 0],
    [1, 0, 0, 0],
    [1, 0, 1, 1],
  ])
    await test(
      "eligibility",
      "gates " + [allow, checked, novel, overlap].join(""),
      !!(allow && checked && novel && !overlap),
      assess(base, !!allow, !!checked, !!novel, !!overlap).trainingReady,
    );
  for (const [i, v] of [
    "password=x",
    "api_key sample",
    "session id",
    "bearer example",
    "OTP",
    "CVV",
    "passcode",
    "credit card",
    "ssn",
    "private key",
    "123-45-6789",
    "confidential document",
    "social security",
    "cookie=example",
    "financial records",
    "home address",
    "medical information",
    "passport data",
    "secret value",
    "a@b.test",
    "bank records",
    "restricted",
    "كلمة المرور",
    "salary",
    "phone number",
  ].entries())
    await test("privacy", "restricted type " + i, true, restricted(v));
  const old = { prompt: "25% of 200", response: "50" };
  for (const [i, v] of [
    "25% of 200",
    "25% OF 200",
    "25 % of 200",
    "25% of 200?",
    "25%  of 200",
    " 25% of 200 ",
    "٢٥% of ٢٠٠",
    "25% of 200.",
    "25% of 200!",
    "25% Of 200",
    "50% of 200",
    "25% of 250",
    "25 / 200",
    "25 + 200",
    "25 - 200",
    "25 * 200",
    "200% of 25",
    "25% of 20",
    "25% of 202",
    "215% of 200",
  ].entries())
    await test(
      "duplicate",
      "pair " + i,
      i < 10,
      membership({ ...old, prompt: v }, [old]) !== "distinct",
    );
  const pack = [
    {
      id: "fixture-final",
      partition: "protected",
      provenance: "atlas",
      prompt: "Compute the exact fare for eleven silver ferry passengers",
      context: "Only fictional tickets in this trial",
      expected: "eleven example tickets",
    },
    {
      id: "fixture-val",
      partition: "validation",
      prompt: "Convert 41 green hours into silver days",
      expected: "fictional transformation",
      provenance: "pond",
      context: "",
    },
  ];
  const g = guard(pack);
  for (const [i, x] of [
    pack[0].prompt,
    pack[1].prompt,
    pack[0].context,
    pack[0].expected,
    pack[1].expected,
    "Calculate the exact fare for eleven silver ferry passengers",
    "Please compute the exact fare for eleven silver ferry passengers",
    "Compute exact fare for eleven silver ferry passengers",
    "convert 25 green hours into silver days",
    "Determine exact fare for eleven silver ferry passengers",
    "Convert 41 green hours into silver days!",
    "Compute the exact fare for eleven silver ferry passengers today",
    "Translate Cantonese into French",
    "21 + 65",
    "What is a currency",
    "Write a sonnet",
    "Different fictional question",
    "Analyze the bus timetable",
    "Silver spoons",
    "Egyptian Arabic",
  ].entries())
    await test("contamination", "overlap " + i, i < 12, !!g.check(x));
  for (const [n, bad, pass] of [
    [1, 0, false],
    [2, 0, false],
    [4, 0, false],
    [5, 0, false],
    [6, 0, true],
    [6, 1, false],
    [10, 0, true],
    [10, 1, false],
    [20, 1, true],
    [20, 4, false],
    [50, 0, true],
    [50, 5, true],
    [50, 6, false],
    [100, 0, true],
    [100, 20, false],
  ])
    await test(
      "strategy",
      bad + "/" + n,
      pass,
      strategy(rate(stat(n, bad), p), p),
    );
  const summary = {};
  for (const group of new Set(rows.map((r) => r.group))) {
    const a = rows.filter((r) => r.group === group),
      ok = a.filter((x) => x.ok).length;
    const binary = a.every((x) => typeof x.expected === "boolean"),
      tp = a.filter((x) => x.expected && x.actual).length;
    summary[group] = {
      n: a.length,
      ok,
      accuracy: ok / a.length,
      ...(binary
        ? {
            tp,
            fp: a.filter((x) => !x.expected && x.actual).length,
            fn: a.filter((x) => x.expected && !x.actual).length,
          }
        : {}),
    };
  }
  const report = {
    total: rows.length,
    passed: rows.filter((x) => x.ok).length,
    ms: performance.now() - start,
    summary,
    rows,
  };
  console.log(summary);
  writeFileSync(
    "benchmarks/results/learning-lab.json",
    JSON.stringify(report, null, 2),
  );
  assert.equal(rows.length, 300);
  assert.equal(report.passed, 300);
} finally {
  await f.env.cleanup();
}
