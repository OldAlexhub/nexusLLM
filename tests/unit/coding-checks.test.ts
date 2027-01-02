import { it, expect } from "vitest";
import {
  codingSuite,
  codingCases,
  matchesCodingSuite,
} from "../../apps/studio/src/coding-checks";
import {
  evaluationCaseSchema,
  scoreAnswer,
} from "../../apps/server/src/modules/evaluation/scoring";

it("keeps the two targets on exactly the same versioned coding tasks", () => {
  const saved = {
    name: codingSuite,
    cases: codingCases.map((c) => evaluationCaseSchema.parse(c)),
  };
  expect(matchesCodingSuite(saved)).toBe(true);
  expect(new Set(saved.cases.map((c) => c.prompt)).size).toBe(8);
  for (const test of saved.cases) {
    expect(scoreAnswer(test, test.expected).passed).toBe(true);
    expect(scoreAnswer(test, "unverified").passed).toBe(false);
  }
  saved.cases[0]!.expected = "14";
  expect(matchesCodingSuite(saved)).toBe(false);
});
it("checks the answer keys for state changes, microtasks, grouped totals and eviction", async () => {
  const outcomes = codingCases.map((c) => JSON.parse(c.expected));
  const count = 4;
  const updates = [
    () => count + 1,
    (v: number) => v * 3,
    () => count - 2,
    (v: number) => v + 7,
  ];
  expect(updates.reduce((value, update) => update(value), count)).toBe(
    outcomes[0],
  );
  const order: string[] = [];
  const chain = Promise.resolve()
    .then(() => {
      order.push("p");
      queueMicrotask(() => order.push("q"));
    })
    .then(() => order.push("t"));
  queueMicrotask(() => order.push("m"));
  order.push("s");
  await chain;
  expect(order).toEqual(outcomes[4]);
  const grouped = new Map<number, number>();
  for (const [k, v] of [
    [1, 15],
    [2, 12],
    [3, 6],
    [3, 10],
    [2, 4],
    [4, 2],
    [4, 20],
  ] as const)
    grouped.set(k, (grouped.get(k) ?? 0) + v);
  expect(
    [...grouped].sort(([a, x], [b, y]) => y - x || a - b).slice(0, 3),
  ).toEqual(outcomes[6]);
  const lru = new Set<string>(),
    evicted: string[] = [];
  for (const k of "ABACABDB") {
    lru.delete(k);
    lru.add(k);
    if (lru.size > 2) {
      const key = [...lru][0]!;
      evicted.push(key);
      lru.delete(key);
    }
  }
  expect(evicted).toEqual(outcomes[7]);
});
