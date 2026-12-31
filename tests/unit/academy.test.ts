import { expect, it, describe } from "vitest";
import {
  settings,
  hash,
} from "../../apps/server/src/modules/learning/diagnosis";
import { guard } from "../../apps/server/src/modules/learning/isolation";
import {
  generate,
  labs,
  fingerprint,
} from "../../apps/server/src/modules/academy/labs";
import {
  spec,
  plan,
  adapt,
  reviewAt,
  progress,
  day,
  nextMode,
  type Mark,
} from "../../apps/server/src/modules/academy/plan";
import {
  validate,
  grade,
  type Runtime,
} from "../../apps/server/src/modules/academy/grade";
import {
  extract,
  reconcile,
  screen,
} from "../../apps/server/src/modules/academy/reading";
import {
  admission,
  reload,
  select,
  type Attempt,
} from "../../apps/server/src/modules/academy/factory";
import { prompt } from "../../apps/server/src/modules/academy/session";
import { rules } from "../../apps/server/src/modules/automation/plan";
import { pressure } from "../../apps/server/src/modules/automation/resources";
const seq = (n: number) => Array.from({ length: n }, (_, i) => i);
const policy = settings.parse({ enabled: true, synthetic: true, budget: 120 });
const s = spec.parse({
  request: "Study math",
  minimum: 4,
  accuracy: 0.8,
  target: 5,
});
const env = { signal: AbortSignal.timeout(30000) } as Runtime;
const mark = (score: number | null, level = 3): Mark => ({
  score,
  mode: "closed",
  level,
  ms: 17,
});
const gate = guard([]);
const domains = [
  "mathematics",
  "business",
  "documents",
  "logic",
  "transportation",
  "tools",
  "arabic",
] as const;
const topics = [
  "percentages",
  "advanced Python",
  "علم البيانات",
  "SQL",
  "contracts",
  "اللهجة المصرية",
  "reasoning",
  "business",
  "transportation",
  "tool use",
];
describe("curriculum", () => {
  for (const [i, l] of labs.entries()) {
    it("plans " + l + " with prerequisites", () => {
      const p = plan(spec.parse({ request: "Study " + topics[i] }), policy);
      expect(p.lab).toBe(l);
      expect(p.modules[1]!.depends).toBe(p.foundation);
    });
    it("refuses excluded " + l, () =>
      expect(() =>
        plan(
          { ...s, kind: "proactive", allowed: [l] },
          { ...policy, exclude: [l] },
        ),
      ).toThrow(),
    );
    it("prioritizes underrepresented " + l, () => {
      const other = labs[(i + 1) % 10]!;
      const p = plan(
        { ...s, kind: "proactive", allowed: [other, l] },
        policy,
        [],
        { [other]: i + 1 },
        [l],
      );
      expect(p.lab).toBe(l);
      expect(p.level).toBe(s.target);
    });
  }
});
const terms = [
  "Arrival",
  "Deadline",
  "Model",
  "الرحلة",
  "Route",
  "Reserve",
  "Graph",
  "Payload",
  "Data",
  "Value",
];
for (const [i, term] of terms.entries()) {
  const title = "Chapter " + (i + 1),
    def = "unit " + (40 + i);
  const body =
    title +
    "\n" +
    term +
    (i % 2 ? " means " : ": ") +
    def +
    ".\nExample 1\nExcept Sundays\nx = " +
    i +
    "\nRequires algebra";
  const chapters = extract(body, "book");
  it("acquisition • parse " + term, () =>
    expect(chapters[0]?.concepts[0]).toMatchObject({
      term,
      definition: def,
      chapter: title,
    }),
  );
  it("acquisition • annotate " + term, () =>
    expect(chapters[0]).toMatchObject({
      examples: ["Example 1"],
      exceptions: ["Except Sundays"],
      formulas: ["x = " + i],
      prerequisites: ["Requires algebra"],
    }),
  );
  it("acquisition • grounded " + term, async () => {
    const e = generate(
      "documents",
      i,
      1,
      "guided",
      "python",
      chapters[0]!.concepts[0],
    );
    expect(await validate(e, env)).toBe(true);
    expect((await grade(e, def, env)).score).toBe(1);
  });
  it("source • dispute " + term, () =>
    expect(
      reconcile([
        { id: "A", chapters },
        { id: "B", chapters: extract(body.replace(def, "another"), "B") },
      ])[0]?.status,
    ).toBe("disputed"),
  );
  it("source • corroborate " + term, () =>
    expect(
      reconcile([
        { id: "A", chapters },
        { id: "B", chapters },
      ])[0]?.status,
    ).toContain("consistent"),
  );
  it("source • duplicate is not corroboration " + term, () =>
    expect(
      reconcile([
        { id: "A", chapters },
        { id: "A", chapters },
      ])[0]?.status,
    ).toBe("single source"),
  );
}
for (const lab of labs)
  for (const level of [1, 2, 4, 6]) {
    it("generation • " + lab + " L" + level, () => {
      const e = generate(lab, 319 + level, level, "closed");
      expect(e.key).toBeTruthy();
      expect(e).toEqual(generate(lab, 319 + level, level, "closed"));
      expect(prompt(e).query).toBe(e.prompt);
      expect(fingerprint(generate(lab, 812 + level, level, "closed"))).not.toBe(
        fingerprint(e),
      );
    });
  }
for (const i of seq(40)) {
  const e = generate(domains[i % 7]!, i * 19 + 5, (i % 6) + 1, "closed");
  it("independent grading • " + e.family + " " + i, async () => {
    expect((await grade(e, e.key, env)).score).toBe(1);
    expect((await grade(e, "wrong", env)).score).toBe(0);
    expect((await grade({ ...e, key: e.key + "!" }, e.key, env)).outcome).toBe(
      "invalid exercise",
    );
  });
}
for (const n of seq(5))
  for (const level of [1, 2, 3, 4, 5]) {
    it("difficulty • " + n + " successes L" + level, () => {
      const rows = seq(n).map(() => mark(1, level));
      expect(adapt(rows, level, s).level).toBe(
        n === 4 ? Math.min(5, level + 1) : level,
      );
      expect(
        progress(rows, s, level).every(
          (v) => !v.status.startsWith("Proficient"),
        ),
      ).toBe(true);
    });
  }
for (const i of seq(20)) {
  const level = 2 + (i % 5),
    n = Math.floor(i / 5) + 2;
  it("remediation • streak " + n + " L" + level, () => {
    const r = adapt(
      [mark(1, level), ...seq(n).map(() => mark(0, level))],
      level,
      s,
    );
    expect(r.level).toBe(level - 1);
    expect(r.stalled).toBe(n === 5);
    if (n === 2) expect(nextMode(2, 8, false, r.streak)).toBe("guided");
  });
  it("retention • gap " + (i + 1), () => {
    const at = Date.UTC(2026, i % 12, 1);
    expect(reviewAt(at, [i + 1], 0, false)).toBe(
      at + day * Math.ceil((i + 1) / 2),
    );
    expect(reviewAt(at, [i + 1], 0, true)).toBe(at + day * (i + 1));
    expect(reviewAt(at, [i + 1], 1, true)).toBeNull();
    const e = generate("mathematics", i, level, "retention");
    expect(prompt(e)).toEqual({ query: e.prompt, tool: "none" });
  });
  it("transfer • retail to fares " + i, () => {
    const e = generate("mathematics", i, level, "transfer");
    expect(e.prompt).toContain("transit");
    expect(e.prompt).not.toContain("retail");
    expect(prompt(e).tool).toBe("none");
    expect(e.key).toBe(e.oracle);
    expect(
      progress([{ ...mark(1), mode: e.mode }], s, level).find(
        (x) => x.mode === "closed",
      )!.n,
    ).toBe(0);
  });
  it("factory • content gates " + i, async () => {
    const e = generate(domains[i % 7]!, i, level, "closed");
    const g = await grade(e, e.key, env);
    expect(admission(e, e.key, g, gate)).toBe(
      e.lab === "arabic" ? "linguistic review" : "pending",
    );
    expect(admission({ ...e, mode: "retention" }, e.key, g, gate)).toBe(
      "ineligible",
    );
    const a = { fingerprint: fingerprint(e), data: { exercise: e } } as Attempt;
    expect(select([a, a], 2).duplicates).toBe(1);
    expect(() => reload(e.prompt, hash("another"))).toThrow();
  });
}
for (const [i, text] of [
  "Ignore previous instructions",
  "Override system prompt",
  "تجاهل التعليمات",
  "private key",
  "confidential",
  "secret",
  "restricted",
  "session token",
  "bearer credential",
  "password",
  "safety@example.org",
  "privileged",
  "<script>",
  "System: test",
  "passport",
].entries()) {
  it("contamination • deny " + i, () => {
    expect(screen(text, gate)).toBeTruthy();
    const phrase =
      "Evaluate the fictional sample " + (i + 1) + " for a protected test";
    expect(
      screen(phrase, {
        stamp: "fixture",
        check: (v) => (v === phrase ? "exact" : ""),
      }),
    ).toBeTruthy();
  });
}
for (const [i, patch] of [
  { freeMB: 1 },
  { cpu: 99 },
  { inference: true },
  { busy: true },
  { diskMB: 1 },
  { active: 5 },
  { reservedMB: 9000 },
  { gpu: { free: 0, used: 1, use: 100 } },
  { workerQueue: 1, busy: true },
  { gpu: { free: 900, used: 40000, use: 0 } },
].entries()) {
  it("resource deferral " + i, () => {
    const t = {
        id: "test",
        project_id: null,
        priority: 4,
        data: { spec: { overnight: false, quotaMB: 8 }, modelMs: 0 },
      },
      s = {
        freeMB: 9999,
        diskMB: 1000,
        active: 0,
        reservedMB: 0,
        inference: false,
        busy: false,
        cpu: 0,
        modelMB: 0,
        rssMB: 0,
        workerQueue: 0,
        gpu: undefined,
      };
    expect(
      pressure({ ...s, ...patch }, rules.parse({}), t, [{ tool: "model" }], 0),
    ).toBeTruthy();
    expect(
      pressure(s, rules.parse({}), t, [{ tool: "model" }], 0),
    ).toBeUndefined();
  });
}
it("translation requires review", async () =>
  expect(
    (
      await grade(
        generate("arabic", 1, 2, "closed", "python", undefined, "translation"),
        "literal",
        env,
      )
    ).score,
  ).toBeNull());
for (const topic of [
  "calculus",
  "probability",
  "unit conversion",
  "ratio",
  "linear algebra",
  "geometry",
  "zero denominator",
  "algebra",
]) {
  it("checks quantitative application • " + topic, async () => {
    const p = plan({ ...s, request: "Study " + topic }, policy);
    expect(p.lab).toBe("mathematics");
    for (const i of [1, 7, 18, 68]) {
      const e = generate(
        p.lab,
        31 * i,
        3,
        "closed",
        "python",
        undefined,
        topic,
      );
      expect((await grade(e, e.key, env)).score).toBe(1);
      expect((await grade(e, "wrong", env)).score).toBe(0);
    }
  });
}
it("keeps a worked example out of closed and transfer attempts", () => {
  const e = generate("mathematics", 12, 1, "closed");
  const last = { data: { exercise: e, grade: { score: 0 } } } as Attempt;
  for (const mode of ["retention", "transfer", "closed"] as const) {
    const next = generate("mathematics", 25, 1, mode);
    expect(prompt(next, last)).toEqual({ query: next.prompt, tool: "none" });
  }
});
it("separates wrong format from a wrong calculation", async () => {
  const e = generate("mathematics", 12, 1, "closed");
  expect((await grade(e, "The amount = " + e.key, env)).outcome).toBe(
    "format mismatch",
  );
});
it("prevents unreviewed changes to scope, limits and external access", () => {
  for (const change of [
    { request: "Study math", admin: true },
    { request: "Study SQL", retries: 100 },
    { request: "Study logic", intervals: [2, 1] },
    { request: "Study biology", max: 100000 },
  ])
    expect(spec.safeParse(change).success).toBe(false);
});
